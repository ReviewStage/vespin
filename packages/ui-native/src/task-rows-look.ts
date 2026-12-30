import type { UsageHold } from "@repo/features/agent-status";
import type { PullRequestState } from "@repo/features/agent-wire";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { pullRequestMarkLabel } from "@repo/features/pull-request-model";
import {
  STARTED_STANDING,
  type StartedAgentsStanding,
  startedHeard,
} from "@repo/features/task-agents-model";
import type { TaskStatus } from "@repo/features/task-wire";
import { usageHoldWords } from "@repo/features/usage-limit-words";
import type { RowQuestion } from "./asks.js";
import { GLYPH, type Glyph } from "./glyph.js";
import type { RowDrop } from "./interactions.js";
import { lineCountsHeard } from "./line-counts-model.js";
import { type FoldWords, ROW_HEAD_LOOK, type RowFold, type RowHeadLook } from "./row-look.js";
import {
  type LongPressGroup,
  ROW_ACTION_TONE,
  type RowAction,
  type RowSubmenu,
  type RowSwipe,
} from "./row-menu-model.js";
import type { RowPreview } from "./row-preview-model.js";
import type { BrandColors } from "./tokens/colors.js";

const OPEN_PULL_REQUEST = "Open pull request";

export const LINE_PART = "· ";

export const LINK_ROW_TONE = {
  PLAIN: "plain",
  ATTENTION: "attention",
  QUIET: "quiet",
} as const;

export type LinkRowTone = (typeof LINK_ROW_TONE)[keyof typeof LINK_ROW_TONE];

export const LINK_ROW_LOOK = {
  LIST: "list",
  HOME: "home",
} as const;

export type LinkRowLook = (typeof LINK_ROW_LOOK)[keyof typeof LINK_ROW_LOOK];

export const LINK_HEAD_LOOK = {
  [LINK_ROW_LOOK.LIST]: ROW_HEAD_LOOK.LIST,
  [LINK_ROW_LOOK.HOME]: ROW_HEAD_LOOK.HOME,
} as const satisfies Record<LinkRowLook, RowHeadLook>;

export function linkInk(colors: BrandColors, tone: LinkRowTone): string {
  if (tone === LINK_ROW_TONE.ATTENTION) return colors.ATTENTION;

  if (tone === LINK_ROW_TONE.QUIET) return colors.TEXT_MUTED;

  return colors.TEXT_BODY;
}

export const AGENT_ROW_STATE = {
  WORKING: "working",
  FAILED: "failed",
  REST: "rest",
} as const;

type AgentRowState = (typeof AGENT_ROW_STATE)[keyof typeof AGENT_ROW_STATE];

export type AgentRowProps = {
  readonly id: string;
  readonly name: string;
  readonly harness?: ModelProvider | undefined;
  readonly face?: ManagerFace | undefined;
  readonly state: AgentRowState;
  readonly usageHold?: UsageHold | undefined;
  readonly runsOn?: string | undefined;
  readonly runsOnGlyph?: Glyph | undefined;
  readonly task?: string | undefined;
  readonly pullRequest?:
    | {
        readonly number: number;
        readonly state: PullRequestState;
        readonly queued?: true | undefined;
        readonly additions: number;
        readonly deletions: number;
        readonly onPress: () => void;
      }
    | undefined;
  readonly trailingActions?: readonly RowSwipe[] | undefined;
  readonly leadingActions?: readonly RowSwipe[] | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly preview?: RowPreview | undefined;
  readonly question?: RowQuestion | undefined;
  readonly depth?: number | undefined;
  readonly fold?: RowFold | undefined;
  readonly started?: StartedAgentsStanding | undefined;
  readonly unread?: boolean | undefined;
  readonly onDrop?: ((drop: RowDrop) => void) | undefined;
};

export const AGENT_UNREAD = "Unread";

const STARTED_SHOWN = "Agents it started shown";
const STARTED_HIDDEN = "Agents it started hidden";

export function startedFold(name: string): FoldWords {
  return { show: `Show agents started by ${name}`, hide: `Hide agents started by ${name}` };
}

export function agentHeard(props: AgentRowProps) {
  const { name, state, usageHold, runsOn, task, started, pullRequest, fold, unread } = props;

  return {
    label: name,
    value: [
      unread === true && AGENT_UNREAD,
      state === AGENT_ROW_STATE.WORKING && GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
      state === AGENT_ROW_STATE.FAILED && GLYPH_STATE_WORDS[GLYPH_STATE.FAILED],
      usageHold !== undefined && usageHoldWords(undefined, usageHold, Date.now()),
      runsOn,
      task,
      (started?.working ?? 0) > 0 && startedHeard(started?.working ?? 0, STARTED_STANDING.WORKING),
      (started?.failed ?? 0) > 0 && startedHeard(started?.failed ?? 0, STARTED_STANDING.FAILED),
      pullRequest !== undefined &&
        `Pull request #${pullRequest.number}, ${pullRequestMarkLabel(pullRequest)}, ${lineCountsHeard(pullRequest.additions, pullRequest.deletions)}`,
      fold !== undefined && (fold.open ? STARTED_SHOWN : STARTED_HIDDEN),
    ],
  };
}

export function pullRequestActions(
  pullRequest: AgentRowProps["pullRequest"],
): readonly RowAction[] {
  if (pullRequest === undefined) return [];

  return [
    {
      label: OPEN_PULL_REQUEST,
      symbol: GLYPH.PULL_REQUEST,
      detail: `#${pullRequest.number} · ${pullRequestMarkLabel(pullRequest)}`,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: pullRequest.onPress,
    },
  ];
}

export type RelationRowProps = {
  readonly id: string;
  readonly name: string;
  readonly status: TaskStatus | undefined;
  readonly relation?: string | undefined;
  readonly relationMark?: { readonly glyph: Glyph; readonly attention: boolean } | undefined;
  readonly faded?: boolean | undefined;
  readonly trailingActions?: readonly RowSwipe[] | undefined;
  readonly statusMenu?: RowSubmenu | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly question?: RowQuestion | undefined;
};

export type LinkRowProps = {
  readonly symbol: Glyph;
  readonly label: string;
  readonly detail?: string | undefined;
  readonly tone?: LinkRowTone | undefined;
  readonly onPress: () => void;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly look?: LinkRowLook | undefined;
};

export type PlaceRowProps = {
  readonly id: string;
  readonly symbol: Glyph;
  readonly label: string;
  readonly count?: number | undefined;
};
