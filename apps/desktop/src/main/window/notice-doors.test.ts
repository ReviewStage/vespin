import { expect, test } from "vitest";
import { electronNoticeDoors } from "./notice-doors";

test("a command ask is posted silent, since the chime is its one sound", () => {
  const silent: boolean[] = [];

  class PostedNotification {
    static isSupported(): boolean {
      return true;
    }

    constructor(options: { silent: boolean }) {
      silent.push(options.silent);
    }

    on(): void {}

    show(): void {}
  }

  const doors = electronNoticeDoors({
    onAnswered: () => undefined,
    panels: { pushToOne: () => undefined },
    report: () => undefined,
    system: { app: { setBadgeCount: () => undefined }, Notification: PostedNotification },
  });

  doors.post({
    title: "Run a command on your Mac?",
    body: "An agent is waiting.",
    onClick: () => undefined,
    onGone: () => undefined,
  });

  expect(silent).toEqual([true]);
});
