import {
  keptUndelivered,
  keptUndeliveredSchema,
  type UndeliveredReply,
  undeliveredFromKept,
  undeliveredSettled,
} from "@repo/features/inbox-undelivered";
import type { InboxItem } from "@repo/features/inbox-wire";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { Option, Predicate, Schema } from "effect";
import { useMemo } from "react";
import { Settings } from "react-native";

const UNDELIVERED_KEY = "inboxUndelivered";

interface HeldLine {
  readonly accountId: string;
  readonly line: UndeliveredReply;
}

const keptLines = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ accountId: Schema.String, line: keptUndeliveredSchema })),
);

const NO_LINES: readonly UndeliveredReply[] = [];

function launchLines(): readonly HeldLine[] {
  const kept: unknown = Settings.get(UNDELIVERED_KEY);

  if (!Predicate.isString(kept)) return [];

  return Option.match(Schema.decodeUnknownOption(keptLines)(kept), {
    onNone: () => [],
    onSome: (lines) =>
      lines.map(({ accountId, line }) => ({ accountId, line: undeliveredFromKept(line) })),
  });
}

const held = heldValue<readonly HeldLine[]>(launchLines());

function keep(next: readonly HeldLine[]): void {
  held.set(next);
  const kept = next.map(({ accountId, line }) => ({ accountId, line: keptUndelivered(line) }));
  Settings.set({ [UNDELIVERED_KEY]: Schema.encodeSync(keptLines)(kept) });
}

export function keepUndelivered(accountId: string, line: UndeliveredReply): void {
  const lines = held.read();
  const at = lines.findIndex((each) => each.line.key === line.key);

  keep(
    at === -1
      ? [...lines, { accountId, line }]
      : lines.map((each, index) => (index === at ? { accountId, line } : each)),
  );
}

export function dropUndelivered(key: string): void {
  const lines = held.read();

  if (!lines.some((each) => each.line.key === key)) return;
  keep(lines.filter((each) => each.line.key !== key));
}

export function undeliveredLine(key: string): UndeliveredReply | undefined {
  return held.read().find((each) => each.line.key === key)?.line;
}

export function settleUndelivered(items: readonly Pick<InboxItem, "id" | "thread">[]): void {
  const lines = held.read();

  if (lines.length === 0) return;

  const settled = undeliveredSettled(
    lines.map((each) => each.line),
    items,
  );

  if (settled.size === 0) return;
  keep(lines.filter((each) => !settled.has(each.line.key)));
}

export function useUndelivered(accountId: string | undefined): readonly UndeliveredReply[] {
  const lines = useHeldValue(held);

  return useMemo(() => {
    const theirs = lines.filter((each) => each.accountId === accountId).map((each) => each.line);

    return theirs.length === 0 ? NO_LINES : theirs;
  }, [lines, accountId]);
}

export function undeliveredOnItem(itemId: string): readonly UndeliveredReply[] {
  return held
    .read()
    .filter((each) => each.line.itemId === itemId)
    .map((each) => each.line);
}
