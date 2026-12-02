import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";

export const PERMISSION_MODE_LIST: readonly AgentPermissionMode[] = [
  AGENT_PERMISSION_MODE.ASK,
  AGENT_PERMISSION_MODE.AUTO,
  AGENT_PERMISSION_MODE.FULL_ACCESS,
];

export const PERMISSION_MODE_DEFAULT = AGENT_PERMISSION_MODE.FULL_ACCESS;

export const PERMISSION_MODE_LABEL = {
  [AGENT_PERMISSION_MODE.ASK]: "Ask for approval",
  [AGENT_PERMISSION_MODE.AUTO]: "Approve for me",
  [AGENT_PERMISSION_MODE.FULL_ACCESS]: "Full access",
} as const satisfies Record<AgentPermissionMode, string>;

export const PERMISSION_MODE_HINT = {
  [AGENT_PERMISSION_MODE.ASK]: "Always ask to edit external files and use the internet",
  [AGENT_PERMISSION_MODE.AUTO]: "Only ask for actions detected as potentially unsafe",
  [AGENT_PERMISSION_MODE.FULL_ACCESS]:
    "Unrestricted access to the internet and any file on your computer",
} as const satisfies Record<AgentPermissionMode, string>;

export const PERMISSION_MODE_WORDS = {
  GROUP: "Permissions",
  QUESTION: "How should actions be approved?",
  APPLIES: "Takes effect from the next turn.",
  CHANGE_FAILED: "The permission mode could not be changed.",
} as const;

const readsPermissionMode = Schema.is(Schema.Literals(PERMISSION_MODE_LIST));

export function isPermissionMode(value: UnparsedWireValue): value is AgentPermissionMode {
  return readsPermissionMode(value);
}
