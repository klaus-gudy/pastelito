"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import { signOut } from "@/auth"
import { RECENT_SIGN_IN_MINUTES, SUPPORT_VIEW_MINUTES } from "@/lib/admin"
import { requireAdmin } from "@/lib/current-user"
import { prisma } from "@/lib/prisma"
import { setFlash } from "@/lib/set-flash"

/** Opens another user's account read-only, closing any view already open. */
export async function startSupportView(formData: FormData) {
  const { signedIn, signedInAt } = await requireAdmin()

  // Seeing someone's books asks for a fresh sign-in, so a session left open
  // on another computer isn't enough.
  const recent =
    signedInAt !== undefined &&
    Date.now() - signedInAt < RECENT_SIGN_IN_MINUTES * 60 * 1000
  if (!recent) {
    await signOut({ redirect: false })
    await setFlash({
      type: "info",
      message: "Sign in again to start a support view.",
    })
    redirect("/sign-in?callbackUrl=%2Fadmin")
  }

  const targetUserId = String(formData.get("userId") ?? "")
  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, name: true, email: true },
  })
  if (!target || target.id === signedIn.id) {
    await setFlash({ type: "error", message: "That account wasn't found." })
    redirect("/admin")
  }

  const now = new Date()
  await prisma.$transaction([
    prisma.supportView.updateMany({
      where: { adminId: signedIn.id, endedAt: null },
      data: { endedAt: now },
    }),
    prisma.supportView.create({
      data: {
        adminId: signedIn.id,
        targetUserId: target.id,
        startedAt: now,
        expiresAt: new Date(now.getTime() + SUPPORT_VIEW_MINUTES * 60 * 1000),
      },
    }),
  ])

  // Every page and the layout's banner now show the other account.
  revalidatePath("/", "layout")
  await setFlash({
    type: "info",
    message: `Viewing ${target.name ?? target.email}'s account, read-only.`,
  })
  redirect("/")
}

/** Closes the admin's open support view and returns to the account list. */
export async function stopSupportView() {
  const { signedIn } = await requireAdmin()
  await prisma.supportView.updateMany({
    where: { adminId: signedIn.id, endedAt: null },
    data: { endedAt: new Date() },
  })
  revalidatePath("/", "layout")
  redirect("/admin")
}
