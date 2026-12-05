import { suggestedWords } from "./suggestion-model.js";

export const IOS_CHIEF_ASK = {
  HOST: "message-chief",
  WORDS: "words",
  QUICK_ACTION: "message-chief",
} as const;

const RETIRED_START = { HOST: "start-task", WORDS: "prompt" } as const;

const SCHEME_PREFIX = /^[a-z][a-z0-9+.-]*:\/\//iu;

export interface IosChiefAsk {
  readonly words: string | undefined;
}

function decoded(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch {
    return undefined;
  }
}

function wordsOf(query: string, name: string): string | undefined {
  const lead = `${name}=`;
  const at = query.startsWith(lead) ? 0 : query.indexOf(`&${lead}`);

  if (at < 0) return undefined;

  return decoded(query.slice(at === 0 ? lead.length : at + lead.length + 1))?.trim();
}

export function iosChiefAskOf(address: string): IosChiefAsk | undefined {
  const bare = address.replace(SCHEME_PREFIX, "");
  const mark = bare.indexOf("?");
  const path = mark < 0 ? bare : bare.slice(0, mark);

  const host = path.replace(/^\/+|\/+$/gu, "");

  const name =
    host === IOS_CHIEF_ASK.HOST
      ? IOS_CHIEF_ASK.WORDS
      : host === RETIRED_START.HOST
        ? RETIRED_START.WORDS
        : undefined;

  if (name === undefined) return undefined;

  const said = mark < 0 ? undefined : wordsOf(bare.slice(mark + 1), name);

  return { words: said === undefined || said === "" ? undefined : said };
}

export function chiefWordsLaid(typed: string, asked: string): string {
  if (asked.trim() === "") return typed;

  const draft = typed.trimEnd();
  const ask = asked.trimEnd();
  const laid = draft === ask || draft.endsWith(`\n\n${ask}`);

  return laid ? typed : suggestedWords(typed, asked);
}
