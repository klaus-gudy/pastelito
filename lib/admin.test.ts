import { describe, expect, it } from "vitest"

import { adminEmails, isAdmin } from "@/lib/admin"

const verified = new Date("2026-12-01")

describe("adminEmails", () => {
  it("is empty without ADMIN_EMAILS", () => {
    expect(adminEmails({}).size).toBe(0)
  })

  it("splits, trims and lowercases the list", () => {
    expect([...adminEmails({ ADMIN_EMAILS: " A@x.com, ,b@Y.com " })]).toEqual([
      "a@x.com",
      "b@y.com",
    ])
  })
})

describe("isAdmin", () => {
  const env = { ADMIN_EMAILS: "admin@example.com" }

  it("accepts a listed, verified address in any case", () => {
    expect(
      isAdmin({ email: "Admin@Example.com", emailVerified: verified }, env)
    ).toBe(true)
  })

  it("refuses an address that is not listed", () => {
    expect(
      isAdmin({ email: "someone@example.com", emailVerified: verified }, env)
    ).toBe(false)
  })

  it("refuses a listed address that was never verified", () => {
    expect(
      isAdmin({ email: "admin@example.com", emailVerified: null }, {
        ...env,
        EMAIL_VERIFICATION: "off",
      })
    ).toBe(false)
  })
})
