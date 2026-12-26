import { Schema as EffectSchema } from "effect";
import { literalsReadingUnknown } from "../lenient-read.js";
import { wireUuidSchema } from "../wire-uuid.js";
import { appName, COMPUTER_BOUNDS, MACHINE_COMMAND_BOUNDS } from "./machine-command-wire.js";

export const MACHINE_ASK_BOUNDS = {
  MAX_WINDOW_SECONDS: 900,
  STANDS_SECONDS: 3_600,
  LAPSE_GRACE_SECONDS: 60,
  MAX_NOTE_CHARS: 2_000,
  MAX_BUNDLE_ID_CHARS: 255,
} as const;

export const MACHINE_ASK_DECISION = {
  ALLOW_ONCE: "allow-once",
  ALLOW_ALWAYS: "allow-always",
  DENY: "deny",
} as const;

export type MachineAskDecision = (typeof MACHINE_ASK_DECISION)[keyof typeof MACHINE_ASK_DECISION];

export const machineAskDecisionSchema = EffectSchema.Literals(Object.values(MACHINE_ASK_DECISION));

export const machineAskNoteSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(MACHINE_ASK_BOUNDS.MAX_NOTE_CHARS),
);

const shellAskSchema = EffectSchema.Struct({
  command: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(MACHINE_COMMAND_BOUNDS.MAX_COMMAND_CHARS),
  ),
});

const appAskSchema = EffectSchema.Struct({
  app: EffectSchema.Struct({
    name: appName,
    bundleId: EffectSchema.optionalKey(
      EffectSchema.String.check(
        EffectSchema.isMinLength(1),
        EffectSchema.isMaxLength(MACHINE_ASK_BOUNDS.MAX_BUNDLE_ID_CHARS),
      ),
    ),
    iconPng: EffectSchema.optionalKey(
      EffectSchema.String.check(EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_ICON_CHARS)),
    ),
  }),
});

export const machineAskSubjectSchema = EffectSchema.Union([shellAskSchema, appAskSchema]);

export type MachineAskSubject = typeof machineAskSubjectSchema.Type;

export function machineAskAppKey(app: {
  readonly name: string;
  readonly bundleId?: string;
}): string {
  return app.bundleId ?? app.name;
}

export const machineAskRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  deviceId: wireUuidSchema,
  subject: machineAskSubjectSchema,
  windowSeconds: EffectSchema.Int.check(
    EffectSchema.isBetween({ minimum: 1, maximum: MACHINE_ASK_BOUNDS.MAX_WINDOW_SECONDS }),
  ),
});

export type MachineAskRequest = typeof machineAskRequestSchema.Type;

export const machineAskAnswerRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  decision: machineAskDecisionSchema,
  note: EffectSchema.optionalKey(machineAskNoteSchema),
});

export type MachineAskAnswerRequest = typeof machineAskAnswerRequestSchema.Type;

export const machineAskIdRequestSchema = EffectSchema.Struct({ id: wireUuidSchema });

const standingAnswerSchema = EffectSchema.Struct({
  decision: literalsReadingUnknown(Object.values(MACHINE_ASK_DECISION), MACHINE_ASK_DECISION.DENY),
  note: EffectSchema.optionalKey(machineAskNoteSchema),
});

export type MachineAskStandingAnswer = typeof standingAnswerSchema.Type;

export const machineAskStandsSchema = EffectSchema.Struct({
  answer: EffectSchema.optionalKey(standingAnswerSchema),
});

export const machineAskAnsweredSchema = EffectSchema.Struct({
  ...standingAnswerSchema.fields,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export function lateAllowedWords(subject: MachineAskSubject): string {
  const allowed = "command" in subject ? "the command you asked to run" : subject.app.name;

  return `I allowed ${allowed} on my machine after your request timed out. Try it again.`;
}

export const machineAskClosedAnswerSchema = EffectSchema.Struct({
  closed: EffectSchema.Literal(true),
});
