import type { ConversationEntry, ReviewThread } from "@repo/features/agent-wire";
import { VIEW_CHOICE_KEY, type ViewChoiceValue } from "@repo/features/view-choice-wire";
import { Effect, Option, Schema } from "effect";
import { useCallback, useRef } from "react";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { keptKey, useKeptLeaving } from "../use-kept.js";
import { useAccountChoice } from "../view-choices.js";

function keptOr<S extends Schema.Codec<unknown, unknown>>(
  schema: S,
  fallback: S["Type"] & S["Encoded"],
) {
  return schema.pipe(
    Schema.catchDecoding(() => Effect.succeed(Option.some(fallback))),
    Schema.withDecodingDefault(Effect.succeed(fallback)),
  );
}

const DEFAULT_CHOICES = {
  hideBots: false,
  hideResolved: false,
  descriptionOpen: true,
  conversationOpen: true,
} as const;

const keptChoicesSchema = Schema.Struct({
  hideBots: keptOr(Schema.Boolean, DEFAULT_CHOICES.hideBots),
  hideResolved: keptOr(Schema.Boolean, DEFAULT_CHOICES.hideResolved),
  descriptionOpen: keptOr(Schema.Boolean, DEFAULT_CHOICES.descriptionOpen),
  conversationOpen: keptOr(Schema.Boolean, DEFAULT_CHOICES.conversationOpen),
});

type ConversationChoices = ViewChoiceValue<typeof VIEW_CHOICE_KEY.CONVERSATION_FILTERS>;

export type ConversationFilters = Pick<ConversationChoices, "hideBots" | "hideResolved">;

const KEPT_CHOICES = keptKey("app.conversation-filters", Schema.fromJsonString(keptChoicesSchema));

export interface ConversationHidden {
  readonly bots: number;
  readonly resolved: number;
}

function threadsOf(entry: ConversationEntry): readonly ReviewThread[] {
  return entry.threads ?? [];
}

export function conversationHidden(conversation: readonly ConversationEntry[]): ConversationHidden {
  let bots = 0;
  let resolved = 0;

  for (const entry of conversation) {
    if (entry.by.bot) bots += 1;
    resolved += threadsOf(entry).filter((thread) => thread.resolved).length;
  }

  return { bots, resolved };
}

const NONE_KEPT: ReadonlySet<string> = new Set();

export function filteredConversation(
  conversation: readonly ConversationEntry[],
  filters: ConversationFilters,
  kept: ReadonlySet<string> = NONE_KEPT,
): readonly ConversationEntry[] {
  const keeps = (thread: ReviewThread) => thread.id !== undefined && kept.has(thread.id);

  return conversation.flatMap((entry): ConversationEntry[] => {
    const threads = threadsOf(entry);
    const keptEntry = kept.has(entry.url);

    if (filters.hideBots && entry.by.bot && !keptEntry && !threads.some(keeps)) return [];

    if (!filters.hideResolved || threads.length === 0) return [entry];
    const open = threads.filter((thread) => !thread.resolved || keeps(thread));

    if (open.length === 0) return keptEntry ? [entry] : [];

    return open.length === threads.length ? [entry] : [{ ...entry, threads: open }];
  });
}

export interface ConversationFiltersControl {
  readonly filters: ConversationChoices;
  readonly change: (change: Partial<ConversationChoices>) => void;
}

export function useConversationFilters(): ConversationFiltersControl {
  const choice = useAccountChoice(
    VIEW_CHOICE_KEY.CONVERSATION_FILTERS,
    null,
    DEFAULT_CHOICES,
    useAppStateSlice(selectFixtureStaged) === true,
    useKeptLeaving(KEPT_CHOICES),
  );

  const changeNow = useRef(choice.change);
  changeNow.current = choice.change;

  const change = useCallback(
    (changed: Partial<ConversationChoices>) =>
      changeNow.current((held) => ({ ...held, ...changed })),
    [],
  );

  return { filters: choice.value, change };
}
