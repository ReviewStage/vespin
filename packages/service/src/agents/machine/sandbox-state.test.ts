import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { SANDBOX_VM_STATE } from "@repo/features/sandbox-request-wire";
import { SANDBOX_STATUS } from "@repo/sandbox";
import { expect, it } from "vitest";
import {
  hasEnded,
  hostVmAnswer,
  isGone,
  PROVIDER_ANSWER,
  type ProviderAnswer,
  type SandboxState,
  STORED_HOST_SANDBOX,
  STORED_SANDBOX,
  type StoredSandbox,
  sandboxState,
  servingSession,
  storedSessionSandbox,
} from "./sandbox-state.js";

const RUNNING = "session-1";

const ANSWERS = {
  unread: PROVIDER_ANSWER.UNREAD,
  missing: PROVIDER_ANSWER.MISSING,
  statusless: {},
  starting: { status: SANDBOX_STATUS.STARTING, running: RUNNING },
  running: { status: SANDBOX_STATUS.RUNNING, running: RUNNING },
  stopping: { status: SANDBOX_STATUS.STOPPING },
  stopped: { status: SANDBOX_STATUS.STOPPED },
  failed: { status: SANDBOX_STATUS.FAILED },
} as const satisfies Record<string, ProviderAnswer>;

type Answered = keyof typeof ANSWERS;

const AS_LISTED = {
  statusless: "unknown",
  starting: "up, starting",
  running: "up",
  stopping: "down: stopping",
  stopped: "down: stopped",
  failed: "down: failed",
} as const;

const EVERY = (state: string): Record<Answered, string> => ({
  unread: state,
  missing: state,
  statusless: state,
  starting: state,
  running: state,
  stopping: state,
  stopped: state,
  failed: state,
});

const TABLE: Record<StoredSandbox, Record<Answered, string>> = {
  [STORED_SANDBOX.CREATING]: { ...EVERY("unknown"), missing: "down: gone" },
  [STORED_SANDBOX.STANDING]: { ...AS_LISTED, unread: "unknown", missing: "down: gone" },
  [STORED_SANDBOX.PAUSED]: { ...AS_LISTED, unread: "down: stopped", missing: "down: gone" },
  [STORED_SANDBOX.SAVED]: { ...AS_LISTED, unread: "unknown", missing: "down: stopped" },
  [STORED_SANDBOX.SAVED_AND_DELETED]: EVERY("down: stopped"),
  [STORED_SANDBOX.DELETED]: EVERY("down: gone"),
};

function said(state: SandboxState): string {
  switch (state.kind) {
    case "unknown":
      return state.kind;
    case "up":
      expect(state.running).toBe(RUNNING);

      return state.starting ? "up, starting" : "up";
    case "down":
      return `down: ${state.cause}`;
  }
}

it.each(Object.values(STORED_SANDBOX))("a %s row maps with every provider answer", (stored) => {
  const mapped = Object.fromEntries(
    Object.entries(ANSWERS).map(([name, answer]) => [name, said(sandboxState(answer, stored))]),
  );

  expect(mapped).toEqual(TABLE[stored]);
});

it("reads every host row and every answer a host gives of its VM", () => {
  const mapped = Object.values(HOST_SANDBOX_STATE).map((row) => [
    row,
    ...Object.values(SANDBOX_VM_STATE).map((vm) =>
      said(sandboxState(hostVmAnswer(vm, RUNNING), STORED_HOST_SANDBOX[row])),
    ),
  ]);

  expect(Object.values(SANDBOX_VM_STATE)).toEqual(["running", "stopped", "paused", "missing"]);
  expect(mapped).toEqual([
    ["creating", "unknown", "unknown", "unknown", "down: gone"],
    ["running", "up", "down: stopped", "down: stopped", "down: gone"],
    ["stopped", "up", "down: stopped", "down: stopped", "down: gone"],
    ["deleted", "down: gone", "down: gone", "down: gone", "down: gone"],
  ]);
});

it("reads every session row", () => {
  const rows = [undefined, "snapshot-1"].flatMap((savedAs) =>
    [false, true].map((deleted) => storedSessionSandbox({ savedAs, deleted })),
  );

  expect(rows).toEqual(["standing", "standing", "saved", "saved-and-deleted"]);
});

it("serves only once started, and has ended only when stopped or failed", () => {
  const listed = Object.entries(ANSWERS).map(([name, answer]) => {
    const state = sandboxState(answer, STORED_SANDBOX.STANDING);

    return { name, serves: servingSession(state), ended: hasEnded(state), gone: isGone(state) };
  });

  expect(listed.filter((each) => each.serves === RUNNING).map((each) => each.name)).toEqual([
    "running",
  ]);
  expect(listed.filter((each) => each.ended).map((each) => each.name)).toEqual([
    "stopped",
    "failed",
  ]);
  expect(listed.filter((each) => each.gone).map((each) => each.name)).toEqual(["missing"]);
});
