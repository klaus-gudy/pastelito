import type { Metadata } from "next"
import { Eye } from "lucide-react"

import { LoadMore } from "@/components/load-more"
import { TableSearch } from "@/components/table-search"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { startSupportView } from "@/lib/actions/support"
import { SUPPORT_VIEW_MINUTES } from "@/lib/admin"
import { requireAdmin } from "@/lib/current-user"
import { formatDate, formatTime } from "@/lib/dates"
import { formatCount } from "@/lib/format"
import type { Prisma } from "@/lib/generated/prisma/client"
import { shownCount } from "@/lib/list-size"
import { prisma } from "@/lib/prisma"

export const metadata: Metadata = { title: "Support access · Pastelito" }

const PAGE_SIZE = 20
const LOG_SIZE = 20

export default async function SupportAccessPage({
  searchParams,
}: PageProps<"/admin">) {
  const { signedIn, supportView, account } = await requireAdmin()

  const params = await searchParams
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : ""
  const shown = shownCount(params.show, PAGE_SIZE)

  const where: Prisma.UserWhereInput = {
    id: { not: signedIn.id },
    ...(q && {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ],
    }),
  }

  const [total, users, log] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: shown,
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
        _count: { select: { sales: true, products: true } },
      },
    }),
    prisma.supportView.findMany({
      where: { adminId: signedIn.id },
      orderBy: { startedAt: "desc" },
      take: LOG_SIZE,
      select: {
        id: true,
        startedAt: true,
        expiresAt: true,
        endedAt: true,
        target: { select: { name: true, email: true } },
      },
    }),
  ])

  const now = new Date()

  return (
    <div className="grid gap-8">
      <section className="grid gap-4">
        <div className="grid gap-1">
          <h2 className="text-lg font-semibold">Choose an account</h2>
          <p className="text-sm text-muted-foreground">
            See the app exactly as they do, to help them. Nothing can be
            changed while viewing, and the view ends by itself after{" "}
            {SUPPORT_VIEW_MINUTES} minutes.
            {supportView &&
              ` You are viewing ${account.name ?? account.email} now.`}
          </p>
        </div>

        <TableSearch
          defaultValue={q}
          placeholder="Search by name or email"
          label="Search accounts"
        />

        {users.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            {q ? `No accounts match “${q}”.` : "No other accounts yet."}
          </p>
        ) : (
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead className="hidden @2xl/main:table-cell">
                    Joined
                  </TableHead>
                  <TableHead className="hidden text-right @2xl/main:table-cell">
                    Products
                  </TableHead>
                  <TableHead className="hidden text-right @2xl/main:table-cell">
                    Sales
                  </TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="max-w-0 min-w-40">
                      <div className="truncate font-medium">
                        {user.name ?? user.email}
                      </div>
                      {user.name && (
                        <div className="truncate text-xs text-muted-foreground">
                          {user.email}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="hidden @2xl/main:table-cell">
                      {formatDate(user.createdAt)}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums @2xl/main:table-cell">
                      {formatCount(user._count.products)}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums @2xl/main:table-cell">
                      {formatCount(user._count.sales)}
                    </TableCell>
                    <TableCell className="text-right">
                      {account.id === user.id ? (
                        <Badge variant="secondary">Viewing</Badge>
                      ) : (
                        <form action={startSupportView}>
                          <input type="hidden" name="userId" value={user.id} />
                          <Button type="submit" size="sm" variant="outline">
                            <Eye />
                            View
                          </Button>
                        </form>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <LoadMore shown={users.length} total={total} pageSize={PAGE_SIZE} />
      </section>

      <section className="grid gap-4">
        <div className="grid gap-1">
          <h2 className="text-lg font-semibold">Your recent views</h2>
          <p className="text-sm text-muted-foreground">
            Every support view is recorded: whose account, and when.
          </p>
        </div>
        {log.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            You haven&apos;t viewed any account yet.
          </p>
        ) : (
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Ended</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {log.map((view) => {
                  const ended =
                    view.endedAt && view.endedAt < view.expiresAt
                      ? view.endedAt
                      : view.expiresAt
                  const open = !view.endedAt && view.expiresAt > now
                  return (
                    <TableRow key={view.id}>
                      <TableCell>
                        {view.target.name ?? view.target.email}
                      </TableCell>
                      <TableCell>
                        {formatDate(view.startedAt)},{" "}
                        {formatTime(view.startedAt)}
                      </TableCell>
                      <TableCell>
                        {open ? (
                          <Badge variant="secondary">Open</Badge>
                        ) : (
                          formatTime(ended)
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  )
}
