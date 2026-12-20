import { fileURLToPath } from "node:url";
import {
  assertDemoFixtureLeftOut,
  assertDemoFixtureShipped,
  livedInFixtureLeftOut,
} from "@repo/panel/build-table";
import { describe, expect, test } from "vitest";

const LOADER = fileURLToPath(new URL("./tasks-fixture-loader.ts", import.meta.url));

const ACT = fileURLToPath(new URL("../act.ts", import.meta.url));

const INBOX = fileURLToPath(new URL("../../../host/src/fixture-inbox.ts", import.meta.url));

const LIVED_IN = fileURLToPath(new URL("./lived-in-fixture.ts", import.meta.url));

describe("the production web build", () => {
  test("keeps the fixture loader the public /demo runs on, and swaps out only the lived-in fixture", () => {
    expect(livedInFixtureLeftOut("./tasks/tasks-fixture-loader.js", ACT)).toBeUndefined();
    expect(livedInFixtureLeftOut("./lived-in-fixture.js", LOADER)).toMatch(
      /tasks-lived-in-left-out\.ts$/,
    );
  });

  test("fails when its output drops the demo's fixture or ships the lived-in one", () => {
    expect(() => assertDemoFixtureShipped("The web build", [LOADER, INBOX])).not.toThrow();
    expect(() => assertDemoFixtureShipped("The web build", [INBOX])).toThrow(/\/demo/);
    expect(() => assertDemoFixtureLeftOut("The web build", [LOADER, LIVED_IN])).toThrow(/lived-in/);
  });
});
