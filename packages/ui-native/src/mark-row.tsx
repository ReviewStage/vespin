import { STATUS_TONE, type StatusTone } from "@repo/brand/status-tone";
import { BOT_TAG_WORDS } from "@repo/features/github-login";
import { isGithubHost } from "@repo/wire";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { GLYPH, type Glyph, type MarkLook } from "./glyph.js";
import { useRowInset } from "./layout-margin.js";
import type { Face } from "./marks.js";
import { NativeAvatar } from "./message-row.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeRowHead } from "./native-row-head.js";
import { NativeGoesMark, NativeToneGlyph, RowWords } from "./native-row-parts.js";
import { PUSH_ROW_GOES } from "./push-row-goes.js";
import { ReplayPrivate } from "./replay-private.js";
import type { RowHeard } from "./row-look.js";
import { useRowShown } from "./row-shown.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

export type MarkRowProps = {
  readonly id: string;
  readonly mark: MarkLook;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly standing?: string | undefined;
  readonly face?: Face | undefined;
  readonly opens?: string | undefined;
  readonly pushes?: boolean | undefined;
  readonly count?: RowCount | undefined;
  readonly onShown?: (() => void) | undefined;
  readonly rule?: boolean | undefined;
};

export type WriteNoteRowProps = {
  readonly words: string;
  readonly said?: string | undefined;
};

export type RowCount = {
  readonly words: string;
  readonly tone: StatusTone;
  readonly glyph?: Glyph | undefined;
  readonly heard: string;
};

const styles = StyleSheet.create({
  count: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  tag: { paddingHorizontal: SPACE.S1, borderRadius: RADIUS.S },
  note: { flexDirection: "row", alignItems: "flex-start", gap: SPACE_OFF_GRID.S2_5 },
  noteWords: { flexShrink: 1, gap: SPACE_OFF_GRID.S0_5 },
});

function BotTag() {
  const colors = useColors();

  return (
    <View style={[styles.tag, { backgroundColor: colors.FILL_STRONG }]}>
      <RowWords size={ROLE_SIZE.TIME} weight="500" ink={colors.TEXT_MUTED} lines={1}>
        {BOT_TAG_WORDS}
      </RowWords>
    </View>
  );
}

function CountWords({ count }: { readonly count: RowCount }) {
  const colors = useColors();

  return (
    <View style={styles.count}>
      {count.glyph === undefined ? null : <NativeToneGlyph glyph={count.glyph} tone={count.tone} />}
      {count.words === "" ? null : (
        <RowWords size={ROLE_SIZE.TIME} ink={toneColor(colors, count.tone)} lines={1} figures>
          {count.words}
        </RowWords>
      )}
    </View>
  );
}

const OPENS_HEARD = {
  GITHUB: "Opens on GitHub",
  WEB: "Opens on the web",
} as const;

function opensHeard(address: string): string {
  const host = URL.canParse(address) ? new URL(address).hostname : "";

  return isGithubHost(host) ? OPENS_HEARD.GITHUB : OPENS_HEARD.WEB;
}

export function markRowHeard({
  title,
  detail,
  standing,
  face,
  opens,
  count,
}: MarkRowProps): RowHeard {
  return {
    label: title,
    value: [
      face?.bot === true && BOT_TAG_WORDS,
      standing !== detail && standing,
      detail,
      count?.heard,
      opens !== undefined && opensHeard(opens),
    ],
  };
}

export function FabricMarkRow(props: MarkRowProps) {
  const { id, mark, title, detail, face, opens, pushes, count, onShown, rule } = props;
  const colors = useColors();
  const faceSize = useScaledSize(MARK_SIZE.FACE);
  useRowShown(onShown);

  return (
    <NativeRowFrame
      id={id}
      rule={rule}
      row={
        <NativeRowHead
          unread={false}
          faded={false}
          lead={<NativeToneGlyph glyph={mark.symbol} tone={mark.tone} size={ROLE_SIZE.ROW_TITLE} />}
          beside={
            face === undefined ? undefined : (
              <NativeAvatar
                name={face.name}
                picture={face.picture}
                kind={face.kind}
                size={faceSize}
              />
            )
          }
          title={title}
          after={face?.bot === true ? <BotTag /> : undefined}
          ink={colors.TEXT_BODY}
          end={
            count !== undefined ? (
              <CountWords count={count} />
            ) : detail === undefined ? null : (
              <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED} lines={1} figures>
                {detail}
              </RowWords>
            )
          }
          trail={
            opens !== undefined ? (
              <NativeGoesMark goes={PUSH_ROW_GOES.OUT} />
            ) : pushes === true ? (
              <NativeGoesMark goes={PUSH_ROW_GOES.PAGE} />
            ) : null
          }
        />
      }
      heard={markRowHeard(props)}
    />
  );
}

export function FabricWriteNoteRow({ words, said }: WriteNoteRowProps) {
  const colors = useColors();
  const inset = useRowInset();

  return (
    <ReplayPrivate
      style={[
        styles.note,
        { paddingLeft: inset.lead, paddingRight: inset.margin, paddingVertical: SPACE.S1 },
      ]}
    >
      <NativeToneGlyph
        glyph={GLYPH.FAILED}
        tone={STATUS_TONE.ATTENTION}
        size={ROLE_SIZE.ROW_LINE}
      />
      <View style={styles.noteWords}>
        <RowWords ink={colors.TEXT_BODY}>{words}</RowWords>
        {said === undefined ? null : <RowWords ink={colors.TEXT_MUTED}>{said}</RowWords>}
      </View>
    </ReplayPrivate>
  );
}
