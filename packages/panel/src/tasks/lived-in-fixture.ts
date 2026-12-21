import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { LIVED_IN_ME, LIVED_IN_MEMBERS } from "@repo/demo/people";
import {
  LIVED_IN_REPOSITORY,
  LIVED_IN_WORKSPACE_ID,
  LIVED_IN_WORKSPACES,
} from "@repo/demo/workspace";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  INBOX_ASK,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_TAKE_BACK,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import {
  acknowledgedNow,
  answeredNow,
  asksOpen,
  closedNow,
  repliedNow,
  takenBackNow,
} from "@repo/features/inbox-writes";
import {
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  SKILL_SETUP_KEY,
} from "@repo/features/installed-skill-wire";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { SANDBOX_SETUP_ASK_KEY } from "@repo/features/workspace-sandbox-setup-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppManagerChatThread,
  type AppStateSnapshot,
  OWN_TRANSCRIPT,
  RUN_PROFILE,
} from "@repo/host/app-state";
import type { PortActKind, PortActPayload, PortActResult } from "@repo/host/contract";
import { fixtureMoved } from "./fixture-moves.js";
import {
  playChat,
  playedAgentInboxes,
  playedAgentPullRequests,
  playedAgents,
  playedAsk,
  playedChatLines,
  playedDocuments,
  playedItem,
  playedPicture,
  playedRevision,
  playedTaskPullRequests,
  playedTasks,
  playedTranscripts,
  playInboxAnswer,
} from "./lived-in-player.js";
import {
  LIVED_IN_PLAYING,
  SETUP_RUN_ACTION,
  SETUP_SCRIPT,
  SETUP_SKILL,
} from "./lived-in-script.js";
import {
  LIVED_IN_AGENTS,
  LIVED_IN_ME_REF,
  LIVED_IN_OPENED_MANAGERS,
  LIVED_IN_PINS,
  LIVED_IN_SECTIONS,
  LIVED_IN_TASKS,
  LIVED_IN_TRANSCRIPTS,
  livedInAgentInboxes,
  livedInAutomations,
  livedInDocument,
  livedInInbox,
  livedInItem,
  livedInManagerChats,
  livedInTaskInboxes,
} from "./lived-in-world.js";

export function isLivedIn(profile: string): boolean {
  return profile === RUN_PROFILE.LIVED_IN;
}

let opened: string | undefined;

const LAID_LISTS = new WeakMap<
  ListedTasksView,
  {
    readonly opened: string | undefined;
    readonly played: number;
    readonly laid: ListedTasksView;
  }
>();

export function livedInTasksView(profile: string, list: ListedTasksView): ListedTasksView {
  if (!isLivedIn(profile)) return list;
  const kept = LAID_LISTS.get(list);

  const played = playedRevision();

  if (kept !== undefined && kept.opened === opened && kept.played === played) return kept.laid;
  const { activeTaskId: _open, ...rest } = list;

  const laid: ListedTasksView = {
    ...rest,
    tasks: playedTasks(LIVED_IN_TASKS),
    listed: true,
    listStatus: TASKS_READ.READY,
    listAnswered: true,
    taskAgents: playedAgents(LIVED_IN_AGENTS),
    taskAgentPins: LIVED_IN_PINS,
    taskSections: LIVED_IN_SECTIONS,
    workspaces: LIVED_IN_WORKSPACES,
    taskPullRequests: playedTaskPullRequests(),
    agentPullRequests: playedAgentPullRequests(),
    ...(opened === undefined ? undefined : { activeTaskId: opened }),
  };

  LAID_LISTS.set(list, { opened, played, laid });

  return laid;
}

const OWNED_MACHINE = /^[^']+'s /u;

const LIVED_IN_FIRST_NAME = LIVED_IN_ME.name.split(" ")[0] ?? LIVED_IN_ME.name;

function ownMachine<Machine extends { readonly name: string }>(machine: Machine): Machine {
  return { ...machine, name: machine.name.replace(OWNED_MACHINE, `${LIVED_IN_FIRST_NAME}'s `) };
}

function ownHosts(
  held: AppStateSnapshot[typeof LIVE_READ.HOSTS],
): AppStateSnapshot[typeof LIVE_READ.HOSTS] {
  const read = held[LIVED_IN_ME.userId];

  if (read?.rows === undefined) return held;

  return {
    ...held,
    [LIVED_IN_ME.userId]: {
      ...read,
      rows: { ...read.rows, hosts: read.rows.hosts.map(ownMachine) },
    },
  };
}

function ownModels(
  held: AppStateSnapshot[typeof LIVE_READ.MODELS],
): AppStateSnapshot[typeof LIVE_READ.MODELS] {
  const read = held[LIVED_IN_ME.userId];
  const macs = read?.rows?.macs;

  if (read?.rows === undefined || macs === undefined) return held;

  return {
    ...held,
    [LIVED_IN_ME.userId]: { ...read, rows: { ...read.rows, macs: macs.map(ownMachine) } },
  };
}

function healthyIntegrations(
  held: AppStateSnapshot[typeof LIVE_READ.INTEGRATIONS],
): AppStateSnapshot[typeof LIVE_READ.INTEGRATIONS] {
  return Object.fromEntries(
    Object.entries(held).map(([userId, read]) => {
      const rows = read?.rows;

      if (rows === undefined) return [userId, read];

      const integrations = Object.fromEntries(
        Object.entries(rows.integrations).map(([provider, status]) => [
          provider,
          status === INTEGRATION_STATUS.EXPIRED ? INTEGRATION_STATUS.CONNECTED : status,
        ]),
      );

      const accounts = rows.accounts?.map((account) =>
        account.status === INTEGRATION_STATUS.EXPIRED
          ? { ...account, status: INTEGRATION_STATUS.CONNECTED }
          : account,
      );

      return [
        userId,
        {
          ...read,
          rows: { ...rows, integrations, ...(accounts === undefined ? undefined : { accounts }) },
        },
      ];
    }),
  );
}

const REPOSITORIES = {
  installed: true,
  repositories: Object.values(LIVED_IN_REPOSITORY).map((fullName, index) => {
    const [owner = "", name = ""] = fullName.split("/");

    return {
      owner,
      name,
      fullName,
      defaultBranch: "main",
      private: true,
      updatedAt: Date.now() - index * 86_400_000,
    };
  }),
  installationUrl: "https://github.com/apps/vespin/installations/new",
};

const SETTLED = new Map<string, InboxItem>();

const APPROVED_SETUP = new Map<string, number>();

const SETUP_SKILL_ID = "5d2b7c1e-4a3f-4e8b-9c6d-0000000000a1";

const SETUP_RUN_ACTION_ID = "5b7c1e1a-3f0d-4c55-9a52-0d7f2b9e6aa1";

function sameRepository(one: string, other: string): boolean {
  return one.toLowerCase() === other.toLowerCase();
}

function approvedSandboxSetup(
  held: AppStateSnapshot[typeof LIVE_READ.WORKSPACE_SANDBOX_SETUP],
): AppStateSnapshot[typeof LIVE_READ.WORKSPACE_SANDBOX_SETUP] {
  const rows = held[LIVED_IN_WORKSPACE_ID]?.rows;

  if (rows === undefined) return held;
  const repository = LIVED_IN_REPOSITORY.VESPIN;
  const scriptAt = APPROVED_SETUP.get(SANDBOX_SETUP_ASK_KEY.SCRIPT);
  const actionAt = APPROVED_SETUP.get(SANDBOX_SETUP_ASK_KEY.RUN_ACTION);
  const others = rows.setups.filter((each) => !sameRepository(each.repository, repository));

  const otherActions = (rows.runActions ?? []).filter(
    (each) => !sameRepository(each.repository, repository),
  );

  return {
    ...held,
    [LIVED_IN_WORKSPACE_ID]: {
      rows: {
        ...rows,
        setups:
          scriptAt === undefined
            ? others
            : [{ repository, script: SETUP_SCRIPT, updatedAt: scriptAt }, ...others],
        runActions:
          actionAt === undefined
            ? otherActions
            : [
                {
                  repository,
                  actions: [{ id: SETUP_RUN_ACTION_ID, ...SETUP_RUN_ACTION }],
                  updatedAt: actionAt,
                },
                ...otherActions,
              ],
      },
    },
  };
}

function approvedSkills(
  held: AppStateSnapshot[typeof LIVE_READ.INSTALLED_SKILLS],
): AppStateSnapshot[typeof LIVE_READ.INSTALLED_SKILLS] {
  const rows = held[LIVED_IN_WORKSPACE_ID]?.rows;

  if (rows === undefined) return held;
  const others = rows.filter((skill) => skill.name !== SETUP_SKILL.name);
  const installedAt = APPROVED_SETUP.get(SKILL_SETUP_KEY.INSTALL_WORKSPACE);

  return {
    ...held,
    [LIVED_IN_WORKSPACE_ID]: {
      rows:
        installedAt === undefined
          ? others
          : [
              {
                id: SETUP_SKILL_ID,
                scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
                name: SETUP_SKILL.name,
                description: SETUP_SKILL.description,
                userInvocable: true,
                source: {
                  type: INSTALLED_SKILL_SOURCE.GITHUB,
                  owner: SETUP_SKILL.owner,
                  repo: SETUP_SKILL.repo,
                  path: SETUP_SKILL.path,
                  ref: "main",
                  sha: SETUP_SKILL.sha,
                },
                enabled: true,
                workspaceId: LIVED_IN_WORKSPACE_ID,
                installedBy: LIVED_IN_ME.name,
                manageable: true,
                createdAt: installedAt,
                updatedAt: installedAt,
              },
              ...others,
            ],
    },
  };
}

function keepSetupApproval(
  held: InboxItem,
  answers: { readonly ask: string; readonly reply: string } | undefined,
): void {
  if (answers?.reply !== INBOX_REPLY.APPROVED) return;
  const asked = held.thread?.find((message) => message.id === answers.ask)?.ask;

  if (asked?.type !== INBOX_ASK.SETUP || !("key" in asked)) return;

  if (!APPROVED_SETUP.has(asked.key)) APPROVED_SETUP.set(asked.key, Date.now());
}

let revision = 0;

function settle(item: InboxItem): InboxItem {
  SETTLED.set(item.id, item);
  revision += 1;

  return item;
}

function openedTasks(tasks: AppStateSnapshot["tasks"]): AppStateSnapshot["tasks"] {
  const { activeTaskId: _open, ...rest } = tasks;

  return opened === undefined ? rest : { ...rest, activeTaskId: opened };
}

function settledItems(items: readonly InboxItem[]): readonly InboxItem[] {
  return items.map((item) => playedItem(SETTLED.get(item.id) ?? item));
}

function repliedTo(
  held: InboxItem,
  sent: { readonly key: string; readonly text: string; readonly revision: number | undefined },
  now: number,
): InboxItem {
  const reply: InboxMessage = {
    id: sent.key,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    member: LIVED_IN_ME_REF,
    text: sent.text,
    clientKey: sent.key,
    createdAt: now,
  };

  const replied = repliedNow(held, sent.revision, LIVED_IN_ME_REF, now);

  return { ...replied, thread: [...(held.thread ?? []), reply] };
}

function heard(held: InboxItem, key: string): boolean {
  return (held.thread ?? []).some((message) => message.id === key || message.clientKey === key);
}

function heldItem(itemId: string): InboxItem | undefined {
  return SETTLED.get(itemId) ?? playedAsk(itemId) ?? livedInItem(itemId);
}

const LAID_STATES = new WeakMap<
  AppStateSnapshot,
  { readonly revision: number; readonly played: number; readonly laid: AppStateSnapshot }
>();

function threadReads(
  messages: readonly ManagerChatLiveMessage[],
): Readonly<Record<string, { readonly rows: AppManagerChatThread }>> {
  return Object.fromEntries(
    messages.flatMap((root) => {
      if (root.threadRoot !== null) return [];
      const replies = messages.filter((message) => message.threadRoot === root.id);

      if (replies.length === 0) return [];
      const read = { rows: { messages: replies, root } };

      return [root.id, ...replies.map((reply) => reply.id)].map((id) => [id, read] as const);
    }),
  );
}

export function livedInAppState(state: AppStateSnapshot): AppStateSnapshot {
  if (!isLivedIn(state.run.profile)) return state;
  const kept = LAID_STATES.get(state);

  const played = playedRevision();

  if (kept?.revision === revision && kept.played === played) return kept.laid;

  const taskInboxes = new Map(
    [...livedInTaskInboxes()].map(([taskId, items]) => [taskId, settledItems(items)]),
  );

  const agentInboxes = Object.fromEntries(
    Object.entries(playedAgentInboxes(livedInAgentInboxes())).map(([agentId, items]) => [
      agentId,
      settledItems(items),
    ]),
  );

  const chats = Object.entries(livedInManagerChats(playedChatLines()));

  const documents = Object.fromEntries([
    ...LIVED_IN_TASKS.flatMap((task) => {
      const document = livedInDocument(task.id);

      return document === undefined ? [] : [[task.id, { rows: { task: document } }] as const];
    }),
    ...[...playedDocuments()].map(([taskId, task]) => [taskId, { rows: { task } }] as const),
  ]);

  const transcripts = Object.fromEntries(
    [...LIVED_IN_TRANSCRIPTS, ...playedTranscripts()].map(([agentId, rows]) => [
      agentId,
      { ...state[LIVE_READ.TRANSCRIPT][agentId], [OWN_TRANSCRIPT]: { rows } },
    ]),
  );

  const laid: AppStateSnapshot = {
    ...state,
    account: {
      status: ACCOUNT_STATUS.SIGNED_IN,
      provider: ACCOUNT_PROVIDER.GITHUB,
      id: LIVED_IN_ME.userId,
      name: LIVED_IN_ME.name,
      email: LIVED_IN_ME.email,
      pictureUrl: LIVED_IN_ME.pictureUrl,
    },
    tasks: {
      ...openedTasks(state.tasks),
      workspaces: LIVED_IN_WORKSPACES,
    },
    inbox: livedInInbox(state.inbox, taskInboxes),
    [LIVE_READ.WORKSPACE_MEMBERS]: {
      ...state[LIVE_READ.WORKSPACE_MEMBERS],
      [LIVED_IN_WORKSPACE_ID]: { rows: { members: LIVED_IN_MEMBERS } },
    },
    [LIVE_READ.INBOX_ITEMS]: {
      ...state[LIVE_READ.INBOX_ITEMS],
      rows: {
        [INBOX_SCOPE_KIND.TASK]: Object.fromEntries(taskInboxes),
        agents: agentInboxes,
      },
    },
    [LIVE_READ.MANAGER_CHAT]: {
      ...state[LIVE_READ.MANAGER_CHAT],
      ...Object.fromEntries(chats.map(([agentId, rows]) => [agentId, { rows }])),
    },
    [LIVE_READ.MANAGER_THREADS]: {
      ...state[LIVE_READ.MANAGER_THREADS],
      [LIVED_IN_ME.userId]: { rows: { threads: [] } },
    },
    [LIVE_READ.HOSTS]: ownHosts(state[LIVE_READ.HOSTS]),
    [LIVE_READ.MODELS]: ownModels(state[LIVE_READ.MODELS]),
    [LIVE_READ.MANAGER_CHAT_THREAD]: {
      ...state[LIVE_READ.MANAGER_CHAT_THREAD],
      ...Object.fromEntries(chats.map(([agentId, rows]) => [agentId, threadReads(rows.messages)])),
    },
    [LIVE_READ.HELD_TASK]: { ...state[LIVE_READ.HELD_TASK], ...documents },
    [LIVE_READ.TRANSCRIPT]: { ...state[LIVE_READ.TRANSCRIPT], ...transcripts },
    [LIVE_READ.AUTOMATIONS]: {
      ...state[LIVE_READ.AUTOMATIONS],
      [LIVED_IN_WORKSPACE_ID]: { rows: livedInAutomations() },
    },
    [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: {
      ...state[LIVE_READ.AUTOMATION_WORKSPACE_RUNS],
      [LIVED_IN_WORKSPACE_ID]: { rows: [] },
    },
    [LIVE_READ.LATER]: { ...state[LIVE_READ.LATER], [LIVED_IN_ME.userId]: { rows: [] } },
    [LIVE_READ.VIEW_CHOICES]: {
      ...state[LIVE_READ.VIEW_CHOICES],
      [LIVED_IN_ME.userId]: {
        rows: [
          {
            id: "lived-in-opened-managers",
            key: VIEW_CHOICE_KEY.SIDEBAR_OPENED_MANAGERS,
            workspaceId: null,
            value: LIVED_IN_OPENED_MANAGERS,
          },
        ],
      },
    },
    [LIVE_READ.COMPOSER_DRAFTS]: {
      ...state[LIVE_READ.COMPOSER_DRAFTS],
      [LIVED_IN_ME.userId]: { rows: [] },
    },
    [LIVE_READ.INTEGRATIONS]: healthyIntegrations(state[LIVE_READ.INTEGRATIONS]),
    [LIVE_READ.WORKSPACE_INTEGRATIONS]: {
      ...state[LIVE_READ.WORKSPACE_INTEGRATIONS],
      [LIVED_IN_WORKSPACE_ID]: {
        rows: {
          linear: {
            configured: true,
            organizations: [{ organizationId: "linear-stage", name: "Stage" }],
          },
          sentry: {
            configured: true,
            installations: [{ installationId: "sentry-stage", account: "stage" }],
          },
          slack: {
            configured: true,
            team: { id: "T0STAGE", name: "Stage" },
          },
        },
      },
    },
    [LIVE_READ.REPOSITORY_LISTS]: {
      ...state[LIVE_READ.REPOSITORY_LISTS],
      [LIVED_IN_WORKSPACE_ID]: { rows: REPOSITORIES },
    },
    ...(LIVED_IN_PLAYING.setupFresh === true
      ? {
          [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: approvedSandboxSetup(
            state[LIVE_READ.WORKSPACE_SANDBOX_SETUP],
          ),
          [LIVE_READ.INSTALLED_SKILLS]: approvedSkills(state[LIVE_READ.INSTALLED_SKILLS]),
        }
      : undefined),
  };

  LAID_STATES.set(state, { revision, played, laid });

  return laid;
}

export function livedInActAnswer(
  profile: string,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  if (!isLivedIn(profile)) return undefined;

  if (kind === ACT_KIND.AGENTS_WORKSPACE_LIST) {
    // SAFETY: the act port pairs each kind with its own payload, and the kind is a workspace list's.
    const { words } = payload as PortActPayload<typeof ACT_KIND.AGENTS_WORKSPACE_LIST>;
    const sought = (words ?? "").toLowerCase();

    return {
      answer: {
        agents: playedAgents(LIVED_IN_AGENTS).filter((agent) =>
          (agent.title ?? "").toLowerCase().includes(sought),
        ),
      },
    };
  }

  if (kind === ACT_KIND.TASKS_SELECT) {
    // SAFETY: a select carries the task it names (`TASKS_SELECT`'s input).
    opened = (payload as PortActPayload<typeof ACT_KIND.TASKS_SELECT>).taskId;
    revision += 1;
    fixtureMoved();

    return { answer: true };
  }

  if (kind === ACT_KIND.TASKS_MARK_READ) return { answer: true };

  if (kind === ACT_KIND.AGENTS_PICTURE) {
    // SAFETY: the act port pairs each kind with its own payload, and the kind is a picture read's.
    const { pictureId } = payload as PortActPayload<typeof ACT_KIND.AGENTS_PICTURE>;
    const picture = playedPicture(pictureId);

    return picture === undefined ? undefined : { answer: picture };
  }

  if (kind === ACT_KIND.AGENTS_INBOX_ATTACHMENT) {
    // SAFETY: the act port pairs each kind with its own payload, and the kind is an Inbox file read's.
    const { attachmentId } = payload as PortActPayload<typeof ACT_KIND.AGENTS_INBOX_ATTACHMENT>;
    const file = playedPicture(attachmentId);

    return file === undefined ? undefined : { answer: file };
  }

  if (kind === ACT_KIND.AGENTS_CHAT_SEND) {
    // SAFETY: the act port pairs each kind with its own payload, and the kind is a chat send's.
    const { agentId, clientKey, text, threadRoot } = payload as PortActPayload<
      typeof ACT_KIND.AGENTS_CHAT_SEND
    >;

    const agent = LIVED_IN_AGENTS.find((each) => each.id === agentId);

    if (agent === undefined || threadRoot !== undefined) return undefined;
    playChat(agentId, text, clientKey);

    return { answer: { agent, messageId: clientKey } };
  }

  if (kind === ACT_KIND.TASKS_CLOSE) {
    opened = undefined;
    revision += 1;
    fixtureMoved();

    return { answer: undefined };
  }

  if (kind === ACT_KIND.AGENTS_INBOX_CLOSE) {
    // SAFETY: the act port pairs each kind with its own payload, and the kind is a close's.
    const { itemId } = payload as PortActPayload<typeof ACT_KIND.AGENTS_INBOX_CLOSE>;
    const held = heldItem(itemId);

    return held === undefined
      ? undefined
      : { answer: { item: settle(closedNow(held, LIVED_IN_ME_REF, Date.now())), taken: true } };
  }

  if (kind === ACT_KIND.AGENTS_INBOX_ANSWER) {
    // SAFETY: as above, the kind is an answer's.
    const { itemId } = payload as PortActPayload<typeof ACT_KIND.AGENTS_INBOX_ANSWER>;
    const held = heldItem(itemId);

    if (held === undefined) return undefined;
    const item = settle(acknowledgedNow(held, LIVED_IN_ME_REF, Date.now()));

    if (held.status === INBOX_STATUS.OPEN) playInboxAnswer(item, []);

    return { answer: { item, taken: true } };
  }

  if (kind === ACT_KIND.AGENTS_INBOX_MESSAGE) {
    // SAFETY: as above, the kind is an Inbox reply's.
    const { itemId, clientKey, text, answers, revision } = payload as PortActPayload<
      typeof ACT_KIND.AGENTS_INBOX_MESSAGE
    >;

    const held = heldItem(itemId);

    if (held === undefined) return undefined;

    if (heard(held, clientKey)) return { answer: { item: held } };

    if (answers !== undefined && !asksOpen(held, answers.ask)) return { answer: { item: held } };
    const now = Date.now();
    keepSetupApproval(held, answers);

    const item = settle(
      answers === undefined
        ? repliedTo(held, { key: clientKey, text, revision }, now)
        : answeredNow(held, { key: clientKey, text, answers }, LIVED_IN_ME_REF, now),
    );

    playInboxAnswer(item, answers?.choices ?? []);
    fixtureMoved();

    return { answer: { item } };
  }

  if (kind === ACT_KIND.AGENTS_INBOX_TAKE_BACK) {
    // SAFETY: as above, the kind is a take-back's.
    const { itemId } = payload as PortActPayload<typeof ACT_KIND.AGENTS_INBOX_TAKE_BACK>;
    const held = SETTLED.get(itemId);

    return held === undefined
      ? undefined
      : {
          answer: {
            item: settle(takenBackNow(held, Date.now())),
            outcome: INBOX_TAKE_BACK.TAKEN,
          },
        };
  }

  return undefined;
}
