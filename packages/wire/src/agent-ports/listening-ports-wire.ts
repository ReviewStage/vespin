import { Schema as EffectSchema } from "effect";

export const FORWARD_PORT = { MIN: 1024, MAX: 65_535 } as const;

const portLabelSchema = EffectSchema.Struct({ port: EffectSchema.Int, label: EffectSchema.String });

export type PortLabel = typeof portLabelSchema.Type;

export const listeningPortsAnswerSchema = EffectSchema.Struct({
  running: EffectSchema.Boolean,
  ports: EffectSchema.Array(EffectSchema.Int),
  labels: EffectSchema.optional(EffectSchema.Array(portLabelSchema)),
});

export type ListeningPortsAnswer = typeof listeningPortsAnswerSchema.Type;

export const portShareRequestSchema = EffectSchema.Struct({
  port: EffectSchema.Int.check(
    EffectSchema.isBetween({ minimum: FORWARD_PORT.MIN, maximum: FORWARD_PORT.MAX }),
  ),
});

export const portShareAnswerSchema = EffectSchema.Struct({ url: EffectSchema.String });

export type PortShareAnswer = typeof portShareAnswerSchema.Type;

export const sharedPortAnswerSchema = EffectSchema.Struct({
  shared: EffectSchema.NullOr(
    EffectSchema.Struct({ port: EffectSchema.Int, url: EffectSchema.String }),
  ),
  shareable: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type SharedPortAnswer = typeof sharedPortAnswerSchema.Type;
