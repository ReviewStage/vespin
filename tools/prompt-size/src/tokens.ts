import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Option, Schema } from "effect";

export const TOKEN_KEY_VARIABLE = "ANTHROPIC_API_KEY";

export const TOKEN_MODEL = "claude-opus-5-5";

export const TOKEN_METHOD = {
  COUNTED: "counted",
  ESTIMATED: "estimated",
} as const;

export type TokenMethod = (typeof TOKEN_METHOD)[keyof typeof TOKEN_METHOD];

export const TEXT_KIND = {
  PROSE: "prose",
  JSON: "json",
} as const;

export type TextKind = (typeof TEXT_KIND)[keyof typeof TEXT_KIND];

export const CHARS_PER_TOKEN = {
  [TEXT_KIND.PROSE]: 3.07,
  [TEXT_KIND.JSON]: 2.9,
} as const satisfies Record<TextKind, number>;

const decodeCount = Schema.decodeUnknownOption(Schema.Struct({ input_tokens: Schema.Number }));

const decodeCache = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Number)),
);

const COUNT_URL = "https://api.anthropic.com/v1/messages/count_tokens";

const ATTEMPTS = 6;

const CONCURRENCY = 8;

export interface TokenText {
  readonly text: string;
  readonly kind: TextKind;
}

export interface Counted {
  readonly method: TokenMethod;
  readonly of: (text: string) => number;
}

function hashOf(text: string): string {
  return createHash("sha1").update(text).digest("hex");
}

async function countOnce(key: string, text: string): Promise<number> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(COUNT_URL, {
        method: "POST",
        headers: {
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({ model: TOKEN_MODEL, messages: [{ role: "user", content: text }] }),
      });

      if (response.ok) {
        const answer = decodeCount(await response.json());

        if (Option.isSome(answer)) return answer.value.input_tokens;
      } else if (response.status < 500 && response.status !== 429) {
        throw new Error(`count_tokens answered ${response.status}`);
      }
    } catch (error) {
      if (attempt === ATTEMPTS - 1) throw error;
    }

    await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
  }

  throw new Error("count_tokens did not answer");
}

function readCache(file: string): Record<string, number> {
  if (!existsSync(file)) return {};

  return Option.getOrElse(decodeCache(readFileSync(file, "utf8")), () => ({}));
}

export async function countTokens(
  texts: readonly TokenText[],
  cacheFile: string,
): Promise<Counted> {
  const key = process.env[TOKEN_KEY_VARIABLE];
  const kinds = new Map(texts.map(({ text, kind }) => [text, kind]));

  if (key === undefined || key === "") {
    return {
      method: TOKEN_METHOD.ESTIMATED,
      of: (text) => Math.round(text.length / CHARS_PER_TOKEN[kinds.get(text) ?? TEXT_KIND.PROSE]),
    };
  }

  const cache = readCache(cacheFile);
  const cacheKey = (text: string) => `${TOKEN_MODEL}:${hashOf(text)}`;
  const overhead = (await countOnce(key, "x")) - 1;

  const missing = [...new Set(texts.map(({ text }) => text))].filter(
    (text) => cache[cacheKey(text)] === undefined,
  );

  let next = 0;

  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < missing.length) {
        const text = missing[next];
        next += 1;

        if (text !== undefined) cache[cacheKey(text)] = (await countOnce(key, text)) - overhead;
      }
    }),
  );

  writeFileSync(cacheFile, JSON.stringify(cache));

  return {
    method: TOKEN_METHOD.COUNTED,
    of: (text) => {
      const counted = cache[cacheKey(text)];

      if (counted === undefined) throw new Error("a text was never counted");

      return counted;
    },
  };
}
