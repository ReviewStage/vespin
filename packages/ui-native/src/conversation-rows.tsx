import { HStack, Spacer, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  foregroundStyle,
  lineLimit,
  monospacedDigit,
  padding,
  redacted,
} from "@expo/ui/swift-ui/modifiers";
import { BOT_TAG_WORDS } from "@repo/features/github-login";
import { markdownPlainText } from "@repo/features/markdown-plain-text";
import { PENDING_WORD } from "@repo/features/pending-review";
import { agoText } from "@repo/features/time-format";
import { countWords, TERM } from "@repo/features/words";
import { type ReactNode, useMemo } from "react";
import { useScaledSize } from "./accessibility.js";
import { type ReactionPill, ReactionPills } from "./button.js";
import { font } from "./font.js";
import { GLYPH, type MarkLook } from "./glyph.js";
import { HostedViews } from "./hosted-views.js";
import { useRowInset } from "./layout-margin.js";
import { RowFrame } from "./list-row.js";
import { Markdown } from "./markdown.js";
import { Avatar, type Face, ToneGlyph } from "./marks.js";
import { replayPrivate } from "./replay-private.js";
import type { RowAction, RowSubmenu } from "./row-menu-model.js";
import { Text } from "./text.js";
import { STATUS_TONE, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE, type TypeRole } from "./tokens/type.js";

const PREVIEW_SOURCE_CHARS = 600;

const PREVIEW_LINES = 3;

function commentsWords(count: number): string {
  return countWords(count, TERM.COMMENT);
}

function previewOf(markdown: string): string {
  return markdownPlainText(markdown.slice(0, PREVIEW_SOURCE_CHARS)).replaceAll("\n", " ").trim();
}

export type EntryStanding = { readonly mark: MarkLook; readonly words: string };

function Margin({ children }: { readonly children: ReactNode }) {
  const inset = useRowInset();

  return (
    <VStack
      alignment="leading"
      spacing={0}
      modifiers={[padding({ leading: inset.lead - inset.dotted })]}
    >
      {children}
    </VStack>
  );
}

type Said = {
  readonly by: Face;
  readonly standing?: EntryStanding | undefined;
  readonly at: number;
  readonly now: number;
  readonly words: string;
  readonly open: boolean;
  readonly pending?: boolean | undefined;
  readonly quiet?: boolean | undefined;
  readonly repository: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
  readonly reactions?: readonly ReactionPill[] | undefined;
};

function SaidWords({ said, role }: { readonly said: Said; readonly role: TypeRole }) {
  const colors = useColors();
  const muted = said.pending === true || said.quiet === true;
  const preview = useMemo(() => (said.open ? "" : previewOf(said.words)), [said.open, said.words]);

  if (said.open ? said.words.trim() === "" : preview === "") return null;

  if (said.open) {
    return (
      <HostedViews matchContents={{ vertical: true }}>
        <Markdown
          words={said.words}
          repository={said.repository}
          onOpenLink={said.onOpenLink}
          githubWords
        />
      </HostedViews>
    );
  }

  return (
    <Text
      modifiers={[
        replayPrivate(),
        font({ textStyle: role }),
        foregroundStyle(muted ? colors.TEXT_MUTED : colors.TEXT_BODY),
        lineLimit(PREVIEW_LINES),
      ]}
    >
      {preview}
    </Text>
  );
}

function HeadWords({
  said,
  nameRole,
  nameInk,
}: {
  readonly said: Said;
  readonly nameRole: TypeRole;
  readonly nameInk: string;
}) {
  const colors = useColors();

  const muted = [
    font({ textStyle: TYPE_ROLE.TIME }),
    foregroundStyle(colors.TEXT_MUTED),
    lineLimit(1),
  ];

  return (
    <HStack spacing={GLYPH_GAP.REGULAR}>
      <Text
        modifiers={[
          font({ textStyle: nameRole, weight: "semibold" }),
          foregroundStyle(nameInk),
          lineLimit(1),
        ]}
      >
        {said.by.name}
      </Text>
      {said.by.bot === true ? (
        <Text modifiers={[...muted, accessibilityHidden()]}>{BOT_TAG_WORDS}</Text>
      ) : null}
      {said.pending === true ? <Text modifiers={muted}>{PENDING_WORD}</Text> : null}
      {said.standing === undefined ? null : (
        <ToneGlyph
          glyph={said.standing.mark.symbol}
          tone={said.standing.mark.tone}
          textStyle={TYPE_ROLE.TIME}
          hidden
        />
      )}
      {said.standing === undefined ? null : (
        <Text modifiers={[...muted, accessibilityHidden()]}>{said.standing.words}</Text>
      )}
      <Text modifiers={[...muted, monospacedDigit()]}>{agoText(said.at, said.now)}</Text>
      <Spacer />
    </HStack>
  );
}

function Reactions({ said }: { readonly said: Said }) {
  if (said.reactions === undefined || said.reactions.length === 0) return null;

  return <ReactionPills pills={said.reactions} />;
}

function SaidBlock({
  said,
  reply = false,
}: {
  readonly said: Said;
  readonly reply?: boolean | undefined;
}) {
  const colors = useColors();
  const small = useScaledSize(MARK_SIZE.WRITER);
  const large = useScaledSize(MARK_SIZE.MESSAGE_FACE);
  const ink = said.quiet === true ? colors.TEXT_MUTED : colors.TEXT;
  const role = reply ? TYPE_ROLE.ROW_LINE : TYPE_ROLE.WRITER;

  return (
    <HStack alignment="top" spacing={reply ? GLYPH_GAP.ROW : GLYPH_GAP.MESSAGE}>
      <Avatar
        name={said.by.name}
        picture={said.by.picture}
        kind={said.by.kind}
        size={reply ? small : large}
        placeholder={said.quiet === true}
      />
      <VStack alignment="leading" spacing={SPACE.S1}>
        <HeadWords said={said} nameRole={role} nameInk={ink} />
        <SaidWords said={said} role={role} />
        <Reactions said={said} />
      </VStack>
    </HStack>
  );
}

type ConversationEntryRowProps = {
  readonly id: string;
  readonly by: Face;
  readonly standing?: EntryStanding | undefined;
  readonly at: number;
  readonly now: number;
  readonly words: string;
  readonly open: boolean;
  readonly repository?: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
  readonly reactions?: readonly ReactionPill[] | undefined;
  readonly submenus?: readonly RowSubmenu[] | undefined;
  readonly placeholder?: string | undefined;
};

export function ConversationEntryRow({
  id,
  by,
  standing,
  at,
  now,
  words,
  open,
  repository,
  onOpenLink,
  reactions,
  submenus = [],
  placeholder,
}: ConversationEntryRowProps) {
  return (
    <RowFrame
      id={id}
      rule={false}
      vertical={SPACE.S2}
      menuSubmenus={submenus}
      row={
        <Margin>
          <VStack
            alignment="leading"
            spacing={0}
            modifiers={placeholder === undefined ? [] : [redacted()]}
          >
            <SaidBlock
              said={{
                by,
                standing: placeholder === undefined ? standing : undefined,
                at,
                now,
                words,
                open,
                quiet: placeholder !== undefined,
                repository,
                onOpenLink,
                reactions,
              }}
            />
          </VStack>
        </Margin>
      }
      heard={
        placeholder === undefined
          ? {
              label: by.name,
              value: [
                by.bot === true && BOT_TAG_WORDS,
                standing?.words,
                agoText(at, now),
                ...(reactions ?? []).map((pill) => pill.who),
              ],
            }
          : { label: placeholder, value: [] }
      }
    />
  );
}

export type ThreadComment = {
  readonly id: string;
  readonly by: Face;
  readonly at: number;
  readonly words: string;
  readonly pending?: boolean | undefined;
};

type ThreadRowProps = {
  readonly id: string;
  readonly path: string;
  readonly lines?: string | undefined;
  readonly states: readonly string[];
  readonly comments: readonly ThreadComment[];
  readonly count: number;
  readonly now: number;
  readonly open: boolean;
  readonly repository?: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
  readonly acts?: readonly RowAction[] | undefined;
};

export function ThreadRow({
  id,
  path,
  lines,
  states,
  comments,
  count,
  now,
  open,
  repository,
  onOpenLink,
  acts = [],
}: ThreadRowProps) {
  const colors = useColors();
  const faceColumn = useScaledSize(MARK_SIZE.MESSAGE_FACE);
  const first = comments[0];
  const where = lines === undefined ? path : `${path} ${lines}`;

  const muted = [
    font({ textStyle: TYPE_ROLE.TIME }),
    foregroundStyle(colors.TEXT_MUTED),
    lineLimit(1),
  ];

  const shown = open ? comments : first === undefined ? [] : [first];

  return (
    <RowFrame
      id={id}
      rule={false}
      vertical={SPACE.S1}
      trailingActions={acts}
      row={
        <Margin>
          <VStack
            alignment="leading"
            spacing={SPACE.S2}
            modifiers={[padding({ leading: faceColumn + GLYPH_GAP.MESSAGE })]}
          >
            <HStack spacing={GLYPH_GAP.REGULAR}>
              <ToneGlyph
                glyph={GLYPH.THREAD}
                tone={STATUS_TONE.NEUTRAL}
                textStyle={TYPE_ROLE.TIME}
                hidden
              />
              <Text modifiers={[...muted]}>{where}</Text>
              <Spacer />
              <Text modifiers={muted}>{[...states, commentsWords(count)].join(" · ")}</Text>
            </HStack>
            {shown.map((comment) => (
              <SaidBlock
                key={comment.id}
                reply
                said={{
                  by: comment.by,
                  at: comment.at,
                  now,
                  words: comment.words,
                  open,
                  pending: comment.pending,
                  repository,
                  onOpenLink,
                }}
              />
            ))}
          </VStack>
        </Margin>
      }
      heard={{
        label: where,
        value: [...states, commentsWords(count), first === undefined ? undefined : first.by.name],
      }}
    />
  );
}
