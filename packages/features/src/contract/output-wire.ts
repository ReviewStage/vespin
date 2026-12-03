import type { AnyProcedureContract, AnySchema } from "@orpc/contract";
import { Schema } from "effect";

function isWireSchema(
  schema: AnySchema | undefined,
): schema is AnySchema & Schema.Codec<unknown, unknown> {
  return Schema.isSchema(schema);
}

export function procedureOutputWire(
  procedure: AnyProcedureContract,
): Schema.Codec<unknown> | undefined {
  const [declared] = procedure["~orpc"].outputSchemas ?? [];

  return isWireSchema(declared) ? Schema.flip(declared) : undefined;
}
