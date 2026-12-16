import { HStack, VStack } from "@expo/ui/swift-ui";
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
import { agoText } from "@repo/features/time-format";
import { countWords, TERM } from "@repo/features/words";
import { type ReactElement, useMemo } from "react";
import { useScaledSize } from "./accessibility.js";
import { type ReactionPill, ReactionPills } from "./button.js";
import { font } from "./font.js";
import { GLYPH, type MarkLook } from "./glyph.js";
import { HostedViews } from "./hosted-views.js";
import { useRowInset } from "./layout-margin.js";
import { RowFrame, RowHead } from "./list-row.js";
import { Markdown } from "./markdown.js";
import { Avatar, type Face, ToneGlyph } from "./marks.js";
import { BotTag, PendingTag } from "./pull-request-page.js";
import type { RowAction, RowSubmenu } from "./row-menu-model.js";
import { Text } from "./text.js";
import { STATUS_TONE, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const PREVIEW_SOURCE_CHARS = 600;

const PREVIEW_LINES = 3;

function commentsWords(count: number): string {
  return countWords(count, TERM.COMMENT);
}

function previewOf(markdown: string): string {
  return markdownPlainText(markdown.slice(0, PREVIEW_SOURCE_CHARS)).replaceAll("\n", " ").trim();
}

export type EntryStanding = { readonly mark: MarkLook; readonly words: string };

function UnderHead({ children }: { readonly children: ReactElement }) {
  const inset = useRowInset();

  return (
    <VStack
      alignment="leading"
      modifiers={[padding({ leading: inset.lead - inset.dotted, top: SPACE.S1 })]}
    >
      {children}
    </VStack>
  );
}

function EntryWords({
  words,
  open,
  quiet = false,
  repository,
  onOpenLink,
}: {
  readonly words: string;
  readonly open: boolean;
  readonly quiet?: boolean | undefined;
  readonly repository: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();
  const preview = useMemo(() => (open ? "" : previewOf(words)), [open, words]);

  if (open) {
    return (
      <UnderHead>
        <HostedViews matchContents={{ vertical: true }}>
          <Markdown words={words} repository={repository} onOpenLink={onOpenLink} githubWords />
        </HostedViews>
      </UnderHead>
    );
  }

  if (preview === "") return null;

  return (
    <UnderHead>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE }),
          foregroundStyle(quiet ? colors.TEXT_MUTED : colors.TEXT_BODY),
          lineLimit(PREVIEW_LINES),
        ]}
      >
        {preview}
      </Text>
    </UnderHead>
  );
}

function WhenWords({ at, now }: { readonly at: number; readonly now: number }) {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.TIME }),
        monospacedDigit(),
        foregroundStyle(colors.TEXT_MUTED),
        lineLimit(1),
      ]}
    >
      {agoText(at, now)}
    </Text>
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
  const colors = useColors();
  const faceSize = useScaledSize(MARK_SIZE.WRITER);

  const head = (
    <RowHead
      unread={false}
      faded={false}
      lead={
        <Avatar
          name={by.name}
          picture={by.picture}
          kind={by.kind}
          size={faceSize}
          placeholder={placeholder !== undefined}
        />
      }
      title={by.name}
      after={by.bot === true ? <BotTag /> : undefined}
      ink={placeholder === undefined ? colors.TEXT : colors.TEXT_MUTED}
      end={
        placeholder !== undefined ? null : (
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {standing === undefined ? null : (
              <ToneGlyph
                glyph={standing.mark.symbol}
                tone={standing.mark.tone}
                textStyle={TYPE_ROLE.TIME}
                hidden
              />
            )}
            {standing === undefined ? null : (
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.TIME }),
                  foregroundStyle(colors.TEXT_MUTED),
                  lineLimit(1),
                  accessibilityHidden(),
                ]}
              >
                {standing.words}
              </Text>
            )}
            <WhenWords at={at} now={now} />
          </HStack>
        )
      }
    />
  );

  return (
    <RowFrame
      id={id}
      menuSubmenus={submenus}
      row={
        <VStack
          alignment="leading"
          spacing={0}
          modifiers={placeholder === undefined ? [] : [redacted()]}
        >
          {head}
          <EntryWords
            words={words}
            open={open}
            quiet={placeholder !== undefined}
            repository={repository}
            onOpenLink={onOpenLink}
          />
          {reactions === undefined || reactions.length === 0 ? null : (
            <UnderHead>
              <ReactionPills pills={reactions} />
            </UnderHead>
          )}
        </VStack>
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
  const first = comments[0];
  const where = lines === undefined ? path : `${path} ${lines}`;
  const settled = states.length > 0;

  const head = (
    <RowHead
      unread={false}
      faded={settled}
      lead={
        <ToneGlyph
          glyph={GLYPH.THREAD}
          tone={STATUS_TONE.NEUTRAL}
          textStyle={TYPE_ROLE.ROW_TITLE}
        />
      }
      title={where}
      ink={colors.TEXT_BODY}
      end={
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.TIME }),
            foregroundStyle(colors.TEXT_MUTED),
            lineLimit(1),
          ]}
        >
          {[...states, commentsWords(count)].join(" · ")}
        </Text>
      }
    />
  );

  const shown = open ? comments : first === undefined ? [] : [first];

  return (
    <RowFrame
      id={id}
      trailingActions={acts}
      row={
        <VStack alignment="leading" spacing={SPACE.S1}>
          {head}
          {shown.map((comment) => (
            <VStack key={comment.id} alignment="leading" spacing={0}>
              <UnderHead>
                <HStack spacing={SPACE.S1}>
                  <Text
                    modifiers={[
                      font({ textStyle: TYPE_ROLE.TIME, weight: "medium" }),
                      foregroundStyle(colors.TEXT_MUTED),
                      lineLimit(1),
                    ]}
                  >
                    {comment.by.name}
                  </Text>
                  {comment.by.bot === true ? <BotTag /> : null}
                  {comment.pending === true ? <PendingTag /> : null}
                  <Text
                    modifiers={[
                      font({ textStyle: TYPE_ROLE.TIME }),
                      foregroundStyle(colors.TEXT_MUTED),
                      lineLimit(1),
                    ]}
                  >
                    {agoText(comment.at, now)}
                  </Text>
                </HStack>
              </UnderHead>
              <EntryWords
                words={comment.words}
                open={open}
                repository={repository}
                onOpenLink={onOpenLink}
              />
            </VStack>
          ))}
        </VStack>
      }
      heard={{
        label: where,
        value: [...states, commentsWords(count), first === undefined ? undefined : first.by.name],
      }}
    />
  );
}
