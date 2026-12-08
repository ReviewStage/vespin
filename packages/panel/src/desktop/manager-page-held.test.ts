import assert from "node:assert/strict";
import { MANAGER_VIEW } from "@repo/features/manager-overview-model";
import { test } from "vitest";
import { ManagerPageHeld } from "./manager-page-held.js";

test.each([MANAGER_VIEW.INBOX, MANAGER_VIEW.CHAT_PINS])(
  "a step back to the %s tab stands the thread it had open beside it, or none",
  (view) => {
    const held = new ManagerPageHeld();
    held.besideThread.setState(() => "newer-root");

    held.stand({ view, threads: { agentId: "manager", itemId: "older-root" } });
    assert.equal(held.besideThread.state, "older-root");

    held.stand({ view, threads: undefined });
    assert.equal(held.besideThread.state, undefined);
  },
);
