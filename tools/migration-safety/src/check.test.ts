import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkMigrations } from "./check.ts";
import { RULE } from "./rules.ts";

const FIXTURES = join(import.meta.dirname, "__fixtures__");

const foundBy = (rule: string, baseline: readonly string[] = []): string[] => {
  const found = checkMigrations(join(FIXTURES, rule), baseline).filter((one) => one.rule === rule);

  return [...new Set(found.map((one) => one.folder))];
};

describe("checkMigrations", () => {
  it.each(Object.values(RULE))("%s refuses its bad folders and passes its good ones", (rule) => {
    const folders = readdirSync(join(FIXTURES, rule)).sort();
    const refused = folders.filter((folder) => folder.includes("_refused_"));

    expect(refused).not.toEqual([]);
    expect(refused.length).toBeLessThan(folders.length);
    expect(foundBy(rule)).toEqual(refused);
  });

  it("passes a folder the baseline names", () => {
    const [first = "", ...rest] = foundBy(RULE.INDEX);

    expect(foundBy(RULE.INDEX, [first])).toEqual(rest);
  });

  it("names the line a refused statement starts on", () => {
    const found = checkMigrations(join(FIXTURES, RULE.MIXED), []);

    expect(found).toMatchObject([{ rule: RULE.MIXED, line: 15 }]);
  });
});
