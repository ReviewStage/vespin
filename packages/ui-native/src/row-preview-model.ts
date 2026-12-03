// row-preview-model.ts -- what a row's long press preview says, a thread's newest messages, a task's Overview at a glance, an agent's latest step, or a Manager's card, and the plain tree of words and marks the app's native module draws it from when the menu opens.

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
import { filesWords } from "@repo/features/changed-files";
import { markersAsNames } from "@repo/features/file-marker";
import {
  agentGlyphState,
  agentStateWords,
  GLYPH_STATE,
  GLYPH_STATE_WORDS,
} from "@repo/features/glyph-state";
import { type InboxThreadMessage, needsYouWords } from "@repo/features/inbox-list-model";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import {
  githubPageKey,
  type LinkStanding,
  PULL_REQUEST_MOMENT,
} from "@repo/features/link-standing-model";
import type { ManagerFace } from "@repo/features/manager-face";
import {
  MANAGER_CARD_WORDS,
  type ManagerCardCount,
  managerWorkingByDelegation,
} from "@repo/features/manager-overview-model";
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
import { CHIP_MARK, type ChipMark } from "./chip-mark-model.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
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
  HARNESS_MARK_ASSET,
  LETTER_SCALE,
  TILE_GLYPH_SCALE,
  TILE_MARK_SCALE,
  TILE_ROUNDING,
  WORKING_CELL,
  WORKING_DOTS,
  WORKING_INSET,
  WORKING_OPACITY,
  WORKING_PITCH,
  WORKING_SIDE,
  WORKING_TRACK,
} from "./mark-look.js";
import { CHECK_SUMMARY_LOOK } from "./pull-request-look.js";
import { STATUS_MARK_SYMBOL } from "./status-mark-model.js";
import type { BrandColors } from "./tokens/colors.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";
import { tileHue } from "./workspace-tile-model.js";

/** How many of a thread's newest messages its preview draws: enough to read where it stands at a glance, as Mail's preview shows a message's start. */
const PREVIEW_MESSAGES = 3;

/** What parts an answer's stamp from the words sent with it. */
const STAMP_PART = " · ";

/** One message as a thread's preview draws it: its writer, when, and its words on a line or two. */
export interface PreviewMessage {
  readonly id: string;
  readonly writer: string;
  /** Whether the agent wrote it, whose tile stands beside it rather than a member's face. */
  readonly agent: boolean;
  /** A member writer's sign-in picture, where one is known. */
  readonly picture?: string | undefined;
  /** The provider whose harness the agent writer runs in, whose mark its tile wears; none for a member, or where it is not known. */
  readonly harness?: ModelProvider | undefined;
  readonly at: number;
  readonly words: string;
}

/**
 * A thread's newest messages as its preview draws them, oldest first: each
 * said as plain words (`plainWords`), an answer's stamp before them ("Chose
 * 7 days · and say it in the docs"), and a message that says nothing in
 * words, a file sent alone, passed over.
 */
export function previewMessages(
  messages: readonly InboxThreadMessage[],
  pictureOf: (userId: string | undefined) => string | undefined = () => undefined,
  harness?: ModelProvider | undefined,
): readonly PreviewMessage[] {
  return messages
    .flatMap((message) => {
      // Note that a preview draws plain words, so a marker its message draws as its picture's chip is said as the picture's name.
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

/** An item's step as the preview says it, where it is one of the agent's own: its words, a call's line or the card it stands as, a worker's job, or a fold's summary. */
function stepOf(item: TranscriptItem): string | undefined {
  switch (item.kind) {
    case TRANSCRIPT_ITEM.WORDS:
      return plainWords(item.words);
    // Note that a call says its verb, then what its chip names, such as the agent it messaged, then its subject, joined as the panel's copy of a call's line joins them (`transcript-copy.ts`'s `drawnLead`).
    case TRANSCRIPT_ITEM.CALL:
      return [item.line.verb, item.chip, item.line.subject]
        .filter((words) => words !== undefined && words !== "")
        .join(" ");

    // Note that a worker says the worker's verb, then its task's first line after a colon, as the panel's card says a delegation (`latestActivity`), whatever its row names it by.
    case TRANSCRIPT_ITEM.WORKER: {
      const task = cardTitle(item.task);
      const { verb } = CALL_WORDS[CALL_KIND.WORKER];

      return task === "" ? verb : `${verb}: ${task}`;
    }

    case TRANSCRIPT_ITEM.FOLD:
      return item.summary;
    // Note that a card a call stands as alone says the call as its row would, its verb then what it showed or opened, since the call's own line is left out.
    case TRANSCRIPT_ITEM.PAGE:
      return `${madeCallLine(CALL_KIND.SHOW_PAGE).verb} ${item.title}`;
    case TRANSCRIPT_ITEM.PULL_REQUEST:
      return `${madeCallLine(CALL_KIND.OPEN_PULL_REQUEST).verb} ${item.title}`;
    // Note that a to-do list's row says how far the list has got after the call's verb, as its row does.
    case TRANSCRIPT_ITEM.TODOS:
      return `${CALL_WORDS[CALL_KIND.TODOS].verb} ${item.summary}`;
    // Note that a quiet notice, such as the conversation compacted, is no step of the agent's, so the step before it is said, as the panel's card passes it over (`latestActivity`).
    case TRANSCRIPT_ITEM.NOTICE:
      return undefined;
    // Note that what the agent thought is no step either, so the step before it is said, as the panel's card passes reasoning over (`latestActivity`).
    case TRANSCRIPT_ITEM.THOUGHT:
      return undefined;
    default:
      return undefined;
  }
}

/**
 * The agent's latest step, as the panel's card says one: its last words as
 * plain words, or its last call's line, a to-do list's how far it has got,
 * or the card a call stands as alone (a page it showed, a pull request it
 * opened), or the fold its last calls stand in; a line someone sent it,
 * what a call showed, and the line a working transcript ends on are passed
 * over. Nothing where it has done nothing yet.
 */
export function latestStep(items: readonly TranscriptItem[]): string | undefined {
  for (let at = items.length - 1; at >= 0; at -= 1) {
    const item = items[at];
    const step = item === undefined ? undefined : stepOf(item);

    if (step !== undefined && step !== "") return step;
  }

  return undefined;
}

/** How wide a preview stands: a phone's column less the system's margin, which an iPad keeps too, as a preview reads best at a phone's measure. */
const PREVIEW_WIDTH = 340;

/** How many lines a preview's words take before they are cut: a path's, a heading's, a line's, a message's, and a step's. */
const PREVIEW_LINES = { PATH: 1, HEADING: 2, LINE: 2, MESSAGE: 3, STEP: 4 } as const;

/** What parts the pieces of a preview's line. */
const LINE_PART = " · ";

/** How many agents a task's preview names before it counts the rest. */
const PREVIEW_AGENTS = 4;

/** What a task's preview heads its agents with, and counts those it leaves out as. */
const AGENTS_WORDS = {
  HEAD: "Agents",
  MORE: (count: number) => `${count} more`,
} as const;

/** What kind of row a preview glances at. */
const ROW_PREVIEW = {
  THREAD: "thread",
  TASK: "task",
  AGENT: "agent",
  MANAGER: "manager",
  PULL_REQUEST: "pull-request",
} as const;

/** What a pull request's preview says beside its facts, as the panel's card says them (`pull-request-card.tsx`). */
const PULL_REQUEST_WORDS = {
  CHECKS: (checks: CheckSummary) => `Checks ${CHECK_SUMMARY_WORDS[checks]}`,
  ADDED: (count: number) => `+${count}`,
  REMOVED: (count: number) => `\u2212${count}`,
  ACROSS: (files: number) => `across ${filesWords(files)}`,
  OPENED_BY: (login: string) => `Opened by ${login}`,
  BRANCHES: (base: string, head: string) => `${base} \u2190 ${head}`,
} as const;

/** What a pull request's preview is heard as, its card's lines in order, where VoiceOver reads the lifted card as one element. */
const PULL_REQUEST_HEARD = {
  CHECKS: (checks: CheckSummary) => `checks ${CHECK_SUMMARY_WORDS[checks]}`,
  LINES: (additions: number, deletions: number) =>
    `${countWords(additions, { one: "addition", many: "additions" })}, ${countWords(deletions, { one: "deletion", many: "deletions" })}`,
  ACROSS: (files: number) => `across ${filesWords(files)}`,
  OPENED_BY: (login: string) => `opened by ${login}`,
  BRANCHES: (base: string, head: string) => `${head} into ${base}`,
} as const;

/** What parts the pieces of what a preview is heard as. */
const HEARD_PART = ", ";

/** What a Manager's preview says of where it stands and who started it, as the panel's card says them. */
const MANAGER_WORDS = {
  ARCHIVED: "Archived",
  STARTED_BY: (by: string) => `Started by ${by}`,
  YOU: "you",
} as const;

/** A task as a preview's path names it: its name, after its status's ring where it has one. */
type PreviewTask = { readonly name: string; readonly status?: TaskStatus | undefined };

/** An agent as a task's preview names it: its tile, its name, and where it stands. */
export type PreviewAgent = {
  readonly id: string;
  readonly name: string;
  /** The provider whose harness it runs in, whose mark its tile wears; the hard hat where it is not known. */
  readonly harness?: ModelProvider | undefined;
  readonly status: AgentStatus;
};

/** What a thread's preview draws: its task's ring and name, its title as the thread's page heads it, and its newest messages (`previewMessages`). */
type ThreadPreviewFacts = {
  readonly title: string;
  readonly task?: PreviewTask | undefined;
  readonly messages: readonly PreviewMessage[];
};

/** What a task's preview draws: its status, key and repository over its name, how many of its threads need the reader, and its agents. */
type TaskPreviewFacts = {
  readonly name: string;
  readonly status: TaskStatus;
  readonly taskKey?: string | undefined;
  readonly repository?: string | undefined;
  /** How many of its threads wait on the reader; none said at none. */
  readonly needsYou: number;
  readonly agents: readonly PreviewAgent[];
};

/** What an agent's preview draws: its task, its tile and name, where it stands with its model and where it runs, its latest step, its pull request, and how many of its threads need the reader. */
type AgentPreviewFacts = {
  readonly name: string;
  /** The provider whose harness it runs in, whose mark its tile wears; the hard hat where it is not known. */
  readonly harness?: ModelProvider | undefined;
  /** A Manager's face, which stands in its tile's place; none for any other agent. */
  readonly face?: ManagerFace | undefined;
  readonly status: AgentStatus;
  readonly task?: PreviewTask | undefined;
  /** The model it runs on, as the panel's chip names it. */
  readonly model?: string | undefined;
  /** Where it runs: "Cloud", or the device's name. */
  readonly runsOn: string;
  /** Its latest step as one line; none before the app holds its transcript. */
  readonly step?: string | undefined;
  readonly waiting: number;
  readonly pullRequest?:
    | {
        readonly number: number;
        readonly state: PullRequestState;
        readonly queued?: true | undefined;
      }
    | undefined;
};

/**
 * What a Manager's preview draws, the panel's Manager card's facts: its
 * face and name, where it stands and since when with its model, who started
 * it, and the counts a Manager is for (`managerCardCounts`).
 */
type ManagerPreviewFacts = {
  readonly name: string;
  readonly face: ManagerFace;
  readonly status: AgentStatus;
  readonly archived: boolean;
  /** When the run it works on began, which its working time counts from; none where it rests, or where it is not known. */
  readonly runStartedAt?: number | undefined;
  /** When it last moved, which its standing at rest counts from. */
  readonly movedAt: number;
  /** The model it runs on, as the panel's chip names it. */
  readonly model?: string | undefined;
  /** The member who started it, "you" for the reader, and when; none where the card says no starter, as the panel's says none for the reader's own in a workspace of one. */
  readonly startedBy?:
    | { readonly name: string; readonly you: boolean; readonly at: number }
    | undefined;
  readonly counts: readonly ManagerCardCount[];
};

/**
 * What a pull request's preview draws, a chip's in a line of words: its key
 * and where it stands, its title, how its checks went, the lines and files
 * it changes, who opened it and when, and its branches, each only where the
 * app holds it, its key alone where it holds nothing.
 */
type PullRequestPreviewFacts = {
  /** Its repository's name and its number, `relay#128`. */
  readonly key: string;
  readonly title?: string | undefined;
  /** Where it stands; none where the app holds nothing of it. */
  readonly standing?:
    | { readonly state: PullRequestState; readonly queued?: true | undefined }
    | undefined;
  /** How its checks went, which only a task's agent's own pull request carries. */
  readonly checks?: CheckSummary | undefined;
  readonly lines?: { readonly additions: number; readonly deletions: number } | undefined;
  readonly files?: number | undefined;
  /** Who opened it, by their GitHub login. */
  readonly opener?: string | undefined;
  /** When it was opened, said only while it is open, since a merge's or a close's moment is not its opening. */
  readonly openedAt?: number | undefined;
  readonly branches?: { readonly base: string; readonly head: string } | undefined;
};

/** What a row's long press lifts over its menu, a glance at what the row opens, as the system's own apps lift one: a thread's, a task's, an agent's, a Manager's, or a pull request's chip's. */
export type RowPreview =
  | ({ readonly kind: typeof ROW_PREVIEW.THREAD } & ThreadPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.TASK } & TaskPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.AGENT } & AgentPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.MANAGER } & ManagerPreviewFacts)
  | ({ readonly kind: typeof ROW_PREVIEW.PULL_REQUEST } & PullRequestPreviewFacts);

/** A thread's preview: its task's ring and name, its title, and its newest messages, each under its writer and time, cut to a few lines, as Mail's preview shows the message a long press lifts. */
export function threadPreview(facts: ThreadPreviewFacts): RowPreview {
  return { kind: ROW_PREVIEW.THREAD, ...facts };
}

/** A task's preview, its Overview at a glance: its status, key and repository over its name, how many of its threads need the reader, and its agents, the first few named and the rest counted. */
export function taskPreview(facts: TaskPreviewFacts): RowPreview {
  return { kind: ROW_PREVIEW.TASK, ...facts };
}

/** An agent's preview: its task's ring and name, its tile and name as its page heads it, where it stands, its latest step where the app holds its transcript, its pull request, and how many of its threads need the reader. */
export function agentPreview(facts: AgentPreviewFacts): RowPreview {
  return { kind: ROW_PREVIEW.AGENT, ...facts };
}

/** A Manager's preview, its hover card on the panel at a glance: its face and name, where it stands and since when with its model, who started it, and under a rule how many of its threads wait on the reader, of its agents are at work, and of their pull requests are open. */
export function managerPreview(facts: ManagerPreviewFacts): RowPreview {
  return { kind: ROW_PREVIEW.MANAGER, ...facts };
}

/** A pull request one of a task's agents opened, as the task's rows hold it, which alone says how its checks went; its files and its page where they are held. */
export type SyncedPullRequest = Pick<
  AgentPullRequest,
  "number" | "title" | "state" | "queued" | "checks" | "additions" | "deletions" | "author"
> & {
  readonly url?: string | undefined;
  readonly changedFiles?: number | undefined;
};

/** The one of a task's agents' pull requests a GitHub page names, by its repository and number, whatever its address adds after them; none where none does. */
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

/**
 * The preview a pull request's chip lifts, as the panel's card fills its
 * parts (`pull-request-card.tsx`): what the task's agent's own pull request
 * says where one of its agents opened it, which alone says how its checks
 * went; what GitHub answered of its page for the rest; and the title its
 * link was written with where neither names one. Its key alone, from its
 * address, where the app holds nothing, so a hold lifts at once rather than
 * waiting on a read. None for a page that is no pull request's.
 */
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

/** What a node of a preview's tree is: a column or a row of nodes, words, a glyph, the working mark, an agent's tile, a person's face, or a hairline. */
const PREVIEW_NODE = {
  COLUMN: "column",
  ROW: "row",
  TEXT: "text",
  GLYPH: "glyph",
  WORKING: "working",
  TILE: "tile",
  FACE: "face",
  RULE: "rule",
} as const;

/**
 * How a moment among a preview's words is said, by the native module as the
 * menu opens, from the moment it opens (`SinceWords` in `RowTime.swift`, the
 * same words as `@repo/features/time-format`'s): a row's few letters, "5m"
 * (`sinceText`), a line's words, "5m ago" (`agoText`), or how long a run has
 * gone, "1m 12s" (`workingTime`), or as VoiceOver hears an age, "3 hours
 * ago" (`sinceHeard`). Note that the tree carries the moment
 * rather than its words, because a row hands its tree over only as it draws,
 * and a row no longer draws again as the minute turns.
 */
const PREVIEW_TIME = {
  SINCE: "since",
  AGO: "ago",
  RUNNING: "running",
  HEARD: "heard",
} as const;

/** A piece of a preview's words: words as they stand, or a moment said as `time` says it. */
type PreviewPiece =
  | { readonly words: string }
  | { readonly time: (typeof PREVIEW_TIME)[keyof typeof PREVIEW_TIME]; readonly at: number };

/** What a preview's text says: its words, or the pieces of a line among which a moment stands, which the native module says and joins as the menu opens. */
type PreviewWords = string | readonly PreviewPiece[];

/** A text style a preview's words and glyphs stand at, SwiftUI's own by its name. */
type PreviewTextStyle = (typeof TYPE_ROLE)[keyof typeof TYPE_ROLE];

/** A glyph by the asset catalog's name or an SF Symbol's. */
type PreviewGlyph = { readonly asset?: string | undefined; readonly system?: string | undefined };

/**
 * One node of a preview's tree, each holding what the native module needs to
 * draw it, its inks resolved and its sizes
 * scaled: a column, leading, or a row, centered, of nodes `spacing` apart;
 * words at a text style, cut to `lines`; a glyph at a text style or a size;
 * the working mark's grid; an agent's tile; a person's face, their photo or
 * their letter on their hue; or a hairline.
 */
export type PreviewNode =
  | {
      readonly kind: typeof PREVIEW_NODE.COLUMN | typeof PREVIEW_NODE.ROW;
      readonly spacing: number;
      readonly nodes: readonly PreviewNode[];
    }
  | {
      readonly kind: typeof PREVIEW_NODE.TEXT;
      readonly words: PreviewWords;
      readonly style: PreviewTextStyle;
      readonly weight?: "semibold" | "medium" | undefined;
      readonly ink: string;
      readonly lines?: number | undefined;
      /** Whether its figures stand tabular, as a time's do. */
      readonly digits?: boolean | undefined;
      /** Whether it keeps its whole width, as a time beside a name does. */
      readonly fixed?: boolean | undefined;
    }
  | (PreviewGlyph & {
      readonly kind: typeof PREVIEW_NODE.GLYPH;
      readonly ink: string;
      readonly style?: PreviewTextStyle | undefined;
      readonly size?: number | undefined;
      /** Whether its asset is a picture drawn in its own colors to the size, as a file's type icon, rather than a symbol in the ink. */
      readonly original?: boolean | undefined;
    })
  | {
      readonly kind: typeof PREVIEW_NODE.WORKING;
      readonly ink: string;
      /** Its side, a cell's, a step from one cell to the next, and the grid's inset from its corner, each scaled. */
      readonly side: number;
      readonly cell: number;
      readonly pitch: number;
      readonly inset: number;
      readonly track: readonly (readonly [number, number])[];
      readonly dots: readonly { readonly restsOn: number; readonly tail: boolean }[];
      readonly opacity: { readonly track: number; readonly tail: number; readonly lead: number };
    }
  | {
      readonly kind: typeof PREVIEW_NODE.TILE;
      readonly size: number;
      readonly corner: number;
      readonly well: string;
      readonly ink: string;
      /** The harness's mark, at `side`; the hard hat's glyph at its size where the harness is not known. */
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
      /** The photo's address, asked for at the size it is drawn; their letter alone where none is given, or where it cannot be read. */
      readonly picture?: string | undefined;
      /** The hairline its letter's ground stands inside, such as an emoji face's in the light; none where none is given. */
      readonly edge?: string | undefined;
    }
  | { readonly kind: typeof PREVIEW_NODE.RULE; readonly ink: string };

/** A preview's tree: its width, its inset, its ground, its nodes in a column, and what it is heard as where its card stands as one element. */
export type PreviewTree = {
  readonly width: number;
  readonly padding: number;
  readonly ground: string;
  readonly root: PreviewNode;
  /** Its card's lines in order, as VoiceOver hears it where the lifted card is one element, such as a held chip's (`ContextMenuView`); none where each line is heard on its own. */
  readonly heard?: PreviewWords | undefined;
};

/** What a preview is drawn in: the theme's inks, a status tone's, the reader's text scale for marks drawn at a size of their own (`useScaledSize`), whether the theme is dark, and the screen's pixel ratio a photo is asked for at. */
export type PreviewLook = {
  readonly colors: Pick<
    BrandColors,
    "GROUND" | "TEXT" | "TEXT_BODY" | "TEXT_MUTED" | "ACCENT_TEXT" | "CHIP_EDGE" | "WELL" | "DANGER"
  >;
  readonly tone: (tone: StatusTone) => string;
  readonly scale: number;
  readonly dark: boolean;
  readonly pixelRatio: number;
};

/** The pieces of a line that say something, joined. */
function lineOf(parts: readonly (string | undefined)[]): string {
  return parts.filter((part) => part !== undefined && part !== "").join(LINE_PART);
}

/** Words as a line's piece; none where they say nothing. */
function said(words: string | undefined): readonly PreviewPiece[] | undefined {
  return words === undefined || words === "" ? undefined : [{ words }];
}

/** A moment as a line's piece, said as `time` says it; none where the moment is not known. */
function moment(
  time: (typeof PREVIEW_TIME)[keyof typeof PREVIEW_TIME],
  at: number | undefined,
): readonly PreviewPiece[] | undefined {
  return at === undefined ? undefined : [{ time, at }];
}

/** The pieces of a line that say something, joined as `lineOf` joins its words, a moment among them kept for the native module to say. */
function timedLineOf(
  parts: readonly (readonly PreviewPiece[] | undefined)[],
): readonly PreviewPiece[] {
  return parts
    .filter((part) => part !== undefined)
    .flatMap((part, index) => (index === 0 ? part : [{ words: LINE_PART }, ...part]));
}

/** A glyph by its catalog's name or the system's. */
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

/** A task's status as its ring, in its tone's ink, at the scaled glyph size, as `TaskStatusMark` draws it. */
function statusMark(status: TaskStatus, look: PreviewLook): PreviewNode {
  return {
    kind: PREVIEW_NODE.GLYPH,
    ...previewGlyph(STATUS_MARK_SYMBOL[status]),
    ink: look.tone(TASK_STATUS_TONE[status]),
    size: MARK_SIZE.GLYPH * look.scale,
  };
}

/** A glyph in a tone's ink at a text style's size, as `ToneGlyph` draws it. */
function toneGlyph(
  glyph: Glyph,
  tone: StatusTone,
  style: PreviewTextStyle,
  look: PreviewLook,
): PreviewNode {
  return { kind: PREVIEW_NODE.GLYPH, ...previewGlyph(glyph), ink: look.tone(tone), style };
}

/** The working mark, two pixels standing mid-chase round a 3×3 grid, its side scaled, as `WorkingMark` draws it. */
function workingMark(look: PreviewLook): PreviewNode {
  return {
    kind: PREVIEW_NODE.WORKING,
    ink: look.colors.TEXT_MUTED,
    side: WORKING_SIDE * look.scale,
    cell: WORKING_CELL * look.scale,
    pitch: WORKING_PITCH * look.scale,
    inset: WORKING_INSET * look.scale,
    track: WORKING_TRACK,
    dots: WORKING_DOTS,
    opacity: {
      track: WORKING_OPACITY.TRACK,
      tail: WORKING_OPACITY.TAIL,
      lead: WORKING_OPACITY.LEAD,
    },
  };
}

/** An agent's mark as a preview's line leads with it: the working mark while it works, the alert where it failed, nothing at rest. */
function agentStateMark(status: AgentStatus, look: PreviewLook): PreviewNode | undefined {
  const state = agentGlyphState(status);

  if (state === GLYPH_STATE.WORKING) return workingMark(look);

  if (state === GLYPH_STATE.FAILED)
    return {
      kind: PREVIEW_NODE.GLYPH,
      ...previewGlyph(GLYPH.FAILED),
      ink: look.colors.DANGER,
      style: TYPE_ROLE.TIME,
    };

  return undefined;
}

/** A tile with no well, so a Manager's face, which draws its own body, stands on the preview's ground alone. */
const NO_WELL = "#00000000";

/** An agent's tile, its harness's mark on the brand's well, or the hard hat where the harness is not known, as `AgentTile` draws it; a Manager's face in its place, at rest, as its row wears it: its character's picture (`managerFaceAsset`) or its emoji on its disc. */
function agentTile(
  harness: ModelProvider | undefined,
  size: number,
  look: PreviewLook,
  face?: ManagerFace | undefined,
): PreviewNode {
  const glyph = face === undefined ? undefined : managerFaceGlyph(face);

  // Note that a Lucide face stands bare in its color's ink on the preview's ground, as its row draws it.
  if (face !== undefined && glyph !== undefined)
    return {
      kind: PREVIEW_NODE.TILE,
      size,
      corner: 0,
      well: NO_WELL,
      ink: managerFaceInk(face, look.dark, look.colors.TEXT),
      glyph: { ...previewGlyph(glyph), size: size * MANAGER_FACE_GLYPH_SCALE },
    };

  // Note that an emoji face stands on its disc as a person's letter stands on their hue, so it is drawn as a face's letter.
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

/** A person's face, their photo where one is given and their letter on their name's hue otherwise, as `Avatar` draws it. */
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

/** A preview's path over its heading: a mark and small muted words, as a pushed page's bar names its path. */
function path(mark: PreviewNode | undefined, words: string, look: PreviewLook): PreviewNode {
  return row(GLYPH_GAP.REGULAR, [
    mark,
    {
      kind: PREVIEW_NODE.TEXT,
      words,
      style: TYPE_ROLE.ROW_LINE,
      ink: look.colors.TEXT_MUTED,
      lines: PREVIEW_LINES.PATH,
    },
  ]);
}

/** A task's path, its ring and name; none for a row with no task. */
function taskPath(task: PreviewTask | undefined, look: PreviewLook): PreviewNode | undefined {
  if (task === undefined) return undefined;

  return path(
    task.status === undefined ? undefined : statusMark(task.status, look),
    task.name,
    look,
  );
}

/** A preview's heading, as the page it opens heads itself: 20 pt semibold. */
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

/** A preview's line, in the row line's style, in an ink, the muted one where none is given. */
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

/** A preview's hairline between its head and what follows, in the rows' own edge ink. */
function rule(look: PreviewLook): PreviewNode {
  return { kind: PREVIEW_NODE.RULE, ink: look.colors.CHIP_EDGE };
}

/** Words in a row's title style and the body's ink, cut to `lines`, as a message's or a step's words stand. */
function body(words: string, lines: number | undefined, look: PreviewLook): PreviewNode {
  return {
    kind: PREVIEW_NODE.TEXT,
    words,
    style: TYPE_ROLE.ROW_TITLE,
    ink: look.colors.TEXT_BODY,
    lines,
  };
}

/** One message of a thread's preview: its writer's tile or face and name, its time, and its words under them. */
function messageNode(message: PreviewMessage, look: PreviewLook): PreviewNode {
  return column(SPACE.TIGHT, [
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
    body(message.words, PREVIEW_LINES.MESSAGE, look),
  ]);
}

/** One agent among a task's preview's: its tile, its name, and its mark and the word for where it stands. */
function agentNode(agent: PreviewAgent, look: PreviewLook): PreviewNode {
  const words = agentStateWords(agent.status);

  return row(GLYPH_GAP.REGULAR, [
    agentTile(agent.harness, MARK_SIZE.WRITER, look),
    body(agent.name, 1, look),
    agentStateMark(agent.status, look),
    words === undefined ? undefined : line(words, look),
  ]);
}

/** A thread's preview's nodes. */
function threadNodes(
  facts: ThreadPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  return [
    taskPath(facts.task, look),
    heading(facts.title, look),
    facts.messages.length === 0 ? undefined : rule(look),
    ...facts.messages.map((message) => messageNode(message, look)),
  ];
}

/** A task's preview's nodes. */
function taskNodes(
  facts: TaskPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  const named = facts.agents.slice(0, PREVIEW_AGENTS);
  const more = facts.agents.length - named.length;

  return [
    path(
      statusMark(facts.status, look),
      lineOf([TASK_STATUS_WORDS[facts.status], facts.taskKey, facts.repository]),
      look,
    ),
    heading(facts.name, look),
    facts.needsYou === 0
      ? undefined
      : line(needsYouWords(facts.needsYou), look, look.colors.ACCENT_TEXT),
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

/** An agent's preview's nodes. */
function agentNodes(
  facts: AgentPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  const pull =
    facts.pullRequest === undefined
      ? undefined
      : PULL_REQUEST_LOOK[pullRequestMarkState(facts.pullRequest)];

  return [
    taskPath(facts.task, look),
    row(SPACE.ROW, [
      agentTile(facts.harness, MARK_SIZE.AVATAR, look, facts.face),
      heading(facts.name, look),
    ]),
    row(GLYPH_GAP.COMPACT, [
      agentStateMark(facts.status, look),
      line(lineOf([agentStateWords(facts.status), facts.model, facts.runsOn]), look),
    ]),
    ...(facts.step === undefined ? [] : [rule(look), body(facts.step, PREVIEW_LINES.STEP, look)]),
    facts.pullRequest === undefined || pull === undefined
      ? undefined
      : row(GLYPH_GAP.COMPACT, [
          toneGlyph(pull.symbol, pull.tone, TYPE_ROLE.ROW_LINE, look),
          line(`#${facts.pullRequest.number}`, look),
        ]),
    facts.waiting === 0
      ? undefined
      : line(needsYouWords(facts.waiting), look, look.colors.ACCENT_TEXT),
  ];
}

/**
 * Where a Manager stands as its preview's line says it, as the panel's card's
 * corner does: archived; at work for how long its run has gone; failed or
 * stopped, then how long ago it last moved; and else idle, waiting on its
 * chat, since how long ago.
 */
function managerStanding(facts: ManagerPreviewFacts, delegated: boolean): readonly PreviewPiece[] {
  if (facts.archived) return [{ words: MANAGER_WORDS.ARCHIVED }];

  if (delegated) return [{ words: GLYPH_STATE_WORDS[GLYPH_STATE.WORKING] }];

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

/** One count of a Manager's preview: its figure, then its label, in copper where it waits on the reader, as a count of what needs you is. */
function countNode(count: ManagerCardCount, look: PreviewLook): PreviewNode {
  const ink =
    count.label === MANAGER_CARD_WORDS.WAITING ? look.colors.ACCENT_TEXT : look.colors.TEXT_BODY;

  return row(SPACE.TIGHT + 2, [
    {
      kind: PREVIEW_NODE.TEXT,
      words: String(count.count),
      style: TYPE_ROLE.ROW_TITLE,
      weight: "semibold",
      ink,
      digits: true,
      fixed: true,
    },
    { kind: PREVIEW_NODE.TEXT, words: count.label, style: TYPE_ROLE.ROW_TITLE, ink, lines: 1 },
  ]);
}

/** A Manager's preview's nodes, an agent's head and state line over who started it and its counts. */
function managerNodes(
  facts: ManagerPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  const { startedBy } = facts;
  const delegated = managerWorkingByDelegation(facts.status, facts.counts);

  return [
    row(SPACE.ROW, [
      agentTile(undefined, MARK_SIZE.AVATAR, look, facts.face),
      heading(facts.name, look),
    ]),
    row(SPACE.TIGHT + 2, [
      facts.archived
        ? undefined
        : agentStateMark(delegated ? AGENT_STATUS.RUNNING : facts.status, look),
      line(timedLineOf([managerStanding(facts, delegated), said(facts.model)]), look),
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
      : [rule(look), ...facts.counts.map((each) => countNode(each, look))]),
  ];
}

/** The lines a pull request adds and removes, in green and red, then across how many files, muted; or its files alone where its lines are not known. */
function changedNode(
  lines: PullRequestPreviewFacts["lines"],
  files: number | undefined,
  look: PreviewLook,
): PreviewNode | undefined {
  if (lines === undefined) return files === undefined ? undefined : line(filesWords(files), look);

  const count = (words: string, ink: string): PreviewNode => ({
    kind: PREVIEW_NODE.TEXT,
    words,
    style: TYPE_ROLE.ROW_LINE,
    ink,
    digits: true,
    fixed: true,
  });

  return row(SPACE.TIGHT, [
    count(PULL_REQUEST_WORDS.ADDED(lines.additions), look.tone(STATUS_TONE.COMPLETE)),
    count(PULL_REQUEST_WORDS.REMOVED(lines.deletions), look.tone(STATUS_TONE.DANGER)),
    files === undefined ? undefined : line(PULL_REQUEST_WORDS.ACROSS(files), look),
  ]);
}

/**
 * A pull request's preview's nodes: its mark for where it stands and its key
 * and state's word as its path, `relay#128 · Open`, the pull request glyph
 * muted where it is not known; its title as the heading; and under a rule
 * its checks while it may still merge, the lines and files it changes, who
 * opened it, and its branches, `main ← topic`, as GitHub writes them.
 */
function pullRequestNodes(
  facts: PullRequestPreviewFacts,
  look: PreviewLook,
): readonly (PreviewNode | undefined)[] {
  const { standing, checks, opener, branches } = facts;

  const mark =
    standing === undefined ? undefined : PULL_REQUEST_LOOK[pullRequestMarkState(standing)];

  const open =
    standing?.state === PULL_REQUEST_STATE.OPEN || standing?.state === PULL_REQUEST_STATE.DRAFT;

  // Note that checks are said only while it may still merge, as the panel's card says them, and none where none ran.
  const checked =
    !open || checks === undefined || checks === CHECK_SUMMARY.NONE
      ? undefined
      : CHECK_SUMMARY_LOOK[checks];

  const details = [
    checked === undefined || checks === undefined
      ? undefined
      : row(GLYPH_GAP.COMPACT, [
          toneGlyph(checked.symbol, checked.tone, TYPE_ROLE.ROW_LINE, look),
          line(PULL_REQUEST_WORDS.CHECKS(checks), look),
        ]),
    changedNode(facts.lines, facts.files, look),
    opener === undefined
      ? undefined
      : line(
          timedLineOf([
            said(PULL_REQUEST_WORDS.OPENED_BY(opener)),
            moment(PREVIEW_TIME.AGO, open ? facts.openedAt : undefined),
          ]),
          look,
        ),
    branches === undefined
      ? undefined
      : line(PULL_REQUEST_WORDS.BRANCHES(branches.base, branches.head), look),
  ].filter((node) => node !== undefined);

  return [
    path(
      mark === undefined
        ? {
            kind: PREVIEW_NODE.GLYPH,
            ...previewGlyph(GLYPH.PULL_REQUEST),
            ink: look.colors.TEXT_MUTED,
            style: TYPE_ROLE.ROW_LINE,
          }
        : toneGlyph(mark.symbol, mark.tone, TYPE_ROLE.ROW_LINE, look),
      lineOf([facts.key, standing === undefined ? undefined : pullRequestMarkLabel(standing)]),
      look,
    ),
    facts.title === undefined ? undefined : heading(facts.title, look),
    details.length === 0 ? undefined : rule(look),
    ...details,
  ];
}

/** The pieces of what a preview is heard as that say something, each part set apart by a comma, a moment among them kept for the native module to say. */
function heardOf(parts: readonly (readonly PreviewPiece[] | undefined)[]): readonly PreviewPiece[] {
  return parts
    .filter((part) => part !== undefined)
    .flatMap((part, index) => (index === 0 ? part : [{ words: HEARD_PART }, ...part]));
}

/**
 * What a pull request's preview is heard as, its card's lines in order:
 * "relay#128, Open, Invite a teammate by email, checks passing, 412
 * additions, 37 deletions across 14 files, opened by ada 3 hours ago,
 * agent/invite-by-email into main", each part only where its line stands.
 */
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

/** A preview's nodes, by the kind of row it glances at. */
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

/**
 * A preview as the native module draws it when the menu opens: on the
 * brand's ground, padded to the screen's
 * edge, at a phone's width, its nodes in a column, each with its inks
 * resolved and its marks' sizes scaled by the reader's text size.
 */
export function previewTree(preview: RowPreview, look: PreviewLook): PreviewTree {
  const nodes = nodesOf(preview, look);

  return {
    width: PREVIEW_WIDTH,
    padding: SPACE.EDGE,
    ground: look.colors.GROUND,
    root: column(SPACE.ROW, nodes),
    heard: preview.kind === ROW_PREVIEW.PULL_REQUEST ? pullRequestHeard(preview) : undefined,
  };
}

/**
 * The mark a suggestion's row leads with, as the native list draws it: the
 * entity's own mark, as the chip a pick writes leads with it (a person's
 * face, an agent's harness tile, a Manager's face, a status ring, an ask's
 * or a machine's glyph in its tone, a file's type icon in its own colors), else its kind's glyph in the muted
 * ink, each at the scaled glyph size, as `SuggestionMark` draws it.
 */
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
    default:
      return {
        kind: PREVIEW_NODE.GLYPH,
        ...previewGlyph(glyph),
        ink: look.colors.TEXT_MUTED,
        size,
      };
  }
}
