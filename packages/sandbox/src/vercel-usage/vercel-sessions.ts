import { cutText, EXCESS_KEYS, unparsedWire, valueFromJsonText, valueKind } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { getVercelOidcToken } from "@vercel/oidc";
import { Context, Data, Duration, Effect, Layer, Result, Schedule, Schema } from "effect";
import { SANDBOX_CALL, type SandboxError, SandboxGone, SandboxUnavailable } from "../vocabulary.js";
import {
  type EndedSessions,
  type SandboxSession,
  SandboxSessions,
  type SandboxSessionsService,
  SESSION_END,
  type SessionEnd,
} from "./sessions.js";

const SESSIONS_API = {
  BASE: "https://api.vercel.com",
  PATH: "/v2/sandboxes/sessions",
  PAGE: 50,
  ORDER: "desc",
} as const;

const STOP_WAIT = {
  POLL: Duration.seconds(1),
  TRIES: 10,
  DEADLINE: Duration.seconds(10),
} as const;

const NOT_FOUND_STATUS = 404;

const OK_STATUS = { FIRST: 200, LAST: 299 } as const;

const DETAIL_CHARS = 300;

const TOKEN_LIKE = /[A-Za-z0-9._~+-]{20,}=*/gu;

const SESSION_END_OF_VERCEL: ReadonlyMap<string, SessionEnd> = new Map([
  ["stopped", SESSION_END.STOPPED],
  ["failed", SESSION_END.FAILED],
  ["aborted", SESSION_END.ABORTED],
]);

const OidcClaimsSchema = Schema.Struct({ project_id: Schema.String, owner_id: Schema.String });

const SessionPageSchema = Schema.Struct({
  sessions: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      sourceSandboxName: Schema.optional(Schema.String),
      status: Schema.String,
      region: Schema.String,
      vcpus: Schema.Number,
      memory: Schema.Number,
      createdAt: Schema.Number,
      startedAt: Schema.optional(Schema.Number),
      stoppedAt: Schema.optional(Schema.Number),
      duration: Schema.optional(Schema.Number),
      activeCpuDurationMs: Schema.optional(Schema.Number),
      networkTransfer: Schema.optional(
        Schema.Struct({ ingress: Schema.Number, egress: Schema.Number }),
      ),
    }),
  ),
  pagination: Schema.Struct({ next: Schema.NullOr(Schema.String) }),
});

type ListedSession = (typeof SessionPageSchema.Type)["sessions"][number];

const readClaims = readEither(OidcClaimsSchema, { excess: EXCESS_KEYS.DROP });

const readSessionPage = readEither(SessionPageSchema, { excess: EXCESS_KEYS.DROP });

const SandboxFetch = Context.Reference<typeof globalThis.fetch>("@repo/sandbox/SandboxFetch", {
  defaultValue: () => (input, init) => globalThis.fetch(input, init),
});

const SandboxToken = Context.Reference<() => Promise<string>>("@repo/sandbox/SandboxToken", {
  defaultValue: () => () => getVercelOidcToken(),
});

class SessionsUnread extends Data.TaggedError("SessionsUnread")<{
  readonly status?: number;
  readonly detail: string;
}> {}

interface Under {
  readonly token: string;
  readonly projectId: string;
  readonly teamId: string;
  readonly fetch: typeof globalThis.fetch;
}

function said(text: string): string {
  return cutText(text.replace(TOKEN_LIKE, "[redacted]").replace(/\s+/gu, " ").trim(), DETAIL_CHARS);
}

function succeeded(status: number): boolean {
  return status >= OK_STATUS.FIRST && status <= OK_STATUS.LAST;
}

function neutralOf(unread: SessionsUnread): SandboxError {
  return unread.status === NOT_FOUND_STATUS
    ? new SandboxGone({ call: SANDBOX_CALL.GET })
    : new SandboxUnavailable({ call: SANDBOX_CALL.GET, detail: unread.detail });
}

function sessionOf(listed: ListedSession): SandboxSession {
  return {
    id: listed.id,
    sandboxName: listed.sourceSandboxName,
    ended: SESSION_END_OF_VERCEL.get(listed.status),
    status: listed.status,
    region: listed.region,
    vcpus: listed.vcpus,
    memoryMb: listed.memory,
    createdAt: listed.createdAt,
    startedAt: listed.startedAt,
    stoppedAt: listed.stoppedAt,
    durationMs: listed.duration,
    activeCpuMs: listed.activeCpuDurationMs,
    networkTransfer:
      listed.networkTransfer === undefined
        ? undefined
        : {
            ingressBytes: listed.networkTransfer.ingress,
            egressBytes: listed.networkTransfer.egress,
          },
  };
}

function claimsOf(token: string): Pick<Under, "projectId" | "teamId"> {
  const payload = token.split(".")[1] ?? "";
  const decoded = Result.try(() => JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
  const claims = Result.isSuccess(decoded) ? readClaims(unparsedWire(decoded.success)) : decoded;

  if (Result.isFailure(claims)) {
    throw new SessionsUnread({ detail: "a token naming no project" });
  }

  return { projectId: claims.success.project_id, teamId: claims.success.owner_id };
}

function sessionsAddress(under: Under, path: string): URL {
  const url = new URL(`${SESSIONS_API.BASE}${path}`);
  url.searchParams.set("teamId", under.teamId);

  return url;
}

async function pageListed(under: Under, name: string, cursor: string | undefined) {
  const url = sessionsAddress(under, SESSIONS_API.PATH);
  url.searchParams.set("project", under.projectId);
  url.searchParams.set("limit", String(SESSIONS_API.PAGE));
  url.searchParams.set("sortOrder", SESSIONS_API.ORDER);
  url.searchParams.set("name", name);

  if (cursor !== undefined) url.searchParams.set("cursor", cursor);

  const response = await under.fetch(url.toString(), {
    headers: { authorization: `Bearer ${under.token}` },
  });

  const text = await response.text();
  const page = readSessionPage(unparsedWire(valueFromJsonText(text)));

  if (!succeeded(response.status) || Result.isFailure(page)) {
    throw new SessionsUnread({ status: response.status, detail: said(text) });
  }

  return page.success;
}

async function sessionsListed(under: Under, name: string): Promise<readonly SandboxSession[]> {
  const found: SandboxSession[] = [];
  let cursor: string | undefined;

  do {
    const page = await pageListed(under, name, cursor);
    found.push(...page.sessions.map(sessionOf));
    cursor = page.pagination.next ?? undefined;
  } while (cursor !== undefined);

  return found;
}

async function sessionStopped(under: Under, sessionId: string): Promise<void> {
  const url = sessionsAddress(under, `${SESSIONS_API.PATH}/${encodeURIComponent(sessionId)}/stop`);

  await under.fetch(url.toString(), {
    method: "POST",
    headers: { authorization: `Bearer ${under.token}`, "content-type": "application/json" },
  });
}

function vercelSessions(
  readToken: () => Promise<string>,
  fetch: typeof globalThis.fetch,
): SandboxSessionsService {
  const asked = <A>(run: (under: Under) => Promise<A>) =>
    Effect.tryPromise({
      try: async () => {
        const token = await readToken();

        return run({ token, ...claimsOf(token), fetch });
      },
      catch: (cause) =>
        cause instanceof SessionsUnread
          ? cause
          : new SessionsUnread({
              detail: said(cause instanceof Error ? cause.message : valueKind(cause)),
            }),
    }).pipe(Effect.withSpan("web/sandboxSessions"));

  const endedBeforeDelete = (name: string): Effect.Effect<EndedSessions> =>
    Effect.gen(function* () {
      const standing = yield* asked((under) => sessionsListed(under, name));

      yield* Effect.forEach(
        standing.filter((session) => session.ended === undefined),
        (session) => Effect.ignore(asked((under) => sessionStopped(under, session.id))),
        { discard: true },
      );

      const read = yield* asked((under) => sessionsListed(under, name)).pipe(
        Effect.repeat({
          schedule: Schedule.spaced(STOP_WAIT.POLL),
          until: (sessions) => sessions.every((each) => each.ended !== undefined),
          times: STOP_WAIT.TRIES,
        }),
      );

      return { sessions: read.filter((each) => each.ended !== undefined) };
    }).pipe(
      Effect.timeout(STOP_WAIT.DEADLINE),
      Effect.catch((failure) =>
        Effect.succeed<EndedSessions>({
          unread:
            failure instanceof SessionsUnread
              ? neutralOf(failure)
              : new SandboxUnavailable({
                  call: SANDBOX_CALL.GET,
                  detail: "the read outlasted its deadline",
                }),
        }),
      ),
    );

  return {
    sessionsOf: (name) =>
      asked((under) => sessionsListed(under, name)).pipe(
        Effect.catchIf(
          (unread) => unread.status === NOT_FOUND_STATUS,
          () => Effect.succeed<readonly SandboxSession[]>([]),
        ),
        Effect.mapError(neutralOf),
      ),
    endedBeforeDelete,
  };
}

export const vercelSandboxSessionsLayer: Layer.Layer<SandboxSessions> = Layer.effect(
  SandboxSessions,
  Effect.gen(function* () {
    return vercelSessions(yield* SandboxToken, yield* SandboxFetch);
  }),
);
