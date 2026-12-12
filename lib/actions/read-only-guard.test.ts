import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

// A support view must not change the account being viewed. Server actions
// load the user with requireEditor(), which refuses during a view;
// requireUser() is only for the few that read and never write.
const readOnlyActions: Record<string, number> = {
  // waitingPreorders()
  "sales.ts": 1,
}

const dir = __dirname
const files = readdirSync(dir).filter(
  (name) => name.endsWith(".ts") && !name.endsWith(".test.ts")
)

describe("server actions during a support view", () => {
  it.each(files)("%s only calls requireUser() where it just reads", (name) => {
    const source = readFileSync(join(dir, name), "utf8")
    const calls = source.match(/requireUser\(/g)?.length ?? 0
    expect(calls).toBe(readOnlyActions[name] ?? 0)
  })
})
