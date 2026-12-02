import { Schema as EffectSchema } from "effect";
import type { InboxFields } from "./inbox-digest.js";
import {
  holderWorkspaceId,
  type InboxAnyHolder,
  type InboxListed,
  inboxMemberName,
  inboxPreview,
} from "./inbox-list-model.js";
import { iosAppRouteOf, iosPullRequestRoute } from "./ios-app-links.js";
import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  linkWorkspaceStep,
  type ReadLink,
  readLink,
  taskLinkStep,
} from "./link-grammar.js";
import { LINK_ORIGIN } from "./link-home.js";
import { cardTitle } from "./plain-words.js";
import { TASK_STATUS_WORDS } from "./task-standing-words.js";
import type { TaskSummary } from "./task-wire.js";
import type { Workspace } from "./workspace-wire.js";

export const SPOTLIGHT_DOMAIN = {
  TASK: "task",
  THREAD: "thread",
} as const;

type SpotlightDomain = (typeof SPOTLIGHT_DOMAIN)[keyof typeof SPOTLIGHT_DOMAIN];

const SUMMARY_PART = " · ";

export interface IosActivity {
  readonly title: string;
  readonly webpageUrl: string;
  readonly pullRequest?: number;
}

export interface SpotlightItem {
  readonly id: string;
  readonly domain: SpotlightDomain;
  readonly title: string;
  readonly summary: string;
}

export interface ContinuedActivity {
  readonly link: string;
  readonly pullRequest?: number;
}

export interface SpotlightChanges {
  readonly index: readonly SpotlightItem[];
  readonly remove: readonly string[];
}

function agentPlace(agentId: string, taskId: string | undefined): LinkDestination {
  return taskId === undefined
    ? { kind: LINK_DESTINATION.AGENT, agentId }
    : { kind: LINK_DESTINATION.AGENT, taskId: taskId, agentId };
}

export function threadActivity(
  listed: { readonly holder: InboxAnyHolder; readonly item: InboxFields },
  workspaces: readonly Workspace[],
): IosActivity {
  const { holder, item } = listed;
  const step = linkWorkspaceStep(holderWorkspaceId(holder), workspaces);

  return {
    title: cardTitle(item.title),
    webpageUrl: linkOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: item.id }, step),
  };
}

export function taskActivity(
  task: Pick<TaskSummary, "id" | "name" | "workspaceId">,
  workspaces: readonly Workspace[],
): IosActivity {
  const step = linkWorkspaceStep(task.workspaceId, workspaces);

  return {
    title: task.name,
    webpageUrl: linkOf({ kind: LINK_DESTINATION.TASK, taskId: task.id }, step),
  };
}

export function agentActivity(
  agent: {
    readonly id: string;
    readonly title: string;
    readonly workspaceId: string;
    readonly taskId?: string;
  },
  workspaces: readonly Workspace[],
): IosActivity {
  const step = linkWorkspaceStep(agent.workspaceId, workspaces);

  return { title: agent.title, webpageUrl: linkOf(agentPlace(agent.id, agent.taskId), step) };
}

export function pullRequestActivity(
  pullRequest: {
    readonly agentId: string;
    readonly taskId?: string;
    readonly workspaceId: string;
    readonly number: number;
    readonly title: string;
  },
  workspaces: readonly Workspace[],
): IosActivity {
  const step = linkWorkspaceStep(pullRequest.workspaceId, workspaces);
  const { agentId, taskId } = pullRequest;

  const place: LinkDestination =
    taskId === undefined
      ? { kind: LINK_DESTINATION.CHANGES, agentId }
      : { kind: LINK_DESTINATION.CHANGES, taskId: taskId, agentId };

  return {
    title: pullRequest.title,
    webpageUrl: linkOf(place, step),
    pullRequest: pullRequest.number,
  };
}

function isOurPage(url: string): boolean {
  return url.startsWith(`${LINK_ORIGIN}/`) && readLink(url) !== undefined;
}

export const handoffActivitySchema = EffectSchema.Struct({
  webpageUrl: EffectSchema.String.check(EffectSchema.makeFilter(isOurPage)),
});

export type HandoffActivity = typeof handoffActivitySchema.Type;

export interface HandoffReads {
  readonly tasks: Iterable<Pick<TaskSummary, "id" | "number" | "workspaceId">>;
  readonly workspaces: readonly Workspace[];
}

export function desktopHandoffOf(link: ReadLink, reads: HandoffReads): HandoffActivity | undefined {
  const { place, workspace } = link;

  switch (place.kind) {
    case LINK_DESTINATION.INBOX_ITEM:
    case LINK_DESTINATION.AGENT:
      return { webpageUrl: linkOf(place, workspace) };
    case LINK_DESTINATION.CHANGES: {
      const agent: LinkDestination = { ...place, kind: LINK_DESTINATION.AGENT };

      return { webpageUrl: linkOf(agent, workspace) };
    }

    case LINK_DESTINATION.TASK: {
      for (const task of reads.tasks) {
        if (
          taskLinkStep(task) === place.taskId &&
          linkWorkspaceStep(task.workspaceId, reads.workspaces) === workspace
        ) {
          return {
            webpageUrl: linkOf({ kind: LINK_DESTINATION.TASK, taskId: task.id }, workspace),
          };
        }
      }

      return undefined;
    }

    default:
      return undefined;
  }
}

export type SpotlightTask = Pick<TaskSummary, "id" | "name" | "workspaceId"> & {
  readonly status?: TaskSummary["status"] | undefined;
};

export function spotlightItems(read: {
  readonly workspace: Workspace;
  readonly tasks: readonly SpotlightTask[];
  readonly threads: readonly InboxListed<InboxAnyHolder>[];
  readonly readerId: string | undefined;
}): readonly SpotlightItem[] {
  const { workspace, readerId } = read;
  const workspaces = [workspace];

  const tasks = read.tasks
    .filter((task) => task.workspaceId === workspace.id)
    .map((task): SpotlightItem => {
      const status = task.status === undefined ? [] : [TASK_STATUS_WORDS[task.status]];

      return {
        id: taskActivity(task, workspaces).webpageUrl,
        domain: SPOTLIGHT_DOMAIN.TASK,
        title: task.name,
        summary: [...status, workspace.name].join(SUMMARY_PART),
      };
    });

  const threads = read.threads
    .filter(({ holder }) => holderWorkspaceId(holder) === workspace.id)
    .map((listed): SpotlightItem => {
      const activity = threadActivity(listed, workspaces);

      return {
        id: activity.webpageUrl,
        domain: SPOTLIGHT_DOMAIN.THREAD,
        title: activity.title,
        summary: inboxPreview(listed.item, (member) => inboxMemberName(member, readerId)),
      };
    });

  return [...tasks, ...threads];
}

function sameItem(one: SpotlightItem, other: SpotlightItem): boolean {
  return one.domain === other.domain && one.title === other.title && one.summary === other.summary;
}

export function spotlightChanges(
  indexed: ReadonlyMap<string, SpotlightItem>,
  next: readonly SpotlightItem[],
): SpotlightChanges {
  const listed = new Set(next.map(({ id }) => id));

  const index = next.filter((item) => {
    const held = indexed.get(item.id);

    return held === undefined || !sameItem(held, item);
  });

  const remove = [...indexed.keys()].filter((id) => !listed.has(id));

  return { index, remove };
}

export interface SpotlightIndexPort {
  readonly replaceAll: (items: readonly SpotlightItem[]) => Promise<void>;
  readonly index: (items: readonly SpotlightItem[]) => Promise<void>;
  readonly remove: (ids: readonly string[]) => Promise<void>;
  readonly removeAll: () => Promise<void>;
}

export function spotlightIndexKeeper(
  port: SpotlightIndexPort,
  refused: (cause: unknown) => void,
): (signedIn: boolean, items: readonly SpotlightItem[]) => void {
  let indexed: Map<string, SpotlightItem> | null | undefined;

  const send = (change: Promise<void>) => {
    change.catch((cause: unknown) => {
      indexed = undefined;
      refused(cause);
    });
  };

  return (signedIn, items) => {
    if (!signedIn) {
      if (indexed === null) return;
      indexed = null;
      send(port.removeAll());

      return;
    }

    const held = indexed;
    indexed = new Map(items.map((item) => [item.id, item]));

    if (held === undefined || held === null) {
      send(port.replaceAll(items));

      return;
    }

    const { index, remove } = spotlightChanges(held, items);

    if (remove.length > 0) send(port.remove(remove));

    if (index.length > 0) send(port.index(index));
  };
}

export function iosContinuedRouteOf(continued: ContinuedActivity): string | undefined {
  const read = readLink(continued.link);

  if (read === undefined) return undefined;
  const { place } = read;
  const { pullRequest } = continued;

  if (place.kind === LINK_DESTINATION.CHANGES && pullRequest !== undefined)
    return Number.isSafeInteger(pullRequest) && pullRequest > 0
      ? iosPullRequestRoute(place.agentId, pullRequest)
      : undefined;

  return iosAppRouteOf(place, read.workspace);
}
