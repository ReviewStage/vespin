import { Clock, Duration, Effect, Option, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { HostedAgentClient } from "./agent-client.js";
import {
  AGENT_BOUNDS,
  AGENT_LIST_KIND,
  type AgentSummary,
  type ListedAgent,
} from "./agent-wire.js";
import { SHARE_CHAT_KIND, type ShareChat, shareChatOf } from "./ios-share-chats.js";
import { type ShareDestinationSource, shareDestinationsOf } from "./ios-share-destinations.js";
import { onShareService, type ShareService } from "./ios-share-extension.js";
import {
  SHARE_DESTINATION_KIND,
  type ShareDestination,
  type ShareDestinations,
} from "./ios-share-wire.js";
import type { LinkStanding } from "./link-standing-model.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import {
  MANAGER_CHAT_PAGING,
  MANAGER_CHAT_READ,
  MANAGER_CHAT_THREAD_READ,
  type ManagerChatThreadView,
  managerChatPageOf,
  managerChatThreadPageOf,
} from "./manager-chat-live.js";
import { PERSON_PAGE_READ, taskAgentsOfLiveRows } from "./task-list-live.js";
import { chiefOfStaffOf } from "./workspace-managers-model.js";

const SHARE_READ_DEADLINE = Duration.seconds(10);

const READ_BOUNDS = {
  MANAGERS: AGENT_BOUNDS.MAX_WORKSPACE_AGENTS,
  THREADS: 0,
  AGENTS: AGENT_BOUNDS.MAX_WORKSPACE_AGENTS,
} as const;

const decodePersonPage = Schema.decodeUnknownOption(PERSON_PAGE_READ.rows);

const decodeManagerChat = Schema.decodeUnknownOption(MANAGER_CHAT_READ.rows);

const decodeManagerChatThread = Schema.decodeUnknownOption(MANAGER_CHAT_THREAD_READ.rows);

function rowsOf(queries: Readonly<Record<string, { readonly rows?: unknown } | undefined>>) {
  return Object.fromEntries(
    Object.entries(queries).flatMap(([part, query]) =>
      query === undefined ? [] : [[part, query.rows] as const],
    ),
  );
}

export interface ShareReader {
  readonly accountId: string;
  readonly token: Effect.Effect<string | undefined>;
  readonly service: ShareService;
}

export interface ShareDestinationsRead {
  readonly managers: readonly AgentSummary[];
  readonly agents: readonly ListedAgent[];
  readonly tasks: ShareDestinationSource["tasks"];
}

type ShareRead<Answer> = Effect.Effect<Answer | undefined, never, HttpClient.HttpClient>;

function readInTime<Answer>(
  { token, service }: ShareReader,
  ask: (agents: HostedAgentClient) => ShareRead<Answer>,
): ShareRead<Answer> {
  return token.pipe(
    Effect.flatMap((held) =>
      held === undefined ? Effect.succeed(undefined) : onShareService(held, service, ask),
    ),
    Effect.timeoutOption(SHARE_READ_DEADLINE),
    Effect.map(Option.getOrUndefined),
  );
}

export function readShareDestinations(
  workspaceId: string,
  reader: ShareReader,
): ShareRead<ShareDestinationsRead> {
  const { accountId } = reader;

  return readInTime(
    reader,
    Effect.fnUntraced(function* (agents) {
      const [listed, sealed] = yield* Effect.all(
        [
          agents.listWorkspace({ workspaceId, kind: AGENT_LIST_KIND.MANAGER }),
          agents.liveRead(
            PERSON_PAGE_READ,
            { workspaceId, personId: accountId, [LIVE_USER_QUERY]: accountId },
            {},
          ),
        ],
        { concurrency: "unbounded" },
      );

      if ("failure" in listed || "failure" in sealed) return undefined;
      const { counts, tasks, agents: working } = sealed.queries;

      const page = Option.getOrUndefined(
        decodePersonPage({ counts: counts.rows, tasks: tasks.rows, agents: working.rows }),
      );

      if (page === undefined) return undefined;
      const now = yield* Clock.currentTimeMillis;

      return {
        managers: listed.agents,
        agents: taskAgentsOfLiveRows(page, now),
        tasks: page.tasks,
      };
    }),
  );
}

function listedManager(
  manager: AgentSummary,
  workspaceId: string,
  heldAt: number | undefined,
): ListedAgent {
  const movedAt = Math.max(manager.turn?.queuedAt ?? manager.createdAt, heldAt ?? 0);

  return {
    ...manager,
    workspaceId,
    repository: null,
    runStartedAt: movedAt,
    settledAt: movedAt,
  };
}

export function freshShareDestinations(
  held: ShareDestinations,
  read: ShareDestinationsRead,
  accountId: string,
  pickedId: string | undefined,
): ShareDestinations {
  const { workspaceId } = held;
  const heldRows = held.chief === undefined ? held.rows : [held.chief, ...held.rows];
  const heldAt = new Map(heldRows.map(({ id, at }) => [id, at]));

  const managers = read.managers.map((manager) =>
    listedManager(manager, workspaceId, heldAt.get(manager.id)),
  );

  const fresh = shareDestinationsOf(
    {
      workspaceId,
      chief:
        chiefOfStaffOf(managers, workspaceId, accountId) ??
        managers.find(({ id }) => id === held.chief?.id),
      agents: [...managers, ...read.agents],
      tasks: read.tasks,
      inbox: [],
    },
    READ_BOUNDS,
  );

  const everyManager = read.managers.length < AGENT_BOUNDS.MAX_WORKSPACE_AGENTS;
  const chief = fresh.chief ?? (everyManager ? undefined : held.chief);
  const readIds = new Set([...read.managers, ...read.agents].map(({ id }) => id));
  const shownIds = new Set([chief?.id, ...fresh.rows.map(({ id }) => id)]);

  const kept = heldRows.filter(({ id, kind }) => {
    if (shownIds.has(id)) return false;

    if (id === pickedId) return true;

    return !readIds.has(id) && !(everyManager && kind === SHARE_DESTINATION_KIND.MANAGER);
  });

  return {
    workspaceId,
    ...(chief === undefined ? undefined : { chief }),
    rows: [...fresh.rows, ...kept],
  };
}

export function readShareChat(
  { id, kind }: Pick<ShareDestination, "id" | "kind">,
  reader: ShareReader,
): ShareRead<ShareChat> {
  switch (kind) {
    case SHARE_DESTINATION_KIND.MANAGER:
      return readInTime(reader, (agents) =>
        Effect.map(
          agents.liveRead(
            MANAGER_CHAT_READ,
            {
              id,
              [MANAGER_CHAT_PAGING.QUERY]: MANAGER_CHAT_PAGING.TOP,
              [LIVE_USER_QUERY]: reader.accountId,
            },
            {},
          ),
          (sealed) => {
            if ("failure" in sealed) return undefined;

            const rows = Option.getOrUndefined(decodeManagerChat(rowsOf(sealed.queries)));

            if (rows === undefined) return undefined;
            const { messages, asks } = managerChatPageOf(rows, MANAGER_CHAT_PAGING.TOP);

            return shareChatOf({ kind: SHARE_CHAT_KIND.MANAGER, messages, asks });
          },
        ),
      );
    case SHARE_DESTINATION_KIND.AGENT:
      return readInTime(reader, (agents) =>
        Effect.map(agents.messagesNewest(id, undefined, true), (newest) =>
          "failure" in newest
            ? undefined
            : shareChatOf({ kind: SHARE_CHAT_KIND.AGENT, messages: newest.messages }),
        ),
      );
    case SHARE_DESTINATION_KIND.THREAD:
      return Effect.succeed(undefined);
  }
}

export function readShareThread(
  { to, root }: { readonly to: string; readonly root: string },
  reader: ShareReader,
): ShareRead<ManagerChatThreadView> {
  return readInTime(reader, (agents) =>
    Effect.map(
      agents.liveRead(
        MANAGER_CHAT_THREAD_READ,
        { id: to, root, [LIVE_USER_QUERY]: reader.accountId },
        {},
      ),
      (sealed) =>
        "failure" in sealed
          ? undefined
          : Option.getOrUndefined(
              Option.map(decodeManagerChatThread(rowsOf(sealed.queries)), managerChatThreadPageOf),
            ),
    ),
  );
}

export function readShareLinkStanding(
  workspaceId: string,
  address: string,
  reader: ShareReader,
): ShareRead<LinkStanding> {
  return readInTime(reader, (agents) => agents.readLinkStanding(workspaceId, address));
}
