import { randomUUID } from "node:crypto";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { DESCRIPTION_COMMENT_ACTOR } from "@repo/features/description-comment-wire";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import { INTEGRATION_PROVIDER, INTEGRATION_STATUS } from "@repo/features/integration-wire";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { MACHINE_COMMAND_KIND } from "@repo/features/machine-command-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { type LinkedMessageKey, MESSAGE_PREVIEW_SOURCE } from "@repo/features/message-preview-wire";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { SOUND_CLIP_SLOT, SOUND_CLIP_TYPE } from "@repo/features/sound-clip-wire";
import { TASK_SECTION_WRITE } from "@repo/features/task-section-wire";
import { DESCRIPTION_ACTOR, TASK_STATUS } from "@repo/features/task-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database, type DatabaseServices } from "../core/query.js";
import { memberDb } from "../core/scoped-db.js";
import { addSound } from "../models/account-sounds.js";
import { writeAccountPreferences } from "../models/account-store.js";
import { writeViewChoice } from "../models/account-view-choices.js";
import { upsertBrowserTab } from "../models/agent-browser-tabs.js";
import { followAgent } from "../models/agent-follower-store.js";
import { createAgent } from "../models/agent-store.js";
import {
  createAutomation,
  recordAutomationRun,
  settleAutomationRun,
} from "../models/automation-store.js";
import { DESCRIPTION_COMMENT_OUTCOME } from "../models/comment-thread-writes.js";
import { startDescriptionCommentThread } from "../models/description-comments.js";
import { registerDevice } from "../models/device-store.js";
import { enrollOwnDevice } from "../models/host-store.js";
import { installSkill } from "../models/installed-skill-store.js";
import { linkIntegrationInstallation } from "../models/integration-installation-store.js";
import { putLaterItem } from "../models/later-items.js";
import { postMachineAsk } from "../models/machine-command-ask-store.js";
import { claimMachineCommand, queueMachineCommand } from "../models/machine-command-store.js";
import { writeManagerChatMessage } from "../models/manager-chat-messages.js";
import { pinManagerChat } from "../models/manager-chat-pins.js";
import { startMediaCommentThread } from "../models/media-comments.js";
import { MEMORY_SCOPE, rememberMemory } from "../models/memory-store.js";
import { keepMessageQuotes } from "../models/message-quotes.js";
import { startPageCommentThread } from "../models/page-comments.js";
import { claimChapterGeneration } from "../models/pull-request-chapters-store.js";
import { setRepositoryPin } from "../models/repository-pin-store.js";
import { linkSlackInstallation } from "../models/slack-installation-store.js";
import { syncStanding } from "../models/sync-log.js";
import { writePage } from "../models/task-pages.js";
import { writeTaskSections } from "../models/task-section-store.js";
import {
  setInstallScript,
  setRepositorySetup,
  setRunActions,
} from "../models/workspace-sandbox-script-store.js";
import { setWorkspaceSandboxVcpus } from "../models/workspace-sandbox-size-store.js";
import { addWorkspaceTokenRepositories } from "../models/workspace-token-repository-store.js";
import { agentTable } from "../schemas/agent.js";
import { attachment } from "../schemas/attachment.js";
import { invitation, organization, user } from "../schemas/auth.js";
import { descriptionRevision } from "../schemas/description-revision.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { integrationConnection } from "../schemas/integration.js";
import { task } from "../schemas/task.js";
import { taskBlock } from "../schemas/task-block.js";
import { workspaceEnvironmentVariable } from "../schemas/workspace-environment-variable.js";
import {
  CONVERSATION_RUNTIME,
  INBOX_ATTACHMENT_KIND,
  INVITATION_STATUS,
} from "../storage-vocabulary.js";
import { DEVICE_LAYOUT } from "./devices.js";
import { registerRepositories } from "./repositories.js";
import { openInboxItem, openManagerAgent, openPrivateManager } from "./task-agents.js";
import { createTask } from "./tasks.js";
import { openRunningTurn } from "./turns.js";
import { joinWorkspace, openWorkspace, WORKSPACE_ROLE, workspaceDb } from "./workspaces.js";

const TWO_TENANTS = { ONE: "tenantone", TWO: "tenanttwo" } as const;

export const TENANT_SEARCH_WORD = "flimbrook";

export const PRIVATE_MANAGER_WORD = "quillhaven";

export const TENANT_PULL_REQUEST = 7;

const MODEL = { model: "anthropic/claude-opus-5.5", effort: "high" } as const;

const WAV_BYTES = [0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x41, 0x56, 0x45] as const;

const openMember = (name: string) =>
  Effect.gen(function* () {
    const id = `user-${randomUUID()}`;
    yield* Database.use((db) =>
      db.insert(user).values({ id, name, email: `${id}@app.test`, emailVerified: true }),
    );

    return id;
  });

const openTenantPlace = (mark: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = yield* openMember(`${mark} owner`);
    const teammateId = yield* openMember(`${mark} teammate`);
    const workspaceId = yield* openWorkspace(userId);
    yield* joinWorkspace(workspaceId, teammateId);
    yield* db
      .update(organization)
      .set({ name: `${mark} workspace` })
      .where(eq(organization.id, workspaceId));
    const now = yield* DateTime.nowAsDate;

    return { mark, userId, teammateId, workspaceId, repository: `${mark}/app`, now };
  });

type TenantPlace = Effect.Success<ReturnType<typeof openTenantPlace>>;

const seedAccount = ({ mark, userId, workspaceId, now }: TenantPlace) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const member = yield* memberDb(userId);
    const deviceId = randomUUID();
    yield* writeAccountPreferences(member, { preferences: {} });
    yield* addSound(
      member,
      `${mark} chime`,
      { contentType: SOUND_CLIP_TYPE.WAV, bytes: new Uint8Array(WAV_BYTES) },
      SOUND_CLIP_SLOT.FINISH,
    );
    yield* writeViewChoice(member, {
      id: randomUUID(),
      key: VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS,
      organizationId: workspaceId,
      value: [`${mark} group`],
    });
    yield* enrollOwnDevice(yield* memberDb(userId), {
      id: deviceId,
      version: "0.5.0",
      secretHash: `${mark} secret`,
      machine: { name: `${mark} box`, platform: DEVICE_PLATFORM.LINUX, arch: DEVICE_ARCH.X64 },
    });
    yield* registerDevice(userId, {
      ...DEVICE_LAYOUT,
      id: deviceId,
      name: `${mark} box`,
      platform: DEVICE_PLATFORM.LINUX,
      arch: DEVICE_ARCH.X64,
    });
    yield* queueMachineCommand(userId, {
      id: randomUUID(),
      kind: MACHINE_COMMAND_KIND.SHELL,
      command: `echo ${mark}`,
      timeoutSeconds: 60,
    });
    const askedId = randomUUID();
    yield* queueMachineCommand(
      userId,
      {
        id: askedId,
        kind: MACHINE_COMMAND_KIND.SHELL,
        command: `echo ${mark}`,
        timeoutSeconds: 60,
      },
      deviceId,
    );
    yield* claimMachineCommand(
      yield* memberDb(userId),
      askedId,
      now,
      [MACHINE_COMMAND_KIND.SHELL],
      deviceId,
    );
    yield* postMachineAsk(yield* memberDb(userId), {
      id: askedId,
      deviceId,
      subject: { command: `echo ${mark}` },
      windowSeconds: 300,
    });
    yield* db.insert(integrationConnection).values({
      id: randomUUID(),
      organizationId: workspaceId,
      userId,
      provider: INTEGRATION_PROVIDER.LINEAR,
      connectSubject: userId,
      connectionName: INTEGRATION_PROVIDER.LINEAR,
      label: `${mark} account`,
      status: INTEGRATION_STATUS.CONNECTED,
      connectedAt: now,
    });

    return { deviceId };
  });

const seedWorkspace = ({ mark, userId, workspaceId, repository, now }: TenantPlace) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const owned = yield* workspaceDb(userId, workspaceId, WORKSPACE_ROLE.OWNER);
    yield* setWorkspaceSandboxVcpus(owned, 8, now);
    yield* setInstallScript(owned, `echo ${mark}`, now);
    yield* registerRepositories(repository, `${mark}/side`);
    yield* setRepositorySetup(owned, repository, REPOSITORY_SCRIPT_KIND.SETUP, `echo ${mark}`, now);
    yield* setRunActions(owned, repository, [{ label: mark, command: `echo ${mark}` }], now);
    yield* rememberMemory(
      yield* memberDb(userId),
      workspaceId,
      `${mark} ships from main.`,
      undefined,
    );
    yield* installSkill(yield* memberDb(userId), {
      owner: { scope: INSTALLED_SKILL_SCOPE.WORKSPACE, organizationId: workspaceId },
      name: `${mark}-notes`,
      description: `Writes ${mark} notes.`,
      userInvocable: true,
      source: { type: INSTALLED_SKILL_SOURCE.TEXT },
      files: [
        {
          path: "SKILL.md",
          bytes: new TextEncoder().encode(`---\nname: ${mark}-notes\n---\n# Notes\n`),
        },
      ],
    });

    for (const provider of [TRIGGER_PROVIDER.LINEAR, TRIGGER_PROVIDER.SENTRY]) {
      yield* linkIntegrationInstallation({
        provider,
        externalId: randomUUID(),
        organizationId: workspaceId,
        userId,
        accountLabel: mark,
      });
    }

    yield* linkSlackInstallation({
      organizationId: workspaceId,
      teamId: `${mark}-team`,
      teamName: mark,
      teamUrl: "https://team.slack.com/",
      userId,
    });
    yield* db.insert(invitation).values({
      id: randomUUID(),
      organizationId: workspaceId,
      email: `${mark}@app.test`,
      role: WORKSPACE_ROLE.MEMBER,
      status: INVITATION_STATUS.PENDING,
      expiresAt: DateTime.toDateUtc(DateTime.add(DateTime.fromDateUnsafe(now), { days: 7 })),
      createdAt: now,
      inviterId: userId,
    });
    yield* db.insert(workspaceEnvironmentVariable).values({
      organizationId: workspaceId,
      name: `${mark.toUpperCase()}_TOKEN`,
      keyVersion: 1,
      sealedDataKey: `${mark} sealed key`,
      sealedValue: `${mark} sealed value`,
      secret: true,
      createdBy: userId,
      updatedBy: userId,
    });
    yield* claimChapterGeneration(yield* memberDb(userId), {
      organizationId: workspaceId,
      repository,
      pullRequestNumber: TENANT_PULL_REQUEST,
      baseSha: `${mark}-base`,
      headSha: `${mark}-head`,
      now,
    });
    yield* addWorkspaceTokenRepositories(
      yield* memberDb(userId),
      workspaceId,
      [`${mark}/side`],
      now,
    );
  });

const seedTask = ({ mark, userId, workspaceId, repository, now }: TenantPlace) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const by = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId } as const;

    const { id: taskId } = yield* createTask(userId, {
      organizationId: workspaceId,
      name: `${mark} ${TENANT_SEARCH_WORD} task`,
      repository,
    });

    const settled = yield* createTask(userId, {
      organizationId: workspaceId,
      name: `${mark} settled task`,
    });

    yield* db
      .update(task)
      .set({ status: TASK_STATUS.DONE, completedAt: now })
      .where(eq(task.id, settled.id));
    yield* db.insert(taskBlock).values({ blockerTaskId: settled.id, blockedTaskId: taskId });

    yield* setRepositoryPin(yield* memberDb(userId), repository, true);
    const sectionId = randomUUID();
    yield* writeTaskSections(yield* memberDb(userId), {
      kind: TASK_SECTION_WRITE.CREATE,
      id: sectionId,
      workspaceId,
      title: `${mark} section`,
    });
    yield* writeTaskSections(yield* memberDb(userId), {
      kind: TASK_SECTION_WRITE.PLACE,
      taskId,
      sectionId,
    });

    const started = yield* createAgent(userId, {
      ...MODEL,
      taskId,
      idempotencyKey: randomUUID(),
      repository,
      descriptionSnapshot: null,
      prompt: null,
      automationOrigin: {
        name: `${mark} automation`,
        firing: { kind: AUTOMATION_FIRING.MANUAL, userId },
        prompt: `Triage ${mark}.`,
      },
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    const { agent } = Option.getOrThrow(started);
    yield* openRunningTurn({ userId, conversationId: agent.conversationId }, [{ member: userId }]);
    yield* upsertBrowserTab({
      conversationId: agent.conversationId,
      targetId: `${mark}-target`,
      address: `http://localhost:3000/${mark}`,
      title: mark,
      openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
    });
    yield* db.insert(descriptionRevision).values({
      taskId,
      seq: 1,
      actor: DESCRIPTION_ACTOR.DEVELOPER,
      userId,
      description: `# ${mark}`,
      changes: 1,
      startedAt: now,
      at: now,
    });

    const page = Option.getOrThrow(
      yield* writePage(
        userId,
        taskPageOwner(taskId),
        { title: `${mark} page`, html: `<p>${mark}</p>` },
        { kind: PAGE_SHOWER.AGENT, agentId: agent.id },
      ),
    );

    yield* startDescriptionCommentThread(by, taskId, {
      clientKey: randomUUID(),
      page: { id: page.id, version: 1 },
      words: `${mark} comment`,
    });

    return { taskId, settledTaskId: settled.id, agentId: agent.id, taskPageId: page.id };
  });

const seedClosedTask = ({ mark, userId, workspaceId, repository, now }: TenantPlace) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const { id: closedTaskId } = yield* createTask(userId, {
      organizationId: workspaceId,
      name: `${mark} closed task`,
      repository,
    });

    yield* db
      .update(task)
      .set({ githubAccess: GITHUB_ACCESS.TOKEN })
      .where(eq(task.id, closedTaskId));

    const [file] = yield* db
      .insert(attachment)
      .values({
        organizationId: workspaceId,
        taskId: closedTaskId,
        contentType: "image/png",
        blobKey: `attachments/${mark}-closed`,
        byteCount: 3,
        createdAt: now,
      })
      .returning({ id: attachment.id });

    if (file === undefined) return yield* Effect.die("the task's file was not written");

    const started = yield* startMediaCommentThread(
      { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId },
      { clientKey: randomUUID(), media: { id: file.id }, words: `${mark} closed comment` },
    );

    if (started.status !== DESCRIPTION_COMMENT_OUTCOME.DONE) {
      return yield* Effect.die("the task file's comment was not written");
    }

    return { closedTaskId, closedFileId: file.id };
  });

const keepQuoteIn = (holder: LinkedMessageKey, text: string, now: Date) =>
  keepMessageQuotes(
    [
      {
        holder,
        linked: { agentId: randomUUID(), messageId: randomUUID() },
        preview: {
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          authorName: "Coder",
          at: now.getTime(),
          sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
          sourceName: "Coder",
          text,
        },
      },
    ],
    now,
  );

const seedManager = ({ mark, userId, teammateId, workspaceId, now }: TenantPlace) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const manager = yield* openManagerAgent(userId, workspaceId);
    yield* db
      .update(agentTable)
      .set({ title: `${mark} manager` })
      .where(eq(agentTable.id, manager.id));
    yield* followAgent(yield* memberDb(userId), {
      agentId: manager.id,
      followerId: teammateId,
      machines: false,
    });
    const chatId = randomUUID();
    const replyId = randomUUID();

    const said = (id: string, inReplyTo: string | null) =>
      Effect.flatMap(memberDb(userId), (db) =>
        writeManagerChatMessage(db, {
          agentId: manager.id,
          id,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: userId,
          authorName: `${mark} owner`,
          text: `${mark} ${TENANT_SEARCH_WORD} message`,
          attachments: [],
          inReplyTo,
          broadcast: false,
          turnId: null,
          lineId: null,
          now,
        }),
      );

    yield* said(chatId, null);
    yield* said(replyId, chatId);
    yield* db
      .update(inboxMessage)
      .set({ suggestion: `${mark} suggestion` })
      .where(eq(inboxMessage.chatId, replyId));
    yield* pinManagerChat(userId, {
      agentId: manager.id,
      messageId: chatId,
      by: MANAGER_CHAT_AUTHOR.PERSON,
      pinned: true,
      now,
    });

    yield* keepQuoteIn({ agentId: manager.id, messageId: chatId }, `${mark} quoted`, now);

    const page = Option.getOrThrow(
      yield* writePage(
        userId,
        agentPageOwner(manager.id),
        { title: `${mark} plan`, html: `<p>${mark}</p>` },
        { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
      ),
    );

    const started = yield* startPageCommentThread(
      { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId },
      { clientKey: randomUUID(), page: { id: page.id, version: 1 }, words: `${mark} comment` },
    );

    if (started.status !== DESCRIPTION_COMMENT_OUTCOME.DONE) {
      return yield* Effect.die("the page's comment was not written");
    }

    yield* rememberMemory(
      yield* memberDb(userId),
      workspaceId,
      `${mark} managers report daily.`,
      undefined,
      undefined,
      { kind: MEMORY_SCOPE.MANAGER, managerId: manager.id },
    );

    return { managerId: manager.id, chatId, agentPageId: page.id };
  });

const seedPrivateManager = ({ mark, userId, workspaceId, now }: TenantPlace) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const manager = yield* openPrivateManager(userId, workspaceId);
    yield* db
      .update(agentTable)
      .set({ title: `${mark} ${PRIVATE_MANAGER_WORD} manager` })
      .where(eq(agentTable.id, manager.id));
    const chatId = `${mark}-private-root`;

    const said = (id: string, inReplyTo: string | null) =>
      Effect.flatMap(memberDb(userId), (db) =>
        writeManagerChatMessage(db, {
          agentId: manager.id,
          id,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: userId,
          authorName: `${mark} owner`,
          text: `${mark} ${TENANT_SEARCH_WORD} ${PRIVATE_MANAGER_WORD}`,
          attachments: [],
          inReplyTo,
          broadcast: false,
          turnId: null,
          lineId: null,
          now,
        }),
      );

    yield* said(chatId, null);
    yield* said(`${mark}-private-reply`, chatId);
    yield* db
      .update(inboxMessage)
      .set({ suggestion: `${mark} ${PRIVATE_MANAGER_WORD}` })
      .where(eq(inboxMessage.chatId, `${mark}-private-reply`));
    yield* pinManagerChat(userId, {
      agentId: manager.id,
      messageId: chatId,
      by: MANAGER_CHAT_AUTHOR.PERSON,
      pinned: true,
      now,
    });

    yield* keepQuoteIn(
      { agentId: manager.id, messageId: chatId },
      `${mark} ${PRIVATE_MANAGER_WORD} quoted`,
      now,
    );

    return { privateManagerId: manager.id, privateChatId: chatId };
  });

const seedAutomation = ({ mark, userId, workspaceId, now }: TenantPlace) =>
  Effect.gen(function* () {
    const made = Option.getOrThrow(
      yield* createAutomation(yield* memberDb(userId), {
        organizationId: workspaceId,
        name: `${mark} sweep`,
        trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * *", timezone: "UTC" },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: `Sweep ${mark}.` },
        guards: AUTOMATION_DEFAULT_GUARDS,
        nextRunAt: null,
        webhookSecretHash: null,
        scope: AUTOMATION_SCOPE.WORKSPACE,
      }),
    );

    const run = Option.getOrThrow(
      yield* recordAutomationRun(made, {
        dedupeKey: randomUUID(),
        firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: now.getTime() },
        firedAt: now,
      }),
    );

    yield* settleAutomationRun(run.id, {
      status: AUTOMATION_RUN_STATUS.FAILED,
      reason: AUTOMATION_RUN_REASON.NO_REPOSITORY,
    });

    return { automationId: made.id };
  });

const seedInbox = (
  { mark, userId, workspaceId, now }: TenantPlace,
  { taskId, agentId }: { readonly taskId: string; readonly agentId: string },
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const itemId = yield* openInboxItem(userId, workspaceId, taskId, agentId, true);
    const settledItemId = yield* openInboxItem(userId, workspaceId, taskId, agentId, false);
    yield* db
      .update(inboxItem)
      .set({ title: `${mark} ${TENANT_SEARCH_WORD} question` })
      .where(eq(inboxItem.organizationId, workspaceId));

    const longAgo = DateTime.toDateUtc(
      DateTime.subtract(DateTime.fromDateUnsafe(now), { days: 365 }),
    );

    yield* db
      .update(inboxItem)
      .set({
        status: INBOX_STATUS.CLOSED,
        settledAt: longAgo,
        updatedAt: longAgo,
        readThrough: now,
      })
      .where(eq(inboxItem.id, settledItemId));

    const [message] = yield* db
      .update(inboxMessage)
      .set({ text: `${mark} asks which base.` })
      .where(eq(inboxMessage.itemId, itemId))
      .returning({ id: inboxMessage.id });

    if (message === undefined) return yield* Effect.die("the item holds no message");
    yield* putLaterItem(
      yield* memberDb(userId),
      { kind: LATER_SUBJECT.MESSAGE, messageId: message.id },
      null,
    );

    const [picture] = yield* db
      .insert(attachment)
      .values({
        organizationId: workspaceId,
        inboxItemId: itemId,
        inboxMessageId: message.id,
        kind: INBOX_ATTACHMENT_KIND.MESSAGE,
        position: 0,
        name: `${mark}.png`,
        contentType: "image/png",
        blobKey: `attachments/${mark}`,
        byteCount: 3,
        createdAt: now,
      })
      .returning({ id: attachment.id });

    if (picture === undefined) return yield* Effect.die("the picture was not written");

    const started = yield* startMediaCommentThread(
      { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId },
      { clientKey: randomUUID(), media: { id: picture.id }, words: `${mark} comment` },
    );

    if (started.status !== DESCRIPTION_COMMENT_OUTCOME.DONE) {
      return yield* Effect.die("the picture's comment was not written");
    }

    return { itemId, askId: message.id, pictureId: picture.id };
  });

export interface TestTenant {
  readonly mark: string;
  readonly userId: string;
  readonly teammateId: string;
  readonly workspaceId: string;
  readonly repository: string;
  readonly now: Date;
  readonly deviceId: string;
  readonly taskId: string;
  readonly settledTaskId: string;
  readonly closedTaskId: string;
  readonly closedFileId: string;
  readonly agentId: string;
  readonly taskPageId: string;
  readonly managerId: string;
  readonly chatId: string;
  readonly agentPageId: string;
  readonly privateManagerId: string;
  readonly privateChatId: string;
  readonly automationId: string;
  readonly itemId: string;
  readonly askId: string;
  readonly pictureId: string;
}

interface TwoTenants {
  readonly one: TestTenant;
  readonly two: TestTenant;
  readonly settledBeforeTwo: number;
  readonly wordsOfTwo: readonly string[];
}

const openTenant = (mark: string) =>
  Effect.gen(function* () {
    const place = yield* openTenantPlace(mark);
    const account = yield* seedAccount(place);
    yield* seedWorkspace(place);
    const work = yield* seedTask(place);
    const chat = yield* seedManager(place);
    const kept = yield* seedPrivateManager(place);
    const automation = yield* seedAutomation(place);
    const inbox = yield* seedInbox(place, work);
    const closed = yield* seedClosedTask(place);

    return { ...place, ...account, ...work, ...chat, ...kept, ...automation, ...inbox, ...closed };
  });

const NAMES_ONE = new RegExp(
  `${Object.values(TWO_TENANTS).join("|")}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}`,
  "iu",
);

const storedWords = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const tables = yield* sql<{ readonly name: string }>`
    select tablename as "name" from pg_tables where schemaname = 'public'
  `;

  const words = new Set<string>();

  for (const { name } of tables) {
    const said = yield* sql<{ readonly word: string }>`
      select distinct walked.leaf #>> '{}' as word
      from ${sql(name)} as stored, jsonb_path_query(to_jsonb(stored), 'strict $.**') as walked(leaf)
      where jsonb_typeof(walked.leaf) = 'string'
    `;

    for (const { word } of said) {
      if (NAMES_ONE.test(word)) words.add(word);
    }
  }

  return words;
});

export const openTwoTenants: Effect.Effect<TwoTenants, never, DatabaseServices> = Effect.gen(
  function* () {
    const one = yield* openTenant(TWO_TENANTS.ONE);
    const { settled } = yield* syncStanding();
    const before = yield* storedWords;
    const two = yield* openTenant(TWO_TENANTS.TWO);
    const after = yield* storedWords;

    return {
      one,
      two,
      settledBeforeTwo: settled,
      wordsOfTwo: [...after].filter((word) => !before.has(word)),
    };
  },
).pipe(Effect.orDie);
