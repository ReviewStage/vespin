import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import {
  PULL_REQUEST_MARK_QUEUED,
  type PullRequestMarkState,
} from "@repo/features/pull-request-model";
import {
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
} from "../icons/icons.js";

export const PULL_REQUEST_GLYPH = {
  [PULL_REQUEST_STATE.OPEN]: GitPullRequestIcon,
  [PULL_REQUEST_STATE.DRAFT]: GitPullRequestDraftIcon,
  [PULL_REQUEST_STATE.MERGED]: GitMergeIcon,
  [PULL_REQUEST_STATE.CLOSED]: GitPullRequestClosedIcon,
  [PULL_REQUEST_MARK_QUEUED]: GitMergeIcon,
} as const satisfies Record<PullRequestMarkState, typeof GitMergeIcon>;
