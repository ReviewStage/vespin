import { Schema as EffectSchema, SchemaTransformation } from "effect";

const AGENT_SERVER_BOUNDS = { MAX_SERVERS: 32, MAX_SERVER_CHARS: 64 } as const;

const AGENT_SERVER_NAME_PATTERN = /^[a-z](?:[a-z0-9-]*[a-z0-9])?$/u;

export const agentServerNameSchema = EffectSchema.String.check(
  EffectSchema.isPattern(AGENT_SERVER_NAME_PATTERN),
);

export function agentServerNamed(name: string): boolean {
  return AGENT_SERVER_NAME_PATTERN.test(name);
}

export const disabledServersSchema = EffectSchema.Array(
  EffectSchema.String.check(EffectSchema.isMaxLength(AGENT_SERVER_BOUNDS.MAX_SERVER_CHARS)),
).pipe(
  EffectSchema.check(EffectSchema.isMaxLength(AGENT_SERVER_BOUNDS.MAX_SERVERS)),
  EffectSchema.decodeTo(
    EffectSchema.Array(agentServerNameSchema),
    SchemaTransformation.transform({
      decode: (named): readonly string[] => named.filter(agentServerNamed),
      encode: (servers): readonly string[] => servers,
    }),
  ),
);
