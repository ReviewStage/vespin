import assert from "node:assert/strict";
import { CALL_FAULT } from "@repo/features";
import { ACCOUNT_PREFERENCES_READ } from "@repo/features/account-preferences-live";
import { AGENT_FOLLOWERS_READ } from "@repo/features/agent-followers-live";
import type { AgentFollowersAnswerView } from "@repo/features/agent-followers-view";
import { AGENT_ORIGIN_READ } from "@repo/features/agent-origin-live";
import { AGENT_TRANSCRIPT_READ } from "@repo/features/agent-transcript-live";
import {
  AGENT_CALL_FAILURE,
  type AgentAgentAnswer,
  type AgentChatSendAnswerView,
  type AgentMessageAnswerView,
  type AgentPageAnswerView,
  type AgentQueueAnswerView,
  type MemorySaveAnswerView,
  TRANSCRIPT_KIND,
} from "@repo/features/agent-view";
import {
  AGENT_CURSOR_START,
  AGENT_STATUS,
  type AgentNewestAnswer,
  type AgentPage,
  type AgentSummary,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import { GITHUB_TOKEN_STATUS, type GitHubTokenSummary } from "@repo/features/github-token-wire";
import { HOSTS_READ } from "@repo/features/host-live";
import {
  ACCOUNT_INBOX_READ,
  INBOX_ITEMS_READ,
  INBOX_OLDER_READ,
  INBOX_SEARCH_READ,
  TASK_INBOX_READ,
} from "@repo/features/inbox-live";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_SETTLED_REASON,
  INBOX_STATUS,
  INBOX_TAKE_BACK,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LATER_READ } from "@repo/features/later-live";
import {
  INBOX_RECENT,
  INBOX_THREADS,
  LIVE_FIRST_PAGE,
  LIVE_POLL_URL,
  LIVE_READ,
  type LIVE_SIGNED_OUT,
  type LiveRead,
  type SealedLiveQueryWire,
  type TranscriptNowAnswer,
} from "@repo/features/live-wire";
import { MANAGER_CHAT_READ, MANAGER_CHAT_THREAD_READ } from "@repo/features/manager-chat-live";
import { MANAGER_CHAT_PINS_READ, MANAGER_THREADS_READ } from "@repo/features/manager-threads-live";
import { WORKSPACE_MEMORIES_READ } from "@repo/features/memory-live";
import { MESSAGE_SEARCH_READ, type MessageSearchHit } from "@repo/features/message-search-live";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeySummary,
} from "@repo/features/provider-key-wire";
import { PULL_REQUEST_CHAPTERS_READ } from "@repo/features/pull-request-chapters-live";
import { READ_MARK } from "@repo/features/read-mark";
import type { TaskListLiveRows } from "@repo/features/task-list-live";
import type { TaskSummary } from "@repo/features/task-wire";
import { GATEWAY_EVENT, type GatewayEventKind } from "@repo/gateway";
import { type EntityPool, entityPool } from "@repo/sync";
import { isRecord, type WireValue } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { Duration, Effect, Option, Predicate, Schema, type Scope, Stream } from "effect";
import { TestClock } from "effect/testing";
import {
  type AppHeldById,
  type AppManagerChatPins,
  type AppManagerChats,
  type AppManagerChatThreads,
  type AppManagerThreads,
  type AppState,
  type AppTranscript,
  type AppTranscripts,
  OWN_TRANSCRIPT,
} from "../app-state.js";
import {
  type AccountAsksClient,
  type AccountAsksComposer,
  type AccountAsksDependencies,
  composeAccountAsks,
} from "../compose-account-asks.js";
import {
  type AgentClient,
  type AgentsComposer,
  type AgentsDependencies,
  composeAgents,
  type KeptModels,
  type PullRequestClient,
} from "../compose-agents.js";
import { type HeldKeptStore, REACHES_ALL, type Reaches } from "../held-kept.js";
import { INBOX_KEEPING, type InboxKeeping, type PlacedInboxItem } from "../inbox-collections.js";
import { KEPT_CONTENT_CHARACTERS, keptContent } from "../kept-content.js";
import { type KeptWords, keptWordsInMemory } from "../kept-words.js";
import { inboxAnswers } from "../outbox-landed.js";
import { windowFocus } from "../window-focus.js";
import { type PolledLive, polledLive } from "./polled-live.js";
import { recordingEmit } from "./recording-emit.js";
import { tellingsOf } from "./told-live.js";

export const TASK_ID = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

const CHAT_PARTS = ["messages", "askItems", "askMessages", "askFiles"] as const;

type ChatPart = (typeof CHAT_PARTS)[number];

const noAsks = () => ({ askItems: [], askMessages: [], askFiles: [] });

export const AGENT_ID = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";
export const WORKSPACE_ID = "2a9c4e6f-1b3d-4f5a-8c7e-9d0b1a2c3e4f";

export const AGENT: AgentSummary = {
  id: AGENT_ID,
  taskId: TASK_ID,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: null,
  createdAt: 1_800_000_000_000,
  status: AGENT_STATUS.RUNNING,
  turnId: "9d2b7b5a-4e3f-4e9c-9c77-7a5d8b3f4c32",
};

const PAGE: AgentPage = {
  ...AGENT,
  automationId: "5a0c4d2e-8f1b-4c3a-9e7d-2b6f1a8c9d04",
  origin: { prompt: "Triage the overnight alerts.", body: '{"alert":"disk full"}' },
  workspaceId: "workspace-1",
  repository: "acme/relay",
};

const MODELS = [
  {
    id: AGENT.model,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "high"],
  },
];

const PUBLISHED = {
  repository: "acme/relay",
  branch: "agent/teammate-invitations",
  pullRequest: {
    number: 123,
    title: "Teammate invitations",
    url: "https://github.com/acme/relay/pull/123",
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: 210,
    deletions: 14,
    changedFiles: 6,
  },
};

export const PROVIDER_KEY = "sk-ant-api03-synthetic-0000000000000000wxyz";

const ADDED_COMMAND_ID = "4d2e6f8a-1b3c-4d5e-8f7a-9b0c1d2e3f4a";

export const GITHUB_TOKEN = "synthetic-classic-token-0000000000wxyz";

export const SAVED_TOKEN: GitHubTokenSummary = {
  login: "octo-dev",
  hint: "fake…hint",
  status: GITHUB_TOKEN_STATUS.VERIFIED,
  statusAt: 1_000,
  addedAt: 1_000,
  expiresAt: null,
};

export const KEPT: ProviderKeySummary = {
  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  hint: "sk-ant-…wxyz",
  addedAt: 1,
  status: PROVIDER_KEY_STATUS.VERIFIED,
  statusAt: 1,
};

const MESSAGE_ID = "5ac28166-d27f-4304-8cb6-8b9cadbecdf6";

export const ITEM: InboxItem = {
  id: "5e2d7c3a-1b4f-4e6a-8c9d-0f1e2d3c4b5a",
  agentId: AGENT_ID,
  key: "push-access",
  revision: 2,
  version: INBOX_WIRE_VERSION,
  title: "Push to the release branch?",
  needsReply: true,
  status: INBOX_STATUS.OPEN,
  postedAt: 1_800_000_000_000,
  updatedAt: 1_800_000_060_000,
};

const SAID = {
  messages: [
    { id: "m-1", role: "assistant" as const, parts: [{ type: "text" as const, text: "Hi" }] },
  ],
  status: AGENT_STATUS.RUNNING,
  title: null,
};

const decodeFields = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

const unasked = () => Effect.die("this suite asks no such call");

function fakeService() {
  const asked: string[] = [];
  const itemsPaged: boolean[] = [];
  const settledFromAsked: (string | undefined)[] = [];
  let settledSince = 0;
  let itemsGate: Effect.Effect<void> = Effect.void;
  let scope: typeof LIVE_ANSWERED | { readonly failure: "not-found" } | undefined;
  let scopeBySync: ((sync: string) => Effect.Effect<unknown>) | undefined;
  let cursor = AGENT_CURSOR_START;

  let transcript:
    | typeof LIVE_ANSWERED
    | { readonly failure: "not-found" }
    | typeof OFFLINE
    | undefined;

  let accountLive: typeof LIVE_ANSWERED | typeof LIVE_SIGNED_OUT | undefined;
  let itemsLive: typeof LIVE_ANSWERED | undefined;

  let itemsPages:
    | readonly Partial<Record<(typeof ITEMS_PARTS)[number], readonly unknown[]>>[]
    | undefined;

  let itemsLastPageGate: Effect.Effect<void> = Effect.void;
  const itemsBySync: ItemsBySync = { rows: new Map(), at: new Map(), messages: new Map() };
  let marksAnswered = true;

  const live = {
    transcript: polledLive<(typeof TRANSCRIPT_PARTS)[number], typeof LIVE_SIGNED_OUT>(
      TRANSCRIPT_PARTS,
    ),
    scope: polledLive(SCOPE_PARTS),
    account: polledLive(ACCOUNT_PARTS),
    items: polledLive<(typeof ITEMS_PARTS)[number], typeof LIVE_SIGNED_OUT>(ITEMS_PARTS),
    memories: polledLive<(typeof MEMORIES_PARTS)[number], { readonly failure: string }>(
      MEMORIES_PARTS,
    ),
    origin: polledLive(["origin"]),
    followers: polledLive<"owner" | "followers", { readonly failure: string }>([
      "owner",
      "followers",
    ]),
    managerChat: polledLive<ChatPart, { readonly failure: string; readonly cause?: FailureFacts }>(
      CHAT_PARTS,
      noAsks,
    ),
    managerChatOlder: polledLive(CHAT_PARTS, noAsks),
    managerChatThread: polledLive([...CHAT_PARTS, "root"], noAsks),
    managerChatPins: polledLive(["threads", "messages"]),
    managerThreads: polledLive<"threads" | "messages", typeof LIVE_SIGNED_OUT>([
      "threads",
      "messages",
    ]),
    managerThreadsOlder: polledLive(["threads", "messages"]),
    hosts: polledLive(["hosts"]),
    later: polledLive<"items", { readonly failure: string }>(["items"]),
    preferences: polledLive(["preferences", "sounds", "soundChoices"], () => ({
      preferences: [],
      sounds: [],
      soundChoices: [],
    })),
  };

  const olderPages = new Map<string, { page: OlderPage; gate: Effect.Effect<void> }>();

  const searchHits = new Map<
    string,
    { readonly page: OlderPage; readonly gate: Effect.Effect<void> }
  >();

  const messageHits = new Map<
    string,
    { readonly hits: readonly MessageSearchHit[]; readonly gate: Effect.Effect<void> }
  >();

  let offeredModels: readonly CatalogModel[] = MODELS;
  let keptKeys: readonly ProviderKeySummary[] = [KEPT];
  let pagesNow: readonly (TranscriptNowAnswer | { readonly failure: "unanswered" })[] = [];
  let pageGate: Effect.Effect<void> = Effect.void;
  let newestGate: Effect.Effect<void> = Effect.void;

  let newestPage:
    | AgentNewestAnswer
    | { readonly failure: "unanswered" }
    | typeof OFFLINE
    | undefined;

  let writesUnanswered = false;
  let queueAnswer: AgentQueueAnswerView = { queue: { messages: [], revision: 1 } };
  let queueGate: Effect.Effect<void> = Effect.void;
  let followAnswer: AgentFollowersAnswerView = UNANSWERED_CALL;
  let followGate: Effect.Effect<void> = Effect.void;
  let messageAnswer: AgentMessageAnswerView | undefined;
  let messageSendGate: Effect.Effect<void> = Effect.void;
  let chatAnswer: AgentChatSendAnswerView | undefined;
  let agentPageAnswer: AgentPageAnswerView | undefined;
  let chatSendGate: Effect.Effect<void> = Effect.void;
  let saveAnswer: MemorySaveAnswerView = { failure: AGENT_CALL_FAILURE.UNANSWERED };
  let saveGate: Effect.Effect<void> = Effect.void;
  let messageGate: Effect.Effect<void> = Effect.void;
  let commandAddGate: Effect.Effect<void> = Effect.void;

  const scopeLive = (poll: boolean | undefined, after: string | undefined) =>
    Effect.suspend((): Effect.Effect<unknown> => {
      if (scope === undefined) return Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED });

      if (!Predicate.isString(scope)) return Effect.succeed(scope);

      return poll === true ? live.scope.poll(after) : Effect.succeed(live.scope.first());
    });

  const transcriptLive = (
    agentId: string | undefined,
    callId: string | undefined,
    poll: boolean,
    after: string | undefined,
  ) =>
    Effect.suspend((): Effect.Effect<unknown> => {
      if (poll !== true) {
        asked.push(`transcript-live:${agentId}${callId === undefined ? "" : `:${callId}`}`);
      }

      if (transcript === undefined) {
        return Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      }

      if (!Predicate.isString(transcript)) return Effect.succeed(transcript);

      return poll === true ? live.transcript.poll(after) : Effect.succeed(live.transcript.first());
    });

  const accountInboxLive = (userId: string | undefined, poll: boolean, after: string | undefined) =>
    Effect.suspend((): Effect.Effect<unknown> => {
      if (poll !== true) asked.push(`account-inbox-live:${userId}`);

      if (accountLive === undefined) {
        return Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      }

      if (!Predicate.isString(accountLive)) return Effect.succeed(accountLive);

      return poll === true ? live.account.poll(after) : Effect.succeed(live.account.first());
    });

  const itemsPage = (pages: NonNullable<typeof itemsPages>, n: number) => {
    const last = n === pages.length - 1;
    const sync = { next: ITEMS_PAGED_AT, ...(last ? undefined : { page: String(n + 1) }) };

    return {
      url: LIVE_POLL_URL,
      queries: Object.fromEntries(
        ITEMS_PARTS.map((part) => [
          part,
          {
            capability: LIVE_POLL_URL,
            queryFingerprint: LIVE_POLL_URL,
            expiresAt: 0,
            rows: pages[n]?.[part] ?? [],
            sync,
            ...(last ? { snapshot: `${ITEMS_PAGED_AT}:${ITEMS_PAGED_AT}:` } : undefined),
          },
        ]),
      ),
    };
  };

  const itemsPagesJoined = (pages: NonNullable<typeof itemsPages>) =>
    Object.fromEntries(ITEMS_PARTS.map((part) => [part, pages.flatMap((one) => one[part] ?? [])]));

  const pagedItemsLive = (
    pages: NonNullable<typeof itemsPages>,
    sync: string | undefined,
    page: string | undefined,
  ): Effect.Effect<unknown> => {
    if (page === undefined) return Effect.succeed(itemsPage([itemsPagesJoined(pages)], 0));
    const named = page === LIVE_FIRST_PAGE ? undefined : page;

    if (named !== undefined) asked.push(`account-items-page:${named}`);

    if (sync === ITEMS_PAGED_AT && named === undefined) return Effect.never;
    const n = named === undefined ? 0 : Number(named);
    const answered = Effect.succeed(itemsPage(pages, n));

    return n === pages.length - 1 ? Effect.andThen(itemsLastPageGate, answered) : answered;
  };

  const accountItemsLive = (
    userId: string | undefined,
    sync: string | undefined,
    paged: boolean,
    page: string | undefined,
  ) =>
    Effect.suspend((): Effect.Effect<unknown> => {
      itemsPaged.push(paged);

      if (sync === "") asked.push(`account-items-live:${userId}`);

      if (sync === undefined) asked.push(`account-items-whole:${userId}`);

      if (itemsLive === undefined) {
        return Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      }

      if (itemsPages !== undefined) return pagedItemsLive(itemsPages, sync, page);

      if (sync === undefined) return Effect.succeed(live.items.first());

      const settled = (answer: ItemsAnswer) => answer.queries.stamps.digest ?? "0";

      if (sync === "" || !itemsBySync.at.has(sync)) {
        const whole = live.items.first();

        return Effect.succeed(
          "failure" in whole
            ? whole
            : bySyncId(whole, undefined, settled(whole), itemsBySync, paged),
        );
      }

      return Effect.map(live.items.poll(sync), (answer) =>
        "failure" in answer ? answer : bySyncId(answer, sync, settled(answer), itemsBySync, paged),
      );
    });

  const client: AgentClient & AccountAsksClient = {
    models: () =>
      Effect.andThen(
        Effect.sync(() => void asked.push("models")),
        Effect.sync(() => ({ models: offeredModels })),
      ),
    writeDefault: unasked,
    writeChaptersProvider: unasked,
    // SAFETY: each declared read the client is asked for answers its own script's rows, as its declaration's answer.
    liveRead: ((
      read: { readonly name: string },
      params: {
        readonly workspaceId?: string;
        readonly id?: string;
        readonly call?: string;
        readonly userId?: string;
        readonly sync?: string;
        readonly page?: string;
        readonly before?: string;
        readonly query?: string;
        readonly [INBOX_THREADS.QUERY]?: string;
        readonly [INBOX_RECENT.SETTLED_FROM]?: string;
      },
      poll?: { readonly after?: string | undefined },
    ) =>
      Effect.suspend((): Effect.Effect<unknown> => {
        const answered = (
          script: Pick<PolledLive<string, { readonly failure: string }>, "first" | "poll">,
        ) => (poll === undefined ? Effect.succeed(script.first()) : script.poll(poll.after));

        switch (read.name) {
          case HOSTS_READ.name:
            return Effect.map(answered(live.hosts), (answer) => ({
              ...answer,
              installScriptUrl: INSTALL_SCRIPT,
            }));
          case ACCOUNT_PREFERENCES_READ.name:
            if (poll === undefined) asked.push("preferences-live");

            return answered(live.preferences);
          case AGENT_FOLLOWERS_READ.name:
            return answered(live.followers);
          case AGENT_ORIGIN_READ.name:
            if (poll === undefined) asked.push(`agent-origin-live:${params.id}`);

            return answered(live.origin);
          case MANAGER_CHAT_READ.name:
            if (params.before !== undefined) {
              asked.push(`manager-chat-older:${params.id}:${params.before}`);

              return answered(live.managerChatOlder);
            }

            if (poll === undefined) asked.push(`manager-chat-live:${params.id}`);

            return answered(live.managerChat);
          case MANAGER_CHAT_THREAD_READ.name:
            return answered(live.managerChatThread);
          case MANAGER_CHAT_PINS_READ.name:
            return answered(live.managerChatPins);
          case MANAGER_THREADS_READ.name:
            if (params.before !== undefined) {
              asked.push(`manager-threads-older:${params.before}`);

              return answered(live.managerThreadsOlder);
            }

            if (poll === undefined) asked.push(`manager-threads-live:${params.userId}`);

            return answered(live.managerThreads);
          case LATER_READ.name:
            return answered(live.later);
          case WORKSPACE_MEMORIES_READ.name:
            if (poll === undefined) asked.push(`memories-live:${params.workspaceId}`);

            return answered(live.memories);
          case PULL_REQUEST_CHAPTERS_READ.name:
            return Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED });
          case AGENT_TRANSCRIPT_READ.name:
            return transcriptLive(params.id, params.call, poll !== undefined, poll?.after);
          case TASK_INBOX_READ.name:
            if (poll === undefined) asked.push(`description-inbox-live:${params.id}`);

            if (params.sync !== undefined && scopeBySync !== undefined) {
              asked.push(`task-inbox-sync:${params.sync}`);

              return scopeBySync(params.sync);
            }

            return scopeLive(poll !== undefined, poll?.after);
          case ACCOUNT_INBOX_READ.name:
            return accountInboxLive(params.userId, poll !== undefined, poll?.after);
          case INBOX_ITEMS_READ.name:
            settledFromAsked.push(params[INBOX_RECENT.SETTLED_FROM]);

            return Effect.map(
              Effect.andThen(
                itemsGate,
                accountItemsLive(
                  params.userId,
                  params.sync,
                  params[INBOX_THREADS.QUERY] === INBOX_THREADS.PAGED,
                  params.page,
                ),
              ),
              (answer) =>
                Option.match(decodeFields(answer), {
                  onNone: () => answer,
                  onSome: (fields) => ("failure" in fields ? fields : { ...fields, settledSince }),
                }),
            );
          case INBOX_OLDER_READ.name: {
            asked.push(`inbox-older:${params.before ?? ""}`);
            const older = olderPages.get(params.before ?? "");

            return older === undefined
              ? Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED })
              : Effect.as(older.gate, olderAnswer(older.page));
          }

          case INBOX_SEARCH_READ.name: {
            asked.push(`inbox-search:${params.query}`);
            const hits = searchHits.get(params.query ?? "");

            return hits === undefined
              ? Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED })
              : Effect.as(hits.gate, olderAnswer(hits.page));
          }

          case MESSAGE_SEARCH_READ.name: {
            asked.push(`message-search:${params.query}`);
            const found = messageHits.get(params.query ?? "");

            return found === undefined
              ? Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED })
              : Effect.as(found.gate, sealedAnswer({ hits: found.hits }));
          }

          default:
            return assert.fail(`no script answers the live read ${read.name}`);
        }
      })) as AgentClient["liveRead"],
    devicePresence: () =>
      Effect.sync(() => {
        asked.push("presence");

        return { failure: AGENT_CALL_FAILURE.UNANSWERED };
      }),
    removeHost: unasked,
    changeMachine: () => Effect.succeed({ failure: "unanswered" }),
    removeMachine: () => Effect.succeed({ failure: "unanswered" }),
    answerMachineAsk: () => Effect.succeed({ failure: "unanswered" }),
    machineAllowedApps: () => Effect.succeed({ machines: [] }),
    macAppIcon: () => Effect.succeed({}),
    readHostPairing: () => Effect.succeed({ failure: "unanswered" }),
    approveHostPairing: () => Effect.succeed({ failure: "unanswered" }),
    denyHostPairing: () => Effect.succeed({ failure: "unanswered" }),
    list: unasked,
    listWorkspace: unasked,
    start: (taskId, request) =>
      Effect.sync((): AgentAgentAnswer => {
        asked.push(`start:${taskId}:${request.idempotencyKey}:${request.model ?? "default"}`);

        const agent = { ...AGENT, status: AGENT_STATUS.STARTING };

        return { agent };
      }),
    startFrom: unasked,
    createManager: unasked,
    attachmentUpload: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    messagesNow: (agentId, after, callId) =>
      Effect.andThen(
        Effect.suspend(() => pageGate),
        Effect.sync(() => {
          asked.push(
            callId === undefined
              ? `messages-now:${agentId}:${after}`
              : `worker-now:${agentId}:${callId}:${after}`,
          );
          const [page, ...rest] = pagesNow;

          if (rest.length > 0) pagesNow = rest;
          cursor = "2:1";

          return page ?? { ...SAID, cursor, holds: false };
        }),
      ),
    messagesNewest: (agentId, callId, cut) =>
      Effect.andThen(
        Effect.suspend(() => newestGate),
        Effect.sync(() => {
          asked.push(
            (callId === undefined
              ? `messages-newest:${agentId}`
              : `worker-newest:${agentId}:${callId}`) + (cut === true ? ":cut" : ""),
          );

          if (newestPage !== undefined && "failure" in newestPage) return newestPage;

          if (Predicate.isObjectKeyword(transcript)) return transcript;

          return newestPage ?? { ...SAID, cursor: "1:0" };
        }),
      ),
    messagesBefore: (agentId, before, callId, cut) =>
      Effect.sync(() => {
        asked.push(
          (callId === undefined
            ? `messages-before:${agentId}:${before}`
            : `worker-before:${agentId}:${callId}:${before}`) + (cut === true ? ":cut" : ""),
        );

        return { messages: SAID.messages, before: "3" };
      }),
    chatPin: (agentId, messageId, request) =>
      Effect.sync(() => {
        asked.push(`chatPin:${agentId}:${messageId}:${request.pinned}`);

        return { changed: true };
      }),
    chatReact: unasked,
    chatEdit: unasked,
    chatVersions: unasked,
    chatSent: unasked,
    chatSuggest: unasked,
    messagePreview: unasked,
    chatThreadDelete: unasked,
    chatSend: (agentId, request) =>
      Effect.andThen(
        Effect.suspend(() => chatSendGate),
        Effect.sync(() => {
          asked.push(`chatSend:${agentId}:${request.clientKey}:${request.text}`);

          return chatAnswer ?? { agent: AGENT, messageId: "a1b2c3d4" };
        }),
      ),
    message: (agentId, request) =>
      Effect.andThen(
        Effect.suspend(() => messageSendGate),
        Effect.sync((): AgentMessageAnswerView => {
          const files = (request.attachments ?? []).map((file) => file.name).join(",");
          asked.push(
            `message:${agentId}:${request.clientKey}:${request.text}${files === "" ? "" : `:files ${files}`}`,
          );

          if (messageAnswer !== undefined) return messageAnswer;

          return { agent: AGENT };
        }),
      ),
    choose: unasked,
    rename: unasked,
    switchServers: unasked,
    choosePermissionMode: unasked,
    changeFace: unasked,
    changeManager: unasked,
    followers: () => Effect.succeed(UNANSWERED_CALL),
    viewers: () => Effect.succeed(UNANSWERED_CALL),
    members: () => Effect.succeed(UNANSWERED_CALL),
    addMember: () => Effect.succeed(UNANSWERED_CALL),
    removeMember: () => Effect.succeed(UNANSWERED_CALL),
    makePrivate: () => Effect.succeed(UNANSWERED_CALL),
    makePublic: () => Effect.succeed(UNANSWERED_CALL),
    handOver: () => Effect.succeed(UNANSWERED_CALL),
    allowedServers: () => Effect.succeed(UNANSWERED_CALL),
    allowServers: () => Effect.succeed(UNANSWERED_CALL),
    environment: () => Effect.succeed(UNANSWERED_CALL),
    saveVariables: () => Effect.succeed(UNANSWERED_CALL),
    deleteVariable: () => Effect.succeed(UNANSWERED_CALL),
    follow: (agentId, following) =>
      Effect.map(followGate, () => {
        asked.push(`follow:${agentId}:${following}`);

        return followAnswer;
      }),
    setFollowerMachines: () => Effect.succeed(UNANSWERED_CALL),
    changeFollower: () => Effect.succeed(UNANSWERED_CALL),
    answerApproval: unasked,
    changeQueue: (agentId, change) =>
      Effect.andThen(
        Effect.suspend(() => queueGate),
        Effect.sync(() => {
          asked.push(`queue:${agentId}:${change.change}`);

          return queueAnswer;
        }),
      ),
    stop: unasked,
    rewind: (agentId, messageId) =>
      Effect.sync(() => {
        asked.push(`rewind:${agentId}:${messageId}`);

        return { agent: AGENT };
      }),
    clear: unasked,
    resetSandbox: unasked,
    warm: () => Effect.succeed({ warm: true as const }),
    runAction: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    stopRunAction: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    boot: unasked,
    delete: (agentId) =>
      Effect.sync(() => {
        asked.push(`delete:${agentId}`);

        return { deleted: true as const, txid: "9102" };
      }),
    archive: unasked,
    pin: unasked,
    markRead: (agentId, readMark) =>
      Effect.sync(() => {
        asked.push(`markRead:${agentId}:${readMark}`);

        return { agent: AGENT };
      }),
    remindThread: unasked,
    doneThread: unasked,
    agent: (agentId) =>
      Effect.andThen(
        Effect.sync(() => void asked.push(`page:${agentId}`)),
        Effect.sync(() => agentPageAnswer ?? { agent: PAGE }),
      ),
    pullRequest: (agentId) =>
      Effect.sync(() => {
        asked.push(`pull-request:${agentId}`);

        return PUBLISHED;
      }),
    workspaceTools: () => Effect.die("no Vespin tools read in this suite"),
    setDefaultMachine: () => Effect.die("no default machine set in this suite"),
    githubImage: unasked,
    readProviderKeys: () =>
      Effect.sync(() => {
        asked.push("keys");

        return { keys: keptKeys };
      }),
    saveProviderKey: (save) =>
      Effect.sync(() => {
        asked.push(`save:${save.provider}:${save.key === PROVIDER_KEY ? "the key" : "another"}`);

        return { keys: [KEPT] };
      }),
    copyProviderKeys: unasked,
    removeProviderKey: (removal) =>
      Effect.sync(() => {
        asked.push(`remove:${removal.provider}`);

        return { keys: [] };
      }),
    setProviderKeyForAgents: unasked,
    useResetCredit: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    refreshPlanUsage: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    renameSubscription: unasked,
    setSubscriptionStopAt: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    reorderSubscriptions: unasked,
    startChatGptDeviceLogin: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    pollChatGptDeviceLogin: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    cancelChatGptDeviceLogin: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    startGeminiPlanLogin: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    pollGeminiPlanLogin: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    sendGeminiPlanLoginCode: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    cancelGeminiPlanLogin: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    readGitHubToken: () =>
      Effect.sync(() => {
        asked.push("token");

        return { token: null };
      }),
    saveGitHubToken: (save) =>
      Effect.sync(() => {
        asked.push(`save-token:${save.token === GITHUB_TOKEN ? "the token" : "another"}`);

        return { token: SAVED_TOKEN };
      }),
    removeGitHubToken: () =>
      Effect.sync(() => {
        asked.push("remove-token");

        return { token: null };
      }),
    readAllowedCommands: () => Effect.succeed({ commands: [] }),
    addAllowedCommand: (prefix) =>
      Effect.andThen(
        Effect.sync(() => asked.push(`add-command:${prefix.join(" ")}`)),
        Effect.as(commandAddGate, {
          commands: [{ id: ADDED_COMMAND_ID, prefix, agentId: null, addedAt: NOW }],
        }),
      ),
    editAllowedCommand: () => Effect.succeed({ commands: [] }),
    removeAllowedCommand: () => Effect.succeed({ commands: [] }),

    forgetMemory: unasked,
    saveMemory: (save) =>
      Effect.andThen(
        Effect.sync(() => {
          asked.push(`save-memory:${save.workspaceId}:${save.replaces ?? "new"}`);
        }),
        Effect.andThen(
          Effect.suspend(() => saveGate),
          Effect.sync(() => saveAnswer),
        ),
      ),
    readSlackConfigToken: () => Effect.succeed({ saved: false }),
    saveSlackConfigToken: () => Effect.succeed({ saved: true }),
    removeSlackConfigToken: () => Effect.succeed({ saved: false }),
    listSlackManagerApps: () => Effect.succeed({ managers: [] }),
    listSent: () => Effect.succeed({ messages: [] }),
    createSlackManagerApp: () => Effect.succeed({ app: null, failure: "token_missing" }),
    slackManagerAppInstallUrl: () =>
      Effect.succeed({ url: "https://slack.com/oauth/v2/authorize" }),
    renameSlackManagerApp: () => Effect.succeed({ handle: null, failure: "token_missing" }),
    readSlackMemberToken: () => Effect.succeed({ connected: false }),
    connectSlackMemberToken: () => Effect.succeed({ url: "https://slack.com/oauth/v2/authorize" }),
    disconnectSlackMemberToken: () => Effect.succeed({ connected: false }),
    readSound: () => Effect.succeed({ clip: null }),
    addSound: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    renameSound: unasked,
    removeSound: () => Effect.succeed({ sound: null }),
    chooseSound: ({ slot }) => Effect.succeed({ slot, id: null }),
    writeViewChoice: () => Effect.succeed({}),
    putLater: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
    changeLater: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
    removeLater: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
    markActive: () => Effect.sync(() => void asked.push("active")),
    registerPushDevice: () => Effect.succeed({ done: true as const }),
    unregisterPushDevice: () => Effect.succeed({ done: true as const }),
    pushDeviceStatus: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
    setPushDeviceNotify: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
    registerLiveActivityStartToken: () => Effect.succeed({ done: true as const }),
    registerLiveActivityToken: () => Effect.succeed({ done: true as const }),
    endLiveActivity: () => Effect.succeed({ done: true as const }),
    transcribeDictation: unasked,
    openVoiceSession: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    inboxAttachment: unasked,
    agentPicture: unasked,
    agentPart: unasked,
    markInboxItemRead: (itemId) =>
      Effect.sync(() => {
        asked.push(`inbox-read:${itemId}`);

        if (!marksAnswered) {
          return {
            failure: AGENT_CALL_FAILURE.UNANSWERED,
            cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
          };
        }

        return { id: itemId, unread: false };
      }),
    inboxItemHome: unasked,
    markInboxItemUnread: (itemId) =>
      Effect.sync(() => {
        asked.push(`inbox-unread:${itemId}`);

        return { id: itemId, unread: true };
      }),
    markInboxItemReadMark: (itemId, { readMark, unreadFrom }) =>
      Effect.sync(() => {
        asked.push(`inbox-read-mark:${itemId}:${readMark}:${unreadFrom ?? ""}`);

        return { id: itemId, unread: readMark === READ_MARK.UNREAD };
      }),
    remindInboxItem: (itemId, { until, messageId }) =>
      Effect.sync(() => {
        asked.push(
          `inbox-remind:${itemId}:${until ?? "none"}${messageId === undefined ? "" : `:${messageId}`}`,
        );

        if (writesUnanswered) {
          return {
            failure: AGENT_CALL_FAILURE.UNANSWERED,
            cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
          };
        }

        return { id: itemId, unread: false };
      }),
    markInboxRead: (request) =>
      Effect.sync(() => {
        asked.push(`inbox-read-all:${request?.workspaceId ?? ""}`);

        return { marked: 2 };
      }),
    messageInbox: (itemId, request) =>
      Effect.map(
        Effect.suspend(() => messageGate),
        () => {
          const files = (request.attachments ?? []).map((file) => file.name).join(",");

          const answer =
            request.answers === undefined
              ? ""
              : `:answers ${request.answers.ask} ${request.answers.reply} ${(request.answers.choices ?? []).join(",")}`;

          asked.push(
            `inbox-message:${itemId}:${request.text}:${files}:${request.clientKey}${answer}`,
          );

          if (writesUnanswered) {
            return {
              failure: AGENT_CALL_FAILURE.UNANSWERED,
              cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
            };
          }

          return {
            item: {
              ...ITEM,
              messages: [
                {
                  id: MESSAGE_ID,
                  author: INBOX_MESSAGE_AUTHOR.MEMBER,
                  text: request.text,
                  createdAt: ITEM.updatedAt,
                },
              ],
            },
          };
        },
      ),
    startInboxThread: (request) =>
      Effect.sync(() => {
        asked.push(
          `inbox-start:${request.agentId}:${request.title}:${request.text}:${request.clientKey}`,
        );

        if (writesUnanswered) {
          return {
            failure: AGENT_CALL_FAILURE.UNANSWERED,
            cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
          };
        }

        return {
          item: {
            ...ITEM,
            title: request.title ?? ITEM.title,
            messages: [
              {
                id: MESSAGE_ID,
                author: INBOX_MESSAGE_AUTHOR.MEMBER,
                text: request.text,
                createdAt: ITEM.updatedAt,
              },
            ],
          },
        };
      }),
    closeInbox: (itemId, request) =>
      Effect.sync(() => {
        asked.push(`close:${itemId}:${request.revision}:${request.clientKey}`);
      }).pipe(
        Effect.map(() => {
          if (writesUnanswered) {
            return {
              failure: AGENT_CALL_FAILURE.UNANSWERED,
              cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
            };
          }

          return {
            item: {
              ...ITEM,
              status: INBOX_STATUS.CLOSED,
              closedBy: { userId: "u1", name: "Dana" },
            },
            taken: true,
          };
        }),
      ),
    answerInbox: (itemId, request) =>
      Effect.sync(() => {
        asked.push(`answer:${itemId}:${request.revision}:${request.reply}:${request.clientKey}`);

        return { item: { ...ITEM, revision: 3, status: INBOX_STATUS.ANSWERED }, taken: true };
      }),
    handOffInbox: (itemId, request) =>
      Effect.sync(() => {
        asked.push(`hand-off:${itemId}:${request.revision}:${request.clientKey}`);

        return {
          item: {
            ...ITEM,
            status: INBOX_STATUS.CLOSED,
            closedReason: INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF,
          },
          taken: true,
        };
      }),
    takeBackInbox: (itemId, request) =>
      Effect.sync(() => {
        asked.push(`take-back:${itemId}:${request.clientKey}`);

        return { item: { ...ITEM, status: INBOX_STATUS.OPEN }, outcome: INBOX_TAKE_BACK.TAKEN };
      }),
  };

  return {
    client,
    asked,
    itemsPaged,
    settledFromAsked,
    answerSettledSince: (at: number) => {
      settledSince = at;
    },
    live,
    sealTranscript: (
      next: typeof LIVE_ANSWERED | { readonly failure: "not-found" } | typeof OFFLINE | undefined,
    ) => {
      transcript = next;
    },
    pageNow: (...pages: readonly (TranscriptNowAnswer | { readonly failure: "unanswered" })[]) => {
      pagesNow = pages;
    },
    holdPages: (gate: Effect.Effect<void>) => {
      pageGate = gate;
    },
    holdNewest: (gate: Effect.Effect<void>) => {
      newestGate = gate;
    },
    pageNewest: (page: AgentNewestAnswer | { readonly failure: "unanswered" } | typeof OFFLINE) => {
      newestPage = page;
    },
    answerMarks: (answers: boolean) => {
      marksAnswered = answers;
    },
    holdMessages: (gate: Effect.Effect<void>) => {
      messageGate = gate;
    },
    answerMessage: (answer: AgentMessageAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      messageAnswer = answer;
      messageSendGate = gate;
    },
    answerAgentPage: (answer: AgentPageAnswerView | undefined) => {
      agentPageAnswer = answer;
    },
    answerChat: (answer: AgentChatSendAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      chatAnswer = answer;
      chatSendGate = gate;
    },
    answerFollow: (answer: AgentFollowersAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      followAnswer = answer;
      followGate = gate;
    },
    answerQueue: (answer: AgentQueueAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      queueAnswer = answer;
      queueGate = gate;
    },
    sealScope: (next: typeof LIVE_ANSWERED | { readonly failure: "not-found" } | undefined) => {
      scope = next;
    },
    answerScopeBySync: (answer: (sync: string) => Effect.Effect<unknown>) => {
      scopeBySync = answer;
    },
    sealAccount: (next: typeof LIVE_ANSWERED | typeof LIVE_SIGNED_OUT | undefined) => {
      accountLive = next;
    },
    answerOlder: (
      before: string | undefined,
      page: OlderPage,
      gate: Effect.Effect<void> = Effect.void,
    ) => {
      olderPages.set(before ?? "", { page, gate });
    },
    answerSearch: (query: string, page: OlderPage, gate: Effect.Effect<void> = Effect.void) => {
      searchHits.set(query, { page, gate });
    },
    answerMessageSearch: (
      query: string,
      hits: readonly MessageSearchHit[],
      gate: Effect.Effect<void> = Effect.void,
    ) => {
      messageHits.set(query, { hits, gate });
    },
    sealItems: (next: typeof LIVE_ANSWERED | undefined) => {
      itemsLive = next;
    },
    gateItems: (gate: Effect.Effect<void>) => {
      itemsGate = gate;
    },
    pageItems: (
      pages:
        | readonly Partial<Record<(typeof ITEMS_PARTS)[number], readonly unknown[]>>[]
        | undefined,
      lastPageGate: Effect.Effect<void> = Effect.void,
    ) => {
      itemsPages = pages;
      itemsLastPageGate = lastPageGate;
    },
    leaveWritesUnanswered: (unanswered: boolean) => {
      writesUnanswered = unanswered;
    },
    answerSaves: (answer: MemorySaveAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      saveAnswer = answer;
      saveGate = gate;
    },
    holdCommandAdds: (gate: Effect.Effect<void>) => {
      commandAddGate = gate;
    },
    answerKeys: (keys: readonly ProviderKeySummary[], models: readonly CatalogModel[]) => {
      keptKeys = keys;
      offeredModels = models;
    },
  };
}

export const NOW = 1_800_000_100_000;

export const KEYS_WORKSPACE = "workspace-a";

const SHOWN_KEYS_WORKSPACE: AccountAsksDependencies["keysWorkspace"] = {
  shown: () => Effect.succeed(KEYS_WORKSPACE),
  moved: Effect.succeed(Stream.never),
};

export type TranscriptLive = PolledLive<(typeof TRANSCRIPT_PARTS)[number], typeof LIVE_SIGNED_OUT>;

export type ItemsLive = PolledLive<(typeof ITEMS_PARTS)[number], typeof LIVE_SIGNED_OUT>;

export const LIVE_ANSWERED = "answered";

export const OFFLINE = {
  failure: AGENT_CALL_FAILURE.UNANSWERED,
  cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
} as const;

const TRANSCRIPT_PARTS = [
  "messages",
  "turns",
  "conversation",
  "agent",
  "workers",
  "window",
  "windowParts",
  "queueRevision",
  "launch",
  "boot",
] as const;

const SCOPE_PARTS = ["items", "messages", "files"] as const;
const ACCOUNT_PARTS = ["items", "taskless", "tasks", "automations", "failedRuns"] as const;
const ITEMS_PARTS = ["stamps", "items", "messages", "files"] as const;

const ITEMS_PAGED_AT = "50";
const MEMORIES_PARTS = ["memories"] as const;

const INSTALL_SCRIPT = "https://app.test/install.sh";

type ItemsAnswer = Exclude<ReturnType<ItemsLive["first"]>, { failure: string }>;

function textOf<Row>(row: Row, name: string): string | undefined {
  const value =
    Predicate.isObjectOrArray(row) && Predicate.hasProperty(row, name) ? row[name] : undefined;

  return Predicate.isString(value) ? value : undefined;
}

function itemIdOf<Row>(row: Row): string | undefined {
  return textOf(row, "itemId") ?? textOf(row, "id");
}

interface ItemsBySync {
  readonly rows: Map<string, unknown>;
  readonly at: Map<string, ReadonlyMap<string, string>>;
  readonly messages: Map<string, ReadonlySet<string>>;
}

function bySyncId(
  answer: ItemsAnswer,
  past: string | undefined,
  next: string,
  items: ItemsBySync,
  paged = false,
): ItemsAnswer {
  for (const row of answer.queries.items.rows ?? []) {
    const id = itemIdOf(row);

    if (id !== undefined) items.rows.set(id, row);
  }

  const stamps = answer.queries.stamps.rows ?? [];

  const current = new Map(
    stamps.flatMap((stamp) => {
      const id = itemIdOf(stamp);
      const row = id === undefined ? undefined : items.rows.get(id);

      if (id === undefined || !Predicate.isObjectOrArray(row)) return [];

      const unread =
        Predicate.isObjectOrArray(stamp) && Predicate.hasProperty(stamp, "unread")
          ? stamp.unread
          : undefined;

      return [[id, { stamp, row: { ...row, unread } }] as const];
    }),
  );

  const now = new Map([...current].map(([id, each]) => [id, JSON.stringify(each)] as const));
  const before = past === undefined ? undefined : items.at.get(past);
  items.at.set(next, now);
  const stood = past !== undefined && past === next;
  const moved = [...current.keys()].filter((id) => !stood && before?.get(id) !== now.get(id));
  const gone = before === undefined || stood ? [] : [...before.keys()].filter((id) => !now.has(id));

  const said = new Set((answer.queries.messages.rows ?? []).map((row) => JSON.stringify(row)));
  const saidBefore = past === undefined ? undefined : items.messages.get(past);
  items.messages.set(next, said);

  const movedMessages = (answer.queries.messages.rows ?? []).filter(
    (row) =>
      moved.includes(itemIdOf(row) ?? "") &&
      (!paged || saidBefore === undefined || !saidBefore.has(JSON.stringify(row))),
  );

  const messageIds = new Set(movedMessages.flatMap((row) => textOf(row, "id") ?? []));

  const part = (query: SealedLiveQueryWire, rows: readonly unknown[]): SealedLiveQueryWire => ({
    ...query,
    ...(query.rows === undefined ? undefined : { rows }),
    sync: { ...(past === undefined ? undefined : { past }), next },
    ...(gone.length !== 0 && { gone }),
  });

  const { queries } = answer;

  return {
    ...answer,
    queries: {
      stamps: part(
        queries.stamps,
        moved.flatMap((id) => current.get(id)?.stamp ?? []),
      ),
      items: part(
        queries.items,
        moved.flatMap((id) => current.get(id)?.row ?? []),
      ),
      messages: part(queries.messages, movedMessages),
      files: part(
        queries.files,
        (queries.files.rows ?? []).filter((row) => messageIds.has(textOf(row, "messageId") ?? "")),
      ),
    },
  };
}

const UNANSWERED_CALL = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

interface OlderPage {
  readonly stamps: readonly unknown[];
  readonly items: readonly unknown[];
  readonly tasks?: readonly unknown[];
  readonly agents?: readonly unknown[];
  readonly next?: string;
}

function sealedAnswer(parts: Readonly<Record<string, readonly unknown[]>>) {
  return {
    url: LIVE_POLL_URL,
    queries: Object.fromEntries(
      Object.entries(parts).map(([part, rows]) => [
        part,
        {
          capability: LIVE_POLL_URL,
          queryFingerprint: LIVE_POLL_URL,
          expiresAt: 0,
          digest: "0",
          rows,
        } satisfies SealedLiveQueryWire,
      ]),
    ),
  };
}

function olderAnswer(page: OlderPage) {
  const sealed = (rows: readonly unknown[]): SealedLiveQueryWire => ({
    capability: LIVE_POLL_URL,
    queryFingerprint: LIVE_POLL_URL,
    expiresAt: 0,
    digest: "0",
    rows,
  });

  return {
    url: LIVE_POLL_URL,
    queries: {
      stamps: sealed(page.stamps),
      items: sealed(page.items),
      messages: sealed([]),
      files: sealed([]),
      tasks: sealed(page.tasks ?? []),
      agents: sealed(page.agents ?? []),
    },
    ...(page.next === undefined ? undefined : { next: page.next }),
    settledSince: 0,
  };
}

const NO_PULL_REQUESTS: PullRequestClient = {
  pullRequest: () => Effect.succeed(UNANSWERED_CALL),
  changes: () => Effect.succeed(UNANSWERED_CALL),
  editHistory: () => Effect.succeed(UNANSWERED_CALL),
  overviewPullRequest: () => Effect.succeed(UNANSWERED_CALL),
  overviewChecks: () => Effect.succeed(UNANSWERED_CALL),
  overviewConversation: () => Effect.succeed(UNANSWERED_CALL),
  reviewOptions: () => Effect.succeed(UNANSWERED_CALL),
  viewed: () => Effect.succeed(UNANSWERED_CALL),
  action: () => Effect.succeed(UNANSWERED_CALL),
  generateChapters: () => Effect.succeed(UNANSWERED_CALL),
  githubImage: () => Effect.succeed(UNANSWERED_CALL),
};

export function heldInMemory(): HeldKeptStore & {
  readonly json: (read: string, key: string) => string | undefined;
} {
  const reads = new Map<string, Map<string, string>>();

  return {
    loaded: ({ read, key }) => Effect.sync(() => reads.get(read)?.get(key)),
    kept: ({ read, key }, json) =>
      Effect.sync(() => {
        const keys = reads.get(read) ?? new Map<string, string>();
        keys.set(key, json);
        reads.set(read, keys);
      }),
    forgotten: ({ read, key }) => Effect.sync(() => void reads.get(read)?.delete(key)),
    json: (read, key) => reads.get(read)?.get(key),
  };
}

export const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

export const nextPoll = Effect.andThen(
  settled,
  Effect.andThen(TestClock.adjust(Duration.millis(500)), settled),
);

export const FOLLOWED = { kind: TRANSCRIPT_KIND.AGENT, agentId: AGENT_ID } as const;

type PullRequestPartRead =
  | typeof LIVE_READ.PULL_REQUEST_PUBLISHED
  | typeof LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION
  | typeof LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED;

type SubjectActs = AgentsComposer["acts"] & AccountAsksComposer["acts"];

const NO_TURNS: AgentsDependencies["turns"] = {
  borrowed: () => Option.none(),
  forgetAgent: () => Effect.void,
  kept: () => Effect.succeed({ landed: false, messages: [], head: undefined }),
};

const NO_KEPT_MODELS: KeptModels = {
  loaded: () => Effect.undefined,
  keep: () => Effect.void,
  forget: () => Effect.void,
};

const NO_PREFERENCE_WORKSPACE: AgentsDependencies["preferenceWorkspace"] = {
  shown: () => Effect.undefined,
  moved: Effect.succeed(Stream.empty),
  rows: { shown: () => [], held: () => [] },
};

export function subject(
  options: {
    signedIn?: boolean;
    accountId?: () => string | undefined;
    listed?: (txid: string | undefined) => Effect.Effect<void>;
    agentListed?: (
      agentId: string,
    ) => (AgentSummary & { readonly workspaceId?: string | undefined }) | undefined;
    tasksListed?: (taskIds: readonly string[]) => readonly TaskSummary[];
    reaches?: Reaches;
    itemHome?: (row: PlacedInboxItem) => string | undefined;
    taskListMoves?: Effect.Effect<Stream.Stream<unknown>, never, Scope.Scope>;
    pool?: EntityPool;
    inboxKeeping?: () => InboxKeeping;
    inboxKeepingKnown?: Effect.Effect<void>;
    messagesOn?: () => boolean;
    turns?: AgentsDependencies["turns"];
    keptWords?: KeptWords;
    held?: HeldKeptStore;
    pullRequests?: Partial<PullRequestClient>;
    agentClient?: Partial<AgentClient>;
    keysWorkspace?: AccountAsksDependencies["keysWorkspace"];
  } = {},
) {
  return Effect.gen(function* () {
    const service = fakeService();
    const events: { kind: GatewayEventKind; payload: WireValue; asked: number }[] = [];
    const toldLive = (read: LiveRead) => tellingsOf(events, read);

    const kernel = {
      runMode: { sendsNetwork: true },
      emit: recordingEmit((kind, payload) =>
        events.push({ kind, payload, asked: service.asked.length }),
      ),
      now: () => NOW,
      createId: (() => {
        let made = 0;

        return () => {
          made += 1;

          return `made-${made}`;
        };
      })(),
    };

    const account = { capabilitiesActive: () => options.signedIn ?? true };
    const accountId = options.accountId ?? (() => "user-dana");
    const focus = yield* windowFocus;
    const pool = options.pool ?? (yield* entityPool());
    const coldDrawn: TaskListLiveRows[] = [];

    const composer = yield* composeAgents({
      kernel,
      inboxKeeping: options.inboxKeeping ?? (() => INBOX_KEEPING.WHOLE),
      inboxKeepingKnown: options.inboxKeepingKnown ?? Effect.void,
      messagesOn: options.messagesOn ?? (() => false),
      messagesStood: Effect.void,
      turns: options.turns ?? NO_TURNS,
      keptWords: options.keptWords ?? keptWordsInMemory(),
      keptModels: NO_KEPT_MODELS,
      reader: () => undefined,
      retryInboxRows: Effect.void,
      accountSettingsMoved: Effect.void,
      preferenceWorkspace: NO_PREFERENCE_WORKSPACE,
      inboxAnswered: inboxAnswers(),
      pullRequestListings: Effect.succeed(Stream.empty),
      openedOutside: () => Effect.void,
      inboxNamed: () => Effect.void,
      modelsWorkspace: options.keysWorkspace ?? SHOWN_KEYS_WORKSPACE,
      held: options.held,
      recordProductEvent: () => undefined,
      account,
      accountId,
      kept: yield* keptContent(KEPT_CONTENT_CHARACTERS),
      focus,
      client:
        options.agentClient === undefined
          ? service.client
          : { ...service.client, ...options.agentClient },
      pullRequests: { ...NO_PULL_REQUESTS, ...options.pullRequests },
      ports: {
        list: () => Effect.succeed({ running: false, ports: [] }),
        shared: () => Effect.succeed({ shared: null }),
        share: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
        unshare: () => Effect.succeed({ shared: null }),
      },
      listed: options.listed ?? (() => Effect.void),
      agentListed: options.agentListed ?? (() => undefined),
      tasksListed: options.tasksListed ?? (() => []),
      reaches: options.reaches ?? REACHES_ALL,
      itemHome: options.itemHome ?? (() => undefined),
      taskListMoves: options.taskListMoves ?? Effect.succeed(Stream.empty),
      coldMarked: () => (rows) =>
        Effect.sync(() => {
          coldDrawn.push(rows);
        }),
      pool,
    }).pipe(Effect.provide(noNetwork));

    const accountAsks = yield* composeAccountAsks({
      kernel,
      account,
      accountId,
      focus,
      client: service.client,
      pool,
      held: options.held,
      keysWorkspace: options.keysWorkspace ?? SHOWN_KEYS_WORKSPACE,
      modelsMoved: composer.modelsMoved,
      member: () => ({ userId: accountId() ?? "user-dana", name: "Dana" }),
      repositoriesMoved: Effect.void,
    }).pipe(Effect.provide(noNetwork));

    const transcripts = (
      transcript: { readonly agentId: string; readonly callId?: string } = FOLLOWED,
    ) => {
      const laid: { readonly rows: AppTranscript | undefined; readonly asked: number }[] = [];
      let was: unknown;

      for (const event of events) {
        if (
          event.kind !== GATEWAY_EVENT.LIVE_READ_CHANGED ||
          !isRecord(event.payload) ||
          event.payload.read !== LIVE_READ.TRANSCRIPT
        )
          continue;
        // SAFETY: the held transcripts are the host's own, told as built.
        const held = event.payload.held as AppTranscripts;
        const read = held[transcript.agentId]?.[transcript.callId ?? OWN_TRANSCRIPT];

        if (read === was) continue;
        was = read;
        laid.push({ rows: read?.rows, asked: event.asked });
      }

      return laid;
    };

    const acts: SubjectActs = { ...composer.acts, ...accountAsks.acts };

    return {
      ...service,
      accountInboxFollow: composer.accountInboxFollow,
      acts,
      queueable: composer.queueable(),
      refused: composer.refused,
      transcripts,
      held: (transcript?: { readonly agentId: string; readonly callId?: string }) =>
        transcripts(transcript).map((each) => each.rows),
      coldDrawn,
      accountInboxes: () =>
        events.flatMap((event) =>
          event.kind === GATEWAY_EVENT.ACCOUNT_INBOX_CHANGED ? [event.payload] : [],
        ),
      olderItems: () =>
        events.flatMap((event) =>
          event.kind === GATEWAY_EVENT.INBOX_OLDER_CHANGED ? [event.payload] : [],
        ),
      inboxStarts: () =>
        events.flatMap((event) =>
          event.kind === GATEWAY_EVENT.INBOX_STARTS_CHANGED ? [event.payload] : [],
        ),
      messageSends: () =>
        events.flatMap((event) =>
          event.kind === GATEWAY_EVENT.MESSAGE_SENDS_CHANGED ? [event.payload] : [],
        ),
      lifetime: composer.lifetime,
      accountItems: () =>
        events.flatMap((event) =>
          event.kind === GATEWAY_EVENT.INBOX_ITEMS_CHANGED ? [event.payload] : [],
        ),
      models: () => toldLive(LIVE_READ.MODELS),
      providerKeys: () => toldLive(LIVE_READ.PROVIDER_KEYS),
      githubToken: () => toldLive(LIVE_READ.GITHUB_TOKEN),
      allowedCommands: () => toldLive(LIVE_READ.ALLOWED_COMMANDS),
      memories: () => toldLive(LIVE_READ.MEMORIES),
      later: () => toldLive(LIVE_READ.LATER),
      told: () => toldLive(LIVE_READ.HOLDER_INBOX),
      followers: () => toldLive(LIVE_READ.AGENT_FOLLOWERS),
      managerChats: () =>
        // SAFETY: the held chats are the host's own, told as built.
        toldLive(LIVE_READ.MANAGER_CHAT).map((held) => held as AppManagerChats),
      managerChatThreads: () =>
        // SAFETY: the held threads are the host's own, told as built.
        toldLive(LIVE_READ.MANAGER_CHAT_THREAD).map((held) => held as AppManagerChatThreads),
      managerChatPins: () =>
        // SAFETY: the held pins are the host's own, told as built.
        toldLive(LIVE_READ.MANAGER_CHAT_PINS).map(
          (held) => held as AppHeldById<AppManagerChatPins>,
        ),
      transcriptReads: () =>
        // SAFETY: the held transcripts are the host's own, told as built.
        toldLive(LIVE_READ.TRANSCRIPT).map((held) => held as AppTranscripts),
      pullRequestParts: <Read extends PullRequestPartRead>(read: Read) =>
        // SAFETY: the held parts are the host's own, told as built.
        toldLive(read).map((held) => held as AppState[Read]),
      managerThreads: () =>
        // SAFETY: the held threads are the host's own, told as built.
        toldLive(LIVE_READ.MANAGER_THREADS).map((held) => held as AppManagerThreads),
      open: Effect.andThen(composer.open, Effect.andThen(accountAsks.laid, accountAsks.open)),
      reset: Effect.andThen(composer.reset, accountAsks.reset),
    };
  });
}
