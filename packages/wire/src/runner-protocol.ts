import { Schema } from "effect";

export const RUNNER_PROTOCOL = 1;

export const RunnerHandshakeSchema = Schema.Struct({
  protocol: Schema.Number,
  harnessVersion: Schema.String,
});

export type RunnerHandshake = typeof RunnerHandshakeSchema.Type;

export const RunnerProtocolRefusalSchema = Schema.Struct({ protocolRefused: Schema.String });

export type RunnerProtocolRefusal = typeof RunnerProtocolRefusalSchema.Type;
