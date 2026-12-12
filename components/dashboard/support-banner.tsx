import { Eye } from "lucide-react"

import { Button } from "@/components/ui/button"
import { stopSupportView } from "@/lib/actions/support"
import { formatTime } from "@/lib/dates"

/** Shown on every page while an admin is viewing someone else's account. */
export function SupportBanner({
  account,
  expiresAt,
}: {
  account: { name: string | null; email: string }
  expiresAt: Date
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
    >
      <Eye className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">
        Viewing{" "}
        <span className="font-medium">{account.name ?? account.email}</span>
        {account.name && (
          <span className="opacity-80"> ({account.email})</span>
        )}{" "}
        as support. Read-only, ends at {formatTime(expiresAt)}.
      </p>
      <form action={stopSupportView}>
        <Button type="submit" size="sm" variant="outline">
          Stop viewing
        </Button>
      </form>
    </div>
  )
}
