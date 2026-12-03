/**
 * query-keys.ts -- the roots every TanStack Query key in the panel starts with.
 *
 * A key is an array, as the docs' Query Keys guide has it: its root from
 * `QUERY_ROOT` first, then the original ids it reads by, each an element of
 * its own (`[QUERY_ROOT.X, workspaceId, taskId]`), never a string built from
 * them. A read adds its root here, in the PR that moves it.
 *
 * Each read is declared once, as a `queryOptions` factory beside the surface
 * family that owns it, as the docs' Query Options guide shows: a function of
 * the ids that answers `queryOptions({ queryKey, queryFn, ... })`, which
 * `useQuery`, `setQueryData`, and `invalidateQueries` all take, so a key and
 * the data under it are typed together and never spelled twice. A `queryFn`
 * runs an Effect only through a runtime edge.
 */

import { TASK_REVISION_KEY_ROOT } from "@repo/features/task-wire";
import type { QueryClient } from "@tanstack/react-query";

/** The first element of every panel query key, one per read. */
export const QUERY_ROOT = {
  /** The web app's invitation page: the invitation its link names, as the signed-in session reads it. */
  INVITATION_OFFER: "invitation-offer",
  /** The web app's consent page: the client and account an OAuth authorization asks about. */
  CONSENT_REQUEST: "consent-request",
  /** The admin screens' reads and writes (`admin/admin-queries.ts`), each next keyed by its procedure. */
  ADMIN: "admin",
  HOST_PAIRING: "host-pairing",
  /** Settings › Cloud environment's Variables: a workspace's variables by name (`settings/environment-variables-section.tsx`). */
  WORKSPACE_ENVIRONMENT: "workspace-environment",
  /** Settings › Cloud environment's scripts: a workspace's install script and each repository's setup script (`settings/cloud-setup-sections.tsx`). */
  WORKSPACE_SANDBOX_SETUP: "workspace-sandbox-setup",
  /** A workspace's cloud sandbox size and the most it may choose (`workspace-sandbox-size.ts`). */
  WORKSPACE_SANDBOX_SIZE: "workspace-sandbox-size",
  /** A workspace's billing as its owners and admins read it (`billing.ts`). */
  WORKSPACE_BILLING: "workspace-billing",
  /** A workspace's usage this month by member: every member's to its owners and admins, the reader's own to a member (`billing.ts`). */
  WORKSPACE_BILLING_MEMBERS: "workspace-billing-members",
  /** A UTC month of a workspace's usage by day and member: every member's to its owners and admins, the reader's own to a member (`billing.ts`). */
  WORKSPACE_BILLING_DAILY: "workspace-billing-daily",
  /** A UTC month of a workspace's usage by repository and its most costly agents, read as an owner or admin or as a member (`billing.ts`). */
  WORKSPACE_BILLING_BREAKDOWN: "workspace-billing-breakdown",
  /** A UTC month of a workspace's tokens by member and model, read as an owner or admin or as a member (`billing.ts`). */
  WORKSPACE_BILLING_TOKENS: "workspace-billing-tokens",
  /** A UTC month of a workspace's coding agents started and pull requests merged, read as an owner or admin or as a member (`billing.ts`). */
  WORKSPACE_BILLING_ACTIVITY: "workspace-billing-activity",
  /** The machines of a workspace's members, as the `@` list offers them and a machine's chip names its owner (`tasks/workspace-machines.tsx`). */
  WORKSPACE_MACHINES: "workspace-machines",
  /** Settings › This Mac's computer use: the Mac's grants and the apps agents use without asking, as the host reads them through the helper. */
  COMPUTER_USE_STATUS: "computer-use-status",
  /** Under Instant surfaces, the schedule that asks the host's held computer use again every second while Settings shows it, by the account; it answers nothing drawn (`settings/computer-use-section.tsx`). */
  COMPUTER_USE_STATUS_ASKED: "computer-use-status-asked",
  /** Under Instant surfaces, the schedule that asks the host's held billing again while setup is awaited, by the workspace; it answers nothing drawn (`settings/billing-page.tsx`). */
  WORKSPACE_BILLING_SETUP_AWAITED: "workspace-billing-setup-awaited",
  /** The workspace's agents the composer's `@` list offers for the word typed, by the reader that reads them, where the word stands, and the words (`tasks/mention-picker.tsx`); held only while the list is drawn. */
  MENTION_AGENTS: "mention-agents",
  /** The apps on this Mac the composer's `@` list offers (`tasks/mac-apps.ts`). */
  COMPUTER_USE_APPS: "computer-use-apps",
  /** One app's icon on this Mac, by its bundle id or its name (`tasks/mac-apps.ts`). */
  COMPUTER_USE_APP_ICON: "computer-use-app-icon",
  /** A task's followers' machines, with where each stands, as a follower's card lists them (`tasks/following-chip.tsx`). */
  FOLLOWER_MACHINES: "follower-machines",
  /** A Manager's followers as its Settings › People lists them, by the Manager, each write's answer laid over it (`desktop/manager-people-section.tsx`). */
  MANAGER_FOLLOWERS: "manager-followers",
  /** One member's machines as their profile lists them, by the workspace and the member (`desktop/person-page.tsx`). */
  MEMBER_MACHINES: "member-machines",
  /** The apps the account's own machines always allow, as an agent's `@` lists them off the agent's Mac. */
  MACHINE_ALLOWED_APPS: "machine-allowed-apps",
  /** One app's icon as one of the account's own Macs answered it, by its bundle id, as a chip draws it off the Mac (`tasks/mac-apps.ts`). */
  MAC_APP_ICON_ASKED: "mac-app-icon-asked",
  /** The place New task's Runs on picked in this window over the account's last pick, until the account's moves (`tasks/runs-on.tsx`). */
  RUNS_ON_PICK: "runs-on-pick",
  INSTALLED_SKILL: "installed-skill",
  INSTALLED_SKILL_DRAFT: "installed-skill-draft",
  TASK_NEWEST_REVISION: "task-newest-revision",
  WORKSPACE_AGENTS: "workspace-agents",
  REPOSITORY_PATHS: "repository-paths",
  AGENT_PART: "agent-part",
  /** The window's one app-state document (`use-app-state.ts`'s `appStateQuery`), read by no id. */
  APP_STATE: "appState",
  /** A web page's preview for the card a plain link hangs, by the link's address (`tasks/link-preview-card.tsx`). */
  LINK_PREVIEW: "link-preview",
  /** A button an agent put in its reply, by the agent and the button (`tasks/reply-button-link.tsx`). */
  REPLY_BUTTON: "reply-button",
  PAGE_SOURCE: "page-source",
  CODE_COLORING: "code-coloring",
  /** The one-off reads asked as a reader acts (`tasks/agent-reads.ts`). */
  AGENT_PAGE: "agent-page",
  INBOX_ITEM_HOME: "inbox-item-home",
  TASK_BY_NUMBER: "task-by-number",
  AGENT_MESSAGES: "agent-messages",
  REPOSITORY_SKILLS: "repository-skills",
  PULL_REQUEST_CHANGES: "pull-request-changes",
  AGENT_TURN_CHANGES: "agent-turn-changes",
  /** A cloud agent's listening ports and its shared link, as a host that forwards none asks the service for them (`tasks/agent-forward.tsx`). */
  AGENT_PORTS: "agent-ports",
  AGENT_SHARED_PORT: "agent-shared-port",
  /** A cloud agent's shells and where its sandbox stands, as its Run button reads which run actions run (`tasks/run-actions-button.tsx`). */
  AGENT_SHELLS: "agent-shells",
  /** A local agent's run actions on this Mac and whether each runs, as its Run button and its run actions' Local tabs read them (`tasks/run-action-shells.tsx`). */
  MAC_RUN_ACTIONS: "mac-run-actions",
  /** What this Mac spends on the app, read every few seconds while the Resources popover stands open (`desktop/mac-resources.tsx`). */
  MAC_RESOURCES: "mac-resources",
  /** One version of a plan, as its version history draws it (`tasks/use-description-history.ts`). */
  TASK_REVISION: TASK_REVISION_KEY_ROOT,
  /** A picture the window reads (`picture-query.ts`'s `pictureQuery`), by what it belongs to and its id there. */
  PICTURE: "picture",
  /** Slack's names for every emoji, loaded as a Manager chat message's reaction picker first picks one (`tasks/manager-chat-reactions.tsx`). */
  SLACK_EMOJI: "slack-emoji",
  /** A person's page: how many of their tasks and agents the service counts, their newest read into the task list (`desktop/person-page.tsx`). */
  PERSON_PAGE: "person-page",
} as const;

/**
 * The roots read as the account signed in but not keyed by it, which the
 * window lets go of once that account changes (`forgetAccountReads`), so the
 * next account is never drawn what the last one read on a task both may
 * open. Note that a new root read as the account, and not keyed by it, joins
 * this list in the PR that adds it, because nothing else lets go of it.
 */
const ACCOUNT_SCOPED_ROOTS: ReadonlySet<unknown> = new Set<string>([
  QUERY_ROOT.WORKSPACE_AGENTS,
  QUERY_ROOT.PAGE_SOURCE,
  QUERY_ROOT.REPOSITORY_PATHS,
  QUERY_ROOT.AGENT_PART,
  QUERY_ROOT.TASK_NEWEST_REVISION,
  QUERY_ROOT.PULL_REQUEST_CHANGES,
  QUERY_ROOT.TASK_REVISION,
  QUERY_ROOT.INSTALLED_SKILL,
  QUERY_ROOT.INSTALLED_SKILL_DRAFT,
  QUERY_ROOT.HOST_PAIRING,
  QUERY_ROOT.WORKSPACE_ENVIRONMENT,
  QUERY_ROOT.WORKSPACE_SANDBOX_SETUP,
  QUERY_ROOT.WORKSPACE_SANDBOX_SIZE,
  QUERY_ROOT.WORKSPACE_BILLING,
  QUERY_ROOT.WORKSPACE_BILLING_MEMBERS,
  QUERY_ROOT.WORKSPACE_BILLING_DAILY,
  QUERY_ROOT.WORKSPACE_BILLING_BREAKDOWN,
  QUERY_ROOT.WORKSPACE_BILLING_TOKENS,
  QUERY_ROOT.WORKSPACE_BILLING_ACTIVITY,
  QUERY_ROOT.MACHINE_ALLOWED_APPS,
  QUERY_ROOT.MAC_APP_ICON_ASKED,
  QUERY_ROOT.WORKSPACE_MACHINES,
  QUERY_ROOT.PERSON_PAGE,
  QUERY_ROOT.MEMBER_MACHINES,
]);

/**
 * Lets go of every read the window took as the account signed in but keyed
 * by no account, as `forgetPictures` does its pictures: reset rather than
 * removed, so a place still drawing one reads it again as the account now
 * signed in rather than going on drawing the last one's answer.
 */
export function forgetAccountReads(client: QueryClient): Promise<void> {
  return client.resetQueries({ predicate: (query) => ACCOUNT_SCOPED_ROOTS.has(query.queryKey[0]) });
}
