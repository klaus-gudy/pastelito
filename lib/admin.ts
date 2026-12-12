// Admins can open other people's accounts read-only to help them (see
// lib/current-user.ts). They are listed by email in ADMIN_EMAILS,
// comma-separated; without it nobody is an admin.

type Env = Record<string, string | undefined>

/** How long a support view lasts before it stops by itself. */
export const SUPPORT_VIEW_MINUTES = 60

/** Starting a view needs a sign-in at most this recent. */
export const RECENT_SIGN_IN_MINUTES = 60

export function adminEmails(env: Env = process.env) {
  return new Set(
    (env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  )
}

/**
 * Whether the user is an admin. The address must really be verified, even
 * with EMAIL_VERIFICATION=off: otherwise anyone could sign up with an admin's
 * address before they do and see every account.
 */
export function isAdmin(
  user: { email: string; emailVerified: Date | null },
  env: Env = process.env
) {
  return (
    user.emailVerified !== null &&
    adminEmails(env).has(user.email.trim().toLowerCase())
  )
}
