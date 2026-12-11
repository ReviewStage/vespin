import { createHash } from "node:crypto";
import { cutText, EXCESS_KEYS, unparsedWire, valueFromJsonText, valueKind } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { getVercelOidcToken } from "@vercel/oidc";
import {
  APIError,
  Drive,
  type NetworkPolicy as SdkNetworkPolicy,
  Sandbox as SdkSandbox,
  type Session,
  StreamError,
} from "@vercel/sandbox";
import {
  Clock,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  Predicate,
  Redacted,
  Result,
  Schedule,
  Schema,
} from "effect";
import { HttpClient } from "effect/http";
import {
  EndedSessionsOnDelete,
  SANDBOX_LEASE_TTL,
  Sandbox,
  type SandboxService,
  type TouchBound,
} from "../sandbox.js";
import {
  COMMAND_GONE,
  type CommandAsk,
  type CommandExit,
  type DriveOrigin,
  ImageNotReady,
  type ListedSandbox,
  type NetworkPolicy,
  OPEN_INTERNET,
  type OpenedSandbox,
  SANDBOX_CALL,
  SANDBOX_STATUS,
  type SandboxCall,
  type SandboxCreate,
  type SandboxDrive,
  SandboxEnding,
  type SandboxError,
  SandboxGone,
  SandboxNameTaken,
  type SandboxRoute,
  type SandboxSession,
  type SandboxStatus,
  type SandboxTarget,
  SandboxUnavailable,
  type SandboxUser,
  SESSION_END,
  type SessionEnd,
  SnapshotGone,
  UP_STATUSES,
} from "../vocabulary.js";
import { openPtySocket } from "./pty.js";

const NOT_FOUND_STATUS = 404;

const NAME_TAKEN_STATUS = 409;

const SESSION_STOPPED = { STATUS: 410, CODE: "sandbox_stopped" } as const;

const SNAPSHOT_GONE = { STATUS: 410, BODY: /snapshot/iu, CODE: "snapshot_not_found" } as const;

const SESSION_ENDING = {
  STATUS: 422,
  CODES: new Set(["sandbox_stopping", "sandbox_snapshotting"]),
} as const;

const IMAGE_NOT_READY_CODE = "image_not_ready";

const DRIVE_CODE = {
  ATTACHED: "drive_attached",
  NOT_INITIALIZED: "drive_not_initialized",
} as const;

const OWN_DRIVE_SUFFIX = "-drive";

const DRIVE_NAME = { MOST: 64, DIGEST: 16 } as const;

const AGAIN_STATUS = { TOO_MANY_REQUESTS: 429, SERVER_ERROR: 500 } as const;

const OK_STATUS = { FIRST: 200, LAST: 299 } as const;

const STATUS_OF_VERCEL: ReadonlyMap<string, SandboxStatus> = new Map([
  ["pending", SANDBOX_STATUS.STARTING],
  ["running", SANDBOX_STATUS.RUNNING],
  ["stopping", SANDBOX_STATUS.STOPPING],
  ["snapshotting", SANDBOX_STATUS.STOPPING],
  ["stopped", SANDBOX_STATUS.STOPPED],
]);

const TOUCH = { LEAST: Duration.seconds(30), LONGEST_RUN: Duration.hours(24) } as const;

const SANDBOX_API = {
  PAGE: 50,
  EXIT_WAIT: Duration.seconds(2),
  HELD_SESSIONS: 256,
} as const;

const SESSIONS_API = {
  BASE: "https://vercel.com/api",
  PATH: "/v2/sandboxes/sessions",
  PAGE: 50,
  ORDER: "desc",
} as const;

const STOP_WAIT = {
  POLL: Duration.seconds(1),
  TRIES: 10,
  DEADLINE: Duration.seconds(10),
  READ: Duration.seconds(5),
} as const;

const ORIGIN_ATTACHED_DETAIL = "the drive it forks from is still attached";

const DETACH_WAIT = { POLL: Duration.seconds(1), DEADLINE: Duration.minutes(1) } as const;

const SESSION_END_OF_VERCEL: ReadonlyMap<string, SessionEnd> = new Map([
  ["stopped", SESSION_END.STOPPED],
  ["failed", SESSION_END.FAILED],
  ["aborted", SESSION_END.ABORTED],
]);

const SANDBOX_CALL_SPAN = {
  [SANDBOX_CALL.CREATE]: "web/sandboxCreate",
  [SANDBOX_CALL.GET_OR_CREATE]: "web/sandboxGetOrCreate",
  [SANDBOX_CALL.FS_WRITE]: "web/sandboxWriteFiles",
  [SANDBOX_CALL.CMD]: "web/sandboxCommand",
  [SANDBOX_CALL.STDIN]: "web/sandboxWriteStdin",
  [SANDBOX_CALL.LOGS]: "web/sandboxCommandLogs",
  [SANDBOX_CALL.KILL]: "web/sandboxKill",
  [SANDBOX_CALL.TAGS]: "web/sandboxUpdateTags",
  [SANDBOX_CALL.GET]: "web/sandboxGet",
  [SANDBOX_CALL.DRIVE]: "web/sandboxDrive",
  [SANDBOX_CALL.LIST]: "web/sandboxList",
  [SANDBOX_CALL.SESSIONS]: "web/sandboxSessions",
  [SANDBOX_CALL.DELETE]: "web/sandboxDelete",
  [SANDBOX_CALL.STOP]: "web/sandboxStop",
  [SANDBOX_CALL.RUN]: "web/sandboxSession",
  [SANDBOX_CALL.TOUCH]: "web/sandboxTouch",
  [SANDBOX_CALL.NETWORK_POLICY]: "web/sandboxNetworkPolicy",
  [SANDBOX_CALL.INTERACTIVE]: "web/sandboxInteractive",
  [SANDBOX_CALL.SNAPSHOT]: "web/sandboxSnapshot",
  [SANDBOX_CALL.PORTS]: "web/sandboxUpdatePorts",
  [SANDBOX_CALL.RESIZE]: "web/sandboxResize",
} as const satisfies Record<SandboxCall, string>;

class Refused extends Data.TaggedError("Refused")<{
  readonly call: SandboxCall;
  readonly status?: number;
  readonly code?: string;
  readonly detail?: string;
}> {}

class OriginAttached extends Data.TaggedError("OriginAttached") {}

function refusalDetail(refusal: Refused): string | undefined {
  if (refusal.status === undefined) return refusal.detail;
  const answered = `Vercel answered ${refusal.status}`;

  return refusal.detail === undefined ? answered : `${answered}: ${refusal.detail}`;
}

function neutralOf(refusal: Refused): SandboxError {
  const { call, status, code } = refusal;

  if (status === NOT_FOUND_STATUS || code === DRIVE_CODE.NOT_INITIALIZED) {
    return new SandboxGone({ call });
  }

  if (status === NAME_TAKEN_STATUS && code !== DRIVE_CODE.ATTACHED) {
    return new SandboxNameTaken({ call });
  }

  if (
    code === SNAPSHOT_GONE.CODE ||
    (status === SNAPSHOT_GONE.STATUS && SNAPSHOT_GONE.BODY.test(refusal.detail ?? ""))
  ) {
    return new SnapshotGone({ call });
  }

  if (status === SESSION_ENDING.STATUS && code !== undefined && SESSION_ENDING.CODES.has(code)) {
    return new SandboxEnding({ call });
  }

  if (code === IMAGE_NOT_READY_CODE) return new ImageNotReady({ call });

  const retryable =
    code === DRIVE_CODE.ATTACHED ||
    (status !== undefined &&
      (status === AGAIN_STATUS.TOO_MANY_REQUESTS || status >= AGAIN_STATUS.SERVER_ERROR));

  const detail = refusalDetail(refusal);

  return new SandboxUnavailable({
    call,
    ...(retryable ? { retryable } : undefined),
    ...(detail === undefined ? undefined : { detail }),
  });
}

export const SandboxFetch = Context.Reference<typeof globalThis.fetch>(
  "@repo/sandbox/SandboxFetch",
  { defaultValue: () => (input, init) => globalThis.fetch(input, init) },
);

type OidcTokenRead = () => Promise<string>;

export const SandboxToken = Context.Reference<OidcTokenRead>("@repo/sandbox/SandboxToken", {
  defaultValue: () => () => getVercelOidcToken(),
});

const OidcClaimsSchema = Schema.Struct({ project_id: Schema.String, owner_id: Schema.String });

const ErrorAnswerSchema = Schema.Struct({
  error: Schema.Struct({
    code: Schema.optional(Schema.String),
    message: Schema.optional(Schema.String),
  }),
});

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

class SessionsUnread extends Data.TaggedError("SessionsUnread")<{
  readonly status: number;
  readonly text: string;
}> {}

const SANDBOX_SHELL_ADDRESS = {
  HOST_SUFFIX: ".vercel.run",
  PROTOCOLS: new Set(["wss:", "https:"]),
} as const;

function isSandboxShellAddress(address: string): boolean {
  const url = Result.try(() => new URL(address));

  if (Result.isFailure(url)) return false;
  const { protocol, hostname, username, password } = url.success;

  return (
    SANDBOX_SHELL_ADDRESS.PROTOCOLS.has(protocol) &&
    hostname.endsWith(SANDBOX_SHELL_ADDRESS.HOST_SUFFIX) &&
    username === "" &&
    password === ""
  );
}

const readClaims = readEither(OidcClaimsSchema, { excess: EXCESS_KEYS.DROP });
const readErrorAnswer = readEither(ErrorAnswerSchema, { excess: EXCESS_KEYS.DROP });
const readSessionPage = readEither(SessionPageSchema, { excess: EXCESS_KEYS.DROP });

const DETAIL_CHARS = 300;

const UNREADABLE_DETAIL = "an answer that could not be read";

const TOKEN_LIKE = /[A-Za-z0-9._~+-]{20,}=*/gu;

const ERROR_CODE = /^[a-z]+(?:_[a-z]+){0,7}$/u;

const REDACTED_DETAIL = "[redacted]";

function capped(text: string): string {
  return clipped(text.replace(TOKEN_LIKE, REDACTED_DETAIL).replace(/\s+/gu, " ").trim());
}

const STDERR_TAIL_CHARS = 600;

function stderrTail(stderr: string, secrets: readonly string[]): string {
  const named = secrets
    .filter((secret) => secret.length > 0)
    .reduce((said, secret) => said.split(secret).join(REDACTED_DETAIL), stderr);

  const said = named.replace(TOKEN_LIKE, REDACTED_DETAIL).replace(/\s+/gu, " ").trim();

  return said.length > STDERR_TAIL_CHARS ? `…${said.slice(-STDERR_TAIL_CHARS)}` : said;
}

function clipped(line: string): string {
  return cutText(line, DETAIL_CHARS);
}

const CAUSE_DEPTH = 3;

function causeDetail(cause: unknown): string {
  const said: string[] = [];
  let at: unknown = cause;

  while (at instanceof Error && said.length < CAUSE_DEPTH) {
    said.push(`${at.name}: ${at.message}`);
    at = at.cause;
  }

  return capped(said.length === 0 ? valueKind(cause) : said.join(" <- "));
}

function errorDetail(text: string): string | undefined {
  const read = readErrorAnswer(unparsedWire(valueFromJsonText(text)));

  if (Result.isFailure(read)) return undefined;
  const { code, message } = read.success.error;
  const named = code !== undefined && ERROR_CODE.test(code) ? code : undefined;

  const said = [named === undefined ? code : undefined, message].filter(
    (each): each is string => each !== undefined && each.trim() !== "",
  );

  const rest = said.length === 0 ? undefined : capped(said.join(": "));

  if (named === undefined) return rest;

  return rest === undefined ? named : clipped(`${named}: ${rest}`);
}

function errorCode(text: string): string | undefined {
  const read = readErrorAnswer(unparsedWire(valueFromJsonText(text)));

  if (Result.isFailure(read)) return undefined;
  const { code } = read.success.error;

  return code !== undefined && ERROR_CODE.test(code) ? code : undefined;
}

function snapshotGoneFailure(cause: unknown): boolean {
  if (!(cause instanceof APIError)) return false;
  const text = cause.text ?? "";

  return (
    errorCode(text) === SNAPSHOT_GONE.CODE ||
    (cause.response.status === SNAPSHOT_GONE.STATUS && SNAPSHOT_GONE.BODY.test(text))
  );
}

function succeeded(status: number): boolean {
  return status >= OK_STATUS.FIRST && status <= OK_STATUS.LAST;
}

function refused(
  call: SandboxCall,
  answered: { readonly status: number; readonly text: string },
): Refused {
  const detail =
    errorDetail(answered.text) ?? (succeeded(answered.status) ? UNREADABLE_DETAIL : undefined);

  const code = errorCode(answered.text);

  return new Refused({
    call,
    status: answered.status,
    ...(code === undefined ? undefined : { code }),
    ...(detail === undefined ? undefined : { detail }),
  });
}

function sdkFailure(call: SandboxCall, cause: unknown): Refused {
  if (cause instanceof SessionsUnread) return refused(call, cause);

  if (cause instanceof OriginAttached) {
    return new Refused({ call, code: DRIVE_CODE.ATTACHED, detail: ORIGIN_ATTACHED_DETAIL });
  }

  if (cause instanceof APIError) {
    return refused(call, { status: cause.response.status, text: cause.text ?? "" });
  }

  if (cause instanceof StreamError) {
    return new Refused({
      call,
      ...(ERROR_CODE.test(cause.code) ? { code: cause.code } : undefined),
      detail: capped(cause.message),
    });
  }

  return new Refused({ call, detail: causeDetail(cause) });
}

function sdkCall<A>(
  call: SandboxCall,
  run: (signal: AbortSignal) => Promise<A>,
): Effect.Effect<A, Refused> {
  return Effect.tryPromise({ try: run, catch: (cause) => sdkFailure(call, cause) }).pipe(
    Effect.withSpan(SANDBOX_CALL_SPAN[call]),
  );
}

function isGone(refusal: Refused): boolean {
  return refusal.status === NOT_FOUND_STATUS;
}

function sessionGone(refusal: Refused): boolean {
  return (
    isGone(refusal) ||
    (refusal.status === SESSION_STOPPED.STATUS && refusal.code === SESSION_STOPPED.CODE)
  );
}

function sessionOver(refusal: Refused): boolean {
  return (
    sessionGone(refusal) ||
    (refusal.status === SESSION_ENDING.STATUS &&
      refusal.code !== undefined &&
      SESSION_ENDING.CODES.has(refusal.code))
  );
}

function sdkPolicyOf(policy: NetworkPolicy): SdkNetworkPolicy {
  const hosts = Object.entries(policy.hosts);

  if (hosts.length === 0) return "allow-all";

  return {
    allow: Object.fromEntries([
      ["*", []],
      ...hosts.map(([host, rules]) => [
        host,
        rules.map((rule) => {
          const headers = Object.entries(rule.headers ?? {}).map(([key, value]) => ({
            key: { exact: key },
            value: { exact: value },
          }));

          const matched = rule.path !== undefined || headers.length > 0;

          return {
            ...(matched
              ? {
                  match: {
                    ...(rule.path === undefined ? undefined : { path: rule.path }),
                    ...(headers.length === 0 ? undefined : { headers }),
                  },
                }
              : undefined),
            transform: [{ headers: { ...rule.set } }],
          };
        }),
      ]),
    ]),
  };
}

async function madeUser(
  sandbox: SdkSandbox,
  made: SandboxUser,
  signal: AbortSignal,
): Promise<void> {
  const user = await sandbox.createUser(made.name, { signal });
  const { group } = await sandbox.getDefaultUser({ signal });
  await sandbox.addUserToGroup(made.name, group, { signal });

  for (const folder of made.homeFolders) {
    await user.mkDir(folder, { signal });
  }

  const closed = await user.runCommand("chmod", ["700", user.homeDir], { signal });

  if (closed.exitCode !== 0) throw new Error(`${user.homeDir} could not be closed`);
}

function driveNameOf(name: string): string {
  if (name.length <= DRIVE_NAME.MOST) return name;
  const digest = createHash("sha256").update(name).digest("hex").slice(0, DRIVE_NAME.DIGEST);

  return `${name.slice(0, DRIVE_NAME.MOST - DRIVE_NAME.DIGEST - 1)}-${digest}`;
}

function ownDriveName(sandboxName: string): string {
  return driveNameOf(`${sandboxName}${OWN_DRIVE_SUFFIX}`);
}

function forkOriginName(fork: DriveOrigin): string {
  return "base" in fork ? driveNameOf(fork.base) : ownDriveName(fork.ownedBy);
}

interface Under {
  readonly token: string;
  readonly projectId: string;
  readonly teamId: string;
  readonly fetch: typeof globalThis.fetch;
}

interface MountedDrive {
  readonly drive: Drive;
  readonly at: string;
  readonly made: boolean;
  readonly kept: boolean;
}

function absentIfNotFound(cause: unknown): undefined {
  if (cause instanceof APIError && cause.response.status === NOT_FOUND_STATUS) return undefined;
  throw cause;
}

async function driveFor(
  name: string,
  asked: SandboxDrive,
  under: Under,
  signal: AbortSignal,
): Promise<MountedDrive | undefined> {
  if ("fill" in asked) {
    const drive = await Drive.getOrCreate({ ...under, name: driveNameOf(asked.fill), signal });

    return { drive, at: asked.at, made: false, kept: false };
  }

  const own = ownDriveName(name);
  const standing = await Drive.get({ ...under, name: own, signal }).catch(absentIfNotFound);

  if (standing !== undefined) return { drive: standing, at: asked.at, made: false, kept: true };

  if ("own" in asked) {
    const made = await Drive.getOrCreate({ ...under, name: own, signal });

    return { drive: made, at: asked.at, made: true, kept: false };
  }

  const origin = await Drive.get({ ...under, name: forkOriginName(asked.fork), signal });

  if (origin.currentSessionId !== undefined) throw new OriginAttached();

  return {
    drive: await origin.fork({ name: own, signal }),
    at: asked.at,
    made: true,
    kept: false,
  };
}

async function openedWithDrive(
  ask: SandboxCreate,
  under: Under,
  signal: AbortSignal,
  open: (mounted: MountedDrive | undefined, stands: () => void) => Promise<SdkSandbox>,
): Promise<SdkSandbox> {
  const mounted =
    ask.drive === undefined ? undefined : await driveFor(ask.name, ask.drive, under, signal);

  let stood = false;

  try {
    return await open(mounted, () => {
      stood = true;
    });
  } catch (failure) {
    if (mounted?.made === true && !stood) {
      await mounted.drive.delete({ signal }).catch(() => undefined);
    }

    throw failure;
  }
}

function noneToResume(cause: unknown): boolean {
  if (!(cause instanceof APIError)) return false;

  return cause.response.status === NOT_FOUND_STATUS || snapshotGoneFailure(cause);
}

async function clearedStale(
  name: string,
  under: Under,
  signal: AbortSignal,
  captures: DeleteCapture[],
): Promise<boolean> {
  const stale = await SdkSandbox.get({ ...under, name, resume: false, signal }).catch(
    absentIfNotFound,
  );

  if (stale === undefined) return false;
  captures.push(await captured(name, under, signal));
  await stale.delete({ signal }).catch(absentIfNotFound);

  return true;
}

async function replacedOnOwnDrive(
  name: string,
  under: Under,
  signal: AbortSignal,
  captures: DeleteCapture[],
): Promise<boolean> {
  const [standing, own, read] = await Promise.all([
    SdkSandbox.get({ ...under, name, resume: false, signal }).catch(absentIfNotFound),
    Drive.get({ ...under, name: ownDriveName(name), signal }).catch(absentIfNotFound),
    sessionsRead(name, under, signal),
  ]);

  if (standing === undefined || own === undefined) return false;

  if (STATUS_OF_VERCEL.get(standing.status) !== SANDBOX_STATUS.STOPPED) return false;
  captures.push(unsettled(read) ? await captured(name, under, signal) : endedOf(read));
  await standing.delete({ deleteOrphanSnapshots: true, signal }).catch(absentIfNotFound);

  return true;
}

function createParams(ask: SandboxCreate, mounted: MountedDrive | undefined) {
  return {
    ...("image" in ask.from
      ? { image: ask.from.image }
      : { source: { type: "snapshot" as const, snapshotId: ask.from.snapshotId } }),
    ...(mounted === undefined
      ? undefined
      : { mounts: { [mounted.at]: mounted.drive }, region: mounted.drive.region }),
    name: ask.name,
    persistent: false,
    tags: { ...ask.tags },
    timeout: Duration.toMillis(SANDBOX_LEASE_TTL),
    ...(ask.vcpus === undefined ? undefined : { resources: { vcpus: ask.vcpus } }),
    env: { ...ask.env },
    networkPolicy: sdkPolicyOf(OPEN_INTERNET),
  };
}

type ListedMetadata = Awaited<ReturnType<typeof SdkSandbox.list>>["sandboxes"][number];

async function leaseTimed(
  sandbox: SdkSandbox,
  now: number,
  signal: AbortSignal,
): Promise<SdkSandbox> {
  const lease = Duration.toMillis(SANDBOX_LEASE_TTL);
  const session = sandbox.currentSession();

  const extension =
    STATUS_OF_VERCEL.get(session.status) === SANDBOX_STATUS.RUNNING
      ? touchExtension(session, now, {})
      : undefined;

  if (extension !== undefined) await session.extendTimeout(extension, { signal });

  if (sandbox.timeout === undefined || sandbox.timeout === lease) return sandbox;
  await sandbox.update({ timeout: lease }, { signal });

  return sandbox;
}

function portsClosedOnResume(signal: AbortSignal) {
  return async (resumed: SdkSandbox) => {
    if (resumed.routes.length > 0) await resumed.update({ ports: [] }, { signal });
  };
}

function touchExtension(session: Session, now: number, bound: TouchBound): number | undefined {
  const startedAt = (session.startedAt ?? session.createdAt).getTime();
  const endsAt = startedAt + session.timeout;

  if (bound.endingWithin !== undefined && endsAt - now > bound.endingWithin) return undefined;

  const wanted = Math.min(
    Math.max(now + Duration.toMillis(SANDBOX_LEASE_TTL), bound.until ?? now),
    startedAt + Duration.toMillis(TOUCH.LONGEST_RUN),
  );

  const extension = wanted - endsAt;

  return extension > Duration.toMillis(TOUCH.LEAST) ? extension : undefined;
}

function listedOf(listed: ListedMetadata): ListedSandbox {
  return {
    name: listed.name,
    status: STATUS_OF_VERCEL.get(listed.status),
    running: listed.currentSessionId,
    tags: listed.tags,
    snapshotId: listed.currentSnapshotId,
    createdAt: listed.createdAt,
    timeout: listed.timeout,
    vcpus: listed.vcpus,
    expiresAt: listed.expiresAt,
  };
}

function routesOf(sandbox: SdkSandbox): readonly SandboxRoute[] {
  return sandbox.routes.map(({ port }) => ({ port, url: sandbox.domain(port) }));
}

function openedOf(sandbox: SdkSandbox): OpenedSandbox {
  const session = sandbox.currentSession();

  return {
    name: sandbox.name,
    status: STATUS_OF_VERCEL.get(session.status),
    running: session.sessionId,
    tags: sandbox.tags,
    snapshotId: sandbox.currentSnapshotId,
    createdAt: sandbox.createdAt.getTime(),
    timeout: sandbox.timeout,
    vcpus: sandbox.vcpus,
    expiresAt: sandbox.expiresAt?.getTime(),
    routes: routesOf(sandbox),
  };
}

function sessionEnded(call: SandboxCall): Refused {
  return new Refused({ call, status: NOT_FOUND_STATUS, detail: "the session ended" });
}

function claimsOf(
  token: string,
): { readonly projectId: string; readonly teamId: string } | undefined {
  const payload = token.split(".")[1];

  if (payload === undefined) return undefined;
  const decoded = Result.try(() => JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));

  if (Result.isFailure(decoded)) return undefined;
  const claims = readClaims(unparsedWire(decoded.success));

  return Result.isSuccess(claims)
    ? { projectId: claims.success.project_id, teamId: claims.success.owner_id }
    : undefined;
}

function commandParams(ask: CommandAsk) {
  return {
    cmd: ask.command,
    args: [...ask.args],
    ...(ask.cwd === undefined ? undefined : { cwd: ask.cwd }),
  };
}

const AS_USER_ENTRY = 'cd "$1" || exit 1; shift; exec "$@"';

function asUserParams(
  ask: CommandAsk,
  user: { readonly username: string; readonly homeDir: string },
) {
  const env = { ...ask.env };
  const names = Object.keys(env);

  return {
    cmd: "sudo",
    args: [
      "-n",
      "-u",
      user.username,
      ...(names.length === 0 ? [] : [`--preserve-env=${names.join(",")}`]),
      "--",
      "bash",
      "-c",
      AS_USER_ENTRY,
      "bash",
      ask.cwd ?? user.homeDir,
      ask.command,
      ...ask.args,
    ],
    env,
  };
}

function sessionOfListed(listed: ListedSession): SandboxSession {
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

async function sessionPageListed(
  under: Under,
  query: { readonly name: string; readonly cursor?: string | undefined },
  signal: AbortSignal,
) {
  const url = new URL(`${SESSIONS_API.BASE}${SESSIONS_API.PATH}`);
  url.searchParams.set("project", under.projectId);
  url.searchParams.set("teamId", under.teamId);
  url.searchParams.set("limit", String(SESSIONS_API.PAGE));
  url.searchParams.set("sortOrder", SESSIONS_API.ORDER);

  url.searchParams.set("name", query.name);

  if (query.cursor !== undefined) url.searchParams.set("cursor", query.cursor);

  const response = await under.fetch(url.toString(), {
    headers: { authorization: `Bearer ${under.token}` },
    signal,
  });

  const answered = { status: response.status, text: await response.text() };
  const page = readSessionPage(unparsedWire(valueFromJsonText(answered.text)));

  if (!succeeded(answered.status) || Result.isFailure(page)) throw new SessionsUnread(answered);

  return page.success;
}

async function sandboxSessions(
  name: string,
  under: Under,
  signal: AbortSignal,
): Promise<readonly SandboxSession[]> {
  const found: SandboxSession[] = [];
  let cursor: string | undefined;

  do {
    const page = await sessionPageListed(under, { name, cursor }, signal);
    found.push(...page.sessions.map(sessionOfListed));
    cursor = page.pagination.next ?? undefined;
  } while (cursor !== undefined);

  return found;
}

type DeleteCapture =
  | { readonly name: string; readonly sessions: readonly SandboxSession[] }
  | { readonly name: string; readonly unread: Refused };

function sessionsRead(name: string, under: Under, signal: AbortSignal): Promise<DeleteCapture> {
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(Duration.toMillis(STOP_WAIT.READ))]);

  return sandboxSessions(name, under, bounded).then(
    (sessions) => ({ name, sessions }),
    (cause: unknown) => ({ name, unread: sdkFailure(SANDBOX_CALL.SESSIONS, cause) }),
  );
}

function unsettled(read: DeleteCapture): boolean {
  return "sessions" in read && read.sessions.some((each) => each.ended === undefined);
}

function endedOf(read: DeleteCapture): DeleteCapture {
  return "unread" in read
    ? read
    : { name: read.name, sessions: read.sessions.filter((each) => each.ended !== undefined) };
}

async function captured(name: string, under: Under, signal: AbortSignal): Promise<DeleteCapture> {
  return endedOf(await sessionsRead(name, under, signal));
}

const handedOn = (captures: readonly DeleteCapture[]) =>
  Effect.gen(function* () {
    const hand = yield* EndedSessionsOnDelete;

    for (const capture of captures) {
      if ("unread" in capture) {
        yield* Effect.logWarning(
          `the sessions of ${capture.name} were not read before its delete, so they go uncharged: ${neutralOf(capture.unread).message}`,
        );
      } else if (capture.sessions.length > 0) {
        yield* hand(capture.sessions);
      }
    }
  });

function vercelSandbox(
  readToken: OidcTokenRead,
  fetch: typeof globalThis.fetch,
  client: HttpClient.HttpClient,
): SandboxService {
  const credentials = (call: SandboxCall) =>
    Effect.gen(function* () {
      const token = yield* Effect.tryPromise({
        try: readToken,
        catch: (cause) => new Refused({ call, detail: causeDetail(cause) }),
      });

      const claims = claimsOf(token);

      if (claims === undefined) {
        return yield* new Refused({ call, detail: "a token naming no project" });
      }

      return { token, ...claims, fetch };
    });

  const asked = <A>(
    call: SandboxCall,
    run: (signal: AbortSignal, under: Effect.Success<ReturnType<typeof credentials>>) => Promise<A>,
  ) => Effect.flatMap(credentials(call), (under) => sdkCall(call, (signal) => run(signal, under)));

  const resizedWhileStopped = (ask: SandboxCreate) => {
    const { vcpus } = ask;

    if (vcpus === undefined) return Effect.void;

    return asked(SANDBOX_CALL.RESIZE, async (signal, under) => {
      const standing = await SdkSandbox.get({
        ...under,
        name: ask.name,
        resume: false,
        signal,
      }).catch(absentIfNotFound);

      if (standing === undefined || standing.vcpus === vcpus) return;

      if (STATUS_OF_VERCEL.get(standing.status) !== SANDBOX_STATUS.STOPPED) return;

      await standing.update({ resources: { vcpus } }, { signal });
    }).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`a stopped sandbox was not resized: ${failure._tag}`),
      ),
    );
  };

  const forkOriginDetached = (ask: SandboxCreate): Effect.Effect<void, SandboxError> => {
    if (ask.drive === undefined || !("fork" in ask.drive)) return Effect.void;
    const origin = forkOriginName(ask.drive.fork);

    return Effect.gen(function* () {
      const [own, standing] = yield* asked(SANDBOX_CALL.DRIVE, (signal, under) =>
        Promise.all([
          Drive.get({ ...under, name: ownDriveName(ask.name), signal }).catch(absentIfNotFound),
          SdkSandbox.get({ ...under, name: ask.name, resume: false, signal }).catch(
            absentIfNotFound,
          ),
        ]),
      );

      if (own !== undefined || standing !== undefined) return;

      yield* asked(SANDBOX_CALL.DRIVE, (signal, under) =>
        Drive.get({ ...under, name: origin, signal }),
      ).pipe(
        Effect.repeat({
          schedule: Schedule.spaced(DETACH_WAIT.POLL),
          until: (drive) => drive.currentSessionId === undefined,
        }),
      );
    }).pipe(
      Effect.mapError(neutralOf),
      Effect.timeoutOrElse({
        duration: DETACH_WAIT.DEADLINE,
        orElse: () =>
          Effect.fail(
            new SandboxUnavailable({
              call: SANDBOX_CALL.DRIVE,
              retryable: true,
              detail: ORIGIN_ATTACHED_DETAIL,
            }),
          ),
      }),
    );
  };

  const found = (call: SandboxCall, name: string) =>
    asked(call, (signal, under) => SdkSandbox.get({ ...under, name, resume: false, signal }));

  const held = new Map<string, { readonly token: string; readonly sandbox: SdkSandbox }>();

  const heldFor = (target: SandboxTarget, token: string) => {
    if (Predicate.isString(target)) return undefined;
    const kept = held.get(target.running);

    return kept?.token === token && kept.sandbox.name === target.name ? kept.sandbox : undefined;
  };

  const holding = (token: string, sandbox: SdkSandbox) => {
    const running = sandbox.currentSession().sessionId;
    held.delete(running);
    held.set(running, { token, sandbox });
    const oldest = held.keys().next();

    if (held.size > SANDBOX_API.HELD_SESSIONS && oldest.done !== true) held.delete(oldest.value);

    return sandbox;
  };

  const letGo = (target: SandboxTarget) =>
    Effect.sync(() => {
      if (!Predicate.isString(target)) held.delete(target.running);
    });

  const sessionOf = (call: SandboxCall, target: SandboxTarget, under: Under) =>
    Effect.flatMap(
      sdkCall(call, (signal) =>
        SdkSandbox.get({
          ...under,
          name: Predicate.isString(target) ? target : target.name,
          resume: false,
          signal,
        }),
      ).pipe(Effect.catchIf(isGone, () => Effect.fail(sessionEnded(call)))),
      (sandbox) => {
        if (Predicate.isString(target)) return Effect.succeed(sandbox);

        return sandbox.currentSession().sessionId === target.running
          ? Effect.sync(() => holding(under.token, sandbox))
          : Effect.fail(sessionEnded(call));
      },
    );

  const on = <A>(
    call: SandboxCall,
    target: SandboxTarget,
    run: (session: Session, signal: AbortSignal, sandbox: SdkSandbox) => Promise<A>,
  ) =>
    Effect.flatMap(credentials(call), (under) => {
      const onHandle = (sandbox: SdkSandbox) =>
        sdkCall(call, (signal) => run(sandbox.currentSession(), signal, sandbox));

      const fresh = Effect.flatMap(sessionOf(call, target, under), onHandle);
      const standing = heldFor(target, under.token);

      return (
        standing === undefined
          ? fresh
          : onHandle(standing).pipe(
              Effect.catchIf(sessionOver, () => Effect.andThen(letGo(target), fresh)),
            )
      ).pipe(Effect.tapError((refusal) => (sessionOver(refusal) ? letGo(target) : Effect.void)));
    });

  const onCommand = <A>(
    call: SandboxCall,
    target: SandboxTarget,
    commandId: string,
    run: (command: Awaited<ReturnType<Session["getCommand"]>>, signal: AbortSignal) => Promise<A>,
  ) =>
    on(call, target, async (session, signal) =>
      run(await session.getCommand(commandId, { signal }), signal),
    );

  const said = <A>(effect: Effect.Effect<A, Refused>): Effect.Effect<A, SandboxError> =>
    Effect.mapError(effect, neutralOf);

  const listTagged = (tag: string, value: string) =>
    Effect.map(
      asked(SANDBOX_CALL.LIST, (signal, under) =>
        SdkSandbox.list({
          ...under,
          limit: SANDBOX_API.PAGE,
          // SAFETY: one tag, as the SDK's filter takes it, which its type holds only for a literal name.
          tags: { [tag]: value } as Record<"tag", string>,
          signal,
        }),
      ),
      (page) =>
        page.sandboxes
          .map(listedOf)
          .toSorted((first, second) => (second.createdAt ?? 0) - (first.createdAt ?? 0)),
    );

  const endedBeforeDelete = (name: string): Effect.Effect<DeleteCapture> =>
    Effect.gen(function* () {
      const sandbox = yield* found(SANDBOX_CALL.STOP, name).pipe(
        Effect.map(Option.some),
        Effect.catchIf(isGone, () => Effect.succeed(Option.none<SdkSandbox>())),
      );

      if (Option.isNone(sandbox)) return { name, sessions: [] };
      const session = sandbox.value.currentSession();

      if (UP_STATUSES.has(STATUS_OF_VERCEL.get(session.status))) {
        yield* sdkCall(SANDBOX_CALL.STOP, (signal) => session.stop({ signal })).pipe(
          Effect.catchIf(sessionGone, () => Effect.void),
        );
      }

      const sessions = yield* asked(SANDBOX_CALL.SESSIONS, (signal, under) =>
        sandboxSessions(name, under, signal),
      ).pipe(
        Effect.repeat({
          schedule: Schedule.spaced(STOP_WAIT.POLL),
          until: (read) => read.every((each) => each.ended !== undefined),
          times: STOP_WAIT.TRIES,
        }),
      );

      return { name, sessions: sessions.filter((each) => each.ended !== undefined) };
    }).pipe(
      Effect.timeout(STOP_WAIT.DEADLINE),
      Effect.catch((failure) =>
        Effect.succeed<DeleteCapture>({
          name,
          unread:
            failure instanceof Refused
              ? failure
              : new Refused({
                  call: SANDBOX_CALL.SESSIONS,
                  detail: "the read outlasted its deadline",
                }),
        }),
      ),
    );

  return {
    listTagged: (tag, value) => said(listTagged(tag, value)),
    sessionsOf: (name) =>
      said(
        asked(SANDBOX_CALL.SESSIONS, (signal, under) => sandboxSessions(name, under, signal)).pipe(
          Effect.catchIf(isGone, () => Effect.succeed<readonly SandboxSession[]>([])),
        ),
      ),
    get: (name) =>
      said(
        found(SANDBOX_CALL.GET, name).pipe(
          Effect.map((sandbox): ListedSandbox | undefined => openedOf(sandbox)),
          Effect.catchIf(isGone, () => Effect.succeed(undefined)),
        ),
      ),
    driveStands: (name) =>
      said(
        asked(SANDBOX_CALL.DRIVE, (signal, under) =>
          Drive.get({ ...under, name: driveNameOf(name), signal }),
        ).pipe(
          Effect.as(true),
          Effect.catchIf(isGone, () => Effect.succeed(false)),
        ),
      ),
    ownDriveStands: (sandboxName) =>
      said(
        asked(SANDBOX_CALL.DRIVE, (signal, under) =>
          Drive.get({ ...under, name: ownDriveName(sandboxName), signal }),
        ).pipe(
          Effect.as(true),
          Effect.catchIf(isGone, () => Effect.succeed(false)),
        ),
      ),
    resume: (name) =>
      said(
        Effect.map(
          Effect.flatMap(Clock.currentTimeMillis, (now) =>
            asked(SANDBOX_CALL.GET, async (signal, under) =>
              leaseTimed(
                await SdkSandbox.get({
                  ...under,
                  name,
                  resume: true,
                  signal,
                  onResume: portsClosedOnResume(signal),
                }),
                now,
                signal,
              ),
            ),
          ),
          openedOf,
        ).pipe(Effect.withSpan("web/sandboxResume")),
      ),
    create: (ask) =>
      said(
        Effect.map(
          asked(SANDBOX_CALL.CREATE, (signal, under) =>
            openedWithDrive(ask, under, signal, async (mounted) => {
              const created = await SdkSandbox.create({
                ...under,
                ...createParams(ask, mounted),
                signal,
              });

              if (ask.user !== undefined) await madeUser(created, ask.user, signal);

              return created;
            }),
          ),
          openedOf,
        ),
      ),
    getOrCreate: (ask, onCreate) => {
      const captures: DeleteCapture[] = [];

      const gotOrMade = said(
        Effect.map(
          Effect.andThen(
            resizedWhileStopped(ask),
            Effect.flatMap(Clock.currentTimeMillis, (now) =>
              asked(SANDBOX_CALL.GET_OR_CREATE, async (signal, under) => {
                const replaced =
                  ask.drive !== undefined &&
                  "own" in ask.drive &&
                  (await replacedOnOwnDrive(ask.name, under, signal, captures));

                if (ask.drive !== undefined && !replaced) {
                  const standing = await SdkSandbox.get({
                    ...under,
                    name: ask.name,
                    resume: true,
                    signal,
                    onResume: portsClosedOnResume(signal),
                  }).catch((cause: unknown) => {
                    if (noneToResume(cause)) return undefined;
                    throw cause;
                  });

                  if (standing !== undefined) {
                    return holding(under.token, await leaseTimed(standing, now, signal));
                  }
                }

                return await openedWithDrive(ask, under, signal, async (mounted, stands) => {
                  const setUp = async (created: SdkSandbox) => {
                    stands();
                    holding(under.token, created);

                    if (ask.user !== undefined) await madeUser(created, ask.user, signal);
                    await onCreate?.({ ...openedOf(created), driveKept: mounted?.kept === true });
                  };

                  const gotOrCreated = () =>
                    SdkSandbox.getOrCreate({
                      ...under,
                      ...createParams(ask, mounted),
                      resume: true,
                      signal,
                      onCreate: setUp,
                      onResume: portsClosedOnResume(signal),
                    });

                  try {
                    const opened = await gotOrCreated().catch(async (cause: unknown) => {
                      if (!snapshotGoneFailure(cause)) throw cause;

                      if (!(await clearedStale(ask.name, under, signal, captures))) throw cause;

                      return await gotOrCreated();
                    });

                    stands();

                    return holding(under.token, await leaseTimed(opened, now, signal));
                  } catch (failure) {
                    if (
                      !(failure instanceof APIError) ||
                      failure.response.status !== NAME_TAKEN_STATUS ||
                      errorCode(failure.text ?? "") === DRIVE_CODE.ATTACHED
                    ) {
                      throw failure;
                    }

                    const joined = await SdkSandbox.get({
                      ...under,
                      name: ask.name,
                      resume: true,
                      signal,
                    });

                    await setUp(joined);

                    return holding(under.token, await leaseTimed(joined, now, signal));
                  }
                });
              }),
            ),
          ),
          openedOf,
        ),
      );

      return Effect.andThen(forkOriginDetached(ask), gotOrMade).pipe(
        Effect.ensuring(handedOn(captures)),
      );
    },
    delete: (name) =>
      said(
        Effect.andThen(
          Effect.flatMap(endedBeforeDelete(name), (capture) => handedOn([capture])),
          asked(SANDBOX_CALL.DELETE, async (signal, under) => {
            const [sandbox, own] = await Promise.all([
              SdkSandbox.get({ ...under, name, resume: false, signal }).catch(absentIfNotFound),
              Drive.get({ ...under, name: ownDriveName(name), signal }).catch(absentIfNotFound),
            ]);

            if (own !== undefined) {
              const session = sandbox?.currentSession();

              if (session !== undefined && UP_STATUSES.has(STATUS_OF_VERCEL.get(session.status))) {
                await session.stop({ signal });
              }

              await own.delete({ signal });
            }

            await sandbox?.delete({ deleteOrphanSnapshots: true, signal });
          }),
        ).pipe(Effect.catchIf(isGone, () => Effect.void)),
      ),
    deleteDrive: (name) =>
      said(
        asked(SANDBOX_CALL.DRIVE, async (signal, under) => {
          const fitted = driveNameOf(name);
          const drive = await Drive.get({ ...under, name: fitted, signal }).catch(absentIfNotFound);
          await drive?.delete({ signal });
        }).pipe(Effect.catchIf(isGone, () => Effect.void)),
      ),
    stop: (target) =>
      said(
        on(SANDBOX_CALL.STOP, target, (session, signal) => session.stop({ signal })).pipe(
          Effect.asVoid,
          Effect.catchIf(isGone, () => Effect.void),
          Effect.ensuring(letGo(target)),
        ),
      ),
    updateTags: (name, tags) =>
      said(
        asked(SANDBOX_CALL.TAGS, async (signal, under) => {
          const sandbox = await SdkSandbox.get({ ...under, name, resume: false, signal });
          await sandbox.update({ tags: { ...tags } }, { signal });
        }),
      ),
    updatePorts: (name, ports) =>
      said(
        asked(SANDBOX_CALL.PORTS, async (signal, under) => {
          const sandbox = await SdkSandbox.get({ ...under, name, resume: false, signal });
          await sandbox.update({ ports: [...ports] }, { signal });

          return routesOf(sandbox);
        }),
      ),
    run: (target, ask) =>
      said(
        on(SANDBOX_CALL.CMD, target, async (session, signal) => {
          const finished = await session.runCommand({
            ...commandParams(ask),
            ...(ask.env === undefined ? undefined : { env: { ...ask.env } }),
            signal,
          });

          return {
            exitCode: finished.exitCode,
            stdout: await finished.stdout(),
            stderr: await finished.stderr(),
          };
        }),
      ),
    start: (target, ask) =>
      said(
        on(SANDBOX_CALL.CMD, target, async (session, signal, sandbox) => {
          const command =
            "user" in ask
              ? await session.runCommand({
                  ...asUserParams(ask, sandbox.asUser(ask.user)),
                  detached: true,
                  stdin: true,
                  signal,
                })
              : await session.runCommand({
                  ...commandParams(ask),
                  env: { ...ask.env },
                  sudo: ask.sudo,
                  detached: true,
                  stdin: true,
                  signal,
                });

          return command.cmdId;
        }),
      ),
    writeStdin: (target, commandId, text) =>
      said(
        onCommand(SANDBOX_CALL.STDIN, target, commandId, (command, signal) =>
          command.writeStdin(text, { abortSignal: signal }),
        ),
      ),
    commandExit: (target, commandId, within = SANDBOX_API.EXIT_WAIT) =>
      said(
        onCommand(SANDBOX_CALL.CMD, target, commandId, async (command, signal) => {
          const finished = await command.wait({ signal });

          return finished.exitCode;
        }).pipe(
          Effect.timeoutOption(within),
          Effect.map((exit): CommandExit => (Option.isNone(exit) ? null : exit.value)),
          Effect.catchIf(sessionGone, () => Effect.succeed<CommandExit>(COMMAND_GONE)),
          Effect.catchIf(
            (refusal) => refusal.status !== undefined && succeeded(refusal.status),
            () => Effect.succeed<CommandExit>(null),
          ),
        ),
      ),
    commandStderrTail: (target, commandId, secrets = []) =>
      said(
        onCommand(SANDBOX_CALL.LOGS, target, commandId, (command, signal) =>
          command.stderr({ signal }),
        ).pipe(
          Effect.timeoutOption(SANDBOX_API.EXIT_WAIT),
          Effect.flatMap((stderr) =>
            Option.isNone(stderr)
              ? Effect.fail(new Refused({ call: SANDBOX_CALL.LOGS, detail: "no answer in time" }))
              : Effect.succeed(stderr.value === "" ? undefined : stderrTail(stderr.value, secrets)),
          ),
        ),
      ),
    kill: (target, commandId) =>
      said(
        onCommand(SANDBOX_CALL.KILL, target, commandId, (command, signal) =>
          command.kill("SIGTERM", { abortSignal: signal }),
        ).pipe(Effect.catchIf(sessionGone, () => Effect.void)),
      ),
    writeFiles: (target, files) =>
      said(
        on(SANDBOX_CALL.FS_WRITE, target, (session, signal) =>
          session.writeFiles(
            files.map((file) => ({ path: file.path, content: file.contents, mode: file.mode })),
            { signal },
          ),
        ),
      ),
    openInteractive: (target) =>
      said(
        Effect.gen(function* () {
          const minted = yield* on(SANDBOX_CALL.INTERACTIVE, target, (session, signal) =>
            session.openInteractive({ signal }),
          );

          if (!isSandboxShellAddress(minted.url)) {
            yield* Effect.logWarning("a minted PTY address was not on Vercel's sandbox domain");

            return yield* new Refused({ call: SANDBOX_CALL.INTERACTIVE });
          }

          return { url: minted.url, token: Redacted.make(minted.token) };
        }),
      ),
    connectPty: (shell) => openPtySocket(shell, client),
    updateNetworkPolicy: (target, policy) =>
      said(
        on(SANDBOX_CALL.NETWORK_POLICY, target, (session, signal) =>
          session.update({ networkPolicy: sdkPolicyOf(policy) }, { signal }),
        ),
      ),
    snapshot: (target, expiresAfter) =>
      said(
        on(SANDBOX_CALL.SNAPSHOT, target, async (session, signal) => {
          const expiration = Duration.isFinite(expiresAfter) ? Duration.toMillis(expiresAfter) : 0;

          return (await session.snapshot({ expiration, signal })).snapshotId;
        }).pipe(Effect.ensuring(letGo(target))),
      ),
    touch: (name, bound = {}) =>
      said(
        Effect.gen(function* () {
          const sandbox = yield* found(SANDBOX_CALL.TOUCH, name).pipe(
            Effect.map(Option.some),
            Effect.catchIf(isGone, () => Effect.succeed(Option.none<SdkSandbox>())),
          );

          if (Option.isNone(sandbox)) return false;
          const session = sandbox.value.currentSession();

          if (STATUS_OF_VERCEL.get(session.status) !== SANDBOX_STATUS.RUNNING) return false;
          const extension = touchExtension(session, yield* Clock.currentTimeMillis, bound);

          if (extension === undefined) return false;

          return yield* sdkCall(SANDBOX_CALL.TOUCH, (signal) =>
            session.extendTimeout(extension, { signal }),
          ).pipe(
            Effect.as(true),
            Effect.catchIf(sessionGone, () => Effect.succeed(false)),
          );
        }),
      ),
  };
}

export const vercelSandboxLayer: Layer.Layer<Sandbox, never, HttpClient.HttpClient> = Layer.effect(
  Sandbox,
  Effect.gen(function* () {
    return vercelSandbox(yield* SandboxToken, yield* SandboxFetch, yield* HttpClient.HttpClient);
  }),
);
