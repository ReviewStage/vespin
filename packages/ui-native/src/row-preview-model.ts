import { accountPictureAt, pinnedPictureUrl } from "@repo/features/account-picture";
import {
  AGENT_STATUS,
  type AgentPullRequest,
  type AgentStatus,
  CHECK_SUMMARY,
  type CheckSummary,
  PULL_REQUEST_STATE,
  type PullRequestState,
} from "@repo/features/agent-wire";
import { FIRING_MARK } from "@repo/features/automation-firing-mark";
import { filesWords } from "@repo/features/changed-files";
import { markersAsNames } from "@repo/features/file-marker";
import { agentGlyphState, agentStateWords, GLYPH_STATE } from "@repo/features/glyph-state";
import { type InboxThreadMessage, needsYouWords } from "@repo/features/inbox-list-model";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import {
  githubPageKey,
  type LinkStanding,
  PULL_REQUEST_MOMENT,
} from "@repo/features/link-standing-model";
import type { ManagerFace } from "@repo/features/manager-face";
import { MANAGER_CARD_WORDS, type ManagerCardCount } from "@repo/features/manager-overview-model";
import type { ModelProvider } from "@repo/features/models-wire";
import { cardTitle, plainWords } from "@repo/features/plain-words";
import {
  CHECK_SUMMARY_WORDS,
  pullRequestMarkLabel,
  pullRequestMarkState,
} from "@repo/features/pull-request-model";
import { TASK_STATUS_TONE, TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { CALL_KIND, CALL_WORDS, madeCallLine } from "@repo/features/turn-rows";
import { countWords } from "@repo/features/words";
import { identityLetter } from "@repo/features/workspace-tile";
import { Predicate } from "effect";
import { CHIP_MARK, type ChipMark } from "./chip-mark-model.js";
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
      return [item.line.verb, item.chip, item.line.subject]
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

const PREVIEW_LINES = { HEADING: 2, LINE: 2, MESSAGE: 3, STEP: 4 } as const;

const LINE_PART = " · ";

const PREVIEW_AGENTS = 4;

const AGENTS_WORDS = {
  HEAD: "Agents",
  MORE: (count: number) => `${count} more`,
} as const;

const ROW_PREVIEW = {
  THREAD: "thread",
  TASK: "task",
  AGENT: "agent",
  MANAGER: "manager",
  PULL_REQUEST: "pull-request",
} as const;

const PULL_REQUEST_WORDS = {
  CHECKS: (checks: CheckSummary) => `Checks ${CHECK_SUMMARY_WORDS[checks]}`,
  ADDED: (count: number) => `+${count}`,
  REMOVED: (count: number) => `\u2212${count}`,
  ACROSS: (files: number) => `across ${filesWords(files)}`,
  OPENED_BY: (login: string) => `Opened by ${login}`,
  BRANCHES: (base: string, head: string) => `${base} \u2190 ${head}`,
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
  readonly task?: PreviewTask | undefined;
  readonly model?: string | undefined;
  readonly runsOn: string;
  readonly runsOnGlyph?: Glyph | undefined;
  readonly step?: string | undefined;
  readonly waiting: number;
  readonly pullRequest?:
    | {
        readonly number: number;
        readonly state: PullRequestState;
        readonly queued?: true | undefined;
        readonly checks?: CheckSummary | undefined;
      }
    | undefined;
};

type ManagerPreviewFacts = {
  readonly name: string;
  readonly face: ManagerFace;
  readonly status: AgentStatus;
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
  readonly opener?: string | undefined;
  readonly openedAt?: number | undefined;
  readonly branches?: { readonly base: string; readonly head: string } | undefined;
};

export type RowPreview =
  | ({ readonly kind: typeof ROW_PREVIEW.THREAD } & ThreadPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.TASK } & TaskPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.AGENT } & AgentPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.MANAGER } & ManagerPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.PULL_REQUEST } & PullRequestPreviewFacts);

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

export type SyncedPullRequest = Pick<
  AgentPullRequest,
  "number" | "title" | "state" | "queued" | "checks" | "additions" | "deletions" | "author"
> & {
  readonly url?: string | undefined;
  readonly changedFiles?: number | undefined;
};

export function syncedPullRequestAt<Synced extends { readonly url?: string | undefined }>(
  synced: readonly Synced[],
  page: string,
): Synced | undefined {
  const asked = pullRequestAddressOf(page);

  if (asked === undefined) return undefined;
  const repository = asked.repository.toLowerCase();

  return synced.find((each) => {
    const held = each.url === undefined ? undefined : pullRequestAddressOf(each.url);

    return held?.number === asked.number && held.repository.toLowerCase() === repository;
  });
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
    opener: synced?.author ?? standing?.opener?.login,
    openedAt: when?.moment === PULL_REQUEST_MOMENT.OPENED ? when.at : undefined,
    branches: read?.branches,
  };
}

const PREVIEW_NODE = {
  COLUMN: "column",
  ROW: "row",
  WRAP: "wrap",
  PILL: "pill",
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

type PreviewGlyph = { readonly asset?: string | undefined; readonly system?: string | undefined };

export type PreviewNode =
  | {
      readonly kind: typeof PREVIEW_NODE.COLUMN | typeof PREVIEW_NODE.ROW;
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
    })
  | {
      readonly kind: typeof PREVIEW_NODE.WORKING;
      readonly ink: string;
      readonly side: number;
    }
  | {
      readonly kind: typeof PREVIEW_NODE.TILE;
      readonly size: number;
      readonly corner: number;
      readonly well: string;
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
    | "SURFACE"
    | "FILL_STRONG"
    | "TEXT"
    | "TEXT_BODY"
    | "TEXT_MUTED"
    | "ACCENT"
    | "ACCENT_TEXT"
    | "ACCENT_WASH"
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

function row(spacing: number, nodes: readonly (PreviewNode | undefined)[]): PreviewNode {
  return { kind: PREVIEW_NODE.ROW, spacing, nodes: nodes.filter((node) => node !== undefined) };
}

function chipRow(nodes: readonly (PreviewNode | undefined)[]): PreviewNode | undefined {
  const filled = nodes.filter((node) => node !== undefined);

  if (filled.length === 0) return undefined;

  return {
    kind: PREVIEW_NODE.WRAP,
    spacing: SPACE_OFF_GRID.S1_5,
    runSpacing: SPACE_OFF_GRID.S1_5,
    nodes: filled,
  };
}

function fieldChip(
  nodes: readonly (PreviewNode | undefined)[],
  look: PreviewLook,
): PreviewNode | undefined {
  const filled = nodes.filter((node) => node !== undefined);

  if (filled.length === 0) return undefined;

  return {
    kind: PREVIEW_NODE.PILL,
    spacing: GLYPH_GAP.COMPACT,
    paddingH: SPACE.S2,
    paddingV: SPACE.S1,
    corner: RADIUS.PILL,
    fill: look.colors.SURFACE,
    edge: look.colors.CHIP_EDGE,
    nodes: filled,
  };
}

function accentChip(
  nodes: readonly (PreviewNode | undefined)[],
  look: PreviewLook,
): PreviewNode | undefined {
  const filled = nodes.filter((node) => node !== undefined);

  if (filled.length === 0) return undefined;

  return {
    kind: PREVIEW_NODE.PILL,
    spacing: GLYPH_GAP.COMPACT,
    paddingH: SPACE.S2,
    paddingV: SPACE.S1,
    corner: RADIUS.PILL,
    fill: look.colors.ACCENT_WASH,
    edge: look.colors.ACCENT,
    nodes: filled,
  };
}

function entityChip(
  nodes: readonly (PreviewNode | undefined)[],
  look: PreviewLook,
): PreviewNode | undefined {
  const filled = nodes.filter((node) => node !== undefined);

  if (filled.length === 0) return undefined;

  return {
    kind: PREVIEW_NODE.PILL,
    spacing: GLYPH_GAP.COMPACT,
    paddingH: BADGE_INSET.HORIZONTAL,
    paddingV: BADGE_INSET.VERTICAL,
    corner: RADIUS.S,
    fill: look.colors.FILL_STRONG,
    nodes: filled,
  };
}

function chipLabel(
  words: PreviewWords,
  look: PreviewLook,
  options?: {
    readonly ink?: string | undefined;
    readonly weight?: "medium" | "semibold" | undefined;
    readonly digits?: boolean | undefined;
    readonly fixed?: boolean | undefined;
  },
): PreviewNode {
  return {
    kind: PREVIEW_NODE.TEXT,
    words,
    style: TYPE_ROLE.TAG,
    weight: options?.weight ?? "medium",
    ink: options?.ink ?? look.colors.TEXT_BODY,
    lines: 1,
    digits: options?.digits,
    fixed: options?.fixed,
  };
}

function chipGlyph(glyph: Glyph, ink: string, look: PreviewLook): PreviewNode {
  return {
    kind: PREVIEW_NODE.GLYPH,
    ...previewGlyph(glyph),
    ink,
    size: MARK_SIZE.INLINE_GLYPH * look.scale,
  };
}

function statusMark(status: TaskStatus, look: PreviewLook): PreviewNode {
  return chipGlyph(STATUS_MARK_SYMBOL[status], look.tone(TASK_STATUS_TONE[status]), look);
}

function toneGlyph(glyph: Glyph, tone: StatusTone, look: PreviewLook): PreviewNode {
  return chipGlyph(glyph, look.tone(tone), look);
}

function workingMark(look: PreviewLook): PreviewNode {
  return {
    kind: PREVIEW_NODE.WORKING,
    ink: look.colors.TEXT_MUTED,
    side: WORKING_SIDE * look.scale,
  };
}

function agentStateMark(status: AgentStatus, look: PreviewLook): PreviewNode | undefined {
  const state = agentGlyphState(status);

  if (state === GLYPH_STATE.WORKING) return workingMark(look);

  if (state === GLYPH_STATE.FAILED) return chipGlyph(GLYPH.FAILED, look.colors.DANGER, look);

  return undefined;
}

const NO_WELL = "#00000000";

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
      corner: 0,
      well: NO_WELL,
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
      corner: 0,
      well: NO_WELL,
      ink: look.colors.TEXT,
      mark: { asset: managerFaceAsset(face, false), side: size },
    };

  return {
    kind: PREVIEW_NODE.TILE,
    size,
    corner: size * TILE_ROUNDING,
    well: look.colors.WELL,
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
): PreviewNode {
  const pinned = pinnedPictureUrl(picture);

  return {
    kind: PREVIEW_NODE.FACE,
    size,
    corner: size / 2,
    hue: tileHue(name, look.dark),
    letter: identityLetter(name),
    letterSize: size * LETTER_SCALE,
    letterInk: ON_IDENTITY,
    picture: pinned === undefined ? undefined : accountPictureAt(pinned, size * look.pixelRatio),
  };
}

function taskChip(task: PreviewTask | undefined, look: PreviewLook): PreviewNode | undefined {
  if (task === undefined) return undefined;

  return entityChip(
    [
      task.status === undefined ? undefined : statusMark(task.status, look),
      chipLabel(task.name, look, { ink: look.colors.TEXT }),
    ],
    look,
  );
}

function statusChip(status: TaskStatus, look: PreviewLook): PreviewNode | undefined {
  return fieldChip([statusMark(status, look), chipLabel(TASK_STATUS_WORDS[status], look)], look);
}

function needsYouChip(count: number, look: PreviewLook): PreviewNode | undefined {
  if (count === 0) return undefined;

  return accentChip(
    [
      chipLabel(needsYouWords(count), look, {
        ink: look.colors.ACCENT_TEXT,
        weight: "semibold",
        digits: true,
      }),
    ],
    look,
  );
}

function agentStateChip(status: AgentStatus, look: PreviewLook): PreviewNode | undefined {
  const mark = agentStateMark(status, look);
  const words = agentStateWords(status);

  if (mark === undefined && words === undefined) return undefined;

  return fieldChip([mark, words === undefined ? undefined : chipLabel(words, look)], look);
}

function pullRequestBadgeChip(
  pullRequest: NonNullable<AgentPreviewFacts["pullRequest"]>,
  look: PreviewLook,
): PreviewNode | undefined {
  const checks = pullRequest.checks ?? CHECK_SUMMARY.NONE;

  const badge = pullRequestChipLook(
    pullRequest.queued === true
      ? { number: pullRequest.number, state: pullRequest.state, queued: true, checks }
      : { number: pullRequest.number, state: pullRequest.state, checks },
  );

  return entityChip(
    [
      toneGlyph(badge.glyph, badge.tone, look),
      chipLabel(badge.words, look, { ink: look.colors.TEXT, digits: true }),
      badge.after === undefined ? undefined : toneGlyph(badge.after.symbol, badge.after.tone, look),
    ],
    look,
  );
}

function heading(words: string, look: PreviewLook): PreviewNode {
  return {
    kind: PREVIEW_NODE.TEXT,
    words,
    style: TYPE_ROLE.PAGE_HEADING,
    weight: "semibold",
    ink: look.colors.TEXT,
    lines: PREVIEW_LINES.HEADING,
  };
}

function line(
  words: PreviewWords,
  look: PreviewLook,
  ink: string = look.colors.TEXT_MUTED,
): PreviewNode {
  return {
    kind: PREVIEW_NODE.TEXT,
    words,
    style: TYPE_ROLE.ROW_LINE,
    ink,
    lines: PREVIEW_LINES.LINE,
  };
}

function rule(look: PreviewLook): PreviewNode {
  return { kind: PREVIEW_NODE.RULE, ink: look.colors.CHIP_EDGE };
}

function body(
  words: string,
  lines: number | undefined,
  look: PreviewLook,
  style: PreviewTextStyle = TYPE_ROLE.ROW_TITLE,
): PreviewNode {
  return {
    kind: PREVIEW_NODE.TEXT,
    words,
    style,
    ink: look.colors.TEXT_BODY,
    lines,
  };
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
        style: TYPE_ROLE.ROW_LINE,
        weight: "semibold",
        ink: look.colors.TEXT,
        lines: 1,
      },
      {
        kind: PREVIEW_NODE.TEXT,
        words: [{ time: PREVIEW_TIME.SINCE, at: message.at }],
        style: TYPE_ROLE.TIME,
        ink: look.colors.TEXT_MUTED,
        digits: true,
        fixed: true,
      },
    ]),
    body(message.words, PREVIEW_LINES.MESSAGE, look, TYPE_ROLE.INBOX_PREVIEW),
  ]);
}

function agentNode(agent: PreviewAgent, look: PreviewLook): PreviewNode {
  return row(GLYPH_GAP.REGULAR, [
    agentTile(agent.harness, MARK_SIZE.WRITER, look),
    body(agent.name, 1, look),
    agentStateChip(agent.status, look),
  ]);
}

function threadNodes(
  facts: ThreadPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  return [
    taskChip(facts.task, look),
    heading(facts.title, look),
    facts.messages.length === 0 ? undefined : rule(look),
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
    heading(facts.name, look),
    chipRow([
      statusChip(facts.status, look),
      facts.taskKey === undefined
        ? undefined
        : entityChip(
            [chipLabel(facts.taskKey, look, { ink: look.colors.TEXT, digits: true })],
            look,
          ),
      facts.repository === undefined
        ? undefined
        : fieldChip(
            [
              chipGlyph(GLYPH.REPOSITORY, look.colors.TEXT_MUTED, look),
              chipLabel(facts.repository, look),
            ],
            look,
          ),
      needsYouChip(facts.needsYou, look),
    ]),
    ...(facts.agents.length === 0
      ? []
      : [
          rule(look),
          {
            kind: PREVIEW_NODE.TEXT,
            words: `${AGENTS_WORDS.HEAD} ${facts.agents.length}`,
            style: TYPE_ROLE.GROUP_HEADER,
            weight: "medium",
            ink: look.colors.TEXT_MUTED,
            digits: true,
          } as const,
          ...named.map((agent) => agentNode(agent, look)),
          more === 0 ? undefined : line(AGENTS_WORDS.MORE(more), look),
        ]),
  ];
}

function agentNodes(
  facts: AgentPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  return [
    taskChip(facts.task, look),
    row(SPACE_OFF_GRID.S2_5, [
      agentTile(facts.harness, MARK_SIZE.AVATAR, look, facts.face),
      heading(facts.name, look),
    ]),
    chipRow([
      agentStateChip(facts.status, look),
      facts.model === undefined ? undefined : fieldChip([chipLabel(facts.model, look)], look),
      facts.runsOn === ""
        ? undefined
        : fieldChip(
            [
              facts.runsOnGlyph === undefined
                ? undefined
                : chipGlyph(facts.runsOnGlyph, look.colors.TEXT_MUTED, look),
              chipLabel(facts.runsOn, look),
            ],
            look,
          ),
      facts.pullRequest === undefined ? undefined : pullRequestBadgeChip(facts.pullRequest, look),
      needsYouChip(facts.waiting, look),
    ]),
    ...(facts.step === undefined ? [] : [rule(look), body(facts.step, PREVIEW_LINES.STEP, look)]),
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

function countChip(count: ManagerCardCount, look: PreviewLook): PreviewNode | undefined {
  const waiting = count.label === MANAGER_CARD_WORDS.WAITING;
  const ink = waiting ? look.colors.ACCENT_TEXT : look.colors.TEXT_BODY;
  const pill = waiting ? accentChip : fieldChip;

  return pill(
    [
      chipLabel(String(count.count), look, { ink, weight: "semibold", digits: true, fixed: true }),
      chipLabel(count.label, look, { ink, weight: waiting ? "semibold" : "medium" }),
    ],
    look,
  );
}

function managerNodes(
  facts: ManagerPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  const { startedBy } = facts;

  return [
    row(SPACE_OFF_GRID.S2_5, [
      agentTile(undefined, MARK_SIZE.AVATAR, look, facts.face),
      heading(facts.name, look),
    ]),
    chipRow([
      fieldChip(
        [
          facts.archived ? undefined : agentStateMark(facts.status, look),
          chipLabel(managerStanding(facts), look),
        ],
        look,
      ),
      facts.model === undefined ? undefined : fieldChip([chipLabel(facts.model, look)], look),
    ]),
    startedBy === undefined
      ? undefined
      : line(
          timedLineOf([
            said(MANAGER_WORDS.STARTED_BY(startedBy.you ? MANAGER_WORDS.YOU : startedBy.name)),
            moment(PREVIEW_TIME.AGO, startedBy.at),
          ]),
          look,
        ),
    ...(facts.counts.length === 0
      ? []
      : [rule(look), chipRow(facts.counts.map((each) => countChip(each, look)))]),
  ];
}

function changedChip(
  lines: PullRequestPreviewFacts["lines"],
  files: number | undefined,
  look: PreviewLook,
): PreviewNode | undefined {
  if (lines === undefined)
    return files === undefined ? undefined : fieldChip([chipLabel(filesWords(files), look)], look);

  return fieldChip(
    [
      chipLabel(PULL_REQUEST_WORDS.ADDED(lines.additions), look, {
        ink: look.tone(STATUS_TONE.COMPLETE),
        digits: true,
        fixed: true,
      }),
      chipLabel(PULL_REQUEST_WORDS.REMOVED(lines.deletions), look, {
        ink: look.tone(STATUS_TONE.DANGER),
        digits: true,
        fixed: true,
      }),
      files === undefined
        ? undefined
        : chipLabel(PULL_REQUEST_WORDS.ACROSS(files), look, { ink: look.colors.TEXT_MUTED }),
    ],
    look,
  );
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
      ? chipGlyph(GLYPH.PULL_REQUEST, look.colors.TEXT_MUTED, look)
      : toneGlyph(mark.symbol, mark.tone, look);

  const prLabel =
    facts.title === undefined
      ? standing === undefined
        ? undefined
        : pullRequestMarkLabel(standing)
      : lineOf([facts.key, standing === undefined ? undefined : pullRequestMarkLabel(standing)]);

  const chips = chipRow([
    prLabel === undefined
      ? undefined
      : entityChip(
          [prGlyph, chipLabel(prLabel, look, { ink: look.colors.TEXT, digits: true })],
          look,
        ),
    checked === undefined || checks === undefined
      ? undefined
      : fieldChip(
          [
            toneGlyph(checked.symbol, checked.tone, look),
            chipLabel(PULL_REQUEST_WORDS.CHECKS(checks), look),
          ],
          look,
        ),
    changedChip(facts.lines, facts.files, look),
    branches === undefined
      ? undefined
      : fieldChip(
          [
            chipGlyph(GLYPH.BRANCH, look.colors.TEXT_MUTED, look),
            chipLabel(PULL_REQUEST_WORDS.BRANCHES(branches.base, branches.head), look),
          ],
          look,
        ),
  ]);

  const footer =
    opener === undefined
      ? undefined
      : line(
          timedLineOf([
            said(PULL_REQUEST_WORDS.OPENED_BY(opener)),
            moment(PREVIEW_TIME.AGO, open ? facts.openedAt : undefined),
          ]),
          look,
        );

  return [
    heading(facts.title ?? facts.key, look),
    chips,
    footer === undefined ? undefined : rule(look),
    footer,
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
          { words: PULL_REQUEST_HEARD.OPENED_BY(opener) },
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
  }
}

export function previewTree(preview: RowPreview, look: PreviewLook): PreviewTree {
  const nodes = nodesOf(preview, look);

  return {
    width: PREVIEW_WIDTH,
    padding: SPACE.S4,
    ground: look.colors.GROUND,
    root: column(SPACE_OFF_GRID.S2_5, nodes),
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
    case CHIP_MARK.GLYPH:
    case CHIP_MARK.MACHINE:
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
