import type { DatabaseServices } from "@repo/database/core/query";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import {
  CONNECTION_PREVIEW_PROVIDER,
  type ConnectionPreviewProvider,
  type LINK_PREVIEW_SOURCE,
  type LinkPreviewRoute,
} from "@repo/features/link-preview-route";
import {
  LINK_PREVIEW_BOUNDS,
  LINK_PREVIEW_REFUSAL,
  type LinkPreview,
  type LinkPreviewAnswer,
} from "@repo/features/link-preview-wire";
import type { WireRecord, WireValue } from "@repo/wire";
import { Duration, Effect, Option, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import type { GitHubApp } from "../github/github-app.js";
import type { IntegrationConnect } from "../integrations/integration-connect.js";
import { readIntegrationConnections } from "../integrations/integration-store.js";
import { grantAccessToken, memberIntegrationGrant } from "../integrations/integration-token.js";
import { INTEGRATION, integrationDialect } from "../integrations/integrations.js";
import { bearerCredential, readMcpTool, toolResultJson } from "../integrations/mcp-tools.js";
import { plainWords } from "./link-preview-html.js";

type ConnectionRoute = Extract<
  LinkPreviewRoute,
  { readonly source: typeof LINK_PREVIEW_SOURCE.CONNECTION }
>;

export type ConnectionReadServices =
  | DatabaseServices
  | IntegrationConnect
  | GitHubApp
  | HttpClient.HttpClient;

export type ConnectionToolRead<R> = (
  userId: string,
  provider: ConnectionPreviewProvider,
  tool: string,
  input: WireRecord,
) => Effect.Effect<readonly WireValue[], never, R>;

const CONNECTION_READ = {
  TOOL_DEADLINE: Duration.seconds(4),
  MAX_CONNECTIONS: 3,
} as const;

const PREVIEW_TOOL = {
  [CONNECTION_PREVIEW_PROVIDER.LINEAR]: {
    NAME: "get_issue",
    INPUT: (ref: string): WireRecord => ({
      id: ref,
      fields: ["id", "title", "description", "status", "assignee", "updatedAt"],
    }),
  },
  [CONNECTION_PREVIEW_PROVIDER.NOTION]: {
    NAME: "notion-fetch",
    INPUT: (ref: string): WireRecord => ({ id: ref }),
  },
} as const satisfies Record<
  ConnectionPreviewProvider,
  { readonly NAME: string; readonly INPUT: (ref: string) => WireRecord }
>;

const decodeLinearIssue = Schema.decodeUnknownOption(
  Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    description: Schema.optionalKey(Schema.NullOr(Schema.String)),
    status: Schema.optionalKey(Schema.NullOr(Schema.String)),
    assignee: Schema.optionalKey(Schema.NullOr(Schema.String)),
    updatedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
);

const decodeNotionPage = Schema.decodeUnknownOption(
  Schema.Struct({
    title: Schema.String,
    text: Schema.optionalKey(Schema.String),
    path: Schema.optionalKey(Schema.NullOr(Schema.String)),
    page_last_edited_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
);

const NOTION_CONTENT = /<content>([\s\S]*?)<\/content>/u;

const MARKUP_LINE = /^\s*<[^>]*>\s*$/u;

const LINE_MARK = /^\s*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]?\]\s*)?|>\s*|\d+\.\s+)/u;

const INLINE_LINK = /!?\[([^\]]*)\]\([^)]*\)/gu;

const INLINE_MARK = /(\*\*|__|`|~~)/gu;

const INLINE_TAG = /<[^>]*>/gu;

function excerptOf(markdown: string | null | undefined): string | undefined {
  if (markdown === undefined || markdown === null) return undefined;

  const lines = markdown
    .split("\n")
    .filter((line) => !MARKUP_LINE.test(line))
    .map((line) =>
      line
        .replace(LINE_MARK, "")
        .replace(INLINE_LINK, "$1")
        .replace(INLINE_MARK, "")
        .replace(INLINE_TAG, "")
        .trim(),
    )
    .filter((line) => line !== "");

  return plainWords(lines.join(" "), LINK_PREVIEW_BOUNDS.MAX_DESCRIPTION_CHARS);
}

function momentOf(iso: string | null | undefined): { at?: number } {
  const at = iso === undefined || iso === null ? Number.NaN : Date.parse(iso);

  return Number.isFinite(at) ? { at } : {};
}

function factsOf(...facts: readonly (string | null | undefined)[]): { facts?: readonly string[] } {
  const said = facts.flatMap((fact) => {
    const words = plainWords(fact ?? undefined, LINK_PREVIEW_BOUNDS.MAX_FACT_CHARS);

    return words === undefined ? [] : [words];
  });

  return said.length === 0 ? {} : { facts: said.slice(0, LINK_PREVIEW_BOUNDS.MAX_FACTS) };
}

function said(words: string | undefined, key: "title" | "description") {
  return words === undefined ? {} : { [key]: words };
}

function firstRead<A>(
  results: readonly WireValue[],
  decode: (value: WireValue) => Option.Option<A>,
): A | undefined {
  for (const result of results) {
    for (const json of toolResultJson(result)) {
      const read = Option.getOrUndefined(decode(json));

      if (read !== undefined) return read;
    }
  }

  return undefined;
}

export function linearIssuePreview(
  href: string,
  results: readonly WireValue[],
): LinkPreview | undefined {
  const issue = firstRead(results, decodeLinearIssue);

  if (issue === undefined) return undefined;

  return {
    url: href,
    ...said(plainWords(issue.title, LINK_PREVIEW_BOUNDS.MAX_TITLE_CHARS), "title"),
    ...said(excerptOf(issue.description), "description"),
    ...factsOf(issue.id, issue.status, issue.assignee),
    ...momentOf(issue.updatedAt),
    connected: true,
  };
}

export function notionPagePreview(
  href: string,
  results: readonly WireValue[],
): LinkPreview | undefined {
  const page = firstRead(results, decodeNotionPage);

  if (page === undefined) return undefined;

  return {
    url: href,
    ...said(plainWords(page.title, LINK_PREVIEW_BOUNDS.MAX_TITLE_CHARS), "title"),
    ...said(excerptOf(NOTION_CONTENT.exec(page.text ?? "")?.[1]), "description"),
    ...factsOf(page.path),
    ...momentOf(page.page_last_edited_at),
    connected: true,
  };
}

const PREVIEW_OF = {
  [CONNECTION_PREVIEW_PROVIDER.LINEAR]: linearIssuePreview,
  [CONNECTION_PREVIEW_PROVIDER.NOTION]: notionPagePreview,
} as const satisfies Record<
  ConnectionPreviewProvider,
  (href: string, results: readonly WireValue[]) => LinkPreview | undefined
>;

const toolThroughConnection = Effect.fnUntraced(function* (
  userId: string,
  provider: ConnectionPreviewProvider,
  connection: { readonly connectionName: string; readonly connectSubject: string },
  tool: string,
  input: WireRecord,
) {
  const grant = yield* memberIntegrationGrant({ provider, ...connection }, userId);

  if (Result.isFailure(grant)) return undefined;
  const token = yield* grantAccessToken(grant.success, { fresh: false });

  if (Result.isFailure(token)) return undefined;

  return yield* readMcpTool(
    INTEGRATION[provider].MCP_URL,
    bearerCredential(token.success.token),
    tool,
    input,
    CONNECTION_READ.TOOL_DEADLINE,
    integrationDialect(provider),
  );
});

export const readThroughOwnConnections: ConnectionToolRead<ConnectionReadServices> = (
  userId,
  provider,
  tool,
  input,
) =>
  Effect.gen(function* () {
    const rows = yield* readIntegrationConnections(userId);

    const own = rows
      .filter((row) => row.provider === provider && row.status === INTEGRATION_ROW_STATUS.CONNECTED)
      .slice(0, CONNECTION_READ.MAX_CONNECTIONS);

    const results: WireValue[] = [];

    for (const row of own) {
      const result = yield* Effect.catchCause(
        toolThroughConnection(userId, provider, row, tool, input),
        () => Effect.succeed(undefined),
      );

      if (result === undefined) continue;
      results.push(result);

      if (toolResultJson(result).length > 0) break;
    }

    return results;
  }).pipe(Effect.catchCause(() => Effect.succeed<readonly WireValue[]>([])));

export const readConnectionPreview = /* @__PURE__ */ Effect.fn("web/connectionPreview")(function* <
  R,
>(
  userId: string,
  href: string,
  route: ConnectionRoute,
  read: ConnectionToolRead<R>,
): Effect.fn.Return<LinkPreviewAnswer, never, R> {
  const tool = PREVIEW_TOOL[route.provider];
  const results = yield* read(userId, route.provider, tool.NAME, tool.INPUT(route.ref));
  const preview = PREVIEW_OF[route.provider](href, results);

  return preview === undefined ? { refused: LINK_PREVIEW_REFUSAL.UNREAD } : { preview };
});
