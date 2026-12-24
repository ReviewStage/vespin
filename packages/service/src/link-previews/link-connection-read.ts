import type { DatabaseServices } from "@repo/database/core/query";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import { INTEGRATION_NAME } from "@repo/features/integration-wire";
import {
  CONNECTION_PREVIEW_PROVIDER,
  type ConnectionPreviewProvider,
  type LinkPreviewRoute,
} from "@repo/features/link-preview-route";
import {
  LINK_PREVIEW_BOUNDS,
  LINK_PREVIEW_REFUSAL,
  type LinkPreview,
  type LinkPreviewAnswer,
} from "@repo/features/link-preview-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import type { WireRecord, WireValue } from "@repo/wire";
import { type Cause, Duration, Effect, Option, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import type { GitHubApp } from "../github/github-app.js";
import type { IntegrationConnect } from "../integrations/integration-connect.js";
import {
  type IntegrationOwner,
  readIntegrationConnections,
} from "../integrations/integration-store.js";
import { grantAccessToken, memberIntegrationGrant } from "../integrations/integration-token.js";
import { INTEGRATION, integrationDialect } from "../integrations/integrations.js";
import { bearerCredential, readMcpTool, toolResultJson } from "../integrations/mcp-tools.js";
import { plainWords } from "./link-preview-html.js";

export type ConnectionReadServices =
  | DatabaseServices
  | IntegrationConnect
  | GitHubApp
  | HttpClient.HttpClient;

export type ConnectionToolRead<R> = <A>(
  owner: IntegrationOwner,
  provider: ConnectionPreviewProvider,
  tool: string,
  input: WireRecord,
  accept: (result: WireValue) => A | undefined,
) => Effect.Effect<A | undefined, never, R>;

const CONNECTION_READ = {
  TOOL_DEADLINE: Duration.seconds(4),
  ATTEMPT_DEADLINE: Duration.seconds(5),
} as const;

const PREVIEW_TOOL = {
  [CONNECTION_PREVIEW_PROVIDER.LINEAR]: {
    NAME: "get_issue",
    INPUT: (ref: string): WireRecord => ({
      id: ref,
      fields: ["id", "title", "description", "status", "assignee", "updatedAt", "url"],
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
    url: Schema.optionalKey(Schema.NullOr(Schema.String)),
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
  result: WireValue,
  decode: (value: WireValue) => Option.Option<A>,
): A | undefined {
  for (const json of toolResultJson(result)) {
    const read = Option.getOrUndefined(decode(json));

    if (read !== undefined) return read;
  }

  return undefined;
}

function homeOf(address: string | null | undefined): string | undefined {
  if (address === undefined || address === null || !URL.canParse(address)) return undefined;

  return new URL(address).pathname
    .split("/")
    .find((step) => step !== "")
    ?.toLowerCase();
}

function linearIssuePreview(
  href: string,
  route: LinkPreviewRoute,
  result: WireValue,
): LinkPreview | undefined {
  const issue = firstRead(result, decodeLinearIssue);

  if (issue === undefined || issue.id.toUpperCase() !== route.ref) return undefined;

  if (route.home !== undefined && homeOf(issue.url) !== route.home) return undefined;

  return {
    url: href,
    ...said(plainWords(issue.title, LINK_PREVIEW_BOUNDS.MAX_TITLE_CHARS), "title"),
    ...said(excerptOf(issue.description), "description"),
    ...factsOf(issue.id, issue.status, issue.assignee),
    ...momentOf(issue.updatedAt),
    connected: true,
  };
}

function notionPagePreview(
  href: string,
  _route: LinkPreviewRoute,
  result: WireValue,
): LinkPreview | undefined {
  const page = firstRead(result, decodeNotionPage);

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
  (href: string, route: LinkPreviewRoute, result: WireValue) => LinkPreview | undefined
>;

const toolThroughConnection = Effect.fnUntraced(function* (
  owner: IntegrationOwner,
  provider: ConnectionPreviewProvider,
  connection: { readonly connectionName: string; readonly connectSubject: string },
  tool: string,
  input: WireRecord,
) {
  const grant = yield* memberIntegrationGrant({ provider, ...connection }, owner);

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

function unreadLogged(what: string, cause: Cause.Cause<unknown>): Effect.Effect<undefined> {
  return Effect.as(
    Effect.logWarning(`a link was not read through ${what}: ${causeKind(cause)}`),
    undefined,
  );
}

export function readThroughOwnConnections<A>(
  owner: IntegrationOwner,
  provider: ConnectionPreviewProvider,
  tool: string,
  input: WireRecord,
  accept: (result: WireValue) => A | undefined,
): Effect.Effect<A | undefined, never, ConnectionReadServices> {
  const readOwn = Effect.gen(function* () {
    const rows = yield* readIntegrationConnections(owner);

    const own = rows.filter(
      (row) => row.provider === provider && row.status === INTEGRATION_ROW_STATUS.CONNECTED,
    );

    for (const row of own) {
      const result = yield* catchAllButInterrupt(
        toolThroughConnection(owner, provider, row, tool, input).pipe(
          Effect.timeoutOption(CONNECTION_READ.ATTEMPT_DEADLINE),
          Effect.map(Option.getOrUndefined),
        ),
        (cause) => unreadLogged(`a ${INTEGRATION_NAME[provider]} connection`, cause),
      );

      const read = result === undefined ? undefined : accept(result);

      if (read !== undefined) return read;
    }

    return undefined;
  });

  return catchAllButInterrupt(readOwn, (cause) =>
    unreadLogged(`the ${INTEGRATION_NAME[provider]} connections`, cause),
  );
}

export const readConnectionPreview = /* @__PURE__ */ Effect.fn("web/connectionPreview")(function* <
  R,
>(
  owner: IntegrationOwner,
  href: string,
  route: LinkPreviewRoute,
  read: ConnectionToolRead<R>,
): Effect.fn.Return<LinkPreviewAnswer, never, R> {
  const tool = PREVIEW_TOOL[route.provider];

  const preview = yield* read(owner, route.provider, tool.NAME, tool.INPUT(route.ref), (result) =>
    PREVIEW_OF[route.provider](href, route, result),
  );

  return preview === undefined ? { refused: LINK_PREVIEW_REFUSAL.UNREAD } : { preview };
});
