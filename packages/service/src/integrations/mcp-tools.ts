import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  isRecord,
  isWireString,
  PlainWireRecordSchema,
  type WireRecord,
  type WireValue,
  WireValueSchema,
} from "@repo/wire";
import { Data, Duration, Effect, Option, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

const PROTOCOL_VERSION = "2025-06-18";

const STATELESS_PROTOCOL_VERSION = "2026-07-28";

export const MCP_DIALECT = {
  SESSION: "session",
  STATELESS_ELICITING: "stateless_eliciting",
} as const;

export type McpDialect = (typeof MCP_DIALECT)[keyof typeof MCP_DIALECT];

const META_KEY = {
  PROTOCOL: "io.modelcontextprotocol/protocolVersion",
  CLIENT_INFO: "io.modelcontextprotocol/clientInfo",
  CAPABILITIES: "io.modelcontextprotocol/clientCapabilities",
} as const;

const CLIENT_INFO = { name: PRODUCT_NAME, version: "1" } as const;

const STATELESS_META = {
  [META_KEY.PROTOCOL]: STATELESS_PROTOCOL_VERSION,
  [META_KEY.CLIENT_INFO]: CLIENT_INFO,
  [META_KEY.CAPABILITIES]: { elicitation: { form: {} } },
} as const;

const RESULT_TYPE = {
  INPUT_REQUIRED: "input_required",
} as const;

const ELICITATION_METHOD = "elicitation/create";

const ELICITATION_ACTION = {
  ACCEPT: "accept",
  DECLINE: "decline",
} as const;

const MCP_HEADER = {
  SESSION: "mcp-session-id",
  PROTOCOL: "mcp-protocol-version",
  METHOD: "mcp-method",
  NAME: "mcp-name",
} as const;

const MCP_METHOD = {
  INITIALIZE: "initialize",
  INITIALIZED: "notifications/initialized",
  TOOLS_LIST: "tools/list",
  TOOLS_CALL: "tools/call",
} as const;

const MAX_PAGES = 50;

const READ_TIMEOUT = Duration.seconds(10);

const CALL_TIMEOUT = Duration.minutes(5);

const END_TIMEOUT = Duration.seconds(2);

const DESCRIPTION_MAX_CHARS = 8000;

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
  REFUSED: "refused",
  REJECTED: "rejected",
  UNREADABLE: "unreadable",
} as const;

export type McpToolsFailureReason = (typeof MCP_TOOLS_FAILURE)[keyof typeof MCP_TOOLS_FAILURE];

export class McpToolsFailure extends Data.TaggedError("McpToolsFailure")<{
  readonly reason: McpToolsFailureReason;
  readonly code?: number;
  readonly serverMessage?: string;
  readonly listed?: readonly McpToolSchema[];
}> {}

const RPC_UNAUTHORIZED = -32001;

export interface McpTool {
  readonly name: string;
  readonly description: string;
}

const RpcError = Schema.Struct({
  code: Schema.Number,
  message: Schema.optionalKey(Schema.String),
});

const RpcAnswer = Schema.Struct({
  id: Schema.optionalKey(Schema.Union([Schema.Number, Schema.String, Schema.Null])),
  result: Schema.optionalKey(Schema.Unknown),
  error: Schema.optionalKey(RpcError),
});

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

type RpcAnswerType = typeof RpcAnswer.Type;

const decodeAnswerText = Schema.decodeUnknownOption(Schema.fromJsonString(RpcAnswer));

interface RpcParams {
  readonly protocolVersion?: string;
  readonly capabilities?: Readonly<Record<string, never>>;
  readonly clientInfo?: { readonly name: string; readonly version: string };
  readonly cursor?: string;
  readonly name?: string;
  readonly arguments?: WireRecord;
  readonly requestState?: string;
  readonly inputResponses?: WireRecord;
  readonly _meta?: typeof STATELESS_META;
}

const InputRequiredSchema = Schema.Struct({
  resultType: Schema.Literal(RESULT_TYPE.INPUT_REQUIRED),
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

const decodeResultType = Schema.decodeUnknownOption(
  Schema.Struct({ resultType: Schema.Literal(RESULT_TYPE.INPUT_REQUIRED) }),
);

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

function answersOf(contentType: string, body: string): readonly RpcAnswerType[] {
  const texts = contentType.includes("text/event-stream")
    ? body.split(/\r?\n\r?\n/).map((event) =>
        event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice("data:".length).trimStart())
          .join("\n"),
      )
    : [body];

  return texts.flatMap((text) => Option.toArray(decodeAnswerText(text)));
}

function bounded(text: string | undefined, max: number): string {
  const whole = (text ?? "").trim();

  return whole.length <= max ? whole : `${whole.slice(0, max - 1)}…`;
}

function firstLine(text: string | undefined, max: number): string {
  const line = (text ?? "").trim().split(/\r?\n/)[0] ?? "";

  return line.length <= max ? line : `${line.slice(0, max - 1)}…`;
}

const unreachable = new McpToolsFailure({ reason: MCP_TOOLS_FAILURE.UNREACHABLE });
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

function rpcFailure(error: typeof RpcError.Type, credential: McpCredential): McpToolsFailure {
  if (error.code === RPC_UNAUTHORIZED) return refused;
  const serverMessage = keptMessage(error.message, credential);

  return new McpToolsFailure({
    reason: MCP_TOOLS_FAILURE.REJECTED,
    code: error.code,
    ...(serverMessage !== undefined ? { serverMessage } : undefined),
  });
}

type McpSend = (
  method: string,
  params: RpcParams,
  notification?: boolean,
) => Effect.Effect<unknown, McpToolsFailure>;

function signedIn(credential: McpCredential): Readonly<Record<string, string>> {
  return credential === undefined ? {} : { [credential.header]: credential.value };
}

function inMcpSession<A>(
  url: string,
  credential: McpCredential,
  timeout: Duration.Input,
  dialect: McpDialect,
  body: (send: McpSend) => Effect.Effect<A, McpToolsFailure>,
): Effect.Effect<A, McpToolsFailure, HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const stateless = dialect === MCP_DIALECT.STATELESS_ELICITING;
    let session: string | undefined;
    let opened = stateless;
    let nextId = 0;

    const send: McpSend = (method, params, notification = false) =>
      Effect.gen(function* () {
        const id = notification ? undefined : ++nextId;

        const request = HttpClientRequest.post(url).pipe(
          HttpClientRequest.setHeaders({
            ...signedIn(credential),
            accept: "application/json, text/event-stream",
            ...(session !== undefined ? { [MCP_HEADER.SESSION]: session } : undefined),
            ...(stateless ? { [MCP_HEADER.METHOD]: method } : undefined),
            ...(stateless && params.name !== undefined
              ? { [MCP_HEADER.NAME]: params.name }
              : undefined),
            ...(opened
              ? {
                  [MCP_HEADER.PROTOCOL]: stateless ? STATELESS_PROTOCOL_VERSION : PROTOCOL_VERSION,
                }
              : undefined),
          }),
          HttpClientRequest.bodyJsonUnsafe({
            jsonrpc: "2.0",
            method,
            params: stateless ? { ...params, _meta: STATELESS_META } : params,
            ...(id !== undefined ? { id } : undefined),
          }),
        );

        const response = yield* Effect.mapError(client.execute(request), () => unreachable);

        if (response.status === 401 || response.status === 403) {
          return yield* refused;
        }

        if (response.status >= 400) {
          const failed = yield* Effect.mapError(response.text, () => unreachable);

          const error = answersOf(response.headers["content-type"] ?? "", failed).find(
            (message) => message.error !== undefined,
          )?.error;

          return yield* error === undefined ? unreachable : rpcFailure(error, credential);
        }

        session = Option.getOrElse(
          Option.fromUndefinedOr(response.headers[MCP_HEADER.SESSION]),
          () => session,
        );

        if (id === undefined) return undefined;
        const text = yield* Effect.mapError(response.text, () => unreachable);

        const answer = answersOf(response.headers["content-type"] ?? "", text).find(
          (message) => message.id === id,
        );

        if (answer === undefined) return yield* unreadable;

        if (answer.error !== undefined) return yield* rpcFailure(answer.error, credential);

        return answer.result;
      });

    const opening = Effect.gen(function* () {
      yield* send(MCP_METHOD.INITIALIZE, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: CLIENT_INFO,
      });
      opened = true;
      yield* send(MCP_METHOD.INITIALIZED, {}, true);
    });

    const read = Effect.andThen(stateless ? Effect.void : opening, body(send));

    const end = Effect.suspend(() =>
      session === undefined
        ? Effect.void
        : Effect.ignore(
            client
              .execute(
                HttpClientRequest.delete(url).pipe(
                  HttpClientRequest.setHeaders({
                    ...signedIn(credential),
                    [MCP_HEADER.SESSION]: session,
                  }),
                ),
              )
              .pipe(Effect.timeout(END_TIMEOUT)),
          ),
    );

    return yield* read.pipe(
      Effect.ensuring(end),
      Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail(unreachable) }),
    );
  });
}

function listedTools(send: McpSend): Effect.Effect<readonly ListedTool[], McpToolsFailure> {
  return Effect.gen(function* () {
    const tools: ListedTool[] = [];
    let cursor: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const result = yield* send(MCP_METHOD.TOOLS_LIST, cursor !== undefined ? { cursor } : {});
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
  timeout: Duration.Input = CALL_TIMEOUT,
): Effect.fn.Return<McpToolCall, McpToolsFailure, HttpClient.HttpClient> {
  const { dialect, ...answers } = round;

  return yield* inMcpSession(url, credential, timeout, dialect, (send) =>
    Effect.gen(function* () {
      const tools = (yield* listedTools(send)).map(toolSchema);
      const tool = tools.find((each) => each.name === name);

      if (tool === undefined) return { called: false, tools } as const;

      const called = Effect.gen(function* () {
        const result = yield* send(MCP_METHOD.TOOLS_CALL, {
          name,
          arguments: input,
          ...answers,
        });

        const asked = decodeInputRequired(result);

        if (Option.isSome(asked)) {
          const confirming = confirmationOf(asked.value);

          if (confirming === undefined) return yield* unreadable;

          return { called: true, tools, tool, confirming } as const;
        }

        if (
          dialect === MCP_DIALECT.STATELESS_ELICITING &&
          Option.isSome(decodeResultType(result))
        ) {
          return yield* unreadable;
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
  return yield* inMcpSession(url, credential, timeout, dialect, (send) =>
    Effect.gen(function* () {
      const result = yield* send(MCP_METHOD.TOOLS_CALL, { name, arguments: input });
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
