import { expect, test } from "vitest"
import { moduleName } from "./index"

test("domain module loads", () => {
  expect(moduleName).toBe("domain")
})
