import { disabledServersSchema } from "@repo/features/agent-wire";
import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema } from "effect";

export const newAgentServersOffJson = Schema.fromJsonString(disabledServersSchema);

const decodeServersOff = Schema.decodeUnknownOption(newAgentServersOffJson);

const encodeServersOff = Schema.encodeUnknownOption(newAgentServersOffJson);

export function isNewAgentServersOffJson(value: UnparsedWireValue): value is string {
  return Option.isSome(decodeServersOff(value));
}

export function newAgentServersOffFrom(value: UnparsedWireValue): readonly string[] {
  return [...new Set(Option.getOrElse(decodeServersOff(value), () => []))];
}

export function newAgentServersOffJsonOf(servers: readonly string[]): string | undefined {
  return Option.getOrUndefined(encodeServersOff([...new Set(servers)].sort()));
}
