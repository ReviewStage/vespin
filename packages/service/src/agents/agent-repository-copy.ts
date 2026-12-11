import {
  recordAgentSandboxBeat,
  releaseAgentSandboxBeat,
} from "@repo/database/models/agent-sandbox-holds";
import { hasRepository, readAgent } from "@repo/database/models/agent-store";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { Sandbox, type SandboxRunning, UP_STATUSES } from "@repo/sandbox";
import { Clock, Context, DateTime, Duration, Effect, Option } from "effect";
import { afterResponse } from "../http/after-response.js";
import { recordedSandboxName } from "./agent-sandbox-open.js";
import { launchFirewallSources } from "./coder-host/checkout.js";
import { firewallSessionOf } from "./machine/sandbox-checkout.js";
import {
  COPY_HELD,
  COPY_OUTCOME,
  COPY_STATE,
  copiesStarted,
  copyProgress,
  type RepositoryCopy,
} from "./repository-copies.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { sandboxFirewall } from "./sandbox-firewall.js";
import { touchAgentSandbox } from "./sandbox-use.js";
import {
  type ConnectedRepository,
  connectedRepositories,
  credentialsOf,
  workspaceFolderOf,
} from "./workspace-drive.js";

const AGENT_COPY = {
  RENEW_AFTER: Duration.minutes(45),
  LIMIT: Duration.hours(6),
} as const;

const COPY_BEAT = { kind: AGENT_SANDBOX_BEAT_KIND.COPY, holder: "repository-copy" } as const;

const HELD_SCRIPT = `for git in ${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/*/*/.git; do [ -d "$git" ] && dirname "$git"; done; exit 0`;

interface AgentCopyRepository extends RepositoryCopy {
  readonly fullName: string;
  readonly member: string | undefined;
}

export interface AgentCopy {
  readonly agentId: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly running: string;
  readonly run: string;
  readonly copies: readonly AgentCopyRepository[];
  readonly startedAt: number;
  readonly credentialsAt: number;
  readonly recorded: readonly string[];
  readonly done: boolean;
}

const runningSandbox = (sessionId: string) =>
  Effect.gen(function* () {
    const recorded = yield* recordedSandboxName(sessionId);

    if (recorded === undefined) return undefined;
    const standing = yield* (yield* Sandbox).get(recorded);

    if (standing === undefined || !UP_STATUSES.has(standing.status) || !standing.running) {
      return undefined;
    }

    return { name: standing.name, running: standing.running } satisfies SandboxRunning;
  });

const heldIn = (place: SandboxRunning) =>
  Effect.gen(function* () {
    const ran = yield* (yield* Sandbox).run(place, {
      command: "bash",
      args: ["-c", HELD_SCRIPT],
    });

    const prefix = `${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/`;

    return new Set(
      ran.stdout
        .split("\n")
        .flatMap((line) => (line.startsWith(prefix) ? [line.slice(prefix.length)] : [])),
    );
  });

type CloneCredentials = Parameters<ReturnType<typeof sandboxFirewall>["keepClones"]>[2];

const credentialsKept = (
  agentId: string,
  userId: string,
  place: SandboxRunning,
  credentials: CloneCredentials,
) =>
  Effect.flatMap(Sandbox, (api) =>
    sandboxFirewall(api).keepClones(firewallSessionOf(place, userId), agentId, credentials),
  );

const firewallWritten = (agentId: string, userId: string, place: SandboxRunning) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(userId, agentId);

    if (Option.isNone(agent)) return;

    const sources = yield* launchFirewallSources(
      { userId, conversationId: agent.value.conversationId },
      agent.value,
    );

    yield* sandboxFirewall(yield* Sandbox).write(firewallSessionOf(place, userId), sources);
  });

const mintedFor = (workspaceId: string, repositories: readonly ConnectedRepository[]) =>
  Effect.map(credentialsOf(workspaceId, repositories), ({ reached, unreached }) => ({
    credentials: reached.map(({ token }) => ({
      token: token.bearer.token,
      fullName: token.repository.fullName,
      access: token.access,
    })),
    reached,
    unreached,
  }));

const copyHeld = (sessionId: string) =>
  Effect.gen(function* () {
    const recorded = yield* recordedSandboxName(sessionId);

    if (recorded === undefined) return;
    const now = yield* Clock.currentTimeMillis;
    yield* recordAgentSandboxBeat(recorded, COPY_BEAT, new Date(now));
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`an agent's repository copy did not hold its sandbox: ${failure._tag}`),
    ),
  );

const copyLetGo = (sessionId: string) =>
  Effect.gen(function* () {
    const recorded = yield* recordedSandboxName(sessionId);

    if (recorded !== undefined) yield* releaseAgentSandboxBeat(recorded, COPY_BEAT);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`an agent's repository copy did not let its sandbox go: ${failure._tag}`),
    ),
  );

const copyStartedIn = Effect.fn("web/copyStartedIn")(function* (
  agentId: string,
  userId: string,
  sessionId: string,
  run: string,
) {
  const agent = yield* readAgent(userId, agentId);
  const place = yield* runningSandbox(sessionId);

  if (Option.isNone(agent) || place === undefined) return null;
  const workspaceId = agent.value.organizationId;

  const [wanted, held] = yield* Effect.all(
    [connectedRepositories({ workspaceId, userId }), heldIn(place)],
    { concurrency: "unbounded" },
  );

  const own = hasRepository(agent.value) ? workspaceFolderOf(agent.value.repository) : undefined;

  const missing = wanted.filter((each) => {
    const folder = workspaceFolderOf(each.fullName);

    return folder !== own && !held.has(folder);
  });

  if (missing.length === 0) return null;
  const { credentials, reached, unreached } = yield* mintedFor(workspaceId, missing);

  const copies = reached.map(
    ({ each, token }): AgentCopyRepository => ({
      folder: workspaceFolderOf(token.repository.fullName),
      url: `https://github.com/${token.repository.fullName}.git`,
      branch: token.repository.defaultBranch,
      fullName: each.fullName,
      member: each.member,
    }),
  );

  yield* Effect.forEach(
    unreached,
    ({ each, why }) =>
      Effect.logWarning(`an agent's repository copy left out ${each.fullName}: ${why}`),
    { discard: true },
  );

  if (copies.length === 0) return null;
  const now = yield* DateTime.nowAsDate;

  yield* Effect.gen(function* () {
    yield* credentialsKept(agentId, userId, place, credentials);
    yield* firewallWritten(agentId, userId, place);
    yield* copiesStarted(yield* Sandbox, place, run, copies, COPY_HELD.KEEP);
  }).pipe(Effect.onError(() => Effect.ignore(credentialsKept(agentId, userId, place, []))));

  yield* Effect.logInfo(`an agent's repository copy started: ${copies.length} repositories`);

  return {
    agentId,
    userId,
    sessionId,
    running: place.running,
    run,
    copies,
    startedAt: now.getTime(),
    credentialsAt: now.getTime(),
    recorded: [],
    done: false,
  } satisfies AgentCopy;
});

export const agentCopyStarted = (agentId: string, userId: string, sessionId: string, run: string) =>
  Effect.tap(copyStartedIn(agentId, userId, sessionId, run), (started) =>
    started === null ? copyLetGo(sessionId) : copyHeld(sessionId),
  );

export const agentCopyPolled = Effect.fn("web/agentCopyPolled")(function* (copy: AgentCopy) {
  const place = yield* runningSandbox(copy.sessionId);

  if (place === undefined || place.running !== copy.running) return { ...copy, done: true };
  yield* touchAgentSandbox(place.name);
  yield* copyHeld(copy.sessionId);
  const now = (yield* DateTime.nowAsDate).getTime();
  const due = now - copy.credentialsAt >= Duration.toMillis(AGENT_COPY.RENEW_AFTER);
  const agent = due ? yield* readAgent(copy.userId, copy.agentId) : Option.none();

  const minted = Option.isSome(agent)
    ? yield* mintedFor(agent.value.organizationId, copy.copies)
    : undefined;

  const renewed = minted !== undefined && minted.unreached.length === 0;

  if (renewed) {
    yield* credentialsKept(copy.agentId, copy.userId, place, minted.credentials);
    yield* firewallWritten(copy.agentId, copy.userId, place);
  }

  const progress = yield* copyProgress(yield* Sandbox, place, copy.run);
  const recorded = new Set(copy.recorded);
  const copying = new Set(copy.copies.map((each) => each.folder));

  const fresh = progress.outcomes.filter(
    (each) => copying.has(each.folder) && !recorded.has(each.folder),
  );

  yield* Effect.forEach(
    fresh,
    (each) =>
      each.outcome === COPY_OUTCOME.FAILED
        ? Effect.logWarning(
            `an agent's repository copy could not copy ${each.folder}: ${each.reason ?? "git said nothing"}`,
          )
        : Effect.void,
    { discard: true },
  );

  const overran = now - copy.startedAt >= Duration.toMillis(AGENT_COPY.LIMIT);

  return {
    ...copy,
    credentialsAt: renewed ? now : copy.credentialsAt,
    recorded: [...copy.recorded, ...fresh.map((each) => each.folder)],
    done: progress.state !== COPY_STATE.RUNNING || overran,
  } satisfies AgentCopy;
});

const copyCredentialsCleared = (copy: AgentCopy) =>
  Effect.gen(function* () {
    const place = yield* runningSandbox(copy.sessionId);
    const recorded = yield* recordedSandboxName(copy.sessionId);

    if (recorded !== undefined) {
      yield* credentialsKept(
        copy.agentId,
        copy.userId,
        { name: recorded, running: copy.running },
        [],
      );
    }

    if (place !== undefined && place.running === copy.running) {
      yield* firewallWritten(copy.agentId, copy.userId, place);
    }
  });

export const agentCopyEnded = Effect.fn("web/agentCopyEnded")(function* (copy: AgentCopy) {
  yield* copyCredentialsCleared(copy).pipe(Effect.ensuring(copyLetGo(copy.sessionId)));
});

interface AgentRepositoryCopiesService {
  readonly started: (agentId: string, userId: string, sessionId: string) => Effect.Effect<boolean>;
}

export const AgentRepositoryCopies = Context.Reference<AgentRepositoryCopiesService>(
  "@repo/service/AgentRepositoryCopies",
  {
    defaultValue: () => ({
      started: (agentId) =>
        Effect.as(
          Effect.logDebug("an agent's repositories are copied only on a Vercel deployment").pipe(
            Effect.annotateLogs({ agentId }),
          ),
          false,
        ),
    }),
  },
);

export const agentRepositoryCopyStarted = (agentId: string, userId: string, sessionId: string) =>
  Effect.andThen(
    copyHeld(sessionId),
    Effect.flatMap(AgentRepositoryCopies, (copies) =>
      afterResponse(
        "an agent's repository copy",
        Effect.flatMap(copies.started(agentId, userId, sessionId), (runs) =>
          runs ? Effect.void : copyLetGo(sessionId),
        ),
      ),
    ),
  );
