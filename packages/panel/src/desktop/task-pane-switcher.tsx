import { ENTITY_KIND } from "@repo/features/entity-kind";
import { TASK_BOUNDS } from "@repo/features/task-wire";
import { backToWords } from "@repo/features/words";
import {
  BackButton,
  IconButton,
  InlineEdit,
  type InlineEditEnd,
  OneLine,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TOOLBAR_CORNERS,
  type ToolbarPickUp,
  Tooltip,
} from "@repo/ui";
import { ReplayPrivate, ReplayWords } from "@repo/ui/session-replay-marks";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { HOME_WORDS } from "../history-titles.js";
import type { AwayStep } from "../places/window-steps.js";
import { isOverviewTab } from "../tasks/task-tab-model.js";
import type { MainTab } from "../tasks/use-main-tabs.js";
import type { MenuAction } from "./action-menu.js";
import { PhoneHead, type TaskHeadBack } from "./phone-head.js";

export const TASK_PANE = {
  OVERVIEW: "overview",
  AGENT: "agent",
  PANEL: "panel",
} as const;

export type TaskPane = (typeof TASK_PANE)[keyof typeof TASK_PANE];

export const HOME_BACK = HOME_WORDS;

const BACK = "Back";

export function taskPaneOf(input: {
  readonly open: boolean;
  readonly column: MainTab | undefined;
}): TaskPane {
  if (input.open) return TASK_PANE.PANEL;

  return isOverviewTab(input.column) ? TASK_PANE.OVERVIEW : TASK_PANE.AGENT;
}

export function screenBack(label: string, onPress: () => void): TaskHeadBack {
  return { label, name: backToWords(label), onPress };
}

export function awayBack(behind: AwayStep | undefined): Pick<TaskHeadBack, "label"> {
  return { label: behind === undefined ? HOME_BACK : (behind.title?.label ?? BACK) };
}

interface TaskHeadRename {
  readonly editing: boolean;
  readonly onEnd: (end: InlineEditEnd) => void;
}

export function TaskHead({
  back,
  title,
  titleReplayMasked,
  path,
  pickUp,
  rename,
  newAgent,
  actions,
}: {
  back: TaskHeadBack;
  title: string | undefined;
  titleReplayMasked?: boolean | undefined;
  path?: string | undefined;
  pickUp?: ToolbarPickUp | undefined;
  rename?: TaskHeadRename | undefined;
  newAgent?: MenuAction | undefined;
  actions: React.ReactNode;
}): React.JSX.Element {
  const named = title ?? (pickUp?.shown === true ? pickUp.name : undefined);

  return (
    <PhoneHead
      place="task"
      start={
        <BackButton
          label={back.label}
          place={back.label}
          name={back.name}
          keys={undefined}
          onBack={back.onPress}
        />
      }
      title={
        named === undefined ? (
          path === undefined ? undefined : (
            <TaskHeadPath path={path} />
          )
        ) : (
          <Text
            as={TEXT_ELEMENT.H1}
            variant={TEXT_VARIANT.TOOLBAR_TITLE}
            className="ui-toolbar-title"
          >
            {rename?.editing === true ? (
              <InlineEdit
                value={named}
                label="Task name"
                maxLength={TASK_BOUNDS.MAX_NAME_CHARS}
                editing
                onEnd={(end) => rename.onEnd(end)}
              />
            ) : (
              <OneLine>
                <ReplayWords masked={titleReplayMasked}>{named}</ReplayWords>
              </OneLine>
            )}
          </Text>
        )
      }
      corners={newAgent === undefined ? undefined : TOOLBAR_CORNERS.FIT}
      end={
        newAgent === undefined ? (
          actions
        ) : (
          <>
            <TaskHeadNewAgent start={newAgent} />
            {actions}
          </>
        )
      }
    />
  );
}

export function TaskHeadPath({ path }: { path: string }): React.JSX.Element {
  return (
    <Text
      as={TEXT_ELEMENT.H1}
      variant={TEXT_VARIANT.TOOLBAR_TITLE}
      tone={TEXT_TONE.MUTED}
      className="ui-toolbar-title"
    >
      <OneLine>
        <ReplayPrivate>{path}</ReplayPrivate>
      </OneLine>
    </Text>
  );
}

function TaskHeadNewAgent({ start }: { start: MenuAction }): React.JSX.Element {
  return (
    <Tooltip label={start.detail ?? start.label} fixedCopy>
      <IconButton
        icon={<EntityGlyph kind={ENTITY_KIND.AGENT} />}
        label={start.label}
        disabled={start.disabled}
        focusableWhenDisabled
        onClick={start.onSelect}
      />
    </Tooltip>
  );
}
