/**
 * agents-subject.ts -- the agents and the account's asks composed over a fake service, as the host composes them, for the tests of each.
 */
import assert from "node:assert/strict";
import { CALL_FAULT } from "@repo/features";
import type { AccountInboxEntry } from "@repo/features/account-inbox-wire";
import { ACCOUNT_PREFERENCES_READ } from "@repo/features/account-preferences-live";
import { APPROVAL_STATUS_OF_ANSWER } from "@repo/features/agent-approval-wire";
import { AGENT_ORIGIN_READ } from "@repo/features/agent-origin-live";
import { AGENT_TRANSCRIPT_READ } from "@repo/features/agent-transcript-live";
import {
  AGENT_CALL_FAILURE,
  type AgentAgentAnswer,
  type AgentChatSendAnswerView,
  type AgentMessageAnswerView,
  type AgentQueueAnswerView,
  type DevicePresenceAnswerView,
  type HostDoneAnswerView,
  type ManagerChatEditAnswerView,
  type ManagerChatReactAnswerView,
  type MemoriesAnswerView,
  type MemorySaveAnswerView,
  type SoundStateView,
  TRANSCRIPT_KIND,
} from "@repo/features/agent-view";
import {
  AGENT_CURSOR_START,
  AGENT_STATUS,
  type AgentNewestAnswer,
  type AgentPage,
  type AgentQueueChange,
  type AgentSummary,
  CHANGED_FILE_STATUS,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { FAILURE_FACT, type FailureFacts, GATE_CLOSED_BY } from "@repo/features/failure-facts";
import { GITHUB_IMAGE_TYPE } from "@repo/features/github-image";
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
  INBOX_IMAGE_TYPE,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_TAKE_BACK,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import {
  LIVE_FIRST_PAGE,
  LIVE_POLL_URL,
  LIVE_READ,
  type LIVE_SIGNED_OUT,
  type LiveRead,
  type SealedLiveQueryWire,
  type TranscriptNowAnswer,
} from "@repo/features/live-wire";
import { MANAGER_CHAT_READ } from "@repo/features/manager-chat-live";
import { MANAGER_THREADS_READ } from "@repo/features/manager-threads-live";
import { WORKSPACE_MEMORIES_READ } from "@repo/features/memory-live";
import type { MemorySummary } from "@repo/features/memory-wire";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeySummary,
} from "@repo/features/provider-key-wire";
import { PULL_REQUEST_CHAPTERS_READ } from "@repo/features/pull-request-chapters-live";
import type { TaskListLiveRows } from "@repo/features/task-list-live";
import type { TaskSummary } from "@repo/features/task-wire";
import {
  GATEWAY_CLIENT_ROLE,
  GATEWAY_EVENT,
  type GatewayEventKind,
  type GatewayMethod,
} from "@repo/gateway";
import { type EntityPool, entityPool } from "@repo/sync";
import { isRecord, type WireRecord, type WireValue } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { Duration, Effect, Exit, Predicate, Scope } from "effect";
import { TestClock } from "effect/testing";
import {
  type AppManagerChats,
  type AppManagerThreads,
  type AppTranscript,
  type AppTranscripts,
  OWN_TRANSCRIPT,
} from "../app-state.js";
import { type AccountAsksClient, composeAccountAsks } from "../compose-account-asks.js";
import {
  type AgentClient,
  composeAgents,
  type KeptModels,
  type PullRequestClient,
} from "../compose-agents.js";
import { type LoopStallsSeam, PlatformLoopStalls } from "../effect/seams.js";
import type { InboxKeeping } from "../inbox-collections.js";
import { KEPT_CONTENT_CHARACTERS, keptContent } from "../kept-content.js";
import type { KeptWords } from "../kept-words.js";
import { windowFocus } from "../window-focus.js";
import { type PolledLive, polledLive } from "./polled-live.js";
import { tellingsOf } from "./told-live.js";

export const TASK_ID = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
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

/** The agent as its own page reads it, with the automation whose run started it. */
export const PAGE: AgentPage = {
  ...AGENT,
  automationId: "5a0c4d2e-8f1b-4c3a-9e7d-2b6f1a8c9d04",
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

/** What the agent published, as the service answers it. */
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

/** The agent's pull request's changed files, as the service answers them, which a turn's changes are read from. */
const CHANGES = {
  pullRequest: {
    url: "https://github.com/acme/relay/pull/123",
    files: [
      {
        path: "src/invite.ts",
        previousPath: null,
        status: CHANGED_FILE_STATUS.MODIFIED,
        additions: 1,
        deletions: 1,
        patch: "@@ -1 +1 @@\n-old\n+new",
        omitted: null,
      },
    ],
    truncated: false,
  },
};

/** The files one of the agent's turns changed, as the service answers them: the pull request's first file, as the turn's. */
export const TURN_CHANGES = {
  files: CHANGES.pullRequest === null ? [] : CHANGES.pullRequest.files.slice(0, 1),
  truncated: false,
} as const;

/** A synthetic key, as Settings carries it once; nothing below may answer it back. */
export const PROVIDER_KEY = "sk-ant-api03-synthetic-0000000000000000wxyz";

/** The id the service gives a command added by hand. */
const ADDED_COMMAND_ID = "4d2e6f8a-1b3c-4d5e-8f7a-9b0c1d2e3f4a";

export const GITHUB_TOKEN = "synthetic-classic-token-0000000000wxyz";

/** What the service answers of a saved token: never the token, and a made-up hint. */
export const SAVED_TOKEN: GitHubTokenSummary = {
  login: "octo-dev",
  hint: "fake…hint",
  status: GITHUB_TOKEN_STATUS.VERIFIED,
  statusAt: 1_000,
  addedAt: 1_000,
  expiresAt: null,
};

/** What the service answers of a kept key: never the key. */
export const MEMORY: MemorySummary = {
  id: "8a1f2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d",
  text: "Deployments go out from the release branch.",
  keptBy: { userId: "user-1", name: "Dean" },
  forgettable: true,
  createdAt: 1,
  updatedAt: 2,
  source: null,
  recalls30d: 0,
  lastRecalledAt: null,
};

export const KEPT: ProviderKeySummary = {
  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  hint: "sk-ant-…wxyz",
  addedAt: 1,
  status: PROVIDER_KEY_STATUS.VERIFIED,
  statusAt: 1,
};

export const ATTACHMENT_ID = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
export const PICTURE_ID = "4fb17055-c16e-4293-bea5-7a8b9cadbec5";
export const MESSAGE_ID = "5ac28166-d27f-4304-8cb6-8b9cadbecdf6";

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

/** That item as what waits across the account carries it. */
export const WAITING: AccountInboxEntry = {
  id: ITEM.id,
  taskId: TASK_ID,
  agentId: AGENT_ID,
  agentTitle: null,
  agentModel: AGENT.model,
  title: ITEM.title,
  revision: ITEM.revision,
  postedAt: ITEM.postedAt,
  updatedAt: ITEM.updatedAt,
};

const context = { client: { clientId: "desktop", role: GATEWAY_CLIENT_ROLE.OPERATOR } };

/** A page with something on it, as the service answers a transcript read unless a test scripts another. */
const SAID = {
  messages: [
    { id: "m-1", role: "assistant" as const, parts: [{ type: "text" as const, text: "Hi" }] },
  ],
  status: AGENT_STATUS.RUNNING,
  title: null,
};

type CommittedIn = { readonly txid?: string };

/** The service as a script, writing down every ask in the order it was made. */
function fakeService() {
  const asked: string[] = [];
  /** The sync id each read of the account's items asked past, in order: empty for a read asked whole, none for one asked around a stall. */
  const itemsAsked: (string | undefined)[] = [];
  /** Each change of a queue the service was asked, as it was asked. */
  const queueChanges: AgentQueueChange[] = [];
  let scope: typeof LIVE_ANSWERED | { readonly failure: "not-found" } | undefined;
  let cursor = AGENT_CURSOR_START;

  let transcript:
    | typeof LIVE_ANSWERED
    | { readonly failure: "not-found" }
    | typeof OFFLINE
    | undefined;

  let accountLive: typeof LIVE_ANSWERED | typeof LIVE_SIGNED_OUT | undefined;
  let itemsLive: typeof LIVE_ANSWERED | undefined;

  /** The pages a read of the account's items asked whole is answered, each part's rows by page; none answers one whole answer. */
  let itemsPages:
    | readonly Partial<Record<(typeof ITEMS_PARTS)[number], readonly unknown[]>>[]
    | undefined;

  /** What the last of those pages waits on before it is answered. */
  let itemsLastPageGate: Effect.Effect<void> = Effect.void;

  /** What the account's items' read keeps to answer by sync id, so a read past one is answered what moved since. */
  const itemsBySync: ItemsBySync = { rows: new Map(), at: new Map() };
  /** The sync id the account's items stand still at, as behind a long transaction; none while it moves. */
  let itemsStalledAt: string | undefined;
  /** Each key a read mark was sent under, in order, and whether the service answers marks at all. */
  const markKeys: (string | undefined)[] = [];
  let marksAnswered = true;

  // Each live read's rows, polled; every followed scope's inbox reads the one script.
  const live = {
    transcript: polledLive<(typeof TRANSCRIPT_PARTS)[number], typeof LIVE_SIGNED_OUT>(
      TRANSCRIPT_PARTS,
    ),
    scope: polledLive(SCOPE_PARTS),
    account: polledLive(ACCOUNT_PARTS),
    items: polledLive<(typeof ITEMS_PARTS)[number], typeof LIVE_SIGNED_OUT>(ITEMS_PARTS),
    memories: polledLive(MEMORIES_PARTS),
    origin: polledLive(["origin"]),
    // A Manager's chat: its newest page, followed; and the older page a read before a `seq` is answered at once, whatever `seq` it names.
    managerChat: polledLive<"messages", { readonly failure: string; readonly cause: FailureFacts }>(
      ["messages"],
    ),
    managerChatOlder: polledLive(["messages"]),
    // The Manager chat threads the account is in: their newest page, followed.
    managerThreads: polledLive(["threads", "messages"]),
    hosts: polledLive(["hosts"]),
    // Note that the account stored no preferences and keeps no clip until a test sets a row, as a new account has none.
    preferences: polledLive(["preferences", "sounds", "soundChoices"], () => ({
      preferences: [],
      sounds: [],
      soundChoices: [],
    })),
  };

  /** Each page of the account's older items the service answers, by the cursor it reads past, the first under none; a page it holds none of goes unanswered. */
  const olderPages = new Map<string, OlderPage>();

  /** The items each query's search finds, by the query, each answered once its gate opens. */
  const searchHits = new Map<
    string,
    { readonly page: OlderPage; readonly gate: Effect.Effect<void> }
  >();

  /** The models the account is offered, as the service answers them; the one Claude model from the start. */
  let offeredModels: readonly CatalogModel[] = MODELS;
  /** What each read of the models waits on before the service answers it. */
  let modelsGate: Effect.Effect<void> = Effect.void;
  /** The account's provider keys, as the service answers them; the one Claude key from the start. */
  let keptKeys: readonly ProviderKeySummary[] = [KEPT];
  // Each page read at once, in turn; the last stands once the others are read.
  let pagesNow: readonly (TranscriptNowAnswer | { readonly failure: "unanswered" })[] = [];
  let pageGate: Effect.Effect<void> = Effect.void;

  // The newest page, as the follow opens with it; none answers one with something on it.
  let newestPage:
    | AgentNewestAnswer
    | { readonly failure: "unanswered" }
    | typeof OFFLINE
    | undefined;

  // The transaction a pin answers it committed in, where it answers one.
  let startTxid: string | undefined;
  // Whether a Start goes unanswered, as one sent offline does.
  let startsUnanswered = false;
  /** Whether each close and reminder goes unanswered, as one sent offline does. */
  let writesUnanswered = false;
  // The transaction the service says each inbox write committed in; none says it changed nothing.
  let committedIn: CommittedIn = {};
  /** The item as the agent changed it first, which a close is answered not taken with; none takes every close. */
  let changedFirst: InboxItem | undefined;
  /** The transaction the service says wrote a sent message's row; none says none was written. */
  let sentTxid: string | undefined;
  /** What a rename, an archive, a change of model, or a switch of servers waits on before the service answers it; nothing from the start. */
  let changeGate: Effect.Effect<void> = Effect.void;
  /** What a change of an agent's queue answers, once its gate lets it; the queue empty at its first revision from the start. */
  let queueAnswer: AgentQueueAnswerView = { queue: { messages: [], revision: 1 } };
  /** What a change of an agent's queue waits on before the service answers it; nothing from the start. */
  let queueGate: Effect.Effect<void> = Effect.void;
  // What a message sent answers once its gate lets it; none answers the agent as it stands.
  let messageAnswer: AgentMessageAnswerView | undefined;
  let messageSendGate: Effect.Effect<void> = Effect.void;
  // What a message sent to a Manager's chat answers; none answers it taken, under one id.
  let chatAnswer: AgentChatSendAnswerView | undefined;
  let chatSendGate: Effect.Effect<void> = Effect.void;
  // What a reaction to a message of a Manager's chat answers; taken, changing what stood, from the start.
  let reactAnswer: ManagerChatReactAnswerView = { changed: true };
  // What an edit of a message of a Manager's chat answers; taken, its words changed.
  const editAnswer: ManagerChatEditAnswerView = { changed: true };
  /** What a forget answers, once its gate lets it; the memories left, with no transaction, from the start. */
  let forgetAnswer: MemoriesAnswerView = { memories: [] };
  /** What a forget waits on before the service answers it; nothing from the start. */
  let forgetGate: Effect.Effect<void> = Effect.void;
  /** What a sound's rename answers, once its gate lets it; no such sound, from the start. */
  let renameAnswer: SoundStateView = { sound: null };
  /** What a sound's rename waits on before the service answers it; nothing from the start. */
  let renameGate: Effect.Effect<void> = Effect.void;
  /** What a memory's save answers, once its gate lets it; unanswered from the start. */
  let saveAnswer: MemorySaveAnswerView = { failure: AGENT_CALL_FAILURE.UNANSWERED };
  /** What a memory's save waits on before the service answers it; nothing from the start. */
  let saveGate: Effect.Effect<void> = Effect.void;
  /** What a message on an inbox thread waits on before the service answers it; nothing from the start. */
  let messageGate: Effect.Effect<void> = Effect.void;
  /** What a host's removal answers, once its gate lets it; unanswered from the start. */
  let removeAnswer: HostDoneAnswerView = { failure: AGENT_CALL_FAILURE.UNANSWERED };
  /** What a host's removal waits on before the service answers it; nothing from the start. */
  let removeGate: Effect.Effect<void> = Effect.void;
  /** What an always-allowed command's add waits on before the service answers it; nothing from the start. */
  let commandAddGate: Effect.Effect<void> = Effect.void;

  /** How long ago the account's devices beat, as the service answers it; unanswered until a test says, and never where it hangs. */
  let presence: Effect.Effect<DevicePresenceAnswerView> = Effect.succeed({
    failure: AGENT_CALL_FAILURE.UNANSWERED,
  });

  /** A plan's inbox as its live read answers it: polled from the one script, or the refusal standing. */
  const scopeLive = (poll: boolean | undefined, after: string | undefined) =>
    Effect.suspend((): Effect.Effect<unknown> => {
      if (scope === undefined) return Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED });

      if (!Predicate.isString(scope)) return Effect.succeed(scope);

      return poll === true ? live.scope.poll(after) : Effect.succeed(live.scope.first());
    });

  // Note that a poll is counted apart from the first ask (`live.transcript.polls`), as each is held until the rows move.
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

  /** The account's inbox as its live read answers it: polled from the one script, or the refusal standing. */
  const accountInboxLive = (userId: string | undefined, poll: boolean, after: string | undefined) =>
    Effect.suspend((): Effect.Effect<unknown> => {
      if (poll !== true) asked.push(`account-inbox-live:${userId}`);

      if (accountLive === undefined) {
        return Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      }

      if (!Predicate.isString(accountLive)) return Effect.succeed(accountLive);

      return poll === true ? live.account.poll(after) : Effect.succeed(live.account.first());
    });

  /** The page `n` of the account's items' whole answer in pages (`itemsPages`), each part naming the page after it, the last the snapshot that shows every write below the sync id they name. */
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

  /** Every page's rows of `pages`, part by part, as one whole answer carries them. */
  const itemsPagesJoined = (pages: NonNullable<typeof itemsPages>) =>
    Object.fromEntries(ITEMS_PARTS.map((part) => [part, pages.flatMap((one) => one[part] ?? [])]));

  /** The account's items as their live read answers them, by the sync id the follow asks past, or by the page of a whole answer it names. */
  const accountItemsLive = (
    userId: string | undefined,
    sync: string | undefined,
    page: string | undefined,
  ) =>
    Effect.suspend((): Effect.Effect<unknown> => {
      itemsAsked.push(sync);

      if (sync === "") asked.push(`account-items-live:${userId}`);

      if (sync === undefined) asked.push(`account-items-whole:${userId}`);

      if (itemsLive === undefined) {
        return Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      }

      // Note that a read in pages is asked whole, or past an id the fake never answered, as the service pages one too far behind, and each page after by the page the last named; a read past the pages' id is held, as nothing moved since.
      if (itemsPages !== undefined) {
        // Note that a reader that names no page is answered every page's rows in one whole answer, as the service answers one, so only a reader that follows pages is answered them.
        if (page === undefined) return Effect.succeed(itemsPage([itemsPagesJoined(itemsPages)], 0));

        // Note that a reader that follows pages names the first as the empty page beside its sync id, so only a page past it names one the fake answered.
        const named = page === LIVE_FIRST_PAGE ? undefined : page;

        if (named !== undefined) asked.push(`account-items-page:${named}`);

        if (sync === ITEMS_PAGED_AT && named === undefined) return Effect.never;

        const n = named === undefined ? 0 : Number(named);
        const answered = Effect.succeed(itemsPage(itemsPages, n));

        return n === itemsPages.length - 1 ? Effect.andThen(itemsLastPageGate, answered) : answered;
      }

      if (sync === undefined) return Effect.succeed(live.items.first());

      const settled = (answer: ItemsAnswer) =>
        itemsStalledAt ?? answer.queries.stamps.digest ?? "0";

      // Note that a stalled id is one a long transaction holds back, as its answers say.
      const stalled = () => itemsStalledAt !== undefined;

      // Note that a read past an id the fake never answered, as one kept on disk by an earlier launch, is answered whole, as the service answers a reader too far behind.
      if (sync === "" || !itemsBySync.at.has(sync)) {
        const whole = live.items.first();

        return Effect.succeed(
          "failure" in whole
            ? whole
            : bySyncId(whole, undefined, settled(whole), itemsBySync, stalled()),
        );
      }

      return Effect.map(live.items.poll(sync), (answer) =>
        "failure" in answer
          ? answer
          : bySyncId(answer, sync, settled(answer), itemsBySync, stalled()),
      );
    });

  const client: AgentClient & AccountAsksClient = {
    models: () =>
      Effect.andThen(
        Effect.sync(() => void asked.push("models")),
        Effect.andThen(
          modelsGate,
          Effect.sync(() => ({ models: offeredModels })),
        ),
      ),
    writeDefault: (choice) =>
      Effect.sync(() => {
        asked.push(`default:${choice.model}:${choice.effort}`);

        return { choice };
      }),
    writeChaptersProvider: (provider) =>
      Effect.sync(() => {
        asked.push(`chapters-provider:${provider}`);

        return { provider };
      }),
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
          case MANAGER_THREADS_READ.name:
            if (poll === undefined) asked.push(`manager-threads-live:${params.userId}`);

            return answered(live.managerThreads);
          case WORKSPACE_MEMORIES_READ.name:
            if (poll === undefined) asked.push(`memories-live:${params.workspaceId}`);

            return answered(live.memories);
          case PULL_REQUEST_CHAPTERS_READ.name:
            return Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED });
          case AGENT_TRANSCRIPT_READ.name:
            return transcriptLive(params.id, params.call, poll !== undefined, poll?.after);
          case TASK_INBOX_READ.name:
            if (poll === undefined) asked.push(`description-inbox-live:${params.id}`);

            return scopeLive(poll !== undefined, poll?.after);
          case ACCOUNT_INBOX_READ.name:
            return accountInboxLive(params.userId, poll !== undefined, poll?.after);
          case INBOX_ITEMS_READ.name:
            return accountItemsLive(params.userId, params.sync, params.page);
          case INBOX_OLDER_READ.name: {
            asked.push(`inbox-older:${params.before ?? ""}`);
            const page = olderPages.get(params.before ?? "");

            return Effect.succeed(
              page === undefined ? { failure: AGENT_CALL_FAILURE.UNANSWERED } : olderAnswer(page),
            );
          }

          case INBOX_SEARCH_READ.name: {
            asked.push(`inbox-search:${params.query}`);
            const hits = searchHits.get(params.query ?? "");

            return hits === undefined
              ? Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED })
              : Effect.as(hits.gate, olderAnswer(hits.page));
          }

          default:
            return assert.fail(`no script answers the live read ${read.name}`);
        }
      })) as AgentClient["liveRead"],
    devicePresence: () =>
      Effect.suspend(() => {
        asked.push("presence");

        return presence;
      }),
    removeHost: (id) =>
      Effect.andThen(
        Effect.sync(() => {
          asked.push(`remove-host:${id}`);
        }),
        Effect.andThen(
          Effect.suspend(() => removeGate),
          Effect.sync(() => removeAnswer),
        ),
      ),
    changeMachine: () => Effect.succeed({ failure: "unanswered" }),
    removeMachine: () => Effect.succeed({ failure: "unanswered" }),
    answerMachineAsk: () => Effect.succeed({ failure: "unanswered" }),
    machineAllowedApps: () => Effect.succeed({ machines: [] }),
    macAppIcon: () => Effect.succeed({}),
    readHostPairing: () => Effect.succeed({ failure: "unanswered" }),
    approveHostPairing: () => Effect.succeed({ failure: "unanswered" }),
    denyHostPairing: () => Effect.succeed({ failure: "unanswered" }),
    list: (taskId, includeArchived) =>
      Effect.sync(() => {
        asked.push(includeArchived === true ? `list:${taskId}:archived` : `list:${taskId}`);

        return { agents: [AGENT] };
      }),
    listWorkspace: ({ workspaceId, repository }) =>
      Effect.sync(() => {
        asked.push(`workspace:${workspaceId}:${repository ?? "any"}`);

        return { agents: [AGENT] };
      }),
    start: (taskId, request) =>
      Effect.sync((): AgentAgentAnswer => {
        asked.push(`start:${taskId}:${request.idempotencyKey}:${request.model ?? "default"}`);

        if (startsUnanswered) {
          return {
            failure: AGENT_CALL_FAILURE.UNANSWERED,
            cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
          };
        }

        const agent = { ...AGENT, status: AGENT_STATUS.STARTING };

        return startTxid === undefined ? { agent } : { agent, txid: startTxid };
      }),
    startFrom: (request) =>
      Effect.sync(() => {
        asked.push(`start-from:${request.from?.agentId}:${request.idempotencyKey}`);

        return { agent: { ...AGENT, status: AGENT_STATUS.STARTING } };
      }),
    createManager: (request) =>
      Effect.sync(() => {
        asked.push(`create-manager:${request.workspaceId}:${request.idempotencyKey}`);

        return { agent: { ...AGENT, status: AGENT_STATUS.STARTING } };
      }),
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
      Effect.sync(() => {
        asked.push(
          (callId === undefined
            ? `messages-newest:${agentId}`
            : `worker-newest:${agentId}:${callId}`) + (cut === true ? ":cut" : ""),
        );

        // Note that a newest page the test says fails fails so, the network's failure among them; otherwise the service answers an agent the account does not reach not found on every read alike.
        if (newestPage !== undefined && "failure" in newestPage) return newestPage;

        if (Predicate.isObjectKeyword(transcript)) return transcript;

        return newestPage ?? { ...SAID, cursor: "1:0" };
      }),
    messagesBefore: (agentId, before, callId, cut) =>
      Effect.sync(() => {
        asked.push(
          (callId === undefined
            ? `messages-before:${agentId}:${before}`
            : `worker-before:${agentId}:${callId}:${before}`) + (cut === true ? ":cut" : ""),
        );

        return { messages: SAID.messages, before: "3" };
      }),
    chatReact: (agentId, messageId, request) =>
      Effect.sync(() => {
        asked.push(`chatReact:${agentId}:${messageId}:${request.kind}:${request.reacted}`);

        return reactAnswer;
      }),
    chatEdit: (agentId, messageId, request) =>
      Effect.sync(() => {
        asked.push(`chatEdit:${agentId}:${messageId}:${request.text}`);

        return editAnswer;
      }),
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

          return sentTxid === undefined ? { agent: AGENT } : { agent: AGENT, txid: sentTxid };
        }),
      ),
    choose: (agentId, choice) =>
      Effect.map(changeGate, () => {
        asked.push(`choose:${agentId}:${choice.model}:${choice.effort}`);

        return { agent: { ...AGENT, ...choice } };
      }),
    rename: (agentId, request) =>
      Effect.map(changeGate, () => {
        asked.push(`rename:${agentId}:${request.title}`);

        return { agent: { ...AGENT, title: request.title } };
      }),
    switchServers: (agentId, request) =>
      Effect.map(changeGate, () => {
        asked.push(`servers:${agentId}:${request.disabledServers.join(",")}`);

        return { agent: { ...AGENT, disabledServers: request.disabledServers } };
      }),
    choosePermissionMode: (agentId, request) =>
      Effect.map(changeGate, () => {
        asked.push(`permissionMode:${agentId}:${request.permissionMode}`);

        return { agent: { ...AGENT, permissionMode: request.permissionMode } };
      }),
    changeFace: (agentId, request) =>
      Effect.map(changeGate, () => {
        asked.push(`face:${agentId}:${request.face.character}:${request.face.color}`);

        return { agent: { ...AGENT, face: request.face } };
      }),
    followers: () => Effect.succeed(UNANSWERED_CALL),
    follow: () => Effect.succeed(UNANSWERED_CALL),
    setFollowerMachines: () => Effect.succeed(UNANSWERED_CALL),
    changeFollower: () => Effect.succeed(UNANSWERED_CALL),
    answerApproval: (agentId, approvalId, request) =>
      Effect.map(changeGate, () => {
        asked.push(`answerApproval:${agentId}:${approvalId}:${request.answer}`);

        return { approval: { id: approvalId, status: APPROVAL_STATUS_OF_ANSWER[request.answer] } };
      }),
    changeQueue: (agentId, change) =>
      Effect.andThen(
        Effect.suspend(() => queueGate),
        Effect.sync(() => {
          asked.push(`queue:${agentId}:${change.change}`);
          queueChanges.push(change);

          return queueAnswer;
        }),
      ),
    stop: (agentId) =>
      Effect.sync(() => {
        asked.push(`stop:${agentId}`);

        return { agent: { ...AGENT, status: AGENT_STATUS.CANCELED } };
      }),
    rewind: (agentId, messageId) =>
      Effect.sync(() => {
        asked.push(`rewind:${agentId}:${messageId}`);

        return { agent: AGENT };
      }),
    clear: (agentId) =>
      Effect.sync(() => {
        asked.push(`clear:${agentId}`);

        return { agent: AGENT };
      }),
    warm: () => Effect.succeed({ warm: true as const }),
    runAction: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    stopRunAction: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    boot: (agentId) =>
      Effect.sync(() => {
        asked.push(`boot:${agentId}`);

        return { agent: { ...AGENT, status: AGENT_STATUS.STARTING } };
      }),
    replyButton: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    pressReplyButton: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    delete: (agentId) =>
      Effect.map(changeGate, () => {
        asked.push(`delete:${agentId}`);

        return { deleted: true as const, txid: "9102" };
      }),
    archive: (agentId, request) =>
      Effect.map(changeGate, () => {
        asked.push(`archive:${agentId}:${String(request.archived)}`);

        return { agent: { ...AGENT, archivedAt: 1_800_000_120_000 } };
      }),
    pin: (agentId, request) =>
      Effect.sync(() => {
        asked.push(`pin:${agentId}:${String(request.pinned)}`);

        return { agent: AGENT };
      }),
    markRead: (agentId, readMark) =>
      Effect.sync(() => {
        asked.push(`markRead:${agentId}:${readMark}`);

        return { agent: AGENT };
      }),
    remindThread: (agentId, thread, { until, messageId }) =>
      Effect.sync(() => {
        asked.push(
          `remindThread:${agentId}:${thread}:${until ?? "none"}${messageId === undefined ? "" : `:${messageId}`}`,
        );

        return { thread, remindAt: until };
      }),
    agent: (agentId) =>
      Effect.sync(() => {
        asked.push(`page:${agentId}`);

        return { agent: PAGE };
      }),
    pullRequest: (agentId) =>
      Effect.sync(() => {
        asked.push(`pull-request:${agentId}`);

        return PUBLISHED;
      }),
    turnChanges: (agentId, messageId) =>
      Effect.sync(() => {
        asked.push(`turn-changes:${agentId}:${messageId}`);

        return TURN_CHANGES;
      }),
    workspaceTools: () => Effect.die("no Vespin tools read in this suite"),
    setDefaultMachine: () => Effect.die("no default machine set in this suite"),
    githubImage: (agentId, src) =>
      Effect.sync(() => {
        asked.push(`github-image:${agentId}:${src}`);

        return { contentType: GITHUB_IMAGE_TYPE.PNG, base64: "iVBORw0KGgo=" };
      }),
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
    removeProviderKey: (removal) =>
      Effect.sync(() => {
        asked.push(`remove:${removal.provider}`);

        return { keys: [] };
      }),
    setProviderKeyForAgents: (change) =>
      Effect.sync(() => {
        asked.push(`forAgents:${change.kind}:${String(change.forAgents)}`);

        return { keys: [] };
      }),
    useResetCredit: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    refreshPlanUsage: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    renameSubscription: (rename) =>
      Effect.sync(() => {
        asked.push(`rename:${rename.subscriptionId}`);

        return { keys: [] };
      }),
    reorderSubscriptions: (order) =>
      Effect.sync(() => {
        asked.push(`reorder:${order.subscriptionIds.join(",")}`);

        return { keys: [] };
      }),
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

    forgetMemory: (forget) =>
      Effect.andThen(
        Effect.sync(() => {
          asked.push(`forget:${forget.workspaceId}:${forget.id}`);
        }),
        Effect.andThen(
          Effect.suspend(() => forgetGate),
          Effect.sync(() => forgetAnswer),
        ),
      ),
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
    readSound: () => Effect.succeed({ clip: null }),
    addSound: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    renameSound: () =>
      Effect.andThen(
        Effect.suspend(() => renameGate),
        Effect.sync(() => renameAnswer),
      ),
    removeSound: () => Effect.succeed({ sound: null }),
    chooseSound: ({ slot }) => Effect.succeed({ slot, id: null }),
    writeViewChoice: () => Effect.succeed({}),
    markActive: () => Effect.sync(() => void asked.push("active")),
    registerPushDevice: () => Effect.succeed({ done: true as const }),
    unregisterPushDevice: () => Effect.succeed({ done: true as const }),
    pushDeviceStatus: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
    setPushDeviceNotify: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
    registerLiveActivityStartToken: () => Effect.succeed({ done: true as const }),
    registerLiveActivityToken: () => Effect.succeed({ done: true as const }),
    endLiveActivity: () => Effect.succeed({ done: true as const }),
    transcribeDictation: (clip) =>
      Effect.sync(() => {
        asked.push(`transcribe:${clip.audio}:${clip.keywords.join(",")}`);

        return { text: "Run the tests" };
      }),
    openVoiceSession: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    inboxAttachment: (itemId, attachmentId) =>
      Effect.sync(() => {
        asked.push(`attachment:${itemId}:${attachmentId}`);

        return { contentType: INBOX_IMAGE_TYPE.PNG, base64: "iVBORw0KGgo=" };
      }),
    agentPicture: (agentId, pictureId, callId) =>
      Effect.sync(() => {
        asked.push(`picture:${agentId}:${pictureId}:${callId ?? ""}`);

        return { contentType: INBOX_IMAGE_TYPE.PNG, base64: "iVBORw0KGgo=" };
      }),
    agentPart: (agentId, messageId, index, callId) =>
      Effect.sync(() => {
        asked.push(`part:${agentId}:${messageId}:${index}:${callId ?? ""}`);

        return { part: { type: "reasoning", text: "Whole." } };
      }),
    markInboxItemRead: (itemId, key) =>
      Effect.sync(() => {
        asked.push(`inbox-read:${itemId}`);
        markKeys.push(key);

        if (!marksAnswered) {
          return {
            failure: AGENT_CALL_FAILURE.UNANSWERED,
            cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
          };
        }

        return { id: itemId, unread: false, ...committedIn };
      }),
    inboxItemHome: (itemId) =>
      Effect.sync(() => {
        asked.push(`inbox-home:${itemId}`);

        return { agentId: ITEM.agentId, taskId: TASK_ID, workspaceId: "workspace-1" };
      }),
    markInboxItemUnread: (itemId) =>
      Effect.sync(() => {
        asked.push(`inbox-unread:${itemId}`);

        return { id: itemId, unread: true, ...committedIn };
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

        return { id: itemId, unread: false, ...committedIn };
      }),
    markInboxRead: (request) =>
      Effect.sync(() => {
        asked.push(`inbox-read-all:${request?.workspaceId ?? ""}`);

        return { marked: 2, ...committedIn };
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
            ...committedIn,
          };
        },
      ),
    startInboxThread: (request) =>
      Effect.sync(() => {
        asked.push(
          `inbox-start:${request.agentId}:${request.title}:${request.text}:${request.clientKey}`,
        );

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

          if (changedFirst !== undefined) return { item: changedFirst, taken: false };

          return {
            item: {
              ...ITEM,
              status: INBOX_STATUS.CLOSED,
              closedBy: { userId: "u1", name: "Dana" },
            },
            taken: true,
            ...committedIn,
          };
        }),
      ),
    answerInbox: (itemId, request) =>
      Effect.sync(() => {
        asked.push(`answer:${itemId}:${request.revision}:${request.reply}:${request.clientKey}`);

        return { item: { ...ITEM, revision: 3, status: INBOX_STATUS.ANSWERED }, taken: true };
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
    itemsAsked,
    queueChanges,
    live,
    /** Whether the service answers a transcript's live read, or that the account reaches no such agent; none answers unanswered. */
    sealTranscript: (
      next: typeof LIVE_ANSWERED | { readonly failure: "not-found" } | typeof OFFLINE | undefined,
    ) => {
      transcript = next;
    },
    /** The pages the service answers read at once, in turn, or that it did not answer one. */
    pageNow: (...pages: readonly (TranscriptNowAnswer | { readonly failure: "unanswered" })[]) => {
      pagesNow = pages;
    },
    /** What a page read at once waits on before the service answers it; nothing from the start. */
    holdPages: (gate: Effect.Effect<void>) => {
      pageGate = gate;
    },
    /** The newest page the service answers. */
    pageNewest: (page: AgentNewestAnswer | { readonly failure: "unanswered" } | typeof OFFLINE) => {
      newestPage = page;
    },
    /** The transaction the service answers a sent message with. */
    sendTxid: (txid: string | undefined) => {
      sentTxid = txid;
    },
    markKeys,
    /** Whether the service answers a read mark, or no answer comes back, as offline. */
    answerMarks: (answers: boolean) => {
      marksAnswered = answers;
    },
    /** What a change to an agent waits on before the service answers it. */
    holdChanges: (gate: Effect.Effect<void>) => {
      changeGate = gate;
    },
    /** What a message on an inbox thread waits on before the service answers it. */
    holdMessages: (gate: Effect.Effect<void>) => {
      messageGate = gate;
    },
    /** What a message sent to an agent answers from now on, once `gate` lets it. */
    answerMessage: (answer: AgentMessageAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      messageAnswer = answer;
      messageSendGate = gate;
    },
    /** What a message sent to a Manager's chat answers from now on, once `gate` lets it. */
    answerChat: (answer: AgentChatSendAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      chatAnswer = answer;
      chatSendGate = gate;
    },
    /** What a reaction to a message of a Manager's chat answers from now on. */
    answerReact: (answer: ManagerChatReactAnswerView) => {
      reactAnswer = answer;
    },
    /** What a change of an agent's queue answers from now on, once `gate` lets it. */
    answerQueue: (answer: AgentQueueAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      queueAnswer = answer;
      queueGate = gate;
    },
    /** Whether the service answers a plan's inbox's live read, or that the account reaches none; none answers unanswered. */
    sealScope: (next: typeof LIVE_ANSWERED | { readonly failure: "not-found" } | undefined) => {
      scope = next;
    },
    /** The transaction the service says each inbox write committed in from now on; none says it changed nothing. */
    commitIn: (txid: string | undefined) => {
      committedIn = txid === undefined ? {} : { txid };
    },
    /** The item as the agent changed it before any close from now on, which the service answers each close not taken with. */
    changeFirst: (item: InboxItem) => {
      changedFirst = item;
    },
    /** Whether the service answers the account inbox's live read, or that the session signed out; none answers unanswered. */
    sealAccount: (next: typeof LIVE_ANSWERED | typeof LIVE_SIGNED_OUT | undefined) => {
      accountLive = next;
    },
    /** The page of the account's older items the service answers past `before`, the first where it names none, from now on. */
    answerOlder: (before: string | undefined, page: OlderPage) => {
      olderPages.set(before ?? "", page);
    },
    /** The items the service's search finds by `query` from now on, answered once `gate` opens. */
    answerSearch: (query: string, page: OlderPage, gate: Effect.Effect<void> = Effect.void) => {
      searchHits.set(query, { page, gate });
    },
    /** Whether the service answers the account's items' live read; none answers unanswered. */
    sealItems: (next: typeof LIVE_ANSWERED | undefined) => {
      itemsLive = next;
    },
    /** Has every read of the account's items asked whole answered in `pages`, each part's rows by page, as the service pages a whole answer to a build that reads pages; none answers one whole answer again. */
    pageItems: (
      pages:
        | readonly Partial<Record<(typeof ITEMS_PARTS)[number], readonly unknown[]>>[]
        | undefined,
      lastPageGate: Effect.Effect<void> = Effect.void,
    ) => {
      itemsPages = pages;
      itemsLastPageGate = lastPageGate;
    },
    /** Holds the account items' sync id where it stands, as a long transaction does, so each read past it is answered nothing moved. */
    stallItems: () => {
      const first = live.items.first();
      itemsStalledAt = "failure" in first ? undefined : first.queries.stamps.digest;
    },
    /** The transaction a Start answers it committed in; none answers none. */
    startCommits: (txid: string | undefined) => {
      startTxid = txid;
    },
    /** Whether each Start from now on goes unanswered, as one sent offline does. */
    leaveStartsUnanswered: (unanswered: boolean) => {
      startsUnanswered = unanswered;
    },
    /** Whether each close and reminder from now on goes unanswered, as one sent offline does. */
    leaveWritesUnanswered: (unanswered: boolean) => {
      writesUnanswered = unanswered;
    },
    /** What each host's removal answers from now on, and what it waits on before it does. */
    answerRemoves: (answer: HostDoneAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      removeAnswer = answer;
      removeGate = gate;
    },
    /** What each forget answers from now on, and what it waits on before it does. */
    answerForgets: (answer: MemoriesAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      forgetAnswer = answer;
      forgetGate = gate;
    },
    /** What each sound's rename answers from now on, and what it waits on before it does. */
    answerRenames: (answer: SoundStateView, gate: Effect.Effect<void> = Effect.void) => {
      renameAnswer = answer;
      renameGate = gate;
    },
    /** What each memory's save answers from now on, and what it waits on before it does. */
    answerSaves: (answer: MemorySaveAnswerView, gate: Effect.Effect<void> = Effect.void) => {
      saveAnswer = answer;
      saveGate = gate;
    },
    /** What each always-allowed command's add waits on before the service answers it, from now on. */
    holdCommandAdds: (gate: Effect.Effect<void>) => {
      commandAddGate = gate;
    },
    /** How long ago the account's devices beat, as the service answers from now on. */
    answerPresence: (next: DevicePresenceAnswerView) => {
      presence = Effect.succeed(next);
    },
    /** What each read of the models waits on before the service answers it, from now on. */
    holdModels: (gate: Effect.Effect<void>) => {
      modelsGate = gate;
    },
    /** The account's provider keys and the models it is offered as the service answers them from now on. */
    answerKeys: (keys: readonly ProviderKeySummary[], models: readonly CatalogModel[]) => {
      keptKeys = keys;
      offeredModels = models;
    },
    /** Every read of how long ago the devices beat failing from now on, as one past its deadline does. */
    failPresence: () => {
      presence = Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED });
    },
  };
}

/** Now, as the host reads it in these tests. */
export const NOW = 1_800_000_100_000;

/** A transcript's live read as the test scripts it. */
export type TranscriptLive = PolledLive<(typeof TRANSCRIPT_PARTS)[number], typeof LIVE_SIGNED_OUT>;

/** The account's items' live read as a test drives it, which may refuse the session as signed out. */
export type ItemsLive = PolledLive<(typeof ITEMS_PARTS)[number], typeof LIVE_SIGNED_OUT>;

/** That the service answers a live read, its rows polled from the test's script (`polledLive`). */
export const LIVE_ANSWERED = "answered";

/** A live read whose call got no answer at all, as one sent offline ends. */
export const OFFLINE = {
  failure: AGENT_CALL_FAILURE.UNANSWERED,
  cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
} as const;

/** What a call the closed account gate kept from the service answers: unanswered, saying the gate stood closed for want of an account. */
export const GATE_CLOSED_SIGNED_OUT = {
  failure: AGENT_CALL_FAILURE.UNANSWERED,
  cause: { _tag: FAILURE_FACT.GATE_CLOSED, code: GATE_CLOSED_BY.NO_ACCOUNT },
};

/** The parts of a transcript's live read, of a plan's inbox's, and of the account inbox's. */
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
export const ACCOUNT_PARTS = ["items", "taskless", "tasks", "automations", "failedRuns"] as const;
export const ITEMS_PARTS = ["stamps", "items", "messages", "files"] as const;

/** The sync id every page of the account items' whole answer in pages names (`pageItems`). */
const ITEMS_PAGED_AT = "50";
const MEMORIES_PARTS = ["memories"] as const;

/** The install script's address the hosts' read answers beside them. */
const INSTALL_SCRIPT = "https://app.test/install.sh";

/** The account's items' read as the service answers it, before it is read by sync id. */
type ItemsAnswer = Exclude<ReturnType<ItemsLive["first"]>, { failure: string }>;

/** A row's text field `name`; none where it carries none. */
function textOf<Row>(row: Row, name: string): string | undefined {
  const value =
    Predicate.isObjectOrArray(row) && Predicate.hasProperty(row, name) ? row[name] : undefined;

  return Predicate.isString(value) ? value : undefined;
}

/** The id a row of the account's items names its item by: its own, or the item its message is on. */
function itemIdOf<Row>(row: Row): string | undefined {
  return textOf(row, "itemId") ?? textOf(row, "id");
}

/** What the fake keeps of the account's items to answer them by sync id: each item's last row set, and the items as they stood at each id answered. */
interface ItemsBySync {
  readonly rows: Map<string, unknown>;
  readonly at: Map<string, ReadonlyMap<string, string>>;
}

/**
 * The account's items' read as the service answers it by sync id. The
 * items there are are those the stamps a test set name, each its last row
 * set, its read mark the stamp's, as a service that resends an item whole
 * with its mark. Past no id it is every one, each part with the id to read
 * past next; past an id, only those that moved since, with the ids of
 * those that stand no longer, and nothing where the id stands still.
 */
function bySyncId(
  answer: ItemsAnswer,
  past: string | undefined,
  next: string,
  items: ItemsBySync,
  heldBack: boolean,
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

  const movedMessages = (answer.queries.messages.rows ?? []).filter((row) =>
    moved.includes(itemIdOf(row) ?? ""),
  );

  const messageIds = new Set(movedMessages.flatMap((row) => textOf(row, "id") ?? []));

  // Note that a read answered before the test set any rows carries none, as one Realtime sealed does.
  const part = (query: SealedLiveQueryWire, rows: readonly unknown[]): SealedLiveQueryWire => ({
    ...query,
    ...(query.rows === undefined ? undefined : { rows }),
    sync: { ...(past === undefined ? undefined : { past }), next, ...(heldBack && { heldBack }) },
    ...(past === undefined ? undefined : { gone }),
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

/** One page of the account's older items as a test sets it: each part's rows, and the page after it where one stands. */
export interface OlderPage {
  readonly stamps: readonly unknown[];
  readonly items: readonly unknown[];
  readonly tasks?: readonly unknown[];
  readonly agents?: readonly unknown[];
  readonly next?: string;
}

/** `page` as the service answers its older items' read, each part sealed with its rows inline. */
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

/** The service's side of a pull request named by its repository, which no test here asks, so it answers none. */
const NO_PULL_REQUESTS: PullRequestClient = {
  pullRequest: () => Effect.succeed(UNANSWERED_CALL),
  changes: () => Effect.succeed(UNANSWERED_CALL),
  overviewPullRequest: () => Effect.succeed(UNANSWERED_CALL),
  overviewChecks: () => Effect.succeed(UNANSWERED_CALL),
  overviewConversation: () => Effect.succeed(UNANSWERED_CALL),
  reviewOptions: () => Effect.succeed(UNANSWERED_CALL),
  viewed: () => Effect.succeed(UNANSWERED_CALL),
  action: () => Effect.succeed(UNANSWERED_CALL),
  generateChapters: () => Effect.succeed(UNANSWERED_CALL),
  githubImage: () => Effect.succeed(UNANSWERED_CALL),
};

/** Every step a follow has to take, taken: it runs on a fiber of its own. */
export const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

/** Every step taken, then the host's next poll asked, which waits half a second after the last answered (`live-follow.ts`). */
export const nextPoll = Effect.andThen(
  settled,
  Effect.andThen(TestClock.adjust(Duration.millis(500)), settled),
);

/**
 * A live follow's read held as one window's stream holds it, in a scope of
 * its own, answering the effect that lets it go, as the window's stream
 * closing does.
 */
export function holding(
  hold: Effect.Effect<void, never, Scope.Scope>,
): Effect.Effect<Effect.Effect<void>> {
  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    yield* Scope.provide(hold, scope);

    return Scope.close(scope, Exit.void);
  });
}

/** The agent's own transcript, as a window follows it. */
export const FOLLOWED = { kind: TRANSCRIPT_KIND.AGENT, agentId: AGENT_ID } as const;

export function subject(
  options: {
    signedIn?: boolean;
    sendsNetwork?: boolean;
    accountId?: () => string | undefined;
    listed?: (txid: string | undefined) => Effect.Effect<void>;
    agentListed?: (agentId: string) => AgentSummary | undefined;
    tasksListed?: (taskIds: readonly string[]) => readonly TaskSummary[];
    repositoriesMoved?: Effect.Effect<void>;
    pool?: EntityPool;
    inboxKeeping?: InboxKeeping;
    keptWords?: KeptWords;
    keptModels?: KeptModels;
    /** Whether the task list may be read outside of, which a page of older items draws its tasks into; true from the start. */
    readableOutside?: () => boolean;
    /** The platform's loop stalls, provided beside the composer as it is built, as the desktop's main provides them; none where the platform hears none. */
    stalls?: LoopStallsSeam;
  } = {},
) {
  return Effect.gen(function* () {
    const service = fakeService();
    // Each event with how many reads the service had been asked as it was told.
    const events: { kind: GatewayEventKind; payload: WireValue; asked: number }[] = [];
    /** Every telling of a live follow's slice (`LIVE_READ_CHANGED`) named `read`, whole, in order. */
    const toldLive = (read: LiveRead) => tellingsOf(events, read);

    const kernel = {
      runMode: { sendsNetwork: options.sendsNetwork ?? true },
      emit: (kind: GatewayEventKind, payload: WireValue) =>
        void events.push({ kind, payload, asked: service.asked.length }),
      now: () => NOW,
    };

    const account = { capabilitiesActive: () => options.signedIn ?? true };
    const accountId = options.accountId ?? (() => "user-dana");
    const focus = yield* windowFocus;
    const pool = options.pool ?? (yield* entityPool());
    /** The rows each page of older items drew into the task list as cold tasks, in order. */
    const coldDrawn: TaskListLiveRows[] = [];
    const readableOutside = options.readableOutside ?? (() => true);

    const composing = composeAgents({
      kernel,
      ...(options.inboxKeeping === undefined ? undefined : { inboxKeeping: options.inboxKeeping }),
      ...(options.keptWords === undefined ? undefined : { keptWords: options.keptWords }),
      ...(options.keptModels === undefined ? undefined : { keptModels: options.keptModels }),
      recordProductEvent: () => undefined,
      account,
      accountId,
      kept: yield* keptContent(KEPT_CONTENT_CHARACTERS),
      focus,
      client: service.client,
      pullRequests: NO_PULL_REQUESTS,
      // Note that no test here asks an agent's ports, so their service is a sandbox that is not running.
      ports: {
        list: () => Effect.succeed({ running: false, ports: [] }),
        shared: () => Effect.succeed({ shared: null }),
        share: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
        unshare: () => Effect.succeed({ shared: null }),
      },
      ...(options.listed === undefined ? undefined : { listed: options.listed }),
      ...(options.agentListed === undefined ? undefined : { agentListed: options.agentListed }),
      ...(options.tasksListed === undefined ? undefined : { tasksListed: options.tasksListed }),
      coldMarked: () =>
        readableOutside()
          ? (rows) =>
              Effect.sync(() => {
                coldDrawn.push(rows);
              })
          : undefined,
      pool,
    }).pipe(Effect.provide(noNetwork));

    const composer = yield* options.stalls === undefined
      ? composing
      : Effect.provideService(composing, PlatformLoopStalls, options.stalls);

    // Note that the account's asks are composed beside the agents as the host composes them (`compose-host.ts`).
    const accountAsks = yield* composeAccountAsks({
      kernel,
      account,
      accountId,
      focus,
      client: service.client,
      pool,
      modelsMoved: composer.modelsMoved,
      ...(options.repositoriesMoved === undefined
        ? undefined
        : { repositoriesMoved: options.repositoriesMoved }),
    }).pipe(Effect.provide(noNetwork));

    /** A Gateway method either composer answers, called as a window calls it. */
    const call = (method: GatewayMethod, params: WireRecord = {}) => {
      const handler = composer.methods[method] ?? accountAsks.methods[method];
      assert.ok(handler, `no handler for ${method}`);

      return handler(params, context);
    };

    /**
     * Each read of `transcript` the host laid on the held transcripts as it
     * moved, its rows, none where it held none, and how many reads the
     * service had been asked as each was laid, in order.
     */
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

    return {
      call,
      /** Both composers' declared acts, each handed its input as the port reads it. */
      acts: { ...composer.acts, ...accountAsks.acts },
      /** The composer's row writes that may wait, as a relaunch lays its queue back by. */
      queueable: composer.queueable,
      refused: composer.refused,
      transcripts,
      /** Each of `transcript`'s rows the host laid, in order. */
      held: (transcript?: { readonly agentId: string; readonly callId?: string }) =>
        transcripts(transcript).map((each) => each.rows),
      asked: service.asked,
      itemsAsked: service.itemsAsked,
      queueChanges: service.queueChanges,
      startCommits: service.startCommits,
      leaveStartsUnanswered: service.leaveStartsUnanswered,
      leaveWritesUnanswered: service.leaveWritesUnanswered,
      answerRemoves: service.answerRemoves,
      answerForgets: service.answerForgets,
      answerRenames: service.answerRenames,
      answerSaves: service.answerSaves,
      answerPresence: service.answerPresence,
      holdCommandAdds: service.holdCommandAdds,
      answerKeys: service.answerKeys,
      holdModels: service.holdModels,
      markKeys: service.markKeys,
      answerMarks: service.answerMarks,
      failPresence: service.failPresence,
      sealTranscript: service.sealTranscript,
      pageNow: service.pageNow,
      holdPages: service.holdPages,
      pageNewest: service.pageNewest,
      sendTxid: service.sendTxid,
      holdChanges: service.holdChanges,
      holdMessages: service.holdMessages,
      answerQueue: service.answerQueue,
      answerMessage: service.answerMessage,
      answerChat: service.answerChat,
      answerReact: service.answerReact,
      sealScope: service.sealScope,
      sealAccount: service.sealAccount,
      sealItems: service.sealItems,
      pageItems: service.pageItems,
      answerOlder: service.answerOlder,
      answerSearch: service.answerSearch,
      /** The rows each page of older items drew into the task list as cold tasks, in order. */
      coldDrawn,
      stallItems: service.stallItems,
      commitIn: service.commitIn,
      changeFirst: service.changeFirst,
      live: service.live,
      /** Every answer of the followed account inbox the host told, in order. */
      accountInboxes: () =>
        events.flatMap((event) =>
          event.kind === GATEWAY_EVENT.ACCOUNT_INBOX_CHANGED ? [event.payload] : [],
        ),
      /** Every telling of the account's older items, whole, in order. */
      olderItems: () =>
        events.flatMap((event) =>
          event.kind === GATEWAY_EVENT.INBOX_OLDER_CHANGED ? [event.payload] : [],
        ),
      /** Every telling of the items each place's search found, whole, in order. */
      foundItems: () =>
        events.flatMap((event) =>
          event.kind === GATEWAY_EVENT.INBOX_FOUND_CHANGED ? [event.payload] : [],
        ),
      /** Every telling of the account's items, whole, in order. */
      accountItems: () =>
        events.flatMap((event) =>
          event.kind === GATEWAY_EVENT.INBOX_ITEMS_CHANGED ? [event.payload] : [],
        ),
      /** Every telling of the models the host holds for the windows, whole, in order. */
      models: () => toldLive(LIVE_READ.MODELS),
      /** Every telling of the account's preferences the host holds for the session, whole, in order. */
      preferences: () =>
        events.flatMap((event) =>
          event.kind === GATEWAY_EVENT.ACCOUNT_PREFERENCES_CHANGED ? [event.payload] : [],
        ),
      /** Every telling of the provider keys the host holds for the windows, whole, in order. */
      providerKeys: () => toldLive(LIVE_READ.PROVIDER_KEYS),
      /** Every telling of the hosts the host holds for the windows, whole, in order. */
      hosts: () => toldLive(LIVE_READ.HOSTS),
      /** Every telling of the GitHub token the host holds for the windows, whole, in order. */
      githubToken: () => toldLive(LIVE_READ.GITHUB_TOKEN),
      /** Every telling of the always-allowed commands the host holds for the windows, whole, in order. */
      allowedCommands: () => toldLive(LIVE_READ.ALLOWED_COMMANDS),
      /** Every telling of the memories the host holds for the windows, whole, in order. */
      memories: () => toldLive(LIVE_READ.MEMORIES),
      /** Every telling of the beats the host holds for the windows, whole, in order. */
      beats: () => toldLive(LIVE_READ.DEVICE_PRESENCE),
      /** Every telling of the inboxes the host holds for the windows, whole, in order. */
      told: () => toldLive(LIVE_READ.HOLDER_INBOX),
      /** Every telling of the agents' origins the host holds for the windows, whole, in order. */
      origins: () => toldLive(LIVE_READ.AGENT_ORIGINS),
      /** Every telling of the Managers' chats the host holds for the windows, whole, in order. */
      managerChats: () =>
        // SAFETY: the held chats are the host's own, told as built.
        toldLive(LIVE_READ.MANAGER_CHAT).map((held) => held as AppManagerChats),
      /** Every telling of the Manager chat threads the host holds for the windows, whole, in order. */
      managerThreads: () =>
        // SAFETY: the held threads are the host's own, told as built.
        toldLive(LIVE_READ.MANAGER_THREADS).map((held) => held as AppManagerThreads),
      /** The account gate opening, as the host opens it. */
      open: Effect.andThen(composer.open, accountAsks.open),
      /** The account gate closing, as the host closes it. */
      reset: Effect.andThen(composer.reset, accountAsks.reset),
    };
  });
}
