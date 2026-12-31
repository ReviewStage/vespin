import { BOT_TAG_WORDS } from "@repo/features/github-login";
import { markdownPlainText } from "@repo/features/markdown-plain-text";
import { PENDING_WORD } from "@repo/features/pending-review";
import { agoText } from "@repo/features/time-format";
import { countWords, TERM } from "@repo/features/words";
import { type ReactNode, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import type { ReactionPill } from "./button.js";
import { GLYPH, type MarkLook } from "./glyph.js";
import { useRowInset } from "./layout-margin.js";
import { Markdown } from "./markdown.js";
import type { Face } from "./marks.js";
import { NativeAvatar } from "./message-row.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeToneGlyph, RowWords } from "./native-row-parts.js";
import { ReactionPillChips } from "./reaction-chips.js";
import type { RowAction, RowSubmenu } from "./row-menu-model.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, RADIUS, SPACE } from "./tokens/space.js";
import { STATUS_TONE } from "./tokens/status-tone.js";
import { ROLE_SIZE } from "./tokens/type.js";

const PREVIEW_SOURCE_CHARS = 600;

const PREVIEW_LINES = 3;

function commentsWords(count: number): string {
  return countWords(count, TERM.COMMENT);
}

function previewOf(markdown: string): string {
  return markdownPlainText(markdown.slice(0, PREVIEW_SOURCE_CHARS)).replaceAll("\n", " ").trim();
}

export type EntryStanding = { readonly mark: MarkLook; readonly words: string };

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

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.REGULAR },
  block: { flexDirection: "row", alignItems: "flex-start" },
  body: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: SPACE.S1 },
  over: { height: 0 },
  foot: { gap: SPACE.S1, paddingTop: SPACE.S1 },
  thread: { paddingTop: SPACE.S2 },
  states: { marginLeft: "auto", flexShrink: 0 },
  preview: { alignSelf: "flex-start", borderRadius: RADIUS.S, overflow: "hidden" },
});

function Margin({ children }: { readonly children: ReactNode }) {
  const inset = useRowInset();

  return <View style={{ paddingLeft: inset.lead - inset.dotted }}>{children}</View>;
}

function Placeheld({ held, children }: { readonly held: boolean; readonly children: ReactNode }) {
  const colors = useColors();

  return held ? (
    <View style={[styles.preview, { backgroundColor: colors.CHIP_EDGE }]}>{children}</View>
  ) : (
    children
  );
}

function SaidPreview({ said, size }: { readonly said: Said; readonly size: number }) {
  const colors = useColors();
  const held = said.quiet === true;
  const muted = said.pending === true;
  const preview = useMemo(() => previewOf(said.words), [said.words]);

  if (preview === "") return null;

  return (
    <Placeheld held={held}>
      <RowWords
        size={size}
        ink={held ? "transparent" : muted ? colors.TEXT_MUTED : colors.TEXT_BODY}
        lines={PREVIEW_LINES}
      >
        {preview}
      </RowWords>
    </Placeheld>
  );
}

function HeadWords({ said, size }: { readonly said: Said; readonly size: number }) {
  const colors = useColors();
  const held = said.quiet === true;

  const muted = (words: string) => (
    <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED} lines={1} figures>
      {words}
    </RowWords>
  );

  const name = (
    <RowWords size={size} weight="600" ink={held ? "transparent" : colors.TEXT} lines={1}>
      {said.by.name}
    </RowWords>
  );

  if (held) return <Placeheld held>{name}</Placeheld>;

  return (
    <View style={styles.line}>
      {name}
      {said.by.bot === true ? muted(BOT_TAG_WORDS) : null}
      {said.pending === true ? muted(PENDING_WORD) : null}
      {said.standing === undefined ? null : (
        <NativeToneGlyph glyph={said.standing.mark.symbol} tone={said.standing.mark.tone} />
      )}
      {said.standing === undefined ? null : muted(said.standing.words)}
      {muted(agoText(said.at, said.now))}
    </View>
  );
}

function SaidFace({ said, size }: { readonly said: Said; readonly size: number }) {
  const colors = useColors();

  return said.quiet === true ? (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.CHIP_EDGE,
      }}
    />
  ) : (
    <NativeAvatar name={said.by.name} picture={said.by.picture} kind={said.by.kind} size={size} />
  );
}

function SaidHead({
  said,
  reply = false,
  under = false,
}: {
  readonly said: Said;
  readonly reply?: boolean | undefined;
  readonly under?: boolean | undefined;
}) {
  const face = useScaledSize(reply ? MARK_SIZE.WRITER : MARK_SIZE.MESSAGE_FACE);
  const size = reply ? ROLE_SIZE.ROW_LINE : ROLE_SIZE.ROW_TITLE;

  return (
    <View style={[styles.block, { gap: reply ? GLYPH_GAP.ROW : GLYPH_GAP.MESSAGE }]}>
      <View style={under ? styles.over : undefined}>
        <SaidFace said={said} size={face} />
      </View>
      <View style={styles.body}>
        <HeadWords said={said} size={size} />
        {said.open ? null : <SaidPreview said={said} size={size} />}
      </View>
    </View>
  );
}

function hasFoot(said: Said): boolean {
  return (said.open && said.words.trim() !== "") || (said.reactions ?? []).length > 0;
}

function SaidFoot({
  said,
  reply = false,
}: {
  readonly said: Said;
  readonly reply?: boolean | undefined;
}) {
  const face = useScaledSize(reply ? MARK_SIZE.WRITER : MARK_SIZE.MESSAGE_FACE);

  return (
    <View
      style={[styles.foot, { paddingLeft: face + (reply ? GLYPH_GAP.ROW : GLYPH_GAP.MESSAGE) }]}
    >
      {said.open && said.words.trim() !== "" ? (
        <Markdown
          words={said.words}
          repository={said.repository}
          onOpenLink={said.onOpenLink}
          githubWords
        />
      ) : null}
      <ReactionPillChips pills={said.reactions ?? []} />
    </View>
  );
}

function SaidReply({ said }: { readonly said: Said }) {
  const foot = hasFoot(said);

  return (
    <View>
      <SaidHead said={said} reply under={foot} />
      {foot ? <SaidFoot said={said} reply /> : null}
    </View>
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
  const said: Said = {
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
  };

  const opened = open && words.trim() !== "";
  const foot = hasFoot(said);

  return (
    <NativeRowFrame
      id={id}
      rule={false}
      vertical={SPACE.S2}
      menu={[submenus]}
      row={
        <Margin>
          <SaidHead said={said} under={opened} />
        </Margin>
      }
      opened={
        foot ? (
          <Margin>
            <SaidFoot said={said} />
          </Margin>
        ) : undefined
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

  const saidOf = (comment: ThreadComment): Said => ({
    by: comment.by,
    at: comment.at,
    now,
    words: comment.words,
    open,
    pending: comment.pending,
    repository,
    onOpenLink,
  });

  const thread = { gap: SPACE.S2, paddingLeft: faceColumn + GLYPH_GAP.MESSAGE };

  return (
    <NativeRowFrame
      id={id}
      rule={false}
      vertical={SPACE.S1}
      trailingActions={acts}
      row={
        <Margin>
          <View style={thread}>
            <View style={styles.line}>
              <NativeToneGlyph glyph={GLYPH.THREAD} tone={STATUS_TONE.NEUTRAL} />
              <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED} lines={1}>
                {where}
              </RowWords>
              <View style={styles.states}>
                <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED} lines={1}>
                  {[...states, commentsWords(count)].join(" · ")}
                </RowWords>
              </View>
            </View>
            {open || first === undefined ? null : <SaidReply said={saidOf(first)} />}
          </View>
        </Margin>
      }
      opened={
        open && comments.length > 0 ? (
          <Margin>
            <View style={[thread, styles.thread]}>
              {comments.map((comment) => (
                <SaidReply key={comment.id} said={saidOf(comment)} />
              ))}
            </View>
          </Margin>
        ) : undefined
      }
      heard={{
        label: where,
        value: [...states, commentsWords(count), first === undefined ? undefined : first.by.name],
      }}
    />
  );
}
