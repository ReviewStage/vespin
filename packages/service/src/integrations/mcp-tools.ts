import {
  Client,
  type ListToolsResult,
  ProtocolError,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  isRecord,
  isWireString,
  PlainWireRecordSchema,
  type WireRecord,
  type WireValue,
  WireValueSchema,
} from "@repo/wire";
import { fetchThrough } from "@repo/wire/effect";
import { Data, Duration, Effect, Option, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";

const STATELESS_PROTOCOL_VERSION = "2026-07-28";

export const MCP_DIALECT = {
  SESSION: "session",
  STATELESS_ELICITING: "stateless_eliciting",
} as const;

export type McpDialect = (typeof MCP_DIALECT)[keyof typeof MCP_DIALECT];

const ELICITATION_METHOD = "elicitation/create";

const ELICITATION_ACTION = {
  ACCEPT: "accept",
  DECLINE: "decline",
} as const;

const MAX_PAGES = 50;

const READ_TIMEOUT = Duration.seconds(10);

const CALL_TIMEOUT = Duration.minutes(5);

const END_TIMEOUT = Duration.seconds(2);

const DESCRIPTION_MAX_CHARS = 8000;

const UNREADABLE_SDK_CODES: ReadonlySet<SdkErrorCode> = new Set([
  SdkErrorCode.InvalidResult,
  SdkErrorCode.UnsupportedResultType,
  SdkErrorCode.ListPaginationExceeded,
]);

const MESSAGE_MAX_CHARS = 200;

const CREDENTIAL_PATTERN = /bearer\s|xox[a-z]-|[A-Za-z0-9_+=-]{32,}/i;

const SECRET_WORDS =
  /secret|passw(?:or)?d|api[_-]?key|private[_ -]?key|(?:token|assertion|code|key)\s*[=:]/i;

const KEY_LIKE_RUN = /[A-Za-z0-9_+=.-]{16,}/g;

export function namesSecret(line: string): boolean {
  return CREDENTIAL_PATTERN.test(line) || SECRET_WORDS.test(line);
}

function looksLikeCredential(line: string): boolean {
  if (namesSecret(line)) return true;

  return (line.match(KEY_LIKE_RUN) ?? []).some((run) => /\d/.test(run) && /[A-Za-z]/.test(run));
}

const TOKEN_ECHO_CHARS = 12;

export type McpCredential =
  | { readonly header: string; readonly value: string; readonly secret: string }
  | undefined;

export function bearerCredential(token: string): McpCredential {
  return { header: "authorization", value: `Bearer ${token}`, secret: token };
}

export const MCP_TOOLS_FAILURE = {
  UNREACHABLE: "unreachable",
  TIMED_OUT: "timed_out",
  REFUSED: "refused",
  REJECTED: "rejected",
  UNREADABLE: "unreadable",
} as const;

export type McpToolsFailureReason = (typeof MCP_TOOLS_FAILURE)[keyof typeof MCP_TOOLS_FAILURE];

interface HttpFailure {
  readonly status: number;
  readonly retryAfterSeconds: number | undefined;
}

export class McpToolsFailure extends Data.TaggedError("McpToolsFailure")<{
  readonly reason: McpToolsFailureReason;
  readonly code?: number;
  readonly serverMessage?: string;
  readonly http?: HttpFailure | undefined;
  readonly listed?: readonly McpToolSchema[];
}> {}

const RPC_UNAUTHORIZED = -32001;

export const RPC_MISSING_CLIENT_CAPABILITY = -32021;

export interface McpTool {
  readonly name: string;
  readonly description: string;
}

const RpcError = Schema.Struct({
  code: Schema.Number,
  message: Schema.optionalKey(Schema.String),
});

const RpcErrorAnswer = Schema.Struct({ error: RpcError });

const ToolsPage = Schema.Struct({
  tools: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      title: Schema.optionalKey(WireValueSchema),
      description: Schema.optionalKey(Schema.String),
      annotations: Schema.optionalKey(WireValueSchema),
      inputSchema: Schema.optionalKey(WireValueSchema),
      outputSchema: Schema.optionalKey(WireValueSchema),
    }),
  ),
  nextCursor: Schema.optionalKey(Schema.String),
});

const decodeErrorAnswerText = Schema.decodeUnknownOption(Schema.fromJsonString(RpcErrorAnswer));

const InputRequiredSchema = Schema.Struct({
  resultType: Schema.Literal("input_required"),
  requestState: Schema.String,
  inputRequests: Schema.Record(
    Schema.String,
    Schema.Struct({
      method: Schema.Literal(ELICITATION_METHOD),
      params: Schema.Struct({
        message: Schema.String,
        requestedSchema: Schema.Struct({
          properties: Schema.Record(
            Schema.String,
            Schema.Struct({
              title: Schema.optionalKey(Schema.String),
              enum: Schema.Array(Schema.String),
            }),
          ),
        }),
      }),
    }),
  ),
});

const decodeInputRequired = Schema.decodeUnknownOption(InputRequiredSchema);

export interface McpConfirmation {
  readonly requestState: string;
  readonly request: string;
  readonly field: string;
  readonly message: string;
  readonly question: string | undefined;
  readonly choices: readonly string[];
}

export interface McpCallRound {
  readonly dialect: McpDialect;
  readonly requestState?: string;
  readonly inputResponses?: WireRecord;
}

const FIRST_SESSION_ROUND: McpCallRound = { dialect: MCP_DIALECT.SESSION };

export const McpToolSchemaSchema = Schema.Struct({
  name: Schema.String,
  title: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  annotations: Schema.optionalKey(PlainWireRecordSchema),
  inputSchema: Schema.optionalKey(WireValueSchema),
  outputSchema: Schema.optionalKey(WireValueSchema),
});

export type McpToolSchema = typeof McpToolSchemaSchema.Type;

export type McpToolCall =
  | {
      readonly called: true;
      readonly tools: readonly McpToolSchema[];
      readonly tool: McpToolSchema;
      readonly result: WireValue;
    }
  | {
      readonly called: true;
      readonly tools: readonly McpToolSchema[];
      readonly tool: McpToolSchema;
      readonly confirming: McpConfirmation;
    }
  | { readonly called: false; readonly tools: readonly McpToolSchema[] };

type ListedTool = (typeof ToolsPage.Type)["tools"][number];

const decodePage = Schema.decodeUnknownOption(ToolsPage);
const decodeWireValue = Schema.decodeUnknownOption(WireValueSchema);

const decodeToolResult = Schema.decodeUnknownOption(
  Schema.Struct({
    isError: Schema.optionalKey(Schema.Boolean),
    structuredContent: Schema.optionalKey(WireValueSchema),
    content: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  }),
);

const decodeTextBlock = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("text"), text: Schema.String }),
);

const decodeJsonText = Schema.decodeUnknownOption(Schema.fromJsonString(WireValueSchema));

function bounded(text: string | undefined, max: number): string {
  const whole = (text ?? "").trim();

  return whole.length <= max ? whole : `${whole.slice(0, max - 1)}…`;
}

function firstLine(text: string | undefined, max: number): string {
  const line = (text ?? "").trim().split(/\r?\n/)[0] ?? "";

  return line.length <= max ? line : `${line.slice(0, max - 1)}…`;
}

const unreachable = new McpToolsFailure({ reason: MCP_TOOLS_FAILURE.UNREACHABLE });
const timedOut = new McpToolsFailure({ reason: MCP_TOOLS_FAILURE.TIMED_OUT });
const refused = new McpToolsFailure({ reason: MCP_TOOLS_FAILURE.REFUSED });
const unreadable = new McpToolsFailure({ reason: MCP_TOOLS_FAILURE.UNREADABLE });

function echoesToken(line: string, token: string): boolean {
  if (token.length <= TOKEN_ECHO_CHARS) return line.includes(token);

  for (let start = 0; start + TOKEN_ECHO_CHARS <= token.length; start += 1) {
    if (line.includes(token.slice(start, start + TOKEN_ECHO_CHARS))) return true;
  }

  return false;
}

export function credentialFreeLine(message: string | undefined): string | undefined {
  const line = (message ?? "").trim().split(/\r?\n/)[0] ?? "";

  if (line === "" || looksLikeCredential(line)) return undefined;

  return firstLine(line, MESSAGE_MAX_CHARS);
}

function keptMessage(message: string | undefined, credential: McpCredential): string | undefined {
  const kept = credentialFreeLine(message);

  if (kept === undefined) return undefined;

  return credential !== undefined && echoesToken(kept, credential.secret) ? undefined : kept;
}

const HTTP_TOO_MANY_REQUESTS = 429;

const HTTP_SERVER_ERRORS_FROM = 500;

const WHOLE_SECONDS = /^\d+$/;

function httpFailureOf(response: Response): HttpFailure | undefined {
  if (response.ok) return undefined;
  const retryAfter = response.headers.get("retry-after") ?? "";

  return {
    status: response.status,
    retryAfterSeconds: WHOLE_SECONDS.test(retryAfter) ? Number(retryAfter) : undefined,
  };
}

export function failureWords({ reason, http, serverMessage }: McpToolsFailure): string {
  const said = serverMessage === undefined ? "" : `: ${serverMessage}`;
  const seconds = http?.retryAfterSeconds;
  const wait = seconds === undefined ? "" : `; wait ${seconds}s before retrying`;

  if (http?.status === HTTP_TOO_MANY_REQUESTS) {
    return `rate limited the call (HTTP ${http.status})${said}${wait || "; wait before retrying"}`;
  }

  if (
    http !== undefined &&
    (reason === MCP_TOOLS_FAILURE.UNREACHABLE || http.status >= HTTP_SERVER_ERRORS_FROM)
  ) {
    return `answered HTTP ${http.status}${said}${wait}`;
  }

  return reason === MCP_TOOLS_FAILURE.TIMED_OUT ? "timed out" : `was ${reason}${said}`;
}

function rpcFailure(
  error: typeof RpcError.Type,
  credential: McpCredential,
  http: HttpFailure | undefined,
): McpToolsFailure {
  if (error.code === RPC_UNAUTHORIZED) return refused;
  const serverMessage = keptMessage(error.message, credential);

  return new McpToolsFailure({
    reason: MCP_TOOLS_FAILURE.REJECTED,
    code: error.code,
    http,
    ...(serverMessage !== undefined ? { serverMessage } : undefined),
  });
}

interface McpSession {
  readonly listTools: (
    cursor: string | undefined,
  ) => Effect.Effect<ListToolsResult, McpToolsFailure>;
  readonly callTool: (
    name: string,
    input: WireRecord,
    answers?: Omit<McpCallRound, "dialect">,
  ) => Effect.Effect<unknown, McpToolsFailure>;
}

function signedIn(credential: McpCredential): Readonly<Record<string, string>> {
  return credential === undefined ? {} : { [credential.header]: credential.value };
}

function sessionFailure(
  error: Error | undefined,
  credential: McpCredential,
  http: HttpFailure | undefined,
): McpToolsFailure {
  if (SdkHttpError.isInstance(error)) {
    if (error.status === 401 || error.status === 403) return refused;
    const answer = Option.getOrUndefined(decodeErrorAnswerText(error.data.text ?? ""));

    if (answer !== undefined) return rpcFailure(answer.error, credential, http);
  }

  if (ProtocolError.isInstance(error)) return rpcFailure(error, credential, http);

  if (SdkError.isInstance(error) && UNREADABLE_SDK_CODES.has(error.code)) return unreadable;

  if (SdkError.isInstance(error) && error.code === SdkErrorCode.RequestTimeout) return timedOut;

  return new McpToolsFailure({ reason: MCP_TOOLS_FAILURE.UNREACHABLE, http });
}

function inMcpSession<A>(
  url: string,
  credential: McpCredential,
  timeout: Duration.Input,
  dialect: McpDialect,
  body: (session: McpSession) => Effect.Effect<A, McpToolsFailure>,
): Effect.Effect<A, McpToolsFailure, HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const stateless = dialect === MCP_DIALECT.STATELESS_ELICITING;
    const send = fetchThrough(yield* HttpClient.HttpClient, yield* Effect.context<never>());
    let lastPostFailure: HttpFailure | undefined;

    const fetch: typeof send = async (input, init) => {
      if (init?.method !== "POST") return send(input, init);
      lastPostFailure = undefined;
      const response = await send(input, init);
      lastPostFailure = httpFailureOf(response);

      return response;
    };

    const options = { timeout: Duration.toMillis(timeout) };

    const sdk = <A>(run: (signal: AbortSignal) => Promise<A>): Effect.Effect<A, McpToolsFailure> =>
      Effect.tryPromise({
        try: run,
        catch: (error) =>
          sessionFailure(error instanceof Error ? error : undefined, credential, lastPostFailure),
      });

    const opened = Effect.try({
      try: () => ({
        client: new Client(
          { name: PRODUCT_NAME, version: "1" },
          stateless
            ? {
                capabilities: { elicitation: { form: {} } },
                versionNegotiation: { mode: { pin: STATELESS_PROTOCOL_VERSION } },
                inputRequired: { autoFulfill: false },
              }
            : undefined,
        ),
        transport: new StreamableHTTPClientTransport(new URL(url), {
          fetch,
          requestInit: { headers: signedIn(credential) },
        }),
      }),
      catch: () => unreachable,
    });

    return yield* Effect.acquireUseRelease(
      opened,
      ({ client, transport }) =>
        Effect.gen(function* () {
          yield* sdk((signal) => client.connect(transport, { ...options, signal }));

          return yield* body({
            listTools: (cursor) =>
              sdk((signal) =>
                client.listTools(cursor !== undefined ? { cursor } : undefined, {
                  ...options,
                  signal,
                }),
              ),
            callTool: (name, input, answers) =>
              sdk((signal) =>
                stateless
                  ? client.request(
                      { method: "tools/call", params: { name, arguments: input, ...answers } },
                      { ...options, signal, allowInputRequired: true },
                    )
                  : client.callTool({ name, arguments: input }, { ...options, signal }),
              ),
          });
        }),
      ({ client, transport }) =>
        Effect.promise(() => transport.terminateSession().catch(() => undefined)).pipe(
          Effect.timeout(END_TIMEOUT),
          Effect.ignore,
          Effect.andThen(Effect.promise(() => client.close().catch(() => undefined))),
        ),
    ).pipe(Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail(timedOut) }));
  });
}

function listedTools(session: McpSession): Effect.Effect<readonly ListedTool[], McpToolsFailure> {
  return Effect.gen(function* () {
    const tools: ListedTool[] = [];
    let cursor: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const result = yield* session.listTools(cursor);
      const read = Option.getOrUndefined(decodePage(result));

      if (read === undefined) return yield* unreadable;
      tools.push(...read.tools);
      cursor = read.nextCursor;

      if (cursor === undefined) return tools;
    }

    return yield* unreadable;
  });
}

function confirmationOf(asked: typeof InputRequiredSchema.Type): McpConfirmation | undefined {
  const requests = Object.entries(asked.inputRequests);
  const [only] = requests;

  if (only === undefined || requests.length > 1) return undefined;
  const [request, { params }] = only;
  const fields = Object.entries(params.requestedSchema.properties);
  const [field] = fields;

  if (field === undefined || fields.length > 1) return undefined;
  const [name, property] = field;

  return {
    requestState: asked.requestState,
    request,
    field: name,
    message: params.message,
    question: property.title,
    choices: property.enum,
  };
}

export function confirmationAnswered(
  confirming: McpConfirmation,
  choice: string | undefined,
): McpCallRound {
  const response =
    choice !== undefined && confirming.choices.includes(choice)
      ? { action: ELICITATION_ACTION.ACCEPT, content: { [confirming.field]: choice } }
      : { action: ELICITATION_ACTION.DECLINE };

  return {
    dialect: MCP_DIALECT.STATELESS_ELICITING,
    requestState: confirming.requestState,
    inputResponses: { [confirming.request]: response },
  };
}

function toolSchema(tool: ListedTool): McpToolSchema {
  return {
    name: tool.name,
    ...(isWireString(tool.title) ? { title: tool.title } : undefined),
    ...(tool.description !== undefined ? { description: tool.description } : undefined),
    ...(isRecord(tool.annotations) ? { annotations: tool.annotations } : undefined),
    ...(tool.inputSchema !== undefined ? { inputSchema: tool.inputSchema } : undefined),
    ...(tool.outputSchema !== undefined ? { outputSchema: tool.outputSchema } : undefined),
  };
}

export const listMcpTools = /* @__PURE__ */ Effect.fn("web/listMcpTools")(function* (
  url: string,
  credential: McpCredential,
  dialect: McpDialect = MCP_DIALECT.SESSION,
): Effect.fn.Return<readonly McpTool[], McpToolsFailure, HttpClient.HttpClient> {
  const listed = yield* inMcpSession(url, credential, READ_TIMEOUT, dialect, listedTools);

  return listed.map(
    (tool): McpTool => ({
      name: tool.name,
      description: bounded(tool.description, DESCRIPTION_MAX_CHARS),
    }),
  );
});

export const listMcpToolSchemas = /* @__PURE__ */ Effect.fn("web/listMcpToolSchemas")(function* (
  url: string,
  credential: McpCredential,
  dialect: McpDialect = MCP_DIALECT.SESSION,
): Effect.fn.Return<readonly McpToolSchema[], McpToolsFailure, HttpClient.HttpClient> {
  const listed = yield* inMcpSession(url, credential, READ_TIMEOUT, dialect, listedTools);

  return listed.map(toolSchema);
});

export const callMcpTool = /* @__PURE__ */ Effect.fn("web/callMcpTool")(function* (
  url: string,
  credential: McpCredential,
  name: string,
  input: WireRecord,
  round: McpCallRound = FIRST_SESSION_ROUND,
): Effect.fn.Return<McpToolCall, McpToolsFailure, HttpClient.HttpClient> {
  const { dialect, ...answers } = round;

  return yield* inMcpSession(url, credential, CALL_TIMEOUT, dialect, (session) =>
    Effect.gen(function* () {
      const tools = (yield* listedTools(session)).map(toolSchema);
      const tool = tools.find((each) => each.name === name);

      if (tool === undefined) return { called: false, tools } as const;

      const called = Effect.gen(function* () {
        const result = yield* session.callTool(name, input, answers);
        const asked = decodeInputRequired(result);

        if (Option.isSome(asked)) {
          const confirming = confirmationOf(asked.value);

          if (confirming === undefined) return yield* unreadable;

          return { called: true, tools, tool, confirming } as const;
        }

        const answered = Option.getOrUndefined(decodeWireValue(result));

        if (answered === undefined) return yield* unreadable;

        return { called: true, tools, tool, result: answered } as const;
      });

      return yield* Effect.mapError(
        called,
        (failure) =>
          new McpToolsFailure({
            reason: failure.reason,
            http: failure.http,
            ...(failure.code !== undefined ? { code: failure.code } : undefined),
            ...(failure.serverMessage !== undefined
              ? { serverMessage: failure.serverMessage }
              : undefined),
            listed: tools,
          }),
      );
    }),
  );
});

export const readMcpTool = /* @__PURE__ */ Effect.fn("web/readMcpTool")(function* (
  url: string,
  credential: McpCredential,
  name: string,
  input: WireRecord,
  timeout: Duration.Input,
  dialect: McpDialect = MCP_DIALECT.SESSION,
): Effect.fn.Return<WireValue, McpToolsFailure, HttpClient.HttpClient> {
  return yield* inMcpSession(url, credential, timeout, dialect, (session) =>
    Effect.gen(function* () {
      const result = yield* session.callTool(name, input);
      const answered = Option.getOrUndefined(decodeWireValue(result));

      if (answered === undefined) return yield* unreadable;

      return answered;
    }),
  );
});

export function toolResultTexts(result: WireValue): readonly string[] {
  const read = Option.getOrUndefined(decodeToolResult(result));

  if (read === undefined || read.isError === true) return [];

  return (read.content ?? []).flatMap((block) =>
    Option.toArray(Option.map(decodeTextBlock(block), (text) => text.text)),
  );
}

export function toolResultJson(result: WireValue): readonly WireValue[] {
  const read = Option.getOrUndefined(decodeToolResult(result));

  if (read === undefined || read.isError === true) return [];
  const structured = read.structuredContent !== undefined ? [read.structuredContent] : [];

  return [
    ...structured,
    ...toolResultTexts(result).flatMap((text) => Option.toArray(decodeJsonText(text))),
  ];
}
