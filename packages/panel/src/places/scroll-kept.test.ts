import assert from "node:assert/strict";
import { createMemoryHistory } from "@tanstack/react-router";
import { test } from "vitest";
import { DocumentPlaces, PANEL_SCROLL } from "./scroll-kept.js";

const atTop = () => 0;

test("a document opened again by Back stands where it was left on that entry, and a new entry starts at its top", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/task/7"] });
  const places = new DocumentPlaces(history);
  places.here(PANEL_SCROLL.DESCRIPTION, "task-7", atTop).top = 480;

  history.push("/acme/inbox");
  history.push("/acme/task/7");
  assert.equal(places.here(PANEL_SCROLL.DESCRIPTION, "task-7", atTop).top, 0);

  places.here(PANEL_SCROLL.DESCRIPTION, "task-7", atTop).top = 120;
  history.back();
  history.back();
  assert.equal(places.here(PANEL_SCROLL.DESCRIPTION, "task-7", atTop).top, 480);

  history.forward();
  history.forward();
  assert.equal(places.here(PANEL_SCROLL.DESCRIPTION, "task-7", atTop).top, 120);
});

test("a place kept on an entry stands when the entry is replaced", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/inbox"] });
  const places = new DocumentPlaces(history);
  const stop = places.follow();
  places.here(PANEL_SCROLL.INBOX_FEED, undefined, atTop).top = 2843;

  history.replace("/acme/inbox/item-1");
  history.push("/acme/settings");
  history.back();
  assert.equal(places.here(PANEL_SCROLL.INBOX_FEED, undefined, atTop).top, 2843);
  stop();
});
