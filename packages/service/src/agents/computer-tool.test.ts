import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { takeOverDesktop } from "@repo/database/models/agent-desktop-drivers";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import { DateTime, Effect, Layer } from "effect";
import { runComputerTool } from "./computer-tool.js";
import { SandboxDesktop } from "./desktop/sandbox-desktop.js";
import { MACHINE_COMMAND_STATUS } from "./machine-command.js";

const HOLD_MS = 60_000;

const STANDING = {
  sandboxSessionId: "session-1",
  started: false,
  display: ":78",
  environment: {},
  electronFlags: [],
};

const NO_WINDOWS = Layer.mock(SandboxDesktop)({
  ensure: () => Effect.succeed(STANDING),
  listWindows: () => Effect.succeed([]),
});

it.layer(Layer.mergeAll(getTestDB(), NO_WINDOWS))(
  "the computer tool on a sandbox desktop",
  (it) => {
    it.effect("refuses to act while a member drives the desktop, and still lists its apps", () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const conversationId = yield* openAgentConversation(owner, yield* openWorkspace(owner));
        const now = yield* DateTime.nowAsDate;
        yield* takeOverDesktop(conversationId, owner, new Date(now.getTime() + HOLD_MS), now);
        const call = { target: { userId: owner, conversationId }, sandboxSession: "session-1" };

        const clicked = yield* runComputerTool(call, {
          action: "click",
          app: "xterm",
          target: { x: 10, y: 10 },
          description: "Click the terminal",
        });

        assert.equal(clicked.status, MACHINE_COMMAND_STATUS.NOT_RUN);
        assert.match("reason" in clicked ? clicked.reason : "", /a member is driving/);

        const listed = yield* runComputerTool(call, {
          action: "list_apps",
          description: "List the desktop's apps",
        });

        assert.equal(listed.status, MACHINE_COMMAND_STATUS.RAN);
      }),
    );
  },
);
