import { countTokens, decode, encodeGenerator } from "gpt-tokenizer/encoding/o200k_base";

export const CUT = "…";

const AS_PLAIN_TEXT = { disallowedSpecial: new Set<string>() };

export function tokensOf(text: string): number {
  return countTokens(text, AS_PLAIN_TEXT);
}

function firstTokens(text: string, count: number): number[] {
  const tokens: number[] = [];

  for (const piece of encodeGenerator(text, AS_PLAIN_TEXT)) {
    if (tokens.length >= count) break;
    tokens.push(...piece);
  }

  return tokens.slice(0, count);
}

export function fittedTo(text: string, maxTokens: number): string {
  const room = Math.max(maxTokens, 0);
  const tokens = firstTokens(text, room + 1);

  if (tokens.length <= room) return text;

  const kept = decode(tokens.slice(0, Math.max(room - tokensOf(CUT), 0)))
    .replace(/\uFFFD+$/u, "")
    .trimEnd();

  return kept === "" ? "" : `${kept}${CUT}`;
}
