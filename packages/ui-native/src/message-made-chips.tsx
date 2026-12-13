import { ENTITY_KIND, type EntityKind } from "@repo/features/entity-kind";
import { LINK_DESTINATION, pullRequestAddressOf } from "@repo/features/link-grammar";
import {
  MADE_KIND,
  MADE_LEAD_WORDS,
  MADE_LINES_BEFORE_MORE,
  MADE_SHOWN_INLINE,
  type MadeLine,
  type MadeThing,
  madeCountsWords,
  madeLines,
  madeThingKey,
} from "@repo/features/message-made-model";
import { SHOW_LESS_WORDS, showMoreWords } from "@repo/features/words";
import { StyleSheet, View } from "react-native";
import { ChipSymbol } from "./chip-mark.js";
import { ENTITY_GLYPH } from "./entity-glyph.js";
import { PlaceLinkChip, PullRequestLinkChip } from "./entity-link-chip.js";
import { GLYPH } from "./glyph.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { useRecycledRowState } from "./recycled-row.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TEXT_SIZE } from "./tokens/type.js";

const NOTHING_MADE: readonly MadeThing[] = [];

const KIND_ENTITY = {
  [MADE_KIND.TASK]: ENTITY_KIND.PLAN,
  [MADE_KIND.AGENT]: ENTITY_KIND.AGENT,
  [MADE_KIND.PULL_REQUEST]: ENTITY_KIND.PULL_REQUEST,
  [MADE_KIND.THREAD]: ENTITY_KIND.INBOX_ITEM,
} as const satisfies Record<MadeThing["kind"], EntityKind>;

const styles = StyleSheet.create({
  strip: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: SPACE_OFF_GRID.S1_5,
    rowGap: SPACE.S1,
    paddingTop: SPACE.S1,
  },
  fold: {
    gap: SPACE.S1,
    paddingTop: SPACE.S1,
  },
  foldRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: GLYPH_GAP.COMPACT,
  },
  lead: {
    flexDirection: "row",
    alignItems: "center",
    gap: GLYPH_GAP.COMPACT,
  },
  leadWords: {
    fontSize: TEXT_SIZE.FOOTNOTE,
    fontWeight: "500",
  },
  lines: {
    gap: SPACE.S1,
    paddingStart: SPACE.S4,
  },
  line: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: SPACE_OFF_GRID.S1_5,
    rowGap: SPACE.S1,
  },
  lineHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE_OFF_GRID.S1_5,
    flexShrink: 1,
    maxWidth: "100%",
  },
  morePress: {
    alignSelf: "flex-start",
    paddingVertical: SPACE_OFF_GRID.S0_5,
  },
});

export type WorkspaceStepOf = (workspaceId: string) => string | undefined;

function canDrawThing(thing: MadeThing, stepOf: WorkspaceStepOf): boolean {
  switch (thing.kind) {
    case MADE_KIND.TASK:
    case MADE_KIND.AGENT:
    case MADE_KIND.THREAD:
      return stepOf(thing.workspaceId) !== undefined;
    case MADE_KIND.PULL_REQUEST:
      return pullRequestAddressOf(thing.url) !== undefined;
  }
}

function MadeChip({
  thing,
  stepOf,
  onOpenLink,
}: {
  readonly thing: MadeThing;
  readonly stepOf: WorkspaceStepOf;
  readonly onOpenLink: (href: string) => void;
}) {
  switch (thing.kind) {
    case MADE_KIND.TASK: {
      const workspace = stepOf(thing.workspaceId);

      if (workspace === undefined) return null;

      return (
        <PlaceLinkChip
          place={{ kind: LINK_DESTINATION.TASK, taskId: thing.taskId }}
          workspace={workspace}
          onOpenLink={onOpenLink}
        />
      );
    }

    case MADE_KIND.AGENT: {
      const workspace = stepOf(thing.workspaceId);

      if (workspace === undefined) return null;

      return (
        <PlaceLinkChip
          place={{ kind: LINK_DESTINATION.AGENT, agentId: thing.agentId }}
          workspace={workspace}
          onOpenLink={onOpenLink}
        />
      );
    }

    case MADE_KIND.PULL_REQUEST:
      return <PullRequestLinkChip url={thing.url} onOpenLink={onOpenLink} />;

    case MADE_KIND.THREAD: {
      const workspace = stepOf(thing.workspaceId);

      if (workspace === undefined) return null;

      return (
        <PlaceLinkChip
          place={
            thing.taskId === null
              ? { kind: LINK_DESTINATION.INBOX_ITEM, agentId: thing.agentId, itemId: thing.itemId }
              : { kind: LINK_DESTINATION.INBOX_ITEM, taskId: thing.taskId, itemId: thing.itemId }
          }
          workspace={workspace}
          fallback={thing.title}
          onOpenLink={onOpenLink}
        />
      );
    }
  }
}

function MadeLinesView({
  lines,
  stepOf,
  onOpenLink,
}: {
  readonly lines: readonly MadeLine[];
  readonly stepOf: WorkspaceStepOf;
  readonly onOpenLink: (href: string) => void;
}) {
  const colors = useColors();
  const [more, setMore] = useRecycledRowState(false);
  const hidden = lines.length - MADE_LINES_BEFORE_MORE;
  const shown = more || hidden <= 0 ? lines : lines.slice(0, MADE_LINES_BEFORE_MORE);

  return (
    <View style={styles.lines}>
      {shown.map(({ thing, follows }) => (
        <View key={madeThingKey(thing)} style={styles.line}>
          <View style={styles.lineHead}>
            <ChipSymbol
              glyph={ENTITY_GLYPH[KIND_ENTITY[thing.kind]]}
              size={MARK_SIZE.SMALL_GLYPH}
              color={colors.TEXT_MUTED}
            />
            <MadeChip thing={thing} stepOf={stepOf} onOpenLink={onOpenLink} />
          </View>
          {follows.length === 0 ? null : (
            <>
              <ChipSymbol
                glyph={GLYPH.STARTED}
                size={MARK_SIZE.SMALL_GLYPH}
                color={colors.TEXT_MUTED}
              />
              {follows.map((leaf) => (
                <MadeChip
                  key={madeThingKey(leaf)}
                  thing={leaf}
                  stepOf={stepOf}
                  onOpenLink={onOpenLink}
                />
              ))}
            </>
          )}
        </View>
      ))}
      {hidden > 0 ? (
        <Press
          accessibilityRole="button"
          accessibilityState={{ expanded: more }}
          onPress={() => setMore((was) => !was)}
          style={styles.morePress}
        >
          <Text style={[styles.leadWords, { color: colors.TEXT_MUTED }]}>
            {more ? SHOW_LESS_WORDS : showMoreWords(hidden)}
          </Text>
        </Press>
      ) : null}
    </View>
  );
}

export function MessageMadeChips({
  made,
  stepOf,
  onOpenLink,
}: {
  readonly made: readonly MadeThing[] | undefined;
  readonly stepOf: WorkspaceStepOf;
  readonly onOpenLink: (href: string) => void;
}) {
  const colors = useColors();
  const [open, setOpen] = useRecycledRowState(false);
  const lines = madeLines(made ?? NOTHING_MADE, (thing) => canDrawThing(thing, stepOf));
  const every = lines.flatMap(({ thing, follows }) => [thing, ...follows]);

  if (every.length === 0) return null;

  if (every.length > MADE_SHOWN_INLINE) {
    const counts = madeCountsWords(every);

    return (
      <View style={styles.fold}>
        <Press
          accessibilityRole="button"
          accessibilityLabel={`${MADE_LEAD_WORDS} ${counts}`}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((was) => !was)}
          style={styles.foldRow}
        >
          <ChipSymbol
            glyph={GLYPH.STARTED}
            size={MARK_SIZE.SMALL_GLYPH}
            color={colors.TEXT_MUTED}
          />
          <Text style={[styles.leadWords, { color: colors.TEXT_MUTED }]}>{MADE_LEAD_WORDS}</Text>
          <Text style={[styles.leadWords, { color: colors.TEXT_MUTED }]}>{counts}</Text>
          <ChipSymbol
            glyph={open ? GLYPH.UNFOLDED : GLYPH.FOLDED}
            size={MARK_SIZE.SMALL_GLYPH}
            color={colors.TEXT_MUTED}
          />
        </Press>
        {open ? <MadeLinesView lines={lines} stepOf={stepOf} onOpenLink={onOpenLink} /> : null}
      </View>
    );
  }

  return (
    <View style={styles.strip}>
      <View style={styles.lead}>
        <ChipSymbol glyph={GLYPH.STARTED} size={MARK_SIZE.SMALL_GLYPH} color={colors.TEXT_MUTED} />
        <Text style={[styles.leadWords, { color: colors.TEXT_MUTED }]}>{MADE_LEAD_WORDS}</Text>
      </View>
      {every.map((thing) => (
        <MadeChip key={madeThingKey(thing)} thing={thing} stepOf={stepOf} onOpenLink={onOpenLink} />
      ))}
    </View>
  );
}
