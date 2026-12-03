export interface DotenvPair {
  readonly name: string;
  readonly value: string;
}

const EXPORT = /^export\s+/u;

const QUOTES = ["'", '"'] as const;

function lineOf(line: string): DotenvPair | undefined {
  const trimmed = line.trim();

  if (trimmed === "" || trimmed.startsWith("#")) return undefined;
  const bare = trimmed.replace(EXPORT, "");
  const at = bare.indexOf("=");

  if (at <= 0) return undefined;

  return { name: bare.slice(0, at).trim(), value: bare.slice(at + 1).trim() };
}

function openingQuote(value: string): string | undefined {
  return QUOTES.find((each) => value.startsWith(each));
}

function closingAt(text: string, quote: string, from: number): number {
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === "\\") {
      at += 1;
      continue;
    }

    if (text[at] === quote) return at;
  }

  return -1;
}

export function parseDotenv(text: string): readonly DotenvPair[] {
  const lines = text.split(/\r?\n/u);
  const pairs: DotenvPair[] = [];
  let at = 0;

  while (at < lines.length) {
    const pair = lineOf(lines[at] ?? "");
    at += 1;

    if (pair === undefined) continue;
    const quote = openingQuote(pair.value);

    if (quote === undefined) {
      pairs.push(pair);
      continue;
    }

    const closes = closingAt(pair.value, quote, 1);

    if (closes > 0) {
      pairs.push({ name: pair.name, value: pair.value.slice(1, closes) });
      continue;
    }

    const held = [pair.value.slice(1)];

    while (at < lines.length && closingAt(lines[at] ?? "", quote, 0) < 0) {
      held.push(lines[at] ?? "");
      at += 1;
    }

    if (at >= lines.length) break;
    const last = lines[at] ?? "";
    held.push(last.slice(0, closingAt(last, quote, 0)));
    at += 1;
    pairs.push({ name: pair.name, value: held.join("\n") });
  }

  return pairs;
}
