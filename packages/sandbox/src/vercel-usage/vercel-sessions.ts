import { cutText } from "@repo/wire";
import { Sandbox } from "@vercel/sandbox";
import { Data, Duration, Effect, Layer, Schedule } from "effect";
import { vercelRefusal } from "../provider/refusals.js";
import { errorWords, REFUSAL } from "../refusal.js";
import { SANDBOX_CALL, type SandboxError, SandboxGone, SandboxUnavailable } from "../vocabulary.js";
import {
  type EndedSessions,
  type SandboxSession,
  SandboxSessions,
  type SandboxSessionsService,
  SESSION_END,
  type SessionEnd,
} from "./sessions.js";

const SESSIONS_PAGE = { LIMIT: 50, ORDER: "desc" } as const;

const STOP_WAIT = {
  POLL: Duration.seconds(1),
  TRIES: 10,
  DEADLINE: Duration.seconds(10),
} as const;

const DETAIL_CHARS = 300;

const TOKEN_LIKE = /[A-Za-z0-9._~+-]{20,}=*/gu;

const SESSION_END_OF_VERCEL: ReadonlyMap<string, SessionEnd> = new Map([
  ["stopped", SESSION_END.STOPPED],
  ["failed", SESSION_END.FAILED],
  ["aborted", SESSION_END.ABORTED],
]);

type ListedSession = Awaited<ReturnType<Sandbox["listSessions"]>>["sessions"][number];

class SessionsUnread extends Data.TaggedError("SessionsUnread")<{
  readonly gone: boolean;
  readonly detail: string;
}> {}

function said(text: string): string {
  return cutText(text.replace(TOKEN_LIKE, "[redacted]").replace(/\s+/gu, " ").trim(), DETAIL_CHARS);
}

function unreadOf(cause: unknown): SessionsUnread {
  return new SessionsUnread({
    gone: vercelRefusal(cause).code === REFUSAL.GONE,
    detail: said(errorWords(cause)),
  });
}

function neutralOf(unread: SessionsUnread): SandboxError {
  return unread.gone
    ? new SandboxGone({ call: SANDBOX_CALL.GET })
    : new SandboxUnavailable({ call: SANDBOX_CALL.GET, detail: unread.detail });
}

function sessionOf(sandboxName: string, listed: ListedSession): SandboxSession {
  return {
    id: listed.id,
    sandboxName,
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

async function sessionsListed(
  sandbox: Sandbox,
  signal: AbortSignal,
): Promise<readonly SandboxSession[]> {
  const listed = await sandbox.listSessions({
    limit: SESSIONS_PAGE.LIMIT,
    sortOrder: SESSIONS_PAGE.ORDER,
    signal,
  });

  return (await listed.toArray()).map((each) => sessionOf(sandbox.name, each));
}

function asked<A>(run: (signal: AbortSignal) => Promise<A>): Effect.Effect<A, SessionsUnread> {
  return Effect.tryPromise({ try: run, catch: unreadOf }).pipe(
    Effect.withSpan("web/sandboxSessions"),
  );
}

function sandboxNamed(name: string): Effect.Effect<Sandbox, SessionsUnread> {
  return asked((signal) => Sandbox.get({ name, signal }));
}

function sessionsOf(name: string): Effect.Effect<readonly SandboxSession[], SandboxError> {
  return sandboxNamed(name).pipe(
    Effect.flatMap((sandbox) => asked((signal) => sessionsListed(sandbox, signal))),
    Effect.catchIf(
      (unread) => unread.gone,
      () => Effect.succeed<readonly SandboxSession[]>([]),
    ),
    Effect.mapError(neutralOf),
  );
}

function endedBeforeDelete(name: string): Effect.Effect<EndedSessions> {
  return Effect.gen(function* () {
    const sandbox = yield* sandboxNamed(name);
    const standing = yield* asked((signal) => sessionsListed(sandbox, signal));

    if (standing.some((session) => session.ended === undefined)) {
      yield* Effect.ignore(asked((signal) => sandbox.stop({ signal })));
    }

    const read = yield* asked((signal) => sessionsListed(sandbox, signal)).pipe(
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
}

const vercelSessions: SandboxSessionsService = { sessionsOf, endedBeforeDelete };

export const vercelSandboxSessionsLayer: Layer.Layer<SandboxSessions> = Layer.succeed(
  SandboxSessions,
  vercelSessions,
);
