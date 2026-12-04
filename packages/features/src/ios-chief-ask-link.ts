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
    return decodeURIComponent(part.replaceAll("+", " "));
  } catch {
    return undefined;
  }
}

export function iosChiefAskOf(address: string): IosChiefAsk | undefined {
  const [path = "", query = ""] = address.replace(SCHEME_PREFIX, "").split("?", 2);

  if (path.replace(/^\/+|\/+$/gu, "") !== IOS_CHIEF_ASK.HOST) return undefined;

  const said = query
    .split("&")
    .flatMap((pair) => {
      const [name = "", value = ""] = pair.split("=", 2);

      return decoded(name) === IOS_CHIEF_ASK.WORDS ? [decoded(value)] : [];
    })
    .find((each) => each !== undefined)
    ?.trim();

  return { words: said === undefined || said === "" ? undefined : said };
}

export function chiefWordsLaid(typed: string, asked: string): string {
  if (asked.trim() === "") return typed;

  return typed.trimEnd().endsWith(asked.trimEnd()) ? typed : suggestedWords(typed, asked);
}
