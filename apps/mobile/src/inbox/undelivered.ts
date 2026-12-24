import {
  keptUndelivered,
  keptUndeliveredSchema,
  type UndeliveredReply,
  undeliveredFromKept,
  undeliveredSettled,
  withUndeliveredFiles,
} from "@repo/features/inbox-undelivered";
import type { InboxItem } from "@repo/features/inbox-wire";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { Option, Predicate, Schema } from "effect";
import { useMemo } from "react";
import { Settings } from "react-native";
import { draftStores, type KeptUndeliveredFiles } from "../kept-draft-files.js";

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
  draftStores().undelivered.write(
    line.key,
    line.attachments.length === 0
      ? undefined
      : { key: line.key, files: line.attachments, at: line.at },
  );
}

export function dropUndelivered(key: string): void {
  const lines = held.read();
  draftStores().undelivered.write(key, undefined);

  if (!lines.some((each) => each.line.key === key)) return;
  keep(lines.filter((each) => each.line.key !== key));
}

export function restoreUndeliveredFiles(
  accountId: string,
  kept: readonly KeptUndeliveredFiles[],
): void {
  if (kept.length === 0) return;

  const byKey = new Map(kept.map((entry) => [entry.key, entry]));
  const lines = held.read();
  const standingKeys = new Set(lines.map((each) => each.line.key));
  let changed = false;

  const next = lines.map((each) => {
    if (each.accountId !== accountId) return each;
    const entry = byKey.get(each.line.key);

    if (entry === undefined) return each;
    const restored = withUndeliveredFiles(each.line, entry.files);

    if (restored === each.line) return each;
    changed = true;

    return { ...each, line: restored };
  });

  if (changed) held.set(next);

  for (const entry of kept) {
    if (!standingKeys.has(entry.key)) draftStores().undelivered.write(entry.key, undefined);
  }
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

  for (const key of settled) draftStores().undelivered.write(key, undefined);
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
