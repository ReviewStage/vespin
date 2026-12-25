import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { ISSUE_STATE, type IssueState } from "@repo/features/github-repositories-wire";
import { INBOX_LINE, type InboxLineKind } from "@repo/features/inbox-list-model";
import {
  PULL_REQUEST_MARK_QUEUED,
  PULL_REQUEST_TONE,
  type PullRequestMarkState,
} from "@repo/features/pull-request-model";
import { GLYPH, type Glyph } from "./glyph.js";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";

type InboxLineLook = { readonly symbol: Glyph; readonly tone: StatusTone };

export const INBOX_LINE_LOOK = {
  [INBOX_LINE.DECIDE]: { symbol: GLYPH.DECIDE, tone: STATUS_TONE.ATTENTION },
  [INBOX_LINE.DO]: { symbol: GLYPH.DO, tone: STATUS_TONE.ATTENTION },
  [INBOX_LINE.ANSWER]: { symbol: GLYPH.ANSWER, tone: STATUS_TONE.ATTENTION },
  [INBOX_LINE.SETTLED]: { symbol: GLYPH.CHECK, tone: STATUS_TONE.COMPLETE },
  [INBOX_LINE.RESOLVED]: { symbol: GLYPH.RESOLVED, tone: STATUS_TONE.NEUTRAL },
  [INBOX_LINE.SAID]: undefined,
} as const satisfies Record<InboxLineKind, InboxLineLook | undefined>;

export const PULL_REQUEST_LOOK = {
  [PULL_REQUEST_STATE.OPEN]: {
    symbol: GLYPH.PULL_REQUEST,
    tone: PULL_REQUEST_TONE[PULL_REQUEST_STATE.OPEN],
  },
  [PULL_REQUEST_STATE.DRAFT]: {
    symbol: GLYPH.PULL_REQUEST_DRAFT,
    tone: PULL_REQUEST_TONE[PULL_REQUEST_STATE.DRAFT],
  },
  [PULL_REQUEST_STATE.MERGED]: {
    symbol: GLYPH.MERGED,
    tone: PULL_REQUEST_TONE[PULL_REQUEST_STATE.MERGED],
  },
  [PULL_REQUEST_STATE.CLOSED]: {
    symbol: GLYPH.PULL_REQUEST_CLOSED,
    tone: PULL_REQUEST_TONE[PULL_REQUEST_STATE.CLOSED],
  },
  [PULL_REQUEST_MARK_QUEUED]: {
    symbol: GLYPH.MERGED,
    tone: PULL_REQUEST_TONE[PULL_REQUEST_MARK_QUEUED],
  },
} as const satisfies Record<PullRequestMarkState, InboxLineLook>;

export const ISSUE_LOOK = {
  [ISSUE_STATE.OPEN]: { symbol: GLYPH.ISSUE_OPEN, tone: STATUS_TONE.COMPLETE },
  [ISSUE_STATE.CLOSED]: { symbol: GLYPH.ISSUE_CLOSED, tone: STATUS_TONE.MERGED },
  [ISSUE_STATE.NOT_PLANNED]: { symbol: GLYPH.ISSUE_NOT_PLANNED, tone: STATUS_TONE.NEUTRAL },
} as const satisfies Record<IssueState, InboxLineLook>;
