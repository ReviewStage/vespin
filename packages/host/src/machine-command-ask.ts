import {
  MACHINE_ASK_BOUNDS,
  MACHINE_ASK_DECISION,
  type MachineAskDecision,
  machineAskDecisionSchema,
  machineAskNoteSchema,
} from "@repo/features/machine-ask-wire";
import { Schema } from "effect";

const machineShellAskSchema = Schema.Struct({
  id: Schema.String,
  command: Schema.String,
  askedAt: Schema.Number,
  expiresAt: Schema.Number,
});

export type MachineShellAsk = typeof machineShellAskSchema.Type;

const macAppAskSchema = Schema.Struct({
  id: Schema.String,
  app: Schema.Struct({
    name: Schema.String,
    bundleId: Schema.optionalKey(Schema.String),
    iconPng: Schema.optionalKey(Schema.String),
  }),
  agentId: Schema.optionalKey(Schema.String),
  askedAt: Schema.Number,
  expiresAt: Schema.Number,
});

export type MacAppAsk = typeof macAppAskSchema.Type;

const machineCommandAskSchema = Schema.Union([machineShellAskSchema, macAppAskSchema]);

export type MachineCommandAsk = typeof machineCommandAskSchema.Type;

export function isMachineShellAsk(ask: MachineCommandAsk): ask is MachineShellAsk {
  return "command" in ask;
}

export const machineCommandAsksSchema = Schema.Struct({
  asks: Schema.Array(machineCommandAskSchema),
});

export const machineCommandDeviceSchema = Schema.Struct({
  deviceId: Schema.optionalKey(Schema.String),
});

export const MACHINE_COMMAND_DECISION = MACHINE_ASK_DECISION;

export type MachineCommandDecision = MachineAskDecision;

export const MACHINE_COMMAND_NOTE_MAX_CHARS = MACHINE_ASK_BOUNDS.MAX_NOTE_CHARS;

export const machineCommandAnswerSchema = Schema.Struct({
  id: Schema.String,
  decision: machineAskDecisionSchema,
  note: Schema.optionalKey(machineAskNoteSchema),
});

export type MachineCommandAnswer = typeof machineCommandAnswerSchema.Type;
