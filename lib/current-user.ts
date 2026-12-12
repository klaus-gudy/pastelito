import { notFound, redirect } from "next/navigation"
import { cache } from "react"

import { auth } from "@/auth"
import { isAdmin } from "@/lib/admin"
import { ActionRefused } from "@/lib/db-errors"
import { isVerified } from "@/lib/email-verification"
import { prisma } from "@/lib/prisma"

const userFields = {
  id: true,
  name: true,
  email: true,
  emailVerified: true,
  image: true,
} as const

/**
 * Who is signed in, and whose account they are looking at. That is their own
 * unless they are an admin with a support view open. Once per request.
 */
export const currentSession = cache(async () => {
  const session = await auth()
  if (!session?.user?.id) redirect("/sign-in")

  const signedIn = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: userFields,
  })
  if (!signedIn) redirect("/sign-in")

  const admin = isAdmin(signedIn)
  // Checked against ADMIN_EMAILS on every request, so taking someone off the
  // list closes their open view at once.
  const supportView = admin
    ? await prisma.supportView.findFirst({
        where: {
          adminId: signedIn.id,
          endedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { startedAt: "desc" },
        select: {
          id: true,
          expiresAt: true,
          target: { select: userFields },
        },
      })
    : null

  return {
    signedIn,
    admin,
    signedInAt: session.signedInAt,
    supportView: supportView && {
      id: supportView.id,
      expiresAt: supportView.expiresAt,
    },
    account: supportView?.target ?? signedIn,
  }
})

/**
 * The account to show, or a redirect to sign-in. For pages: during a support
 * view this is the account being viewed, with `supportView` set.
 */
export async function requireUser() {
  const { account, supportView } = await currentSession()
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    emailVerified: account.emailVerified,
    verified: isVerified(account),
    supportView,
  }
}

/**
 * Like requireUser(), for server actions that change data. A support view is
 * read-only, so those are refused; call it inside withDbErrors(), which shows
 * the refusal in the form.
 */
export async function requireEditor() {
  const user = await requireUser()
  if (user.supportView) throw new ActionRefused(SUPPORT_VIEW_READ_ONLY)
  return user
}

/** The signed-in admin, as themself; anyone else gets a 404. */
export async function requireAdmin() {
  const session = await currentSession()
  if (!session.admin) notFound()
  return session
}

/** Saving new records needs a verified email. */
export const VERIFY_TO_SAVE = "Verify your email before adding records."

export const SUPPORT_VIEW_READ_ONLY =
  "Support view is read-only. Stop viewing to make changes."
