import { folderAndName } from "@repo/features/changed-files";
import { type ChangesStripTab, STRIP_TAB_KIND } from "@repo/ui/tab-strip-model";
import { Predicate } from "effect";
import { ofPullRequest } from "./by-pull-request.js";
import {
  PULL_REQUEST_VIEW,
  PULL_REQUEST_VIEW_WORDS,
  type PullRequestPlace,
  type PushedPullRequestView,
} from "./task-tab-model.js";
import type { SidePanelControl, SidePanelTab } from "./use-side-panel.js";

type PanelShown = Pick<SidePanelControl, "open" | "tab" | "pullRequestViews">;

export interface PushedPullRequest {
  readonly tab: ChangesStripTab;
  readonly view: PushedPullRequestView;
  readonly file: string | undefined;
}

export function isChangesTab(tab: SidePanelTab | undefined): tab is ChangesStripTab {
  return tab !== undefined && !Predicate.isString(tab) && tab.kind === STRIP_TAB_KIND.CHANGES;
}

function shownPullRequest({ open, tab }: PanelShown): ChangesStripTab | undefined {
  return open && isChangesTab(tab) ? tab : undefined;
}

export function pushedPullRequest(panel: PanelShown): PushedPullRequest | undefined {
  const tab = shownPullRequest(panel);
  const place = tab === undefined ? undefined : ofPullRequest(panel.pullRequestViews, tab.changes);

  return tab === undefined || place === undefined || place.view === PULL_REQUEST_VIEW.CONVERSATION
    ? undefined
    : { tab, view: place.view, file: place.file };
}

export function overPushed(pushed: PushedPullRequest): PullRequestPlace {
  return {
    view: pushed.file === undefined ? PULL_REQUEST_VIEW.CONVERSATION : PULL_REQUEST_VIEW.FILES,
  };
}

const PULL_REQUEST_BACK = "Pull request";

export function pushedBack(pushed: PushedPullRequest): string {
  return pushed.file === undefined
    ? PULL_REQUEST_BACK
    : PULL_REQUEST_VIEW_WORDS[PULL_REQUEST_VIEW.FILES];
}

export type PhonePullRequestHead =
  | { readonly path: string }
  | { readonly title: string; readonly titleReplayMasked: boolean };

export function phonePullRequestHead(panel: PanelShown): PhonePullRequestHead | undefined {
  const tab = shownPullRequest(panel);

  if (tab === undefined) return undefined;
  const pushed = pushedPullRequest(panel);

  if (pushed === undefined) {
    return { path: `${tab.changes.repository} › #${tab.changes.number}` };
  }

  return pushed.file === undefined
    ? { title: PULL_REQUEST_VIEW_WORDS[pushed.view], titleReplayMasked: false }
    : { title: folderAndName(pushed.file).name, titleReplayMasked: true };
}
