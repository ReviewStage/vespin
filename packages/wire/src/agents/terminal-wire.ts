import { Schema as EffectSchema } from "effect";
import { literalsReadingUnknown } from "../lenient-read.js";
import { wireUuidSchema } from "../wire-uuid.js";

export const TERMINAL_SANDBOX_STATE = {
  RUNNING: "running",
  STOPPED: "stopped",
  STARTING: "starting",
} as const;

export type TerminalSandboxState =
  (typeof TERMINAL_SANDBOX_STATE)[keyof typeof TERMINAL_SANDBOX_STATE];

const TERMINAL_BOUNDS = {
  MAX_TITLE_CHARS: 60,
} as const;

const title = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(TERMINAL_BOUNDS.MAX_TITLE_CHARS),
  EffectSchema.isPattern(/^\P{Cc}+$/u),
);

const terminalSummarySchema = EffectSchema.Struct({
  id: wireUuidSchema,
  title: EffectSchema.String,
  command: EffectSchema.String,
  cwd: EffectSchema.String,
  running: EffectSchema.Boolean,
  runAction: EffectSchema.optionalKey(EffectSchema.String),
  exited: EffectSchema.optionalKey(
    EffectSchema.Union([
      EffectSchema.Struct({ code: EffectSchema.Int }),
      EffectSchema.Struct({ signal: EffectSchema.Int }),
    ]),
  ),
});

export type ShellExit = NonNullable<(typeof terminalSummarySchema.Type)["exited"]>;

export const runActionOutputAnswerSchema = EffectSchema.Struct({
  run: EffectSchema.String,
  data: EffectSchema.String,
  at: EffectSchema.Int,
  next: EffectSchema.Int,
  more: EffectSchema.Boolean,
  running: EffectSchema.Boolean,
  exited: terminalSummarySchema.fields.exited,
});

export type RunActionOutputAnswer = typeof runActionOutputAnswerSchema.Type;

export type TerminalSummary = typeof terminalSummarySchema.Type;

export const terminalsAnswerSchema = EffectSchema.Struct({
  sandbox: literalsReadingUnknown(
    Object.values(TERMINAL_SANDBOX_STATE),
    TERMINAL_SANDBOX_STATE.STOPPED,
  ),
  terminals: EffectSchema.Array(terminalSummarySchema),
});

export type TerminalsAnswer = typeof terminalsAnswerSchema.Type;

export const terminalCreateRequestSchema = EffectSchema.Struct({
  title: EffectSchema.optional(title),
});

export const terminalCreatedAnswerSchema = EffectSchema.Struct({
  terminal: terminalSummarySchema,
});

export const terminalRenameRequestSchema = EffectSchema.Struct({ title });

export const sandboxResumedAnswerSchema = EffectSchema.Struct({
  sandbox: literalsReadingUnknown(
    Object.values(TERMINAL_SANDBOX_STATE),
    TERMINAL_SANDBOX_STATE.STARTING,
  ),
});
