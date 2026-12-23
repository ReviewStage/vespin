import type { Href } from "expo-router";
import { expect, it } from "vitest";
import { openingThread, sentBack, standingThread } from "./comment-refusals.js";

const pathname = "/task-comment/new";

it.each<{ kind: string; field: Href }>([
  {
    kind: "description",
    field: { pathname, params: { task: "t", from: "0", to: "4", quote: "Ship", again: "one" } },
  },
  { kind: "page", field: { pathname, params: { task: "t", page: "p", version: "1", title: "" } } },
])(
  "sends the member back to a $kind comment refused before its thread has focus",
  ({ kind, field }) => {
    const wentTo: Href[] = [];

    openingThread(kind);
    expect(sentBack(kind, field)).toBe(true);
    expect(wentTo).toEqual([]);

    const leave = standingThread(kind, (to) => wentTo.push(to));
    leave();
    standingThread(kind, (to) => wentTo.push(to))();

    expect(wentTo).toEqual([field]);
  },
);
