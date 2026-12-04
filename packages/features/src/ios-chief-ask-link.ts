import { suggestedWords } from "./suggestion-model.js";

export const IOS_CHIEF_ASK = {
  HOST: "message-chief",
  WORDS: "words",
  QUICK_ACTION: "message-chief",
} as const;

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

function wordsOf(query: string): string | undefined {
  const lead = `${IOS_CHIEF_ASK.WORDS}=`;
  const at = query.startsWith(lead) ? 0 : query.indexOf(`&${lead}`);

  if (at < 0) return undefined;

  return decoded(query.slice(at === 0 ? lead.length : at + lead.length + 1))?.trim();
}

export function iosChiefAskOf(address: string): IosChiefAsk | undefined {
  const bare = address.replace(SCHEME_PREFIX, "");
  const mark = bare.indexOf("?");
  const path = mark < 0 ? bare : bare.slice(0, mark);

  if (path.replace(/^\/+|\/+$/gu, "") !== IOS_CHIEF_ASK.HOST) return undefined;

  const said = mark < 0 ? undefined : wordsOf(bare.slice(mark + 1));

  return { words: said === undefined || said === "" ? undefined : said };
}

export function chiefWordsLaid(typed: string, asked: string): string {
  if (asked.trim() === "") return typed;

  return typed.trimEnd().endsWith(asked.trimEnd()) ? typed : suggestedWords(typed, asked);
}
