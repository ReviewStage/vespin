import type { ComponentPropsWithRef, ReactNode } from "react";
import { GLYPH, HammerIcon, OctagonMinusIcon, PencilLineIcon } from "../../icons/icons.js";

export const ROW_MARK = {
  FAILED: "failed",
  DRAFT: "draft",
  BLOCKED: "blocked",
  DEVELOPER: "developer",
  PRIVATE: "private",
} as const;

export type RowMarkKind = (typeof ROW_MARK)[keyof typeof ROW_MARK];

const KIND_CLASS = {
  [ROW_MARK.FAILED]: "failed-mark text-destructive",
  [ROW_MARK.DRAFT]: "draft-mark text-muted-foreground",
  [ROW_MARK.BLOCKED]: "blocked-mark text-muted-foreground",
  [ROW_MARK.DEVELOPER]: "developer-mark text-muted-foreground",
  [ROW_MARK.PRIVATE]: "private-mark text-muted-foreground [--ui-row-mark:var(--ui-icon-12)]",
} as const satisfies Record<RowMarkKind, string>;

export const BLOCKED_WORDS = "Blocked";

export const DRAFT_WORD = "Draft";

export const DEVELOPER_WORD = "Developer";

export const PRIVATE_WORD = "Private";

const FAILED_WORD = "Failed";

const NOT_DELIVERED_WORDS = "Not delivered";

type MarkAnchor = Omit<
  ComponentPropsWithRef<"span">,
  "className" | "style" | "children" | "role" | "aria-label"
>;

export function RowMark({
  kind,
  label,
  glyph,
  ...anchor
}: {
  kind: RowMarkKind;
  label: string;
  glyph: ReactNode;
} & MarkAnchor): React.JSX.Element {
  return (
    <span
      {...anchor}
      className={`${KIND_CLASS[kind]} inline-flex size-(--ui-row-mark,var(--spacing-row-mark)) flex-none items-center justify-center align-[calc(var(--ui-mark-cap,1cap)/2-var(--ui-row-mark,var(--spacing-row-mark))/2)] [&>svg]:size-full`}
      role="img"
      aria-label={label}
    >
      {glyph}
    </span>
  );
}

export function FailedMark(anchor: MarkAnchor): React.JSX.Element {
  return (
    <RowMark
      {...anchor}
      kind={ROW_MARK.FAILED}
      label={FAILED_WORD}
      glyph={<GLYPH.FAILED aria-hidden="true" />}
    />
  );
}

export function DraftMark(anchor: MarkAnchor): React.JSX.Element {
  return (
    <RowMark
      {...anchor}
      kind={ROW_MARK.DRAFT}
      label={DRAFT_WORD}
      glyph={<PencilLineIcon aria-hidden="true" />}
    />
  );
}

export function NotDeliveredMark(anchor: MarkAnchor): React.JSX.Element {
  return (
    <RowMark
      {...anchor}
      kind={ROW_MARK.FAILED}
      label={NOT_DELIVERED_WORDS}
      glyph={<GLYPH.FAILED aria-hidden="true" />}
    />
  );
}

export function BlockedMark(anchor: MarkAnchor): React.JSX.Element {
  return (
    <RowMark
      {...anchor}
      kind={ROW_MARK.BLOCKED}
      label={BLOCKED_WORDS}
      glyph={<OctagonMinusIcon aria-hidden="true" />}
    />
  );
}

export function DeveloperMark(anchor: MarkAnchor): React.JSX.Element {
  return (
    <RowMark
      {...anchor}
      kind={ROW_MARK.DEVELOPER}
      label={DEVELOPER_WORD}
      glyph={<HammerIcon aria-hidden="true" />}
    />
  );
}

export function PrivateMark(anchor: MarkAnchor): React.JSX.Element {
  return (
    <RowMark
      {...anchor}
      kind={ROW_MARK.PRIVATE}
      label={PRIVATE_WORD}
      glyph={<GLYPH.PRIVATE_CHANNEL aria-hidden="true" />}
    />
  );
}
