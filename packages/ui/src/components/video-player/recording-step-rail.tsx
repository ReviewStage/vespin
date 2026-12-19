import {
  activeStepIndex,
  groupRecordingMarks,
  type IndexedRecordingStep,
  recordingSteps,
} from "@repo/features/recording-marks";
import { playheadText } from "@repo/features/time-format";
import { useMemo } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import {
  GROUP_CHEVRON,
  GROUP_HEADING,
  GROUP_LOOK,
  GroupHeader,
} from "../group-header/group-header.js";
import { GAP, INSET, Stack } from "../layout/layout.js";
import {
  LIST_DENSITY,
  LIST_ROW_CURRENT,
  LIST_ROW_CURRENT_LOOK,
  LIST_ROW_INK,
  LIST_ROW_META,
  List,
  ListRow,
} from "../list-row/list-row.js";
import { MARK_STRIP_LOOK, MarkStrip } from "../mark-strip/mark-strip.js";
import { SCROLL_SIZE, ScrollArea } from "../scroll-area/scroll-area.js";
import {
  chapterCommentCounts,
  RECORDING_COMMENT_NOUN,
  type RecordingChapterMark,
  type RecordingMark,
  type RecordingStepMark,
  recordingChapters,
} from "./recording-marks.js";

const NO_COMMENTS: readonly number[] = [];

const RAIL_LABEL = "Recording steps";

function chapterTitle(chapter: RecordingChapterMark): string {
  return chapter.title;
}

export const RECORDING_STEP_RAIL_VIEW = {
  EXPANDED: "expanded",
  COLLAPSED: "collapsed",
} as const;

export type RecordingStepRailView =
  (typeof RECORDING_STEP_RAIL_VIEW)[keyof typeof RECORDING_STEP_RAIL_VIEW];

function StepRows({
  label,
  steps,
  active,
  onSeek,
}: {
  label: string;
  steps: readonly IndexedRecordingStep<RecordingStepMark>[];
  active: number;
  onSeek: (timeMs: number) => void;
}): React.JSX.Element {
  return (
    <List label={label} density={LIST_DENSITY.COMPACT}>
      {steps.map(({ index, step }) => {
        const hasNote = step.note !== undefined && step.note !== "";

        return (
          <ListRow
            key={`${String(index)}-${String(step.timeMs)}-${step.text}`}
            ink={LIST_ROW_INK.SIDEBAR}
            currentLook={LIST_ROW_CURRENT_LOOK.TINT}
            current={index === active ? LIST_ROW_CURRENT.ITEM : undefined}
            title={step.text}
            description={hasNote ? step.note : undefined}
            meta={<span className="tabular-nums">{playheadText(step.timeMs)}</span>}
            metaAt={hasNote ? LIST_ROW_META.LAST : LIST_ROW_META.MIDDLE}
            onPress={() => onSeek(step.timeMs)}
          />
        );
      })}
    </List>
  );
}

export function RecordingStepRail({
  marks,
  currentTimeMs,
  onSeek,
  view = RECORDING_STEP_RAIL_VIEW.EXPANDED,
  onExpand,
  label = RAIL_LABEL,
  commentTimesMs = NO_COMMENTS,
}: {
  marks: readonly RecordingMark[];
  currentTimeMs: number;
  onSeek: (timeMs: number) => void;
  view?: RecordingStepRailView | undefined;
  onExpand?: (() => void) | undefined;
  label?: string | undefined;
  commentTimesMs?: readonly number[] | undefined;
}): React.JSX.Element {
  const steps = useMemo(() => recordingSteps(marks), [marks]);
  const groups = useMemo(() => groupRecordingMarks(marks, chapterTitle), [marks]);

  const comments = useMemo(
    () => chapterCommentCounts(recordingChapters(marks), commentTimesMs),
    [marks, commentTimesMs],
  );

  const active = activeStepIndex(steps, currentTimeMs);

  if (view === RECORDING_STEP_RAIL_VIEW.COLLAPSED) {
    return (
      <div className="ui-recording-step-rail-collapsed flex flex-none flex-col items-center">
        <MarkStrip
          look={MARK_STRIP_LOOK.DOTS}
          marks={steps.map((_, index) => ({
            current: index === active,
            viewed: active >= 0 && index < active,
          }))}
          onPress={onExpand}
        />
      </div>
    );
  }

  return (
    <nav className="ui-recording-step-rail flex min-h-0 min-w-0 flex-col" aria-label={label}>
      <ScrollArea size={SCROLL_SIZE.CONTENT}>
        <Stack gap={GAP.TIGHT} inset={INSET.COLUMN}>
          {groups.map((group) => {
            if (group.chapter === undefined) {
              return (
                <StepRows
                  key={group.key}
                  label={label}
                  steps={group.steps}
                  active={active}
                  onSeek={onSeek}
                />
              );
            }

            const commented = comments.get(group.chapter) ?? 0;

            return (
              <GroupHeader
                key={group.key}
                label={group.chapter.title}
                mark={commented > 0 ? <GLYPH.COMMENT /> : undefined}
                count={
                  commented > 0
                    ? {
                        value: commented,
                        noun:
                          commented === 1
                            ? RECORDING_COMMENT_NOUN.one
                            : RECORDING_COMMENT_NOUN.many,
                      }
                    : undefined
                }
                look={GROUP_LOOK.HEADING}
                heading={GROUP_HEADING.H3}
                chevron={GROUP_CHEVRON.END}
                fold={{ defaultOpen: true }}
              >
                {group.steps.length === 0 ? null : (
                  <StepRows
                    label={group.chapter.title}
                    steps={group.steps}
                    active={active}
                    onSeek={onSeek}
                  />
                )}
              </GroupHeader>
            );
          })}
        </Stack>
      </ScrollArea>
    </nav>
  );
}
