import { identityLetter } from "@repo/brand/identity";
import { accountPictureAt, pinnedPictureUrl, slackAvatarUrl } from "@repo/features/account-picture";
import {
  AGENT_STATUS,
  type AgentPullRequest,
  type AgentStatus,
  CHECK_SUMMARY,
  type CheckSummary,
  type GitHubPerson,
  PULL_REQUEST_STATE,
  type PullRequestState,
} from "@repo/features/agent-wire";
import { FIRING_MARK } from "@repo/features/automation-firing-mark";
import { filesWords } from "@repo/features/changed-files";
import { markersAsNames } from "@repo/features/file-marker";
import { githubLoginName } from "@repo/features/github-login";
import { agentGlyphState, agentStateWords, GLYPH_STATE } from "@repo/features/glyph-state";
import { type InboxThreadMessage, needsYouWords } from "@repo/features/inbox-list-model";
import { pullRequestAddressOf, samePullRequest } from "@repo/features/link-grammar";
import {
  githubPageKey,
  type LinkStanding,
  openerOf,
  PULL_REQUEST_MOMENT,
} from "@repo/features/link-standing-model";
import { MACHINE_CARD_WORDS, machineOnlineWords } from "@repo/features/machine-card-model";
import type { MachineCommandMode } from "@repo/features/machine-command-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import { MANAGER_CARD_WORDS, type ManagerCardCount } from "@repo/features/manager-overview-model";
import type { ModelProvider } from "@repo/features/models-wire";
import { cardTitle, plainWords } from "@repo/features/plain-words";
import {
  CHECK_SUMMARY_WORDS,
  type PullRequestMarked,
  pullRequestMarkLabel,
  pullRequestMarkState,
} from "@repo/features/pull-request-model";
import { TASK_STATUS_TONE, TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { CALL_KIND, CALL_WORDS, madeCallLine } from "@repo/features/turn-rows";
import { countWords } from "@repo/features/words";
import type { WorkspaceMachine } from "@repo/features/workspace-wire";
import { MACHINE_COMMAND_MODE_LABEL } from "@repo/settings";
import { Predicate } from "effect";
import { CHIP_MARK, type ChipMark, machineChipMark } from "./chip-mark-model.js";
import { firingLook } from "./firing-look.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { INTEGRATION_MARK_ASSET, LINK_SITE_MARK_ASSET } from "./integration-marks.js";
import {
  MANAGER_FACE_EMOJI_SCALE,
  MANAGER_FACE_GLYPH_SCALE,
  managerFaceAsset,
  managerFaceEdge,
  managerFaceFill,
  managerFaceGlyph,
  managerFaceInk,
} from "./manager-face-look.js";
import {
  BRAND_MARK_ASSET,
  HARNESS_MARK_ASSET,
  LETTER_SCALE,
  STATUS_DOT_SCALE,
  TILE_GLYPH_SCALE,
  TILE_MARK_SCALE,
  TILE_ROUNDING,
  WORKING_SIDE,
} from "./mark-look.js";
import { pullRequestChipLook } from "./pull-request-chip-model.js";
import { CHECK_SUMMARY_LOOK } from "./pull-request-look.js";
import { STATUS_MARK_SYMBOL } from "./status-mark-model.js";
import type { BrandColors } from "./tokens/colors.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import {
  BADGE_INSET,
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  RADIUS,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";
import { tileHue } from "./workspace-tile-model.js";

const PREVIEW_MESSAGES = 3;

const STAMP_PART = " · ";

export interface PreviewMessage {
  readonly id: string;
  readonly writer: string;
  readonly agent: boolean;
  readonly picture?: string | undefined;
  readonly harness?: ModelProvider | undefined;
  readonly at: number;
  readonly words: string;
}

export function previewMessages(
  messages: readonly InboxThreadMessage[],
  pictureOf: (userId: string | undefined) => string | undefined = () => undefined,
  harness?: ModelProvider | undefined,
): readonly PreviewMessage[] {
  return messages
    .flatMap((message) => {
      const words = [message.stamp?.words, plainWords(markersAsNames(message.words))]
        .filter((part) => part !== undefined && part !== "")
        .join(STAMP_PART);

      if (words === "") return [];

      return [
        {
          id: message.id,
          writer: message.writer.name,
          agent: message.writer.agent,
          picture: message.writer.agent ? undefined : pictureOf(message.writer.userId),
          harness: message.writer.agent ? harness : undefined,
          at: message.at,
          words,
        },
      ];
    })
    .slice(-PREVIEW_MESSAGES);
}

function stepOf(item: TranscriptItem): string | undefined {
  switch (item.kind) {
    case TRANSCRIPT_ITEM.WORDS:
      return plainWords(item.words);
    case TRANSCRIPT_ITEM.CALL:
      return [item.line.verb, item.chip, item.emoji, item.line.subject]
        .filter((words) => words !== undefined && words !== "")
        .join(" ");

    case TRANSCRIPT_ITEM.WORKER: {
      const task = cardTitle(item.task);
      const { verb } = CALL_WORDS[CALL_KIND.WORKER];

      return task === "" ? verb : `${verb}: ${task}`;
    }

    case TRANSCRIPT_ITEM.FOLD:
      return item.summary;
    case TRANSCRIPT_ITEM.PAGE:
      return `${madeCallLine(CALL_KIND.SHOW_PAGE).verb} ${item.title}`;
    case TRANSCRIPT_ITEM.PULL_REQUEST:
      return `${madeCallLine(CALL_KIND.OPEN_PULL_REQUEST).verb} ${item.title}`;
    case TRANSCRIPT_ITEM.TODOS:
      return `${CALL_WORDS[CALL_KIND.TODOS].verb} ${item.summary}`;
    case TRANSCRIPT_ITEM.NOTICE:
      return undefined;
    case TRANSCRIPT_ITEM.THOUGHT:
      return undefined;
    default:
      return undefined;
  }
}

export function latestStep(items: readonly TranscriptItem[]): string | undefined {
  for (let at = items.length - 1; at >= 0; at -= 1) {
    const item = items[at];
    const step = item === undefined ? undefined : stepOf(item);

    if (step !== undefined && step !== "") return step;
  }

  return undefined;
}

const PREVIEW_WIDTH = LAYOUT_SIZE.PREVIEW_WIDTH;

const PREVIEW_LINES = { HEADING: 2, LINE: 2, NOTE: 3 } as const;

const LINE_PART = " · ";

const BRANCH_ARROW = "\u2190";

const PREVIEW_AGENTS = 4;

const AGENTS_WORDS = {
  MORE: (count: number) => `${count} more`,
} as const;

const ROW_PREVIEW = {
  THREAD: "thread",
  TASK: "task",
  AGENT: "agent",
  MANAGER: "manager",
  PULL_REQUEST: "pull-request",
  MACHINE: "machine",
  DATE: "date",
} as const;

const PULL_REQUEST_WORDS = {
  CHECKS: (checks: CheckSummary) => `Checks ${CHECK_SUMMARY_WORDS[checks]}`,
  ADDED: (count: number) => `+${count}`,
  REMOVED: (count: number) => `\u2212${count}`,
  ACROSS: (files: number) => `across ${filesWords(files)}`,
  OPENED_BY: (login: string) => `Opened by ${login}`,
} as const;

const PULL_REQUEST_HEARD = {
  CHECKS: (checks: CheckSummary) => `checks ${CHECK_SUMMARY_WORDS[checks]}`,
  LINES: (additions: number, deletions: number) =>
    `${countWords(additions, { one: "addition", many: "additions" })}, ${countWords(deletions, { one: "deletion", many: "deletions" })}`,
  ACROSS: (files: number) => `across ${filesWords(files)}`,
  OPENED_BY: (login: string) => `opened by ${login}`,
  BRANCHES: (base: string, head: string) => `${head} into ${base}`,
} as const;

const HEARD_PART = ", ";

const MANAGER_WORDS = {
  ARCHIVED: "Archived",
  STARTED_BY: (by: string) => `Started by ${by}`,
  YOU: "you",
} as const;

type PreviewTask = { readonly name: string; readonly status?: TaskStatus | undefined };

export type PreviewAgent = {
  readonly id: string;
  readonly name: string;
  readonly harness?: ModelProvider | undefined;
  readonly status: AgentStatus;
  readonly held?: string | undefined;
};

type ThreadPreviewFacts = {
  readonly title: string;
  readonly task?: PreviewTask | undefined;
  readonly messages: readonly PreviewMessage[];
};

type TaskPreviewFacts = {
  readonly name: string;
  readonly status: TaskStatus;
  readonly taskKey?: string | undefined;
  readonly repository?: string | undefined;
  readonly needsYou: number;
  readonly agents: readonly PreviewAgent[];
};

type AgentPreviewFacts = {
  readonly name: string;
  readonly harness?: ModelProvider | undefined;
  readonly face?: ManagerFace | undefined;
  readonly status: AgentStatus;
  readonly held?: string | undefined;
  readonly task?: PreviewTask | undefined;
  readonly model?: string | undefined;
  readonly runsOn: string;
  readonly runsOnGlyph?: Glyph | undefined;
  readonly step?: string | undefined;
  readonly waiting: number;
  readonly pullRequest?: PullRequestMarked | undefined;
};

type ManagerPreviewFacts = {
  readonly name: string;
  readonly face: ManagerFace;
  readonly status: AgentStatus;
  readonly held?: string | undefined;
  readonly archived: boolean;
  readonly runStartedAt?: number | undefined;
  readonly movedAt: number;
  readonly model?: string | undefined;
  readonly startedBy?:
    | { readonly name: string; readonly you: boolean; readonly at: number }
    | undefined;
  readonly counts: readonly ManagerCardCount[];
};

type PullRequestPreviewFacts = {
  readonly key: string;
  readonly title?: string | undefined;
  readonly standing?:
    | { readonly state: PullRequestState; readonly queued?: true | undefined }
    | undefined;
  readonly checks?: CheckSummary | undefined;
  readonly lines?: { readonly additions: number; readonly deletions: number } | undefined;
  readonly files?: number | undefined;
  readonly opener?: GitHubPerson | undefined;
  readonly openedAt?: number | undefined;
  readonly branches?: { readonly base: string; readonly head: string } | undefined;
};

type MachinePreviewFacts = {
  readonly name: string;
  readonly machine?:
    | (Pick<WorkspaceMachine, "platform" | "online"> & {
        readonly whose: string;
        readonly commandMode?: MachineCommandMode | undefined;
        readonly computerUse?: boolean | undefined;
      })
    | undefined;
  readonly unlisted: boolean;
};

type DatePreviewFacts = { readonly whole: string; readonly distance: string };

export type RowPreview =
  | ({ readonly kind: typeof ROW_PREVIEW.THREAD } & ThreadPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.TASK } & TaskPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.AGENT } & AgentPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.MANAGER } & ManagerPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.PULL_REQUEST } & PullRequestPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.MACHINE } & MachinePreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.DATE } & DatePreviewFacts);

export function threadPreview(facts: ThreadPreviewFacts): RowPreview {
  return { kind: ROW_PREVIEW.THREAD, ...facts };
}

export function taskPreview(facts: TaskPreviewFacts): RowPreview {
  return { kind: ROW_PREVIEW.TASK, ...facts };
}

export function agentPreview(facts: AgentPreviewFacts): RowPreview {
  return { kind: ROW_PREVIEW.AGENT, ...facts };
}

export function managerPreview(facts: ManagerPreviewFacts): RowPreview {
  return { kind: ROW_PREVIEW.MANAGER, ...facts };
}

export function machinePreview(facts: MachinePreviewFacts): RowPreview {
  return { kind: ROW_PREVIEW.MACHINE, ...facts };
}

export function datePreview(facts: DatePreviewFacts): RowPreview {
  return { kind: ROW_PREVIEW.DATE, ...facts };
}

export type SyncedPullRequest = Pick<
  AgentPullRequest,
  | "number"
  | "title"
  | "state"
  | "queued"
  | "checks"
  | "additions"
  | "deletions"
  | "author"
  | "authorAvatarUrl"
  | "authorBot"
> & {
  readonly url?: string | undefined;
  readonly changedFiles?: number | undefined;
};

export function syncedPullRequestAt<Synced extends { readonly url?: string | undefined }>(
  synced: readonly Synced[],
  page: string,
): Synced | undefined {
  return synced.find((each) => each.url !== undefined && samePullRequest(each.url, page));
}

function syncedOpener(
  synced: SyncedPullRequest | undefined,
  read: GitHubPerson | undefined,
): GitHubPerson | undefined {
  const held = synced === undefined ? undefined : openerOf(synced);

  if (held === undefined) return read;

  if (held.avatarUrl !== undefined || read?.avatarUrl === undefined || read.login !== held.login)
    return held;

  return { ...held, avatarUrl: read.avatarUrl };
}

export function pullRequestChipPreview({
  page,
  written,
  standing,
  synced,
}: {
  readonly page: string;
  readonly written?: string | undefined;
  readonly standing?: LinkStanding | undefined;
  readonly synced?: SyncedPullRequest | undefined;
}): RowPreview | undefined {
  const asked = pullRequestAddressOf(page);

  if (asked === undefined) return undefined;
  const read = standing?.pullRequest;
  const when = read?.when;
  const files = synced?.changedFiles ?? read?.files;

  return {
    kind: ROW_PREVIEW.PULL_REQUEST,
    key: standing?.key ?? githubPageKey(asked),
    title: synced?.title ?? standing?.title ?? written,
    standing: synced ?? read,
    checks: synced?.checks,
    lines: synced ?? read?.lines,
    files,
    opener: syncedOpener(synced, standing?.opener),
    openedAt: when?.moment === PULL_REQUEST_MOMENT.OPENED ? when.at : undefined,
    branches: read?.branches,
  };
}

const PREVIEW_NODE = {
  COLUMN: "column",
  ROW: "row",
  WRAP: "wrap",
  PILL: "pill",
  SPACER: "spacer",
  TEXT: "text",
  GLYPH: "glyph",
  WORKING: "working",
  TILE: "tile",
  FACE: "face",
  RULE: "rule",
} as const;

const PREVIEW_TIME = {
  SINCE: "since",
  AGO: "ago",
  RUNNING: "running",
  HEARD: "heard",
} as const;

type PreviewPiece =
  | { readonly words: string }
  | { readonly time: (typeof PREVIEW_TIME)[keyof typeof PREVIEW_TIME]; readonly at: number };

type PreviewWords = string | readonly PreviewPiece[];

type PreviewTextStyle = (typeof TYPE_ROLE)[keyof typeof TYPE_ROLE];

type PreviewDot = { readonly ink: string; readonly size: number; readonly gap: number };

type PreviewGlyph = { readonly asset?: string | undefined; readonly system?: string | undefined };

const ROW_ALIGN = {
  TOP: "top",
  CENTER: "center",
  BASELINE: "firstTextBaseline",
} as const;

type RowAlign = (typeof ROW_ALIGN)[keyof typeof ROW_ALIGN];

const HOVER_ROW_LOOK = {
  LINE: "line",
  DETAIL: "detail",
} as const;

type HoverRowLook = (typeof HOVER_ROW_LOOK)[keyof typeof HOVER_ROW_LOOK];

export type PreviewNode =
  | {
      readonly kind: typeof PREVIEW_NODE.COLUMN;
      readonly spacing: number;
      readonly nodes: readonly PreviewNode[];
    }
  | {
      readonly kind: typeof PREVIEW_NODE.ROW;
      readonly align?: RowAlign | undefined;
      readonly spacing: number;
      readonly nodes: readonly PreviewNode[];
    }
  | {
      readonly kind: typeof PREVIEW_NODE.WRAP;
      readonly spacing: number;
      readonly runSpacing: number;
      readonly nodes: readonly PreviewNode[];
    }
  | {
      readonly kind: typeof PREVIEW_NODE.PILL;
      readonly spacing: number;
      readonly paddingH: number;
      readonly paddingV: number;
      readonly corner: number;
      readonly fill: string;
      readonly edge?: string | undefined;
      readonly nodes: readonly PreviewNode[];
    }
  | {
      readonly kind: typeof PREVIEW_NODE.SPACER;
      readonly spacing?: number | undefined;
    }
  | {
      readonly kind: typeof PREVIEW_NODE.TEXT;
      readonly words: PreviewWords;
      readonly style: PreviewTextStyle;
      readonly weight?: "semibold" | "medium" | undefined;
      readonly ink: string;
      readonly lines?: number | undefined;
      readonly digits?: boolean | undefined;
      readonly fixed?: boolean | undefined;
    }
  | (PreviewGlyph & {
      readonly kind: typeof PREVIEW_NODE.GLYPH;
      readonly ink: string;
      readonly style?: PreviewTextStyle | undefined;
      readonly size?: number | undefined;
      readonly original?: boolean | undefined;
      readonly dot?: PreviewDot | undefined;
    })
  | {
      readonly kind: typeof PREVIEW_NODE.WORKING;
      readonly ink: string;
      readonly side: number;
    }
  | {
      readonly kind: typeof PREVIEW_NODE.TILE;
      readonly size: number;
      readonly ink: string;
      readonly mark?: { readonly asset: string; readonly side: number } | undefined;
      readonly glyph?: (PreviewGlyph & { readonly size: number }) | undefined;
    }
  | {
      readonly kind: typeof PREVIEW_NODE.FACE;
      readonly size: number;
      readonly corner: number;
      readonly hue: string;
      readonly letter: string;
      readonly letterSize: number;
      readonly letterInk: string;
      readonly picture?: string | undefined;
      readonly edge?: string | undefined;
    }
  | { readonly kind: typeof PREVIEW_NODE.RULE; readonly ink: string };

export type PreviewTree = {
  readonly width: number;
  readonly padding: number;
  readonly ground: string;
  readonly root: PreviewNode;
  readonly heard?: PreviewWords | undefined;
};

export type PreviewLook = {
  readonly colors: Pick<
    BrandColors,
    | "GROUND"
    | "FILL_STRONG"
    | "TEXT"
    | "TEXT_BODY"
    | "TEXT_MUTED"
    | "ACCENT_TEXT"
    | "CHIP_EDGE"
    | "WELL"
    | "DANGER"
  >;
  readonly tone: (tone: StatusTone) => string;
  readonly scale: number;
  readonly dark: boolean;
  readonly pixelRatio: number;
};

function lineOf(parts: readonly (string | undefined)[]): string {
  return parts.filter((part) => part !== undefined && part !== "").join(LINE_PART);
}

function said(words: string | undefined): readonly PreviewPiece[] | undefined {
  return words === undefined || words === "" ? undefined : [{ words }];
}

function moment(
  time: (typeof PREVIEW_TIME)[keyof typeof PREVIEW_TIME],
  at: number | undefined,
): readonly PreviewPiece[] | undefined {
  return at === undefined ? undefined : [{ time, at }];
}

function timedLineOf(
  parts: readonly (readonly PreviewPiece[] | undefined)[],
): readonly PreviewPiece[] {
  return parts
    .filter((part) => part !== undefined)
    .flatMap((part, index) => (index === 0 ? part : [{ words: LINE_PART }, ...part]));
}

function previewGlyph(glyph: Glyph): PreviewGlyph {
  const image = glyphImage(glyph);

  return "assetName" in image ? { asset: image.assetName } : { system: image.systemName };
}

function column(spacing: number, nodes: readonly (PreviewNode | undefined)[]): PreviewNode {
  return { kind: PREVIEW_NODE.COLUMN, spacing, nodes: nodes.filter((node) => node !== undefined) };
}

function row(
  spacing: number,
  nodes: readonly (PreviewNode | undefined)[],
  align?: RowAlign,
): PreviewNode {
  const filled = nodes.filter((node) => node !== undefined);

  if (align === undefined) return { kind: PREVIEW_NODE.ROW, spacing, nodes: filled };

  return { kind: PREVIEW_NODE.ROW, align, spacing, nodes: filled };
}

function spacer(spacing: number = SPACE.S2): PreviewNode {
  return { kind: PREVIEW_NODE.SPACER, spacing };
}

function wrapRow(nodes: readonly (PreviewNode | undefined)[]): PreviewNode | undefined {
  const filled = nodes.filter((node) => node !== undefined);

  if (filled.length === 0) return undefined;

  return {
    kind: PREVIEW_NODE.WRAP,
    spacing: SPACE_OFF_GRID.S1_5,
    runSpacing: SPACE_OFF_GRID.S1_5,
    nodes: filled,
  };
}

function detailGlyph(glyph: Glyph, ink: string, look: PreviewLook): PreviewNode {
  return {
    kind: PREVIEW_NODE.GLYPH,
    ...previewGlyph(glyph),
    ink,
    size: MARK_SIZE.INLINE_GLYPH * look.scale,
  };
}

function headGlyph(glyph: Glyph, ink: string): PreviewNode {
  return {
    kind: PREVIEW_NODE.GLYPH,
    ...previewGlyph(glyph),
    ink,
    style: TYPE_ROLE.ROW_LEAD,
  };
}

function statusMark(status: TaskStatus, look: PreviewLook): PreviewNode {
  return detailGlyph(STATUS_MARK_SYMBOL[status], look.tone(TASK_STATUS_TONE[status]), look);
}

function toneGlyph(glyph: Glyph, tone: StatusTone, look: PreviewLook): PreviewNode {
  return detailGlyph(glyph, look.tone(tone), look);
}

function workingMark(look: PreviewLook): PreviewNode {
  return {
    kind: PREVIEW_NODE.WORKING,
    ink: look.colors.TEXT_MUTED,
    side: WORKING_SIDE * look.scale,
  };
}

function cornerText(
  words: PreviewWords,
  look: PreviewLook,
  ink: string = look.colors.TEXT_MUTED,
): PreviewNode {
  return {
    kind: PREVIEW_NODE.TEXT,
    words,
    style: TYPE_ROLE.TIME,
    ink,
    lines: 1,
    digits: true,
    fixed: true,
  };
}

function hoverHead(
  options: {
    readonly mark?: PreviewNode | undefined;
    readonly glyph?: PreviewNode | undefined;
    readonly name: string;
    readonly sub?: PreviewWords | undefined;
    readonly corner?: PreviewNode | undefined;
  },
  look: PreviewLook,
): PreviewNode {
  const sub =
    options.sub === undefined || options.sub.length === 0
      ? undefined
      : ({
          kind: PREVIEW_NODE.TEXT,
          words: options.sub,
          style: TYPE_ROLE.TIME,
          ink: look.colors.TEXT_MUTED,
          lines: PREVIEW_LINES.LINE,
          digits: true,
        } as const);

  const title = column(SPACE_OFF_GRID.S0_5, [
    {
      kind: PREVIEW_NODE.TEXT,
      words: options.name,
      style: TYPE_ROLE.ROW_LEAD,
      weight: "semibold",
      ink: look.colors.TEXT,
      lines: PREVIEW_LINES.HEADING,
    },
    sub,
  ]);

  const head = row(
    GLYPH_GAP.REGULAR,
    [options.glyph, title, options.corner === undefined ? undefined : spacer(), options.corner],
    ROW_ALIGN.TOP,
  );

  if (options.mark === undefined) return head;

  return row(SPACE_OFF_GRID.S2_5, [options.mark, head], ROW_ALIGN.CENTER);
}

function hoverRow(
  options: {
    readonly look?: HoverRowLook | undefined;
    readonly glyph?: PreviewNode | undefined;
    readonly label: PreviewWords;
    readonly end?: PreviewNode | undefined;
    readonly ink?: string | undefined;
    readonly digits?: boolean | undefined;
  },
  look: PreviewLook,
): PreviewNode {
  const detail = (options.look ?? HOVER_ROW_LOOK.LINE) === HOVER_ROW_LOOK.DETAIL;

  return row(GLYPH_GAP.REGULAR, [
    options.glyph,
    {
      kind: PREVIEW_NODE.TEXT,
      words: options.label,
      style: detail ? TYPE_ROLE.TIME : TYPE_ROLE.ROW_LINE,
      ink: options.ink ?? (detail ? look.colors.TEXT_MUTED : look.colors.TEXT),
      lines: detail ? PREVIEW_LINES.LINE : 1,
      digits: options.digits,
    },
    options.end === undefined ? undefined : spacer(),
    options.end,
  ]);
}

function hoverFigure(
  label: string,
  value: string,
  look: PreviewLook,
  ink: string = look.colors.TEXT,
): PreviewNode {
  return row(SPACE.S2, [
    {
      kind: PREVIEW_NODE.TEXT,
      words: label,
      style: TYPE_ROLE.TIME,
      ink: look.colors.TEXT_MUTED,
      lines: 1,
    },
    spacer(),
    {
      kind: PREVIEW_NODE.TEXT,
      words: value,
      style: TYPE_ROLE.TIME,
      weight: "semibold",
      ink,
      lines: 1,
      digits: true,
      fixed: true,
    },
  ]);
}

function hoverNote(
  words: string,
  look: PreviewLook,
  ink: string = look.colors.TEXT_MUTED,
): PreviewNode {
  return {
    kind: PREVIEW_NODE.TEXT,
    words,
    style: TYPE_ROLE.ROW_LINE,
    ink,
    lines: PREVIEW_LINES.NOTE,
  };
}

function hoverRule(look: PreviewLook): PreviewNode {
  return { kind: PREVIEW_NODE.RULE, ink: look.colors.CHIP_EDGE };
}

function branchChip(name: string, look: PreviewLook): PreviewNode {
  return {
    kind: PREVIEW_NODE.PILL,
    spacing: GLYPH_GAP.COMPACT,
    paddingH: BADGE_INSET.HORIZONTAL,
    paddingV: BADGE_INSET.VERTICAL,
    corner: RADIUS.S,
    fill: look.colors.FILL_STRONG,
    nodes: [
      detailGlyph(GLYPH.BRANCH, look.colors.TEXT_MUTED, look),
      {
        kind: PREVIEW_NODE.TEXT,
        words: name,
        style: TYPE_ROLE.TIME,
        weight: "medium",
        ink: look.colors.TEXT_BODY,
        lines: 1,
      },
    ],
  };
}

function agentTile(
  harness: ModelProvider | undefined,
  size: number,
  look: PreviewLook,
  face?: ManagerFace | undefined,
): PreviewNode {
  const glyph = face === undefined ? undefined : managerFaceGlyph(face);

  if (face !== undefined && glyph !== undefined)
    return {
      kind: PREVIEW_NODE.TILE,
      size,
      ink: managerFaceInk(face, look.dark, look.colors.TEXT),
      glyph: { ...previewGlyph(glyph), size: size * MANAGER_FACE_GLYPH_SCALE },
    };

  if (face?.emoji !== undefined)
    return {
      kind: PREVIEW_NODE.FACE,
      size,
      corner: size / 2,
      hue: managerFaceFill(face, look.dark),
      letter: face.emoji,
      letterSize: size * MANAGER_FACE_EMOJI_SCALE,
      letterInk: look.colors.TEXT,
      edge: managerFaceEdge(look.dark),
    };

  if (face !== undefined)
    return {
      kind: PREVIEW_NODE.TILE,
      size,
      ink: look.colors.TEXT,
      mark: { asset: managerFaceAsset(face, false), side: size },
    };

  return {
    kind: PREVIEW_NODE.TILE,
    size,
    ink: look.colors.TEXT,
    ...(harness === undefined
      ? { glyph: { ...previewGlyph(GLYPH.AGENT), size: size * TILE_GLYPH_SCALE } }
      : { mark: { asset: HARNESS_MARK_ASSET[harness], side: size * TILE_MARK_SCALE } }),
  };
}

function face(
  name: string,
  picture: string | undefined,
  size: number,
  look: PreviewLook,
  corner: number = size / 2,
): PreviewNode {
  const pinned = pinnedPictureUrl(picture) ?? slackAvatarUrl(picture);

  return {
    kind: PREVIEW_NODE.FACE,
    size,
    corner,
    hue: tileHue(name, look.dark),
    letter: identityLetter(name),
    letterSize: size * LETTER_SCALE,
    letterInk: ON_IDENTITY,
    picture: pinned === undefined ? undefined : accountPictureAt(pinned, size * look.pixelRatio),
  };
}

function openerFace(opener: GitHubPerson, look: PreviewLook): PreviewNode {
  const size = MARK_SIZE.INLINE_GLYPH * look.scale;
  const corner = opener.bot ? size * TILE_ROUNDING : size / 2;

  return face(githubLoginName(opener), opener.avatarUrl, size, look, corner);
}

function heldMark(look: PreviewLook): PreviewNode {
  return detailGlyph(GLYPH.TIME, look.tone(STATUS_TONE.ATTENTION), look);
}

function heldCorner(held: string, look: PreviewLook): PreviewNode {
  return row(GLYPH_GAP.COMPACT, [heldMark(look), cornerText(held, look)]);
}

function agentRowEnd(
  { status, held }: Pick<PreviewAgent, "status" | "held">,
  look: PreviewLook,
): PreviewNode | undefined {
  if (held !== undefined) return heldMark(look);

  const state = agentGlyphState(status);

  if (state === GLYPH_STATE.WORKING) return workingMark(look);

  if (state === GLYPH_STATE.FAILED) return detailGlyph(GLYPH.FAILED, look.colors.DANGER, look);

  const words = agentStateWords(status);

  return words === undefined ? undefined : cornerText(words, look);
}

function agentHeadCorner(
  { status, held }: Pick<AgentPreviewFacts, "status" | "held">,
  look: PreviewLook,
): PreviewNode | undefined {
  if (held !== undefined) return heldCorner(held, look);

  const state = agentGlyphState(status);
  const words = agentStateWords(status);

  if (state === GLYPH_STATE.WORKING)
    return row(GLYPH_GAP.COMPACT, [
      workingMark(look),
      words === undefined ? undefined : cornerText(words, look),
    ]);

  if (state === GLYPH_STATE.FAILED)
    return row(GLYPH_GAP.COMPACT, [
      detailGlyph(GLYPH.FAILED, look.colors.DANGER, look),
      words === undefined ? undefined : cornerText(words, look, look.colors.DANGER),
    ]);

  return words === undefined ? undefined : cornerText(words, look);
}

function agentPullRequestRow(
  pullRequest: NonNullable<AgentPreviewFacts["pullRequest"]>,
  look: PreviewLook,
): PreviewNode {
  const badge = pullRequestChipLook(pullRequest);

  return hoverRow(
    {
      look: HOVER_ROW_LOOK.DETAIL,
      glyph: toneGlyph(badge.glyph, badge.tone, look),
      label: badge.words,
      digits: true,
      end:
        badge.after === undefined
          ? undefined
          : toneGlyph(badge.after.symbol, badge.after.tone, look),
    },
    look,
  );
}

function messageNode(message: PreviewMessage, look: PreviewLook): PreviewNode {
  return column(SPACE.S1, [
    row(GLYPH_GAP.REGULAR, [
      message.agent
        ? agentTile(message.harness, MARK_SIZE.WRITER, look)
        : face(message.writer, message.picture, MARK_SIZE.WRITER, look),
      {
        kind: PREVIEW_NODE.TEXT,
        words: message.writer,
        style: TYPE_ROLE.TIME,
        weight: "semibold",
        ink: look.colors.TEXT,
        lines: 1,
      },
      spacer(),
      cornerText([{ time: PREVIEW_TIME.SINCE, at: message.at }], look),
    ]),
    hoverNote(message.words, look, look.colors.TEXT_BODY),
  ]);
}

function agentNode(agent: PreviewAgent, look: PreviewLook): PreviewNode {
  return hoverRow(
    {
      look: HOVER_ROW_LOOK.LINE,
      glyph: agentTile(agent.harness, MARK_SIZE.WRITER, look),
      label: agent.name,
      end: agentRowEnd(agent, look),
    },
    look,
  );
}

function threadNodes(
  facts: ThreadPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  const lastAt = facts.messages.at(-1)?.at;

  return [
    hoverHead(
      {
        glyph:
          facts.task?.status === undefined
            ? undefined
            : headGlyph(
                STATUS_MARK_SYMBOL[facts.task.status],
                look.tone(TASK_STATUS_TONE[facts.task.status]),
              ),
        name: facts.title,
        sub: facts.task?.name,
        corner:
          lastAt === undefined
            ? undefined
            : cornerText([{ time: PREVIEW_TIME.SINCE, at: lastAt }], look),
      },
      look,
    ),
    facts.messages.length === 0 ? undefined : hoverRule(look),
    ...facts.messages.map((message) => messageNode(message, look)),
  ];
}

function taskNodes(
  facts: TaskPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  const named = facts.agents.slice(0, PREVIEW_AGENTS);
  const more = facts.agents.length - named.length;

  return [
    hoverHead(
      {
        glyph: headGlyph(
          STATUS_MARK_SYMBOL[facts.status],
          look.tone(TASK_STATUS_TONE[facts.status]),
        ),
        name: facts.name,
        sub: lineOf([TASK_STATUS_WORDS[facts.status], facts.taskKey, facts.repository]),
        corner:
          facts.needsYou === 0
            ? undefined
            : cornerText(needsYouWords(facts.needsYou), look, look.colors.ACCENT_TEXT),
      },
      look,
    ),
    ...(facts.agents.length === 0
      ? []
      : [
          hoverRule(look),
          ...named.map((agent) => agentNode(agent, look)),
          more === 0
            ? undefined
            : hoverRow({ look: HOVER_ROW_LOOK.DETAIL, label: AGENTS_WORDS.MORE(more) }, look),
        ]),
  ];
}

function agentNodes(
  facts: AgentPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  return [
    hoverHead(
      {
        mark: agentTile(facts.harness, MARK_SIZE.AVATAR, look, facts.face),
        name: facts.name,
        sub: facts.model,
        corner: agentHeadCorner(facts, look),
      },
      look,
    ),
    facts.runsOn === ""
      ? undefined
      : hoverRow(
          {
            look: HOVER_ROW_LOOK.DETAIL,
            glyph:
              facts.runsOnGlyph === undefined
                ? undefined
                : detailGlyph(facts.runsOnGlyph, look.colors.TEXT_MUTED, look),
            label: facts.runsOn,
          },
          look,
        ),
    facts.pullRequest === undefined ? undefined : agentPullRequestRow(facts.pullRequest, look),
    facts.task === undefined
      ? undefined
      : hoverRow(
          {
            look: HOVER_ROW_LOOK.DETAIL,
            glyph:
              facts.task.status === undefined ? undefined : statusMark(facts.task.status, look),
            label: facts.task.name,
          },
          look,
        ),
    facts.waiting === 0
      ? undefined
      : hoverRow(
          {
            look: HOVER_ROW_LOOK.DETAIL,
            label: needsYouWords(facts.waiting),
            ink: look.colors.ACCENT_TEXT,
            digits: true,
          },
          look,
        ),
    ...(facts.step === undefined ? [] : [hoverRule(look), hoverNote(facts.step, look)]),
  ];
}

function managerStanding(facts: ManagerPreviewFacts): readonly PreviewPiece[] {
  if (facts.archived) return [{ words: MANAGER_WORDS.ARCHIVED }];

  const state = agentGlyphState(facts.status);

  if (state === GLYPH_STATE.WORKING)
    return timedLineOf([
      said(agentStateWords(facts.status)),
      moment(PREVIEW_TIME.RUNNING, facts.runStartedAt),
    ]);

  const ended =
    state === GLYPH_STATE.FAILED || facts.status === AGENT_STATUS.CANCELED
      ? agentStateWords(facts.status)
      : MANAGER_CARD_WORDS.IDLE;

  return timedLineOf([said(ended), moment(PREVIEW_TIME.SINCE, facts.movedAt)]);
}

function managerHeadCorner(facts: ManagerPreviewFacts, look: PreviewLook): PreviewNode {
  if (!facts.archived && facts.held !== undefined) return heldCorner(facts.held, look);

  const standing = managerStanding(facts);
  const state = facts.archived ? undefined : agentGlyphState(facts.status);

  if (state === GLYPH_STATE.WORKING)
    return row(GLYPH_GAP.COMPACT, [workingMark(look), cornerText(standing, look)]);

  if (state === GLYPH_STATE.FAILED)
    return row(GLYPH_GAP.COMPACT, [
      detailGlyph(GLYPH.FAILED, look.colors.DANGER, look),
      cornerText(standing, look, look.colors.DANGER),
    ]);

  return cornerText(standing, look);
}

function managerNodes(
  facts: ManagerPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  const { startedBy } = facts;

  return [
    hoverHead(
      {
        mark: agentTile(undefined, MARK_SIZE.AVATAR, look, facts.face),
        name: facts.name,
        sub: facts.model,
        corner: managerHeadCorner(facts, look),
      },
      look,
    ),
    startedBy === undefined
      ? undefined
      : hoverRow(
          {
            look: HOVER_ROW_LOOK.DETAIL,
            glyph: detailGlyph(GLYPH.PERSON, look.colors.TEXT_MUTED, look),
            label: timedLineOf([
              said(MANAGER_WORDS.STARTED_BY(startedBy.you ? MANAGER_WORDS.YOU : startedBy.name)),
              moment(PREVIEW_TIME.AGO, startedBy.at),
            ]),
            digits: true,
          },
          look,
        ),
    ...(facts.counts.length === 0
      ? []
      : [
          hoverRule(look),
          column(
            SPACE.S1,
            facts.counts.map((each) =>
              hoverFigure(
                each.label,
                String(each.count),
                look,
                each.label === MANAGER_CARD_WORDS.WAITING ? look.colors.ACCENT_TEXT : undefined,
              ),
            ),
          ),
        ]),
  ];
}

function branchAndLinesRow(
  branches: PullRequestPreviewFacts["branches"],
  lines: PullRequestPreviewFacts["lines"],
  files: number | undefined,
  look: PreviewLook,
): PreviewNode | undefined {
  const parts: (PreviewNode | undefined)[] = [];

  if (branches !== undefined) {
    parts.push(
      branchChip(branches.base, look),
      cornerText(BRANCH_ARROW, look),
      branchChip(branches.head, look),
    );
  }

  if (lines !== undefined) {
    parts.push(
      row(SPACE.S1, [
        cornerText(
          PULL_REQUEST_WORDS.ADDED(lines.additions),
          look,
          look.tone(STATUS_TONE.COMPLETE),
        ),
        cornerText(
          PULL_REQUEST_WORDS.REMOVED(lines.deletions),
          look,
          look.tone(STATUS_TONE.DANGER),
        ),
        files === undefined ? undefined : cornerText(PULL_REQUEST_WORDS.ACROSS(files), look),
      ]),
    );
  } else if (files !== undefined) {
    parts.push(cornerText(filesWords(files), look));
  }

  return wrapRow(parts);
}

function pullRequestNodes(
  facts: PullRequestPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  const { standing, checks, opener, branches } = facts;

  const mark =
    standing === undefined ? undefined : PULL_REQUEST_LOOK[pullRequestMarkState(standing)];

  const open =
    standing?.state === PULL_REQUEST_STATE.OPEN || standing?.state === PULL_REQUEST_STATE.DRAFT;

  const checked =
    !open || checks === undefined || checks === CHECK_SUMMARY.NONE
      ? undefined
      : CHECK_SUMMARY_LOOK[checks];

  const prGlyph =
    mark === undefined
      ? headGlyph(GLYPH.PULL_REQUEST, look.colors.TEXT_MUTED)
      : headGlyph(mark.symbol, look.tone(mark.tone));

  const sub =
    facts.title === undefined
      ? undefined
      : timedLineOf([said(facts.key), moment(PREVIEW_TIME.AGO, open ? facts.openedAt : undefined)]);

  const corner =
    standing === undefined || mark === undefined
      ? undefined
      : cornerText(pullRequestMarkLabel(standing), look, look.tone(mark.tone));

  const footer =
    opener === undefined
      ? undefined
      : hoverRow(
          {
            look: HOVER_ROW_LOOK.DETAIL,
            glyph: openerFace(opener, look),
            label: timedLineOf([
              said(PULL_REQUEST_WORDS.OPENED_BY(opener.login)),
              moment(
                PREVIEW_TIME.AGO,
                open && facts.title === undefined ? facts.openedAt : undefined,
              ),
            ]),
            digits: true,
          },
          look,
        );

  return [
    hoverHead({ glyph: prGlyph, name: facts.title ?? facts.key, sub, corner }, look),
    checked === undefined || checks === undefined
      ? undefined
      : hoverRow(
          {
            look: HOVER_ROW_LOOK.DETAIL,
            glyph: toneGlyph(checked.symbol, checked.tone, look),
            label: PULL_REQUEST_WORDS.CHECKS(checks),
          },
          look,
        ),
    branchAndLinesRow(branches, facts.lines, facts.files, look),
    footer === undefined ? undefined : hoverRule(look),
    footer,
  ];
}

function machineGlyph(
  mark: { readonly glyph: Glyph; readonly tone: StatusTone },
  size: number,
  look: PreviewLook,
): PreviewNode {
  return {
    kind: PREVIEW_NODE.GLYPH,
    ...previewGlyph(mark.glyph),
    ink: look.colors.TEXT_MUTED,
    size,
    dot: {
      ink: look.tone(mark.tone),
      size: size * STATUS_DOT_SCALE,
      gap: MARK_SIZE.CORNER_DOT_GAP,
    },
  };
}

function machineSettingRow(
  glyph: Glyph,
  label: string,
  value: string,
  look: PreviewLook,
): PreviewNode {
  return hoverRow(
    {
      look: HOVER_ROW_LOOK.DETAIL,
      glyph: detailGlyph(glyph, look.colors.TEXT_MUTED, look),
      label,
      end: cornerText(value, look),
    },
    look,
  );
}

function machineNodes(
  { name, machine, unlisted }: MachinePreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  if (machine === undefined) {
    return [
      hoverHead({ glyph: headGlyph(GLYPH.MAC, look.colors.TEXT_MUTED), name }, look),
      unlisted ? hoverNote(MACHINE_CARD_WORDS.UNLISTED, look) : undefined,
    ];
  }

  const { commandMode, computerUse } = machine;
  const mark = machineChipMark(machine);

  return [
    hoverHead(
      {
        glyph: machineGlyph(mark, MARK_SIZE.GLYPH * look.scale, look),
        name,
        sub: machine.whose,
        corner: cornerText(machineOnlineWords(machine.online), look, look.tone(mark.tone)),
      },
      look,
    ),
    commandMode === undefined
      ? undefined
      : machineSettingRow(
          GLYPH.TERMINAL,
          MACHINE_CARD_WORDS.COMMANDS,
          MACHINE_COMMAND_MODE_LABEL[commandMode],
          look,
        ),
    computerUse === undefined
      ? undefined
      : machineSettingRow(
          GLYPH.COMPUTER_USE,
          MACHINE_CARD_WORDS.COMPUTER_USE,
          computerUse ? MACHINE_CARD_WORDS.ON : MACHINE_CARD_WORDS.OFF,
          look,
        ),
  ];
}

function dateNodes(
  { whole, distance }: DatePreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  return [
    hoverHead({ glyph: headGlyph(GLYPH.DATE, look.colors.TEXT_MUTED), name: whole }, look),
    distance === "" ? undefined : hoverNote(distance, look),
  ];
}

function heardOf(parts: readonly (readonly PreviewPiece[] | undefined)[]): readonly PreviewPiece[] {
  return parts
    .filter((part) => part !== undefined)
    .flatMap((part, index) => (index === 0 ? part : [{ words: HEARD_PART }, ...part]));
}

function pullRequestHeard(facts: PullRequestPreviewFacts): readonly PreviewPiece[] {
  const { standing, checks, lines, files, opener, branches } = facts;

  const open =
    standing?.state === PULL_REQUEST_STATE.OPEN || standing?.state === PULL_REQUEST_STATE.DRAFT;

  const changed =
    lines === undefined
      ? files === undefined
        ? undefined
        : filesWords(files)
      : [
          PULL_REQUEST_HEARD.LINES(lines.additions, lines.deletions),
          files === undefined ? undefined : PULL_REQUEST_HEARD.ACROSS(files),
        ]
          .filter((part) => part !== undefined)
          .join(" ");

  return heardOf([
    said(facts.key),
    said(standing === undefined ? undefined : pullRequestMarkLabel(standing)),
    said(facts.title),
    said(
      !open || checks === undefined || checks === CHECK_SUMMARY.NONE
        ? undefined
        : PULL_REQUEST_HEARD.CHECKS(checks),
    ),
    said(changed),
    opener === undefined
      ? undefined
      : [
          { words: PULL_REQUEST_HEARD.OPENED_BY(opener.login) },
          ...(open && facts.openedAt !== undefined
            ? [{ words: " " }, { time: PREVIEW_TIME.HEARD, at: facts.openedAt }]
            : []),
        ],
    said(
      branches === undefined
        ? undefined
        : PULL_REQUEST_HEARD.BRANCHES(branches.base, branches.head),
    ),
  ]);
}

function nodesOf(preview: RowPreview, look: PreviewLook): readonly (PreviewNode | undefined)[] {
  switch (preview.kind) {
    case ROW_PREVIEW.THREAD:
      return threadNodes(preview, look);
    case ROW_PREVIEW.TASK:
      return taskNodes(preview, look);
    case ROW_PREVIEW.AGENT:
      return agentNodes(preview, look);
    case ROW_PREVIEW.MANAGER:
      return managerNodes(preview, look);
    case ROW_PREVIEW.PULL_REQUEST:
      return pullRequestNodes(preview, look);
    case ROW_PREVIEW.MACHINE:
      return machineNodes(preview, look);
    case ROW_PREVIEW.DATE:
      return dateNodes(preview, look);
  }
}

export function previewTree(preview: RowPreview, look: PreviewLook): PreviewTree {
  const nodes = nodesOf(preview, look);

  return {
    width: PREVIEW_WIDTH,
    padding: SPACE.S4,
    ground: look.colors.GROUND,
    root: column(SPACE.S2, nodes),
    heard: preview.kind === ROW_PREVIEW.PULL_REQUEST ? pullRequestHeard(preview) : undefined,
  };
}

export function suggestionMark(
  glyph: Glyph,
  mark: ChipMark | undefined,
  look: PreviewLook,
): PreviewNode {
  const size = MARK_SIZE.GLYPH * look.scale;

  switch (mark?.kind) {
    case CHIP_MARK.FACE:
      return face(mark.name, mark.picture, size, look);
    case CHIP_MARK.HARNESS:
      return agentTile(mark.harness, size, look);
    case CHIP_MARK.MANAGER:
      return agentTile(undefined, size, look, mark.face);
    case CHIP_MARK.MACHINE:
      return machineGlyph(mark, size, look);
    case CHIP_MARK.GLYPH:
      return {
        kind: PREVIEW_NODE.GLYPH,
        ...previewGlyph(mark.glyph),
        ink: look.tone(mark.tone),
        size,
      };
    case CHIP_MARK.FILE:
      return {
        kind: PREVIEW_NODE.GLYPH,
        asset: mark.asset,
        ink: look.colors.TEXT_MUTED,
        size,
        original: true,
      };
    case CHIP_MARK.PROVIDER:
      return {
        kind: PREVIEW_NODE.GLYPH,
        asset: INTEGRATION_MARK_ASSET[mark.provider],
        ink: look.colors.TEXT_MUTED,
        size,
        original: true,
      };
    case CHIP_MARK.SITE:
      return {
        kind: PREVIEW_NODE.GLYPH,
        asset: LINK_SITE_MARK_ASSET[mark.site],
        ink: look.colors.TEXT_MUTED,
        size,
        original: true,
      };
    case CHIP_MARK.BRAND:
      return {
        kind: PREVIEW_NODE.GLYPH,
        asset: BRAND_MARK_ASSET,
        ink: look.colors.TEXT_MUTED,
        size,
        original: true,
      };
    case CHIP_MARK.AUTOMATION:
      return mark.firing.kind === FIRING_MARK.PROVIDER
        ? {
            kind: PREVIEW_NODE.GLYPH,
            asset: INTEGRATION_MARK_ASSET[mark.firing.provider],
            ink: look.colors.TEXT_MUTED,
            size,
            original: true,
          }
        : {
            kind: PREVIEW_NODE.GLYPH,
            ...previewGlyph(firingLook(mark.firing).symbol),
            ink: look.colors.TEXT_MUTED,
            size,
          };
    case CHIP_MARK.APP_ICON:
      if (Predicate.isString(mark.icon)) {
        return {
          kind: PREVIEW_NODE.FACE,
          size,
          corner: size * TILE_ROUNDING,
          hue: look.colors.WELL,
          letter: "",
          letterSize: 0,
          letterInk: look.colors.TEXT_MUTED,
          picture: mark.icon,
        };
      }

      return {
        kind: PREVIEW_NODE.GLYPH,
        ...previewGlyph(GLYPH.APP),
        ink: look.colors.TEXT_MUTED,
        size,
      };
    case CHIP_MARK.TILE: {
      const pinned = pinnedPictureUrl(mark.workspace.picture);

      return {
        kind: PREVIEW_NODE.FACE,
        size,
        corner: size * TILE_ROUNDING,
        hue: tileHue(mark.workspace.id, look.dark),
        letter: identityLetter(mark.workspace.name),
        letterSize: size * LETTER_SCALE,
        letterInk: ON_IDENTITY,
        picture:
          mark.workspace.photo ??
          (pinned === undefined ? undefined : accountPictureAt(pinned, size * look.pixelRatio)),
      };
    }

    default:
      return {
        kind: PREVIEW_NODE.GLYPH,
        ...previewGlyph(glyph),
        ink: look.colors.TEXT_MUTED,
        size,
      };
  }
}
