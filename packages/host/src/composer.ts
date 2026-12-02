import type { GatewayMethod, GatewayMethodHandler, GatewayMethodTable } from "@repo/gateway";
import { Data, type Effect, Result, type Scope, Struct } from "effect";
import type { HOST_ACTS } from "./contract/index.js";
import type { HostMethodTable } from "./gateway-door.js";

export interface Composer {
  readonly methods: HostMethodTable;
  readonly lifetime: Effect.Effect<void, never, Scope.Scope>;
}

export class DuplicateGatewayMethod extends Data.TaggedError("DuplicateGatewayMethod")<{
  readonly method: GatewayMethod;
}> {
  override get message(): string {
    return `two composers answer ${this.method}`;
  }
}

export class DuplicateHostAct extends Data.TaggedError("DuplicateHostAct")<{
  readonly act: keyof typeof HOST_ACTS;
}> {
  override get message(): string {
    return `two composers answer ${this.act}`;
  }
}

export type ActClaims = Partial<Record<keyof typeof HOST_ACTS, ClaimedHandler>>;

type ClaimedHandler = ((...args: never[]) => void) | { readonly hold: (...args: never[]) => void };

export type Folded<Tables extends readonly object[]> = Tables extends readonly [
  infer First,
  ...infer Rest extends readonly object[],
]
  ? First & Folded<Rest>
  : unknown;

function foldClaims<Key extends string, Handler, E>(
  tables: readonly Partial<Record<Key, Handler>>[],
  refused: (key: Key) => E,
): Result.Result<Partial<Record<Key, Handler>>, E> {
  const merged: Partial<Record<Key, Handler>> = {};

  for (const table of tables) {
    for (const key of Struct.keys(table)) {
      const handler = table[key];

      if (handler === undefined) continue;

      if (Object.hasOwn(merged, key)) return Result.fail(refused(key));
      merged[key] = handler;
    }
  }

  return Result.succeed(merged);
}

export function foldMethods(
  tables: readonly GatewayMethodTable[],
): Result.Result<GatewayMethodTable, DuplicateGatewayMethod> {
  return foldClaims<GatewayMethod, GatewayMethodHandler, DuplicateGatewayMethod>(
    tables,
    (method) => new DuplicateGatewayMethod({ method }),
  );
}

export function foldActs<const Tables extends readonly ActClaims[]>(
  tables: Tables,
): Result.Result<Folded<Tables>, DuplicateHostAct> {
  // SAFETY: the fold holds each table's handlers under the names it gave them, the intersection's every key.
  return foldClaims<keyof typeof HOST_ACTS, unknown, DuplicateHostAct>(
    tables,
    (act) => new DuplicateHostAct({ act }),
  ) as Result.Result<Folded<Tables>, DuplicateHostAct>;
}
