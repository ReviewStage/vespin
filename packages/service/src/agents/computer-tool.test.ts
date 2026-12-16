import { it } from "@effect/vitest";
import { takeOverDesktop } from "@repo/database/models/agent-desktop-drivers";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import { RECORDING_FAILURE, RECORDING_MARK_KIND } from "@repo/features/recording-wire";
import { DateTime, Effect, Layer } from "effect";
import { expect } from "vitest";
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
  markRecording: (_sessionId, mark) =>
    Effect.succeed(
      mark.text === "not-running"
        ? { ok: false, reason: RECORDING_FAILURE.NONE }
        : { ok: true, mark: { ...mark, timeMs: 1250 } },
    ),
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

        expect(clicked.status).toBe(MACHINE_COMMAND_STATUS.NOT_RUN);
        expect("reason" in clicked ? clicked.reason : "").toMatch(/a member is driving/);

        const listed = yield* runComputerTool(call, {
          action: "list_apps",
          description: "List the desktop's apps",
        });

        expect(listed.status).toBe(MACHINE_COMMAND_STATUS.RAN);
      }),
    );

    it.effect("records chapter and step marks and refuses invalid mark inputs", () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const conversationId = yield* openAgentConversation(owner, yield* openWorkspace(owner));
        const call = { target: { userId: owner, conversationId }, sandboxSession: "session-1" };

        const chapter = yield* runComputerTool(call, {
          action: "mark",
          kind: RECORDING_MARK_KIND.CHAPTER,
          text: "Sign in flow",
          description: "Mark chapter",
        });

        expect(chapter).toEqual({
          status: MACHINE_COMMAND_STATUS.RAN,
          done: "mark",
          mark: { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 1250, text: "Sign in flow" },
        });

        const step = yield* runComputerTool(call, {
          action: "mark",
          kind: RECORDING_MARK_KIND.STEP,
          text: "Click submit",
          note: "Spinner visible",
          description: "Mark step",
        });

        expect(step).toEqual({
          status: MACHINE_COMMAND_STATUS.RAN,
          done: "mark",
          mark: {
            kind: RECORDING_MARK_KIND.STEP,
            timeMs: 1250,
            text: "Click submit",
            note: "Spinner visible",
          },
        });

        const chapterWithNote = yield* runComputerTool(call, {
          action: "mark",
          kind: RECORDING_MARK_KIND.CHAPTER,
          text: "Invalid chapter",
          note: "Not allowed",
          description: "Mark chapter with note",
        });

        expect(chapterWithNote.status).toBe(MACHINE_COMMAND_STATUS.NOT_RUN);

        const tooLong = yield* runComputerTool(call, {
          action: "mark",
          kind: RECORDING_MARK_KIND.STEP,
          text: "x".repeat(41),
          description: "Mark too long",
        });

        expect(tooLong.status).toBe(MACHINE_COMMAND_STATUS.NOT_RUN);

        const notRunning = yield* runComputerTool(call, {
          action: "mark",
          kind: RECORDING_MARK_KIND.STEP,
          text: "not-running",
          description: "Mark when stopped",
        });

        expect(notRunning.status).toBe(MACHINE_COMMAND_STATUS.NOT_RUN);
      }),
    );
  },
);
