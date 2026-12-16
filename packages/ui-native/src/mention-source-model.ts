import type { AgentSummary } from "@repo/features/agent-wire";
import type { MachineAllowedAppsAnswer } from "@repo/features/host-wire";
import { MENTION_SIGIL } from "@repo/features/link-grammar";
import {
  appCandidates,
  isKindChoice,
  MENTION_OFFER_KIND,
  type MentionCandidate,
  type MentionOffered,
  type MentionOfferFrom,
  type MentionOfferKind,
  type MentionOfferRow,
  type MentionPaths,
  type MentionServer,
  type MentionSources,
  machineCandidates,
  type OfferedMachine,
  offeredAgents,
  offeredTasks,
  offeredThreads,
  serverCandidates,
} from "@repo/features/mention-offer";
import { mentionPill, type Pill } from "@repo/features/pill-words";
import { managersApart } from "@repo/features/workspace-managers-model";

export interface SharedAgentMention extends MentionCandidate {
  readonly taskId: string | undefined;
  readonly archived: boolean;
  readonly summary?:
    | (Pick<AgentSummary, "kind" | "managerRole" | "taskId" | "face"> &
        Partial<Pick<AgentSummary, "status" | "model">>)
    | undefined;
}

export interface SharedThreadMention extends MentionCandidate {
  readonly holderTaskId: string;
  readonly updatedAt: number;
}

export interface WorkspaceMentions {
  readonly workspaceId: string;
  readonly step: string;
  readonly agents: readonly SharedAgentMention[];
  readonly tasks: readonly MentionCandidate[];
  readonly people: readonly MentionCandidate[];
  readonly threads: readonly SharedThreadMention[];
  readonly automations: readonly MentionCandidate[];
  readonly machines: readonly OfferedMachine[];
  readonly readerId: string | undefined;
  readonly pending: ReadonlySet<MentionOfferFrom>;
}

export interface MentionPlaceRows {
  readonly taskId: string | undefined;
  readonly agentId: string | undefined;
  readonly typed: boolean;
  readonly found: readonly SharedAgentMention[];
  readonly followerIds: ReadonlySet<string>;
  readonly pages: readonly MentionCandidate[];
  readonly pagesElsewhere?: readonly MentionCandidate[] | undefined;
  readonly pullRequests: readonly MentionCandidate[];
  readonly files: MentionPaths;
  readonly skills?: readonly MentionCandidate[] | undefined;
  readonly allowedApps?: MachineAllowedAppsAnswer["machines"] | undefined;
  readonly servers?: readonly MentionServer[] | undefined;
  readonly toolsOf?:
    | ((connection: string) => readonly { readonly name: string }[] | undefined)
    | undefined;
  readonly pending: ReadonlySet<MentionOfferFrom>;
}

const NO_COMPUTER_APPS = { byCall: new Map(), bySpelling: new Map(), byMachine: new Map() };

export const MENTION_PICK = {
  REWRITE: "rewrite",
  PILL: "pill",
} as const;

export type MentionPick =
  | {
      readonly kind: typeof MENTION_PICK.REWRITE;
      readonly words: string;
      readonly offerKind?: MentionOfferKind | undefined;
    }
  | {
      readonly kind: typeof MENTION_PICK.PILL;
      readonly pill: Pill;
      readonly offerKind: MentionOfferKind;
    };

export function offeredRowId(row: MentionOfferRow): string {
  return isKindChoice(row) ? row.query : row.id;
}

const NO_TOOLS = (): undefined => undefined;

function serversOf(
  place: MentionPlaceRows,
  at: { readonly workspace: string; readonly repository: null },
): MentionSources["servers"] {
  const { servers } = place;

  if (servers === undefined) return undefined;
  const toolsOf = place.toolsOf ?? NO_TOOLS;

  return (connection, tools) =>
    serverCandidates(
      connection === undefined ? servers : servers.filter((each) => each.connection === connection),
      toolsOf,
      tools,
      at,
    );
}

export function placeMentionSources(
  shared: WorkspaceMentions,
  place: MentionPlaceRows,
): Omit<MentionSources, "description" | "dates"> {
  const { taskId, agentId } = place;

  const ownAgents =
    taskId === undefined
      ? []
      : shared.agents
          .filter((agent) => agent.taskId === taskId)
          .map((agent) => ({ ...agent, detail: undefined }));

  const threads = offeredThreads(shared.threads, taskId);
  const own = threads.filter((thread) => thread.holderTaskId === taskId);

  const offered = managersApart(
    offeredAgents(ownAgents, [...place.found, ...shared.agents], agentId, place.typed),
    (agent) => agent.summary,
  );

  return {
    suggested: [
      ...offeredAgents(ownAgents, [], agentId, false),
      ...(taskId === undefined ? [] : own),
      ...place.pullRequests,
      ...place.pages,
    ],
    managers: offered.managers,
    agents: offered.agents,
    tasks: offeredTasks(shared.tasks, taskId),
    people: shared.people,
    pages: [...place.pages, ...(place.pagesElsewhere ?? [])],
    files: place.files,
    threads,
    automations: shared.automations,
    pullRequests: place.pullRequests,
    skills: place.skills,
    machines: machineCandidates(
      shared.machines,
      { readerId: shared.readerId, followerIds: place.followerIds },
      { workspace: shared.step, repository: null },
    ),
    apps:
      place.allowedApps === undefined
        ? undefined
        : appCandidates(
            {
              onMac: [],
              allowed: place.allowedApps,
              kept: NO_COMPUTER_APPS,
              thisDevice: undefined,
              thisMac: undefined,
              ownNameOf: (deviceId) => shared.machines.find((each) => each.id === deviceId)?.name,
            },
            { workspace: shared.step, repository: null },
          ),
    servers: serversOf(place, { workspace: shared.step, repository: null }),
    connected: place.servers,
    pending: new Set([...shared.pending, ...place.pending]),
  };
}

export function mentionPickOf(
  offered: MentionOffered,
  group: string,
  id: string,
): MentionPick | undefined {
  const row = offered.groups
    .find((each) => each.title === group)
    ?.rows.find((each) => offeredRowId(each) === id);

  if (row === undefined) return undefined;

  if (isKindChoice(row))
    return { kind: MENTION_PICK.REWRITE, words: `${MENTION_SIGIL}${row.query}` };

  if (row.walk !== undefined)
    return { kind: MENTION_PICK.REWRITE, words: `${MENTION_SIGIL}${row.walk}` };

  if (row.kind === MENTION_OFFER_KIND.SKILL)
    return { kind: MENTION_PICK.REWRITE, words: `${row.target} `, offerKind: row.kind };

  return {
    kind: MENTION_PICK.PILL,
    pill: mentionPill(row.written ?? row.name, row.target),
    offerKind: row.kind,
  };
}
