import { CONVERSATION_RUNTIME, type ConversationRuntime } from "@repo/database/storage-vocabulary";
import { Record as EffectRecord } from "effect";

export type NativeRuntime = Exclude<ConversationRuntime, typeof CONVERSATION_RUNTIME.RETIRED>;

export const NATIVE_SESSION_PREFIX = {
  [CONVERSATION_RUNTIME.CLAUDE_CODE]: "claude-code-",
  [CONVERSATION_RUNTIME.CODEX]: "codex-",
  [CONVERSATION_RUNTIME.CURSOR]: "cursor-",
  [CONVERSATION_RUNTIME.GEMINI]: "gemini-",
} as const satisfies Record<NativeRuntime, string>;

const NATIVE_SESSION_PREFIX_BEFORE_RENAME = {
  [CONVERSATION_RUNTIME.CLAUDE_CODE]: "luke-claude-code-",
  [CONVERSATION_RUNTIME.CODEX]: "luke-codex-",
} as const satisfies Partial<Record<NativeRuntime, string>>;

export function nativeRuntimeOfSession(sessionId: string): NativeRuntime | undefined {
  for (const [runtime, prefix] of [
    ...EffectRecord.toEntries(NATIVE_SESSION_PREFIX),
    ...EffectRecord.toEntries(NATIVE_SESSION_PREFIX_BEFORE_RENAME),
  ]) {
    if (sessionId.startsWith(prefix)) return runtime;
  }

  return undefined;
}

export function harnessOf(runtime: ConversationRuntime | undefined): NativeRuntime | undefined {
  return runtime === CONVERSATION_RUNTIME.RETIRED ? undefined : runtime;
}
