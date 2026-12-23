import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  COMPUTER_ACTION,
  COMPUTER_MOUSE_BUTTON,
  MACHINE_COMMAND_KIND,
  machineCommandClaimAnswerSchema,
} from "./machine-command-wire.js";

const read = Schema.decodeUnknownSync(machineCommandClaimAnswerSchema);

const click = {
  op: COMPUTER_ACTION.CLICK,
  app: "Notes",
  x: 1,
  y: 1,
  mouse_button: COMPUTER_MOUSE_BUTTON.RIGHT,
};

const claimed = (action: UnparsedWireValue) => ({
  command: {
    id: "2f6a1c7e-9b3d-4e8f-a5c1-7d2e9b4f6a03",
    kind: MACHINE_COMMAND_KIND.COMPUTER,
    conversationId: "5b1e0c2d-3f4a-4b5c-9d6e-7f8a9b0c1d2e",
    action,
    timeoutSeconds: 60,
  },
});

describe("machineCommandClaimAnswerSchema", () => {
  it("reads a computer action with an unknown word as no command, never as another action", () => {
    expect(read(claimed(click))).toEqual(claimed(click));

    for (const unknown of [
      { ...click, mouse_button: "back" },
      { op: COMPUTER_ACTION.SCROLL, app: "Notes", direction: "diagonal" },
      { op: "pinch", app: "Notes" },
    ]) {
      expect(read(claimed(unknown))).toEqual({ command: null });
    }
  });
});
