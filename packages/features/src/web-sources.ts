import { isRecord, isWireString, type WireValue } from "@repo/wire";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { Option, Schema } from "effect";
import { AGENT_PART, type AgentPart } from "./agent-parts.js";
import { AGENT_TOOL, CURSOR_TOOL, RETIRED_TOOL } from "./agent-tools.js";
import { pageName, siteName } from "./turn-rows.js";

export interface WebSource {
  readonly url: string;
  readonly title: string;
}

type ToolPart = Extract<AgentPart, { readonly kind: typeof AGENT_PART.TOOL }>;

const SEARCH_TOOLS: ReadonlySet<string> = new Set([
  AGENT_TOOL.WEB_SEARCH,
  RETIRED_TOOL.SEARCH_WEB,
  CURSOR_TOOL.WEB_SEARCH,
]);

const PAGE_TOOLS: ReadonlySet<string> = new Set([
  AGENT_TOOL.READ_WEB_PAGE,
  RETIRED_TOOL.WEB_FETCH,
  CURSOR_TOOL.WEB_FETCH,
]);

const JSON_STRING = String.raw`"(?:[^"\\]|\\.)*"`;

const RESULT = new RegExp(
  String.raw`"title"\s*:\s*(${JSON_STRING})\s*,\s*"url"\s*:\s*(${JSON_STRING})|"url"\s*:\s*(${JSON_STRING})\s*,\s*"title"\s*:\s*(${JSON_STRING})`,
  "gu",
);

const readJsonString = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String));

function sourceKey(url: string): string {
  if (!URL.canParse(url)) return url;
  const address = new URL(url);
  address.hash = "";

  return address.href.replace(/\/$/u, "");
}

function webSource(url: string, title: string): readonly WebSource[] {
  if (siteName(url) === undefined) return [];

  return [{ url, title: title.trim() === "" ? pageName(url) : title.trim() }];
}

function distinct(sources: readonly WebSource[]): readonly WebSource[] {
  const byKey = new Map<string, WebSource>();

  for (const source of sources) {
    const key = sourceKey(source.url);

    if (!byKey.has(key)) byKey.set(key, source);
  }

  return [...byKey.values()];
}

function resultsIn(words: string): readonly WebSource[] {
  return [...words.matchAll(RESULT)].flatMap(([, title, url, urlFirst, titleAfter]) =>
    Option.match(
      Option.all([readJsonString(url ?? urlFirst), readJsonString(title ?? titleAfter)]),
      {
        onNone: () => [],
        onSome: ([address, name]) => webSource(address, name),
      },
    ),
  );
}

function outputWords(output: WireValue | undefined): string {
  if (output === undefined) return "";

  return isWireString(output) ? output : JSON.stringify(output);
}

export function searchSourcesOf(part: ToolPart): readonly WebSource[] {
  if (!SEARCH_TOOLS.has(part.tool) || part.state !== TOOL_PART_STATE.OUTPUT_AVAILABLE) return [];
  const { cut } = part;

  return distinct(
    resultsIn(cut === undefined ? outputWords(part.output) : `${cut.head}\n${cut.tail}`),
  );
}

function pageSourceOf(part: ToolPart): readonly WebSource[] {
  if (!PAGE_TOOLS.has(part.tool) || part.state !== TOOL_PART_STATE.OUTPUT_AVAILABLE) return [];
  const url = isRecord(part.input) ? part.input.url : undefined;

  return isWireString(url) ? webSource(url, "") : [];
}

export function turnSourcesOf(parts: readonly AgentPart[]): readonly WebSource[] {
  const calls = parts.flatMap((part) => (part.kind === AGENT_PART.TOOL ? [part] : []));

  return distinct([...calls.flatMap(searchSourcesOf), ...calls.flatMap(pageSourceOf)]);
}

export function sourceOfLink(sources: readonly WebSource[], href: string): WebSource | undefined {
  const key = sourceKey(href);

  return sources.find((source) => sourceKey(source.url) === key);
}

const CODE = /(`{3,})[\s\S]*?(?:\1|$)|`[^`\n]*`/gu;

const ADDRESS_ENDS = /^\/?(?:#|[\s)\]>"'|*]|[.,;:!?](?:[\s)*]|$)|$)/u;

function linksTo(words: string, url: string): boolean {
  const address = url.replace(/#.*$/u, "").replace(/\/$/u, "");

  for (let at = words.indexOf(address); at !== -1; at = words.indexOf(address, at + 1)) {
    if (ADDRESS_ENDS.test(words.slice(at + address.length, at + address.length + 3))) return true;
  }

  return false;
}

export function citedSourcesOf(
  sources: readonly WebSource[],
  parts: readonly AgentPart[],
): readonly WebSource[] {
  if (sources.length === 0) return sources;

  const words = parts.flatMap((part) =>
    part.kind === AGENT_PART.TEXT ? [part.text.replace(CODE, " ")] : [],
  );

  return sources.filter((source) => words.some((text) => linksTo(text, source.url)));
}
