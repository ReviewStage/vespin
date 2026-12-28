import { type ChangesStripTab, STRIP_TAB_KIND } from "@repo/ui/tab-strip-model";
import { Predicate } from "effect";
import { ofPullRequest } from "./by-pull-request.js";
import {
  PULL_REQUEST_VIEW,
  PULL_REQUEST_VIEW_WORDS,
  type PushedPullRequestView,
} from "./task-tab-model.js";
import type { SidePanelControl, SidePanelTab } from "./use-side-panel.js";

type PanelShown = Pick<SidePanelControl, "open" | "tab" | "pullRequestViews">;

export interface PushedPullRequest {
  readonly tab: ChangesStripTab;
  readonly view: PushedPullRequestView;
}

export function isChangesTab(tab: SidePanelTab | undefined): tab is ChangesStripTab {
  return tab !== undefined && !Predicate.isString(tab) && tab.kind === STRIP_TAB_KIND.CHANGES;
}

function shownPullRequest({ open, tab }: PanelShown): ChangesStripTab | undefined {
  return open && isChangesTab(tab) ? tab : undefined;
}

export function pushedPullRequest(panel: PanelShown): PushedPullRequest | undefined {
  const tab = shownPullRequest(panel);
  const view = tab === undefined ? undefined : ofPullRequest(panel.pullRequestViews, tab.changes);

  return tab === undefined || view === undefined || view === PULL_REQUEST_VIEW.CONVERSATION
    ? undefined
    : { tab, view };
}

export const PULL_REQUEST_BACK = "Pull request";

export type PhonePullRequestHead = { readonly path: string } | { readonly title: string };

export function phonePullRequestHead(panel: PanelShown): PhonePullRequestHead | undefined {
  const tab = shownPullRequest(panel);

  if (tab === undefined) return undefined;
  const pushed = pushedPullRequest(panel);

  return pushed === undefined
    ? { path: `${tab.changes.repository} › #${tab.changes.number}` }
    : { title: PULL_REQUEST_VIEW_WORDS[pushed.view] };
}
