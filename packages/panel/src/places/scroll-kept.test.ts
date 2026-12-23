import { KEPT_SCROLL } from "@repo/ui";
import { createMemoryHistory } from "@tanstack/react-router";
import { expect, test } from "vitest";
import { DocumentPlaces } from "./scroll-kept.js";

const noRenders = () => () => {};

test("a document opened again by Back stands where it was left on that entry, and a new entry starts at its top", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/task/7"] });
  const places = new DocumentPlaces(history);
  places.here(KEPT_SCROLL.DESCRIPTION, "task-7", undefined).top = 480;

  history.push("/acme/inbox");
  history.push("/acme/task/7");
  expect(places.here(KEPT_SCROLL.DESCRIPTION, "task-7", undefined).top).toBe(0);

  places.here(KEPT_SCROLL.DESCRIPTION, "task-7", undefined).top = 120;
  history.back();
  history.back();
  expect(places.here(KEPT_SCROLL.DESCRIPTION, "task-7", undefined).top).toBe(480);

  history.forward();
  history.forward();
  expect(places.here(KEPT_SCROLL.DESCRIPTION, "task-7", undefined).top).toBe(120);
});

test("a place kept on an entry stands when the entry is replaced", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/inbox"] });
  const places = new DocumentPlaces(history);
  const stop = places.follow(noRenders);
  places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top = 2843;

  history.replace("/acme/inbox/item-1");
  history.push("/acme/settings");
  history.back();
  expect(places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top).toBe(2843);
  stop();
});

test("a place kept on an entry stands when the entry pushed after it is replaced as it lands", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/tasks"] });

  const stamp = history.subscribe(({ action, location }) => {
    if (action.type === "PUSH") history.replace(location.href, { stamped: true });
  });

  const places = new DocumentPlaces(history);
  const stop = places.follow(noRenders);
  places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top = 5010;

  history.push("/acme/automations");
  expect(places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top).toBe(0);

  history.back();
  expect(places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top).toBe(5010);
  stop();
  stamp();
});

test("a place kept on the landing entry stands when the landing is replaced before places are followed", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/tasks"] });
  const places = new DocumentPlaces(history);
  places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top = 4010;

  history.replace("/acme/tasks", { stamped: true });
  const stop = places.follow(noRenders);
  history.push("/acme/task/201");
  history.back();
  expect(places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top).toBe(4010);
  stop();
});
