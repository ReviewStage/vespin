import { createOpenAI } from "@ai-sdk/openai";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type ClaimedThreadReply,
  claimThreadReplySuggestion,
  keepThreadReplySuggestion,
  type ManagerChatMessage,
  readManagerChatThread,
  releaseThreadReplySuggestion,
} from "@repo/database/models/manager-chat-messages";
import { AGENT_SUGGESTION_BOUNDS } from "@repo/features/agent-suggestion-live";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { failureKind } from "@repo/runtime/effect";
import { generateText, type LanguageModel } from "ai";
import { Clock, Duration, Effect, Option, Redacted } from "effect";
import { HostedEnvironment } from "../../environment.js";
import { featureEnabled } from "../../providers/feature-flags.js";

const NEXT_REPLY = {
  MAX_OUTPUT_TOKENS: 160,
  TIMEOUT: Duration.seconds(20),
  MODEL: "gpt-6-luna",
  EFFORT: "none",
  NOTHING: "NONE",
} as const;

const INSTRUCTIONS =
  "You are ghostwriting as the User, never the Manager. Predict the next short one-sentence message the User would send to the Manager (if the User spoke last, predict a brief follow-up detail they might add — never answer the User's question as the Manager). Plain text only, no quotes.";

const SPEAKER = {
  [MANAGER_CHAT_AUTHOR.AGENT]: "Manager",
  [MANAGER_CHAT_AUTHOR.PERSON]: "User",
} as const;

const ECHOED_SPEAKER = /^User:\s*/u;

const SURROUNDING_QUOTES = /^["'“”‘’`]+|["'“”‘’`]+$/gu;

function threadLines(thread: readonly ManagerChatMessage[]): string[] {
  return thread.flatMap((message) => {
    const words = message.text.trim();

    return words.length === 0 ? [] : [`${SPEAKER[message.authorKind]}: ${words}`];
  });
}

function tidySuggestion(answer: string): Option.Option<string> {
  const text = answer.trim().replace(ECHOED_SPEAKER, "").replaceAll(SURROUNDING_QUOTES, "").trim();

  if (
    text.length === 0 ||
    text.toUpperCase() === NEXT_REPLY.NOTHING ||
    text.length > AGENT_SUGGESTION_BOUNDS.MAX_CHARS
  ) {
    return Option.none();
  }

  return Option.some(text);
}

function generateSuggestion(model: LanguageModel, thread: string) {
  return Effect.tryPromise((abortSignal) =>
    generateText({
      model,
      abortSignal,
      system: INSTRUCTIONS,
      prompt: thread,
      maxOutputTokens: NEXT_REPLY.MAX_OUTPUT_TOKENS,
      providerOptions: { openai: { reasoningEffort: NEXT_REPLY.EFFORT } },
    }),
  ).pipe(
    Effect.timeout(NEXT_REPLY.TIMEOUT),
    Effect.map((answer) => tidySuggestion(answer.text)),
  );
}

function lunaModel(key: Redacted.Redacted): LanguageModel {
  return createOpenAI({ apiKey: Redacted.value(key) }).responses(NEXT_REPLY.MODEL);
}

function suggestInThread(
  model: LanguageModel,
  manager: Agent,
  root: string,
  claimed: ClaimedThreadReply,
  readAt: Date,
): Effect.Effect<void, never, DatabaseServices> {
  const release = releaseThreadReplySuggestion({
    agentId: manager.id,
    root,
    messageId: claimed.messageId,
  });

  return Effect.gen(function* () {
    const thread = yield* readManagerChatThread(yield* memberDb(manager.userId), manager.id, root);
    const lines = threadLines(thread);

    if (lines.length === 0) return yield* release;

    const text = [...lines, `${SPEAKER[MANAGER_CHAT_AUTHOR.PERSON]}:`].join("\n\n");
    const suggestion = yield* generateSuggestion(model, text);

    if (Option.isNone(suggestion)) return;
    yield* keepThreadReplySuggestion({
      agentId: manager.id,
      root,
      messageId: claimed.messageId,
      readAt,
      readText: claimed.text,
      suggestion: suggestion.value,
    });
  }).pipe(
    Effect.onError(() => Effect.ignore(release)),
    Effect.catch((failure) =>
      Effect.logWarning(`a thread reply suggestion was not kept: ${failureKind(failure)}`),
    ),
  );
}

export function startThreadSuggestion(
  userId: string,
  manager: Agent,
  root: string,
  modelOf: (key: Redacted.Redacted) => LanguageModel = lunaModel,
): Effect.Effect<
  Option.Option<Effect.Effect<void, never, DatabaseServices>>,
  StoreFailure,
  DatabaseServices | HostedEnvironment
> {
  return Effect.gen(function* () {
    if (manager.kind !== AGENT_KIND.MANAGER) return Option.none();
    const { suggestionsOpenAiApiKey } = yield* HostedEnvironment;

    if (suggestionsOpenAiApiKey === undefined) return Option.none();

    const on = yield* featureEnabled(
      FEATURE_FLAG.SUGGESTED_REPLIES,
      userId,
      manager.organizationId,
    );

    if (!on) return Option.none();
    const readAt = new Date(yield* Clock.currentTimeMillis);
    const claimed = yield* claimThreadReplySuggestion(manager.id, root);

    return Option.map(claimed, (reply) =>
      suggestInThread(modelOf(suggestionsOpenAiApiKey), manager, root, reply, readAt),
    );
  });
}
