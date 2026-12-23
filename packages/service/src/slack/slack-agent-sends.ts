import { type Agent, readVisibleAgent } from "@repo/database/models/agent-store";
import { heardFromAnotherAccount } from "@repo/database/models/machine-command-store";
import { sentLineStands } from "@repo/database/models/message-reads";
import {
  moveSlackAgentThread,
  recordSlackAgentThread,
  recordSlackHeardMessage,
  slackStartRepository,
  touchSlackAgentThread,
} from "@repo/database/models/slack-installation-store";
import { createTaskOnce, readTask } from "@repo/database/models/task-store";
import { storeWriter } from "@repo/database/models/writer";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { MESSAGE_SENDER, SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import { AGENT_KIND, type AgentAttachment } from "@repo/features/agent-wire";
import { EMPTY_INBOX_DRAFT, inboxThreadSend } from "@repo/features/inbox-draft";
import { readersItem } from "@repo/features/inbox-list-model";
import { TASK_STATUS } from "@repo/features/task-wire";
import { failureKind } from "@repo/runtime/effect";
import { sentLineId } from "@repo/wire/host-ids";
import { Effect, Option, Result } from "effect";
import { SqlClient } from "effect/sql";
import { onPrivateSide } from "../agents/answer-reach.js";
import { calledId } from "../agents/called-id.js";
import { linkCause, recordedOrigins, type WorkCause } from "../agents/coder-host/from-message.js";
import { slackThreadChat } from "../agents/coder-host/manager-chat-line.js";
import {
  productionSummaryModel,
  type SummaryModelOf,
} from "../agents/coder-host/replay-summary.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { placeOfAgent, startAgent } from "../agents/coder-host/start.js";
import { agentTakingMessage, steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { memberMessaged } from "../agents/idle-check-ins.js";
import { HostedEnvironment } from "../environment.js";
import { SERVER_TASK_SOURCE } from "../events/server-events.js";
import { workspaceRepository } from "../github/workspace-repository.js";
import { HOSTED_API_ERROR } from "../http/http.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { messageAsMember } from "../inbox/inbox-procedures.js";
import { readInboxItem } from "../inbox/inbox-store.js";
import { taskCreateReported } from "../tasks/task-create-relation.js";
import { type SlackAddressed, threadOf } from "./slack-addressed.js";
import {
  followUpPrompt,
  managerFollowUpPrompt,
  slackLine,
  startPrompt,
  threadLine,
} from "./slack-agent-prompts.js";
import type {
  SlackAgentBot,
  SlackBotFailure,
  SlackTeammate,
  SlackThreadMessage,
  SlackWorkspaceBot,
} from "./slack-bot.js";
import { openChatAskInSlackThread, type SlackPresser, slackAnswerer } from "./slack-chat-asks.js";
import {
  type SlackMentionNaming,
  slackMentionNaming,
  slackTextsNamed,
} from "./slack-mention-names.js";
import { keptSharedFiles, sharedFiles } from "./slack-shared-files.js";
import { plainReply, refusalReply, told } from "./slack-thread-replies.js";

const NAMED_REPOSITORY = /(?:^|\s)([A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+)(?=$|\s|[,;:!?)])/u;

const THREAD_LATEST_HANDED = 50;

const HEARD_EMOJI = "eyes";

function linkOrNone(link: Effect.Effect<Option.Option<string>, SlackBotFailure>) {
  return link.pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning("a Slack message's link was not read, so the agent goes without it", {
          failure: failure.message,
        }),
        Option.none<string>(),
      ),
    ),
  );
}

const namedAddressed = Effect.fnUntraced(function* (
  naming: SlackMentionNaming,
  heard: SlackAddressed,
  earlier: readonly SlackThreadMessage[],
) {
  const named = yield* slackTextsNamed(naming, [heard.text, ...earlier.map(threadLine)]);
  const [text = heard.text, ...earlierLines] = named;

  return { addressed: { ...heard, text }, earlierLines };
});

const startRepository = Effect.fnUntraced(function* (
  organizationId: string,
  userId: string,
  addressed: SlackAddressed,
) {
  const named = NAMED_REPOSITORY.exec(addressed.text)?.[1];

  if (named !== undefined) {
    const reached = yield* Effect.result(workspaceRepository(organizationId, named, userId));

    if (Result.isSuccess(reached)) return reached.success.repository.fullName;
  }

  return Option.getOrNull(yield* slackStartRepository(organizationId, userId));
});

export function earlierInThread(
  messages: readonly SlackThreadMessage[],
  addressed: SlackAddressed,
): readonly SlackThreadMessage[] {
  const thread = threadOf(addressed);
  const before = messages.filter((message) => Number(message.ts) < Number(addressed.ts));
  const root = before.filter((message) => message.ts === thread);

  const latest = before
    .filter((message) => message.ts !== thread && !message.bot)
    .slice(-THREAD_LATEST_HANDED);

  return [...root, ...latest];
}

interface SlackHeardWrite {
  readonly organizationId: string;
  readonly userId: string;
  readonly agentId: string;
  readonly chatId: string | null;
  readonly managerApp: boolean;
}

const continueFromSlack = Effect.fnUntraced(function* (
  bot: SlackAgentBot,
  addressed: SlackAddressed,
  organizationId: string,
  userId: string,
  source: Agent,
  permalink: Option.Option<string>,
  attachments: readonly AgentAttachment[],
  teammate?: SlackTeammate,
) {
  const thread = threadOf(addressed);

  const outside = yield* heardFromAnotherAccount({
    userId: source.userId,
    conversationId: source.conversationId,
  });

  const environment = yield* HostedEnvironment;

  const summaryModel: SummaryModelOf = (owner, workspaceId, chosen, effort) =>
    productionSummaryModel(owner, workspaceId, chosen, effort).pipe(
      Effect.provideService(HostedEnvironment, environment),
    );

  const started = yield* Effect.result(
    startAgent(routedSessions(userId), userId, {
      ...placeOfAgent(source),
      idempotencyKey: addressed.eventId,
      choice: undefined,
      prompt: undefined,
      note: followUpPrompt(addressed, permalink),
      attachments,
      from: { agentId: source.id },
      summaryModel,
      cause: yield* slackCause(addressed, organizationId, userId),
      carried: slackLine(addressed, permalink, outside, teammate),
      serverWords: addressed.text,
    }),
  );

  if (Result.isFailure(started)) {
    yield* told(
      bot,
      addressed.channel,
      thread,
      refusalReply("continue the agent", started.failure),
    );

    return;
  }

  const agentId = started.success.agent.id;
  yield* heardBy(addressed, {
    organizationId,
    userId,
    agentId,
    chatId: null,
    managerApp: bot.managerApp,
  });
  yield* moveSlackAgentThread({
    organizationId,
    channelId: addressed.channel,
    threadTs: thread,
    fromAgentId: source.id,
    agentId,
    userId,
  });
});

function heardBy(addressed: SlackAddressed, heard: SlackHeardWrite) {
  return recordSlackHeardMessage({
    ...heard,
    channelId: addressed.channel,
    ts: addressed.ts,
  }).pipe(Effect.tapError(logStoreFailure), Effect.ignore);
}

export const sendToAgent = Effect.fnUntraced(function* (
  bot: SlackAgentBot,
  heard: SlackAddressed,
  organizationId: string,
  userId: string,
  agentId: string,
  earlier: readonly SlackThreadMessage[] = [],
  teammate?: SlackTeammate,
) {
  const agent = Option.filter(
    yield* agentTakingMessage(userId, agentId, readVisibleAgent),
    (read) => read.archivedAt === null && !onPrivateSide(read),
  );

  if (Option.isNone(agent)) {
    if (!heard.overheard) {
      yield* told(bot, heard.channel, threadOf(heard), plainReply("That agent is gone."));
    }

    return;
  }

  const naming = yield* slackMentionNaming(bot, organizationId, userId, heard.teamId);
  const { addressed, earlierLines } = yield* namedAddressed(naming, heard, earlier);

  if (teammate === undefined) yield* memberMessaged(userId);
  const permalink = yield* linkOrNone(bot.permalink(addressed.channel, addressed.ts));
  const { attachments, stored } = yield* sharedFiles(bot, addressed.files);
  const manager = agent.value.kind === AGENT_KIND.MANAGER;
  const kept = { organizationId, channelId: addressed.channel, threadTs: threadOf(addressed) };

  if (manager) yield* touchSlackAgentThread(kept);
  const line = slackLine(addressed, permalink, false, teammate);

  const chat = manager
    ? yield* slackThreadChat({ ...kept, agentId: agent.value.id }, line.words)
    : undefined;

  const root = chat?.threadRoot ?? null;

  const answered =
    root !== null &&
    (yield* answerChatAskByReply(
      addressed,
      teammate === undefined
        ? { linked: Option.some(userId), teammate: undefined }
        : {
            linked: Option.none(),
            teammate: { slackUserId: addressed.slackUserId, card: teammate },
          },
      agent.value.id,
      root,
      attachments,
    ));

  if (answered) {
    yield* touchSlackAgentThread(kept);
    yield* bot.react(addressed.channel, addressed.ts, HEARD_EMOJI);

    return;
  }

  const target = { userId: agent.value.userId, conversationId: agent.value.conversationId };

  const repeated = yield* sentLineStands(
    target.userId,
    target.conversationId,
    sentLineId(addressed.eventId),
  ).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => false),
  );

  const storedFiles = repeated ? [] : yield* keptSharedFiles(bot, stored)(target);

  const sent = yield* Effect.result(
    steerAgent(
      yield* routedSessions(userId),
      storeWriter({ tools: CODER_TOOL_SET }),
      userId,
      agent.value,
      {
        text:
          chat === undefined
            ? followUpPrompt(addressed, permalink, earlierLines)
            : managerFollowUpPrompt(
                addressed,
                permalink,
                chat.threadRoot ?? chat.id,
                teammate,
                earlierLines,
              ),
        attachments: [...attachments, ...storedFiles],
        serverWords: addressed.text,
        clientKey: addressed.eventId,
        sender:
          teammate === undefined
            ? { kind: MESSAGE_SENDER.MEMBER, userId }
            : { kind: MESSAGE_SENDER.SLACK, name: teammate.name },
        metadata: line,
        chat,
      },
    ),
  );

  if (Result.isFailure(sent) && sent.failure.error === HOSTED_API_ERROR.AGENT_RETIRED) {
    yield* continueFromSlack(
      bot,
      addressed,
      organizationId,
      userId,
      agent.value,
      permalink,
      attachments,
      teammate,
    );

    return;
  }

  if (Result.isFailure(sent)) {
    yield* told(
      bot,
      addressed.channel,
      threadOf(addressed),
      refusalReply("send that to the agent", sent.failure),
    );

    return;
  }

  yield* heardBy(addressed, {
    organizationId,
    userId,
    agentId: agent.value.id,
    chatId: chat?.id ?? null,
    managerApp: bot.managerApp,
  });

  if (!manager) yield* touchSlackAgentThread(kept);
});

const slackCause = (addressed: SlackAddressed, organizationId: string, userId: string) =>
  Effect.map(
    recordedOrigins(
      {
        kind: ORIGIN_KIND.SLACK_MESSAGE,
        workspaceId: organizationId,
        channel: addressed.channel,
        ts: addressed.ts,
      },
      userId,
      ORIGIN_LINK_HOW.ONLY,
    ),
    (origins): WorkCause => ({ origins }),
  );

const slackTaskOf = Effect.fnUntraced(function* (
  addressed: SlackAddressed,
  organizationId: string,
  userId: string,
  repository: string | null,
) {
  const id = calledId(userId, addressed.eventId);

  const written = Effect.gen(function* () {
    const made =
      Option.isNone(yield* readTask(userId, id)) &&
      Option.isSome(
        yield* createTaskOnce(userId, {
          id,
          organizationId,
          repository,
          status: TASK_STATUS.IN_PROGRESS,
          assigneeId: userId,
          text: "",
        }),
      );

    const cause = yield* slackCause(addressed, organizationId, userId);
    yield* linkCause({ kind: ORIGIN_SUBJECT.TASK, taskId: id }, cause);

    return { taskId: id, cause, made };
  });

  const { made, ...task } = yield* Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(written),
  );

  if (made) yield* taskCreateReported(userId, organizationId, SERVER_TASK_SOURCE.SLACK);

  return task;
});

export const startFromSlack = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  heard: SlackAddressed,
  organizationId: string,
  userId: string,
) {
  const thread = threadOf(heard);
  const repository = yield* startRepository(organizationId, userId, heard);

  const messages =
    heard.threadTs === undefined ? [] : yield* bot.threadMessages(heard.channel, thread);

  const earlier = earlierInThread(messages, heard);
  const naming = yield* slackMentionNaming(bot, organizationId, userId, heard.teamId);
  const { addressed, earlierLines } = yield* namedAddressed(naming, heard, earlier);
  const permalink = yield* linkOrNone(bot.permalink(addressed.channel, addressed.ts));
  const { attachments, stored } = yield* sharedFiles(bot, addressed.files);
  const made = yield* Effect.result(slackTaskOf(addressed, organizationId, userId, repository));

  if (Result.isFailure(made)) {
    yield* Effect.logWarning("a Slack message's task was not made", {
      failure: failureKind(made.failure),
    });
    yield* told(
      bot,
      addressed.channel,
      thread,
      refusalReply("start an agent", { error: HOSTED_API_ERROR.UNAVAILABLE }),
    );

    return;
  }

  const started = yield* Effect.result(
    startAgent(routedSessions(userId), userId, {
      taskId: made.success.taskId,
      cause: made.success.cause,
      idempotencyKey: addressed.eventId,
      choice: undefined,
      prompt: startPrompt(addressed, earlierLines, permalink),
      attachments,
      keptFiles: keptSharedFiles(bot, stored),
      carried: slackLine(
        addressed,
        permalink,
        earlier.some((message) => message.bot || message.user !== addressed.slackUserId),
      ),
      serverWords: addressed.text,
    }),
  );

  if (Result.isFailure(started)) {
    yield* told(bot, addressed.channel, thread, refusalReply("start an agent", started.failure));

    return;
  }

  yield* memberMessaged(userId);
  const agentId = started.success.agent.id;
  yield* heardBy(addressed, {
    organizationId,
    userId,
    agentId,
    chatId: null,
    managerApp: false,
  });
  yield* recordSlackAgentThread({
    organizationId,
    channelId: addressed.channel,
    threadTs: thread,
    agentId,
    userId,
    origin: SLACK_THREAD_ORIGIN.START,
    startTs: addressed.ts,
  });
});

const replyAnswers = Effect.fnUntraced(function* (
  addressed: SlackAddressed,
  userId: string,
  itemId: string,
  attachments: readonly AgentAttachment[],
) {
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(userId, itemId));

  if (Option.isNone(stored)) return undefined;
  const { item } = stored.value;
  const thread = item.thread ?? [];
  const replayed = thread.find((message) => message.clientKey === addressed.eventId);
  const draft = { ...EMPTY_INBOX_DRAFT, note: addressed.text, attachments };

  const answers =
    replayed === undefined
      ? inboxThreadSend(thread, draft, readersItem(item, userId))?.answers
      : replayed.answers;

  return answers;
});

const answerChatAskByReply = Effect.fnUntraced(function* (
  addressed: SlackAddressed,
  presser: SlackPresser,
  agentId: string,
  root: string,
  attachments: readonly AgentAttachment[],
) {
  const itemId = yield* openChatAskInSlackThread(agentId, {
    channelId: addressed.channel,
    root,
    before: addressed.ts,
  });

  if (Option.isNone(itemId)) return false;
  const answerer = yield* slackAnswerer(itemId.value, presser);

  if (Option.isNone(answerer)) return false;
  const { userId, heardFrom } = answerer.value;
  const answers = yield* replyAnswers(addressed, userId, itemId.value, attachments);

  if (answers === undefined) return false;

  return yield* messageAsMember(storeWriter({ tools: CODER_TOOL_SET }), userId, itemId.value, {
    text: addressed.text,
    clientKey: addressed.eventId,
    attachments,
    answers,
    heardFrom,
    inSlack: true,
  }).pipe(
    Effect.as(true),
    Effect.catchIf(
      (refusal) => refusal.error === HOSTED_REFUSAL.INVALID_REQUEST.error,
      () => Effect.succeed(false),
    ),
  );
});
