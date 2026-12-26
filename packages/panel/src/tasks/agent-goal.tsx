import {
  AGENT_GOAL_STATE,
  type AgentGoal,
  GOAL_ASK_WAIT_MS,
  GOAL_NOTICE_LOOK,
  type GoalRead,
  goalAsShown,
  goalNoticeShown,
  goalSettled,
} from "@repo/features/agent-goal-model";
import { GOAL_REACH, type GoalReach } from "@repo/features/harness-spec";
import { TIME_LOOK } from "@repo/features/time-look";
import { countWords, TERM } from "@repo/features/words";
import {
  BUTTON_SIZE,
  DISCLOSURE_FILL,
  HoverCard,
  HoverCardFigures,
  HoverCardHead,
  HoverCardNote,
  HoverCardRule,
  IconButton,
  LIST_ROW_ACTIONS,
  LIST_VARIANT,
  List,
  ListRow,
  NOTE_LINE_LOOK,
  NoteLine,
  OneLine,
  PauseIcon,
  PlayIcon,
  RowHint,
  RowHintOptions,
  STATUS_TONE,
  type StatusTone,
  VisuallyHidden,
} from "@repo/ui";
import { CircleCheckIcon, CircleSlashIcon, GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { GOAL_EVENT, type GoalNotice } from "@repo/wire/ui-messages";
import { createContext, memo, type ReactNode, useContext, useEffect, useState } from "react";
import { PLAN_BODY_LAYOUT, Plan, PlanContent, PlanHeader, PlanIcon } from "../ai-elements/plan.js";
import { Time } from "../time.js";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { TranscriptWords } from "./transcript-blocks.js";

const GOAL_THING = "Goal";

const TOKENS = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export const GoalConditions = createContext<ReadonlySet<string>>(new Set());

function tokenWords(tokens: number, budget: number | null): string {
  return budget === null
    ? `${TOKENS.format(tokens)} tokens`
    : `${TOKENS.format(tokens)} of ${TOKENS.format(budget)} tokens`;
}

function countsTurns(goal: AgentGoal): boolean {
  return goal.tokens === null;
}

function stoppedGoal(goal: AgentGoal, working: boolean): boolean {
  return goal.state === AGENT_GOAL_STATE.ACTIVE && (!working || goal.ended === true);
}

function goalTone(goal: AgentGoal): StatusTone | undefined {
  switch (goal.state) {
    case AGENT_GOAL_STATE.PAUSED:
    case AGENT_GOAL_STATE.BUDGET_LIMITED:
      return STATUS_TONE.ATTENTION;
    case AGENT_GOAL_STATE.IMPOSSIBLE:
      return STATUS_TONE.DANGER;
    default:
      return undefined;
  }
}

const STANDING_CLASS =
  "inline-flex items-center gap-icon-gap whitespace-nowrap align-top tabular-nums";

function turnWords(turns: number): string {
  return countWords(turns, TERM.TURN);
}

function GoalStanding({
  goal,
  working,
  reach,
}: {
  goal: AgentGoal;
  working: boolean;
  reach: GoalReach;
}): ReactNode {
  switch (goal.state) {
    case AGENT_GOAL_STATE.PAUSED:
      return <span className={`${STANDING_CLASS} font-label text-attention`}>Paused</span>;
    case AGENT_GOAL_STATE.MET:
      return (
        <span className={`${STANDING_CLASS} text-muted-foreground`}>
          <CircleCheckIcon
            className="size-attention-mark flex-none text-complete"
            aria-hidden="true"
          />
          <VisuallyHidden>Met in</VisuallyHidden>
          {countsTurns(goal) ? turnWords(goal.turns) : `${TOKENS.format(goal.tokens ?? 0)} tokens`}
        </span>
      );
    case AGENT_GOAL_STATE.IMPOSSIBLE:
      return <span className={`${STANDING_CLASS} font-label text-danger`}>Blocked</span>;
    case AGENT_GOAL_STATE.BUDGET_LIMITED:
      return <span className={`${STANDING_CLASS} font-label text-attention`}>Budget reached</span>;
    default:
      return stoppedGoal(goal, working) ? (
        <span className={`${STANDING_CLASS} text-muted-foreground`}>
          {reach === GOAL_REACH.SETS ? "Ended" : "Stopped"}
        </span>
      ) : (
        <span className={`${STANDING_CLASS} text-muted-foreground`}>
          {goal.setAt === undefined ? null : <Time at={goal.setAt} look={TIME_LOOK.DURATION} />}
        </span>
      );
  }
}

function stoppedWords(reach: GoalReach): string {
  return reach === GOAL_REACH.SETS
    ? "Claude Code doesn't say whether this goal was met. If it's still set, the agent works toward it again after your next message. Send /goal to ask, or clear it."
    : "The agent stopped before the goal was met. Your next message picks it up again.";
}

const UNBOUNDED_WORDS =
  "Claude Code goals have no token budget. To bound one, end its condition with a turn or time limit, such as “or stop after 20 turns”.";

function GoalCard({
  goal,
  working,
  reach,
}: {
  goal: AgentGoal;
  working: boolean;
  reach: GoalReach;
}): ReactNode {
  const stopped = stoppedGoal(goal, working);
  const unbounded = reach === GOAL_REACH.SETS && goal.state === AGENT_GOAL_STATE.ACTIVE;

  const figures = !goalSettled(goal)
    ? []
    : countsTurns(goal)
      ? [{ label: "Turns", figure: String(goal.turns) }]
      : [{ label: "Tokens", figure: tokenWords(goal.tokens ?? 0, goal.tokenBudget) }];

  return (
    <HoverCard>
      <HoverCardHead glyph={<GLYPH.GOAL />} name={goal.condition} sub={GOAL_THING} />
      {goal.reason === null ? null : <HoverCardNote>{goal.reason}</HoverCardNote>}
      {stopped ? <HoverCardNote>{stoppedWords(reach)}</HoverCardNote> : null}
      {unbounded && !stopped ? <HoverCardNote>{UNBOUNDED_WORDS}</HoverCardNote> : null}
      {figures.length === 0 ? null : (
        <>
          <HoverCardRule />
          <HoverCardFigures label="How far it has run" figures={figures} />
        </>
      )}
    </HoverCard>
  );
}

export const GoalDock = memo(function GoalDock({
  read,
  going,
  working,
  reach,
  onPause,
  onResume,
  onClear,
}: {
  read: GoalRead;
  going: readonly string[];
  working: boolean;
  reach: GoalReach;
  onPause: (() => void) | undefined;
  onResume: (() => void) | undefined;
  onClear: (() => void) | undefined;
}): ReactNode {
  const [now, setNow] = useState(() => Date.now());
  const sentAt = read.asked?.sentAt;

  useEffect(() => {
    if (sentAt === undefined) return undefined;
    const left = sentAt + GOAL_ASK_WAIT_MS - Date.now();

    if (left <= 0) {
      setNow(Date.now());

      return undefined;
    }

    const timer = setTimeout(() => setNow(Date.now()), left);

    return () => clearTimeout(timer);
  }, [sentAt]);

  const goal = goalAsShown(read, going, working, now, reach);

  if (goal === undefined) return null;
  const paused = goal.state === AGENT_GOAL_STATE.PAUSED;
  const resume = paused ? onResume : undefined;
  const clear = goalSettled(goal) ? undefined : onClear;

  const pause =
    goal.state === AGENT_GOAL_STATE.ACTIVE && !stoppedGoal(goal, working) ? onPause : undefined;

  const acts =
    resume === undefined && pause === undefined && clear === undefined ? undefined : (
      <>
        {resume === undefined ? null : (
          <IconButton
            size={BUTTON_SIZE.COMPACT}
            label="Resume goal"
            icon={<PlayIcon />}
            onClick={resume}
          />
        )}
        {pause === undefined ? null : (
          <IconButton
            size={BUTTON_SIZE.COMPACT}
            label="Pause goal"
            icon={<PauseIcon />}
            onClick={pause}
          />
        )}
        {clear === undefined ? null : (
          <IconButton
            size={BUTTON_SIZE.COMPACT}
            label="Clear goal"
            icon={<GLYPH.CLOSE />}
            onClick={clear}
          />
        )}
      </>
    );

  return (
    <div className={`agent-goal-dock ${COMPOSER_DOCK_CLASS}`}>
      <List label={GOAL_THING} variant={LIST_VARIANT.CARD} fingerTall>
        <RowHintOptions card={<GoalCard goal={goal} working={working} reach={reach} />}>
          <ListRow
            leading={<GLYPH.GOAL />}
            title={goal.condition}
            titleReplayMasked
            meta={<GoalStanding goal={goal} working={working} reach={reach} />}
            hint={{ Hint: RowHint, label: goal.condition }}
            tone={goalTone(goal)}
            actions={acts}
            actionsAt={resume === undefined ? LIST_ROW_ACTIONS.HOVER : LIST_ROW_ACTIONS.ALWAYS}
          />
        </RowHintOptions>
      </List>
    </div>
  );
});

function trailGlyph(event: GoalNotice["event"]): ReactNode {
  switch (event) {
    case GOAL_EVENT.PAUSED:
      return <PauseIcon />;
    case GOAL_EVENT.RESUMED:
      return <PlayIcon />;
    case GOAL_EVENT.MET:
      return <CircleCheckIcon className="text-complete" />;
    default:
      return <GLYPH.GOAL />;
  }
}

export function GoalNoticeView({ notice: stored }: { notice: GoalNotice }): ReactNode {
  const conditions = useContext(GoalConditions);
  const notice = goalNoticeShown(stored, conditions);

  if (notice === undefined) return null;

  if (notice.look === GOAL_NOTICE_LOOK.TRAIL) {
    return (
      <NoteLine look={NOTE_LINE_LOOK.TRAIL} glyph={trailGlyph(notice.event)} data-goal-trail="">
        <ReplayPrivate>{notice.words}</ReplayPrivate>
      </NoteLine>
    );
  }

  const body = notice.reason;
  const folds = body !== null && body !== "";
  const said = notice.words;
  const turn = notice.turn;

  return (
    <div className="max-w-bubble" data-goal-card="">
      <Plan
        open={folds ? undefined : false}
        fill={DISCLOSURE_FILL.ACTIONS}
        actions={
          <span className="flex min-w-0 flex-1 items-baseline gap-tight-gap py-row-inset">
            <OneLine className="flex-none text-muted-foreground">{said}</OneLine>
            {body === null ? null : (
              <OneLine className="agent-goal-preview min-w-0 flex-1">
                <ReplayPrivate>{body}</ReplayPrivate>
              </OneLine>
            )}
            {turn === undefined ? null : (
              <OneLine className="ms-auto flex-none ps-tight-gap text-muted-foreground">
                {turn}
              </OneLine>
            )}
          </span>
        }
      >
        <PlanHeader folds={folds} aria-label={said}>
          <PlanIcon>
            {notice.event === GOAL_EVENT.IMPOSSIBLE ? <CircleSlashIcon /> : <GLYPH.GOAL />}
          </PlanIcon>
        </PlanHeader>
        {folds ? (
          <PlanContent layout={PLAN_BODY_LAYOUT.STACK}>
            <TranscriptWords text={body} />
          </PlanContent>
        ) : null}
      </Plan>
    </div>
  );
}
