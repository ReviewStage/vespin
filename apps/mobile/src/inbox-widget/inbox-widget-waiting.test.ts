import type { InboxWidgetSource } from "@repo/features/inbox-widget-model";
import { expect, it } from "vitest";
import { inboxWidgetWaitingOver } from "./inbox-widget-waiting.js";

function source(workspace: string): InboxWidgetSource {
  return { workspace, workspaceId: workspace, workspaces: 1, entries: [] };
}

function standing() {
  const kept: string[] = [];
  const idle: (() => void)[] = [];

  const waiting = inboxWidgetWaitingOver({
    keep: ({ workspace }) => kept.push(workspace),
    whenIdle: (then) => idle.push(then),
  });

  return {
    waiting,
    kept,
    idle: () => {
      for (const then of idle.splice(0)) then();
    },
  };
}

it("a launch in front writes nothing until it settles, then the newest rows once", () => {
  const { waiting, kept, idle } = standing();

  waiting.hold(source("first"));
  waiting.hold(source("second"));
  idle();
  expect(kept).toEqual([]);

  waiting.keepSoon(source("third"));
  waiting.keepSoon(source("fourth"));
  idle();
  expect(kept).toEqual(["fourth"]);

  waiting.keepSoon(source("fifth"));
  idle();
  expect(kept).toEqual(["fourth", "fifth"]);
});

it("leaving the front before the launch settles writes the held rows, once", () => {
  const { waiting, kept } = standing();

  waiting.hold(source("held"));
  waiting.keepNow();
  waiting.keepNow();

  expect(kept).toEqual(["held"]);
});

it("signing out drops rows still held or scheduled", () => {
  const { waiting, kept, idle } = standing();

  waiting.keepSoon(source("scheduled"));
  waiting.drop();
  idle();
  waiting.hold(source("held"));
  waiting.drop();
  waiting.keepNow();

  expect(kept).toEqual([]);
});
