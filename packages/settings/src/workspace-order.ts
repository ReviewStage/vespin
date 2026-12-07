import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema } from "effect";

const WORKSPACE_ORDER_MAX = 256;

const WORKSPACE_ID_MAX_CHARS = 128;

const workspaceOrderJson = Schema.fromJsonString(
  Schema.Array(Schema.String.check(Schema.isMaxLength(WORKSPACE_ID_MAX_CHARS))).check(
    Schema.isMaxLength(WORKSPACE_ORDER_MAX),
  ),
);

const decodeOrder = Schema.decodeUnknownOption(workspaceOrderJson);

const encodeOrder = Schema.encodeUnknownOption(workspaceOrderJson);

export function isWorkspaceOrderJson(value: UnparsedWireValue): value is string {
  return Option.isSome(decodeOrder(value));
}

export function workspaceOrderFrom(value: UnparsedWireValue): readonly string[] {
  return [...new Set(Option.getOrElse(decodeOrder(value), () => []))];
}

export function inWorkspaceOrder<Listed extends { readonly id: string }>(
  workspaces: readonly Listed[],
  stored: UnparsedWireValue,
): readonly Listed[] {
  const order = workspaceOrderFrom(stored);

  if (order.length === 0) return workspaces;
  const placeOf = new Map(order.map((id, at) => [id, at]));
  const placed = workspaces.filter((workspace) => placeOf.has(workspace.id));
  const unplaced = workspaces.filter((workspace) => !placeOf.has(workspace.id));

  return [
    ...placed.toSorted((a, b) => (placeOf.get(a.id) ?? 0) - (placeOf.get(b.id) ?? 0)),
    ...unplaced,
  ];
}

export function workspaceOrderMoved(
  ordered: readonly { readonly id: string }[],
  from: number,
  to: number,
): string | undefined {
  const ids = ordered.map((workspace) => workspace.id);
  const [moved] = ids.splice(from, 1);

  if (moved === undefined || to < 0 || to > ids.length) return undefined;
  ids.splice(to, 0, moved);

  return Option.getOrUndefined(encodeOrder(ids));
}
