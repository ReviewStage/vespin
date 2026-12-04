import { getProcedureContractOrThrow } from "@orpc/contract";
import type { Schema } from "effect";
import { hostedContract } from "./index.js";
import { procedureOutputWire } from "./output-wire.js";

export function outputWireSchema(path: readonly string[]): Schema.Codec<unknown> | undefined {
  return procedureOutputWire(getProcedureContractOrThrow(hostedContract, path));
}

export function refusalDeclared(path: readonly string[], refusal: string): boolean {
  return Object.hasOwn(
    getProcedureContractOrThrow(hostedContract, path)["~orpc"].errorMap,
    refusal,
  );
}
