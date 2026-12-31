import { INBOX_KEPT_WORDS_MOST_TOKENS } from "@repo/wire/inbox";
import { Schema as EffectSchema } from "effect";
import { AGENT_CALL_FAILURE } from "./agent-view.js";
import { INBOX_SEARCH_QUERY_MAX_CHARS } from "./inbox-live.js";

export const INBOX_SEARCH_PLACE = {
  INBOX: "inbox",
  EVERYTHING: "everything",
} as const;

export type InboxSearchPlace = (typeof INBOX_SEARCH_PLACE)[keyof typeof INBOX_SEARCH_PLACE];

const INBOX_SEARCH_MIN_CHARS = 2;

const INBOX_SEARCH_PAUSE_MILLIS = 250;

export function serviceInboxSearchQuery(typed: string): string | undefined {
  const words = typed.trim().slice(0, INBOX_SEARCH_QUERY_MAX_CHARS);

  return words.length < INBOX_SEARCH_MIN_CHARS ? undefined : words;
}

export const agentInboxSearchParamsSchema = EffectSchema.Struct({
  place: EffectSchema.Literals(Object.values(INBOX_SEARCH_PLACE)),
  query: EffectSchema.optionalKey(
    EffectSchema.String.check(
      EffectSchema.isMinLength(INBOX_SEARCH_MIN_CHARS),
      EffectSchema.isMaxLength(INBOX_SEARCH_QUERY_MAX_CHARS),
    ),
  ),
});

type AgentInboxSearchParams = typeof agentInboxSearchParamsSchema.Type;

export const agentInboxSearchAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ failure: EffectSchema.Literal(AGENT_CALL_FAILURE.UNANSWERED) }),
  EffectSchema.Struct({ replaced: EffectSchema.Literal(true) }),
  EffectSchema.Struct({}),
]);

export type AgentInboxSearchAnswer = typeof agentInboxSearchAnswerSchema.Type;

export { INBOX_KEPT_WORDS_MOST_TOKENS };

export const agentInboxKeptWordsParamsSchema = EffectSchema.Struct({
  tokens: EffectSchema.Array(
    EffectSchema.String.check(EffectSchema.isMaxLength(INBOX_SEARCH_QUERY_MAX_CHARS)),
  ).check(EffectSchema.isMaxLength(INBOX_KEPT_WORDS_MOST_TOKENS)),
});

export type AgentInboxKeptWordsParams = typeof agentInboxKeptWordsParamsSchema.Type;

export const agentInboxKeptWordsAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ failure: EffectSchema.Literal(AGENT_CALL_FAILURE.UNANSWERED) }),
  EffectSchema.Struct({
    threads: EffectSchema.Array(
      EffectSchema.Struct({
        threadId: EffectSchema.String,
        said: EffectSchema.Array(EffectSchema.String),
      }),
    ),
  }),
]);

export type AgentInboxKeptWordsAnswer = typeof agentInboxKeptWordsAnswerSchema.Type;

export interface InboxServiceSearch {
  readonly type: (typed: string) => void;
  readonly end: () => void;
  readonly leave: () => void;
  readonly searching: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
}

export interface InboxServiceSearchOptions {
  readonly place: InboxSearchPlace;
  readonly ask: (params: AgentInboxSearchParams) => Promise<AgentInboxSearchAnswer>;
}

export function inboxServiceSearch(options: InboxServiceSearchOptions): InboxServiceSearch {
  const { place, ask } = options;
  const listeners = new Set<() => void>();
  let words: string | undefined;
  let pause: ReturnType<typeof setTimeout> | undefined;
  let asked: string | undefined;
  let turns = 0;
  let searching = false;

  const flip = (next: boolean): void => {
    if (searching === next) return;
    searching = next;

    for (const listener of listeners) listener();
  };

  const letGo = (): void => {
    if (asked === undefined) return;
    asked = undefined;
    ask({ place }).catch(() => undefined);
  };

  const askNow = (query: string): void => {
    pause = undefined;
    asked = query;
    turns += 1;
    const turn = turns;

    const settled = () => {
      if (turn === turns && words === query && pause === undefined) flip(false);
    };

    ask({ place, query }).then(settled, settled);
  };

  const stop = (): void => {
    if (pause !== undefined) clearTimeout(pause);
    pause = undefined;
  };

  return {
    type: (typed) => {
      const next = serviceInboxSearchQuery(typed);

      if (next === words) return;
      words = next;
      stop();

      if (next === undefined) {
        letGo();
        flip(false);

        return;
      }

      flip(true);
      pause = setTimeout(() => askNow(next), INBOX_SEARCH_PAUSE_MILLIS);
    },
    end: () => {
      stop();
      words = undefined;
      letGo();
      flip(false);
    },
    leave: () => {
      stop();
      words = undefined;
      asked = undefined;
      flip(false);
    },
    searching: () => searching,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
}
