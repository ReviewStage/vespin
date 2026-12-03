import { expect, test } from "vitest";
import { repositoryMenuRow } from "./repository.js";

test("a repository named without an owner has no owner line in its menu row", () => {
  expect([
    repositoryMenuRow("relay", false).detail,
    repositoryMenuRow("acme/relay", false).detail,
  ]).toEqual([undefined, "acme"]);
});
