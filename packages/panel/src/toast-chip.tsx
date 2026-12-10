import { ENTITY_KIND, ENTITY_WORD, type EntityKind } from "@repo/features/entity-kind";
import type { InboxItem } from "@repo/features/inbox-wire";
import { storedTitle } from "@repo/features/plain-words";
import { INLINE_REF_NAME, type ToastChip } from "@repo/ui";
import { EntityGlyph } from "./entities/entity-glyph.js";

export function toastChip(kind: EntityKind, name: string): ToastChip {
  return { glyph: <EntityGlyph kind={kind} />, label: name, kind: ENTITY_WORD[kind] };
}

export function inboxItemChip(items: readonly Pick<InboxItem, "title">[]): ToastChip | undefined {
  const [only, ...more] = items;

  return only === undefined || more.length > 0
    ? undefined
    : toastChip(ENTITY_KIND.INBOX_ITEM, storedTitle(only.title));
}

export function pullRequestChip(pullRequestNumber: number): ToastChip {
  return {
    ...toastChip(ENTITY_KIND.PULL_REQUEST, `#${pullRequestNumber}`),
    name: INLINE_REF_NAME.WHOLE,
  };
}
