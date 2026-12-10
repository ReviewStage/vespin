// @vitest-environment jsdom

import assert from "node:assert/strict";
import { afterEach, test } from "vitest";
import { findRanges } from "./find-matches.js";

afterEach(() => {
  document.body.innerHTML = "";
});

test("A page's find leaves out a find scope nested in it, which finds its own words", () => {
  const page = document.body.appendChild(document.createElement("div"));
  page.innerHTML =
    "<p>Ship the release</p><section data-find-scope><p>Hold the release</p></section>";
  const pane = page.querySelector("section");
  assert.ok(pane !== null);

  assert.equal(findRanges(page, "release").length, 1);
  assert.equal(findRanges(pane, "release").length, 1);
});
