/** Every server function must require a signed-in user unless it is listed here on purpose. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PUBLIC = ["getCurrentUser", "getSignInOptions"];
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : /\.tsx?$/.test(entry.name)
        ? [join(dir, entry.name)]
        : [],
  );

const functions = files("src")
  .filter((file) => !file.includes("test"))
  .flatMap((file) =>
    readFileSync(file, "utf8")
      .split(/(?=export const \w+ = createServerFn)/)
      .flatMap((block) => {
        const name = block.match(/^export const (\w+) = createServerFn/)?.[1];
        return name ? [{ name, chain: block.split(".handler(")[0] ?? "" }] : [];
      }),
  );

describe("server functions", () => {
  it("are all found", () => expect(functions.length).toBeGreaterThan(40));
  it.each(functions.filter((f) => !PUBLIC.includes(f.name)))("$name requires a user", (fn) =>
    expect(fn.chain).toMatch(/\.middleware\(\[require(User|AdviceAccess)\]\)/),
  );
});
