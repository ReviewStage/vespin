import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { ConnectError, deleteTokenCacheEntry, getToken } from "@vercel/connect";
import {
  Config,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  type Schema,
} from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { plain } from "../environment.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { RATE_LIMIT_SCOPE, rateLimitRejected } from "../observability/rejections.js";
import { featureEnabled } from "../providers/feature-flags.js";

const DISCORD_ENVIRONMENT = {
  CONNECTOR_UID: "DISCORD_CONNECTOR_UID",
  GUILD_ID: "DISCORD_GUILD_ID",
} as const;

const DISCORD_API = "https://discord.com/api/v10";

const DISCORD_CALL_DEADLINE = Duration.seconds(10);

const BOT_SUBJECT = { subject: { type: "app" } } as const;

export const DISCORD_FAILURE = {
  NO_TOKEN: "no-token",
  RATE_LIMITED: "rate-limited",
  NOT_VISIBLE: "not-visible",
  UNANSWERED: "unanswered",
  UNREADABLE: "unreadable",
} as const;

type DiscordFailureReason = (typeof DISCORD_FAILURE)[keyof typeof DISCORD_FAILURE];

export class DiscordFailure extends Data.TaggedError("DiscordFailure")<{
  readonly reason: DiscordFailureReason;
  readonly status?: number;
}> {
  override get message(): string {
    return `Discord read ${this.reason}${this.status === undefined ? "" : `: ${this.status}`}`;
  }
}

export interface DiscordSettings {
  readonly connectorUid: string;
  readonly guildId: string;
}

export interface DiscordConnectSdk {
  readonly getToken: typeof getToken;
  readonly deleteTokenCacheEntry: typeof deleteTokenCacheEntry;
}

export interface DiscordGuild {
  readonly id: string;
  readonly read: <A>(
    path: string,
    schema: Schema.Codec<A, unknown>,
    query?: Readonly<Record<string, string>>,
  ) => Effect.Effect<A, DiscordFailure, HttpClient.HttpClient>;
}

interface DiscordServerService {
  readonly guild: Option.Option<DiscordGuild>;
}

export class DiscordServer extends Context.Service<DiscordServer, DiscordServerService>()(
  "DiscordServer",
) {}

function reasonOf(status: number): DiscordFailureReason {
  switch (status) {
    case HOSTED_HTTP_STATUS.TOO_MANY_REQUESTS:
      return DISCORD_FAILURE.RATE_LIMITED;
    case HOSTED_HTTP_STATUS.FORBIDDEN:
    case HOSTED_HTTP_STATUS.NOT_FOUND:
      return DISCORD_FAILURE.NOT_VISIBLE;
    default:
      return DISCORD_FAILURE.UNANSWERED;
  }
}

function guildOver(settings: DiscordSettings, sdk: DiscordConnectSdk): DiscordGuild {
  const botToken = Effect.tryPromise({
    try: async () => Redacted.make(await sdk.getToken(settings.connectorUid, BOT_SUBJECT)),
    catch: (cause) => {
      const status = cause instanceof ConnectError ? cause.status : undefined;

      return new DiscordFailure({
        reason: DISCORD_FAILURE.NO_TOKEN,
        ...(status === undefined ? undefined : { status }),
      });
    },
  });

  return {
    id: settings.guildId,
    read: Effect.fn("web/discordRead")(
      function* (path, schema, query = {}) {
        const client = yield* HttpClient.HttpClient;
        const token = yield* botToken;

        const response = yield* client.execute(
          HttpClientRequest.get(`${DISCORD_API}${path}`).pipe(
            HttpClientRequest.setUrlParams(query),
            HttpClientRequest.acceptJson,
            HttpClientRequest.setHeader("authorization", `Bot ${Redacted.value(token)}`),
          ),
        );

        if (response.status !== HOSTED_HTTP_STATUS.OK) {
          if (response.status === HOSTED_HTTP_STATUS.UNAUTHORIZED) {
            yield* Effect.sync(() => sdk.deleteTokenCacheEntry(settings.connectorUid, BOT_SUBJECT));
          }

          const reason = reasonOf(response.status);

          if (reason === DISCORD_FAILURE.RATE_LIMITED) {
            yield* rateLimitRejected(RATE_LIMIT_SCOPE.DISCORD);
          }

          return yield* new DiscordFailure({
            reason,
            status: response.status,
          });
        }

        return yield* Effect.mapError(
          HttpClientResponse.schemaBodyJson(schema)(response),
          () => new DiscordFailure({ reason: DISCORD_FAILURE.UNREADABLE }),
        );
      },
      Effect.scoped,
      Effect.timeout(DISCORD_CALL_DEADLINE),
      Effect.mapError((failure) =>
        failure instanceof DiscordFailure
          ? failure
          : new DiscordFailure({ reason: DISCORD_FAILURE.UNANSWERED }),
      ),
    ),
  };
}

export function discordServerOver(
  settings: DiscordSettings | undefined,
  sdk: DiscordConnectSdk = { getToken, deleteTokenCacheEntry },
): DiscordServerService {
  return {
    guild: Option.map(Option.fromUndefinedOr(settings), (named) => guildOver(named, sdk)),
  };
}

export const discordGuildOfWorkspace = Effect.fnUntraced(function* (
  { guild }: DiscordServerService,
  userId: string,
  workspaceId: string,
) {
  if (Option.isNone(guild)) return Option.none();

  const on = yield* featureEnabled(FEATURE_FLAG.DISCORD_SERVER_TOOLS, userId, workspaceId);

  return on ? guild : Option.none();
});

export const discordGuildFor = Effect.fnUntraced(function* (
  server: DiscordServerService,
  agent: Agent,
) {
  if (agent.kind !== AGENT_KIND.MANAGER) return Option.none();

  return yield* discordGuildOfWorkspace(server, agent.userId, agent.organizationId);
});

export const discordServerFromEnvironment: Layer.Layer<DiscordServer, Config.ConfigError> =
  Layer.effect(
    DiscordServer,
    Effect.map(
      Config.all({
        connectorUid: plain(DISCORD_ENVIRONMENT.CONNECTOR_UID),
        guildId: plain(DISCORD_ENVIRONMENT.GUILD_ID),
      }),
      ({ connectorUid, guildId }) =>
        discordServerOver(
          connectorUid === undefined || guildId === undefined
            ? undefined
            : { connectorUid, guildId },
        ),
    ),
  );
