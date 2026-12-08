import { type Agent, hasRepository, readAgent } from "@repo/database/models/agent-store";
import { Sandbox, type SandboxRunning, UP_STATUSES } from "@repo/sandbox";
import { Context, DateTime, Duration, Effect, Option } from "effect";
import type { GitHubRepository } from "../core.js";
import { afterResponse } from "../http/after-response.js";
import { agentSandboxName } from "./agent-sandbox-open.js";
import {
  deviceVmCredentialOf,
  deviceVmRepositoryToken,
  launchFirewallSources,
} from "./coder-host/checkout.js";
import { runsInDeviceVm } from "./machine/in-sandbox.js";
import { firewallSessionOf } from "./machine/sandbox-checkout.js";
import {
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

const placeOf = (copy: AgentCopy): SandboxRunning => ({
  name: agentSandboxName(copy.sessionId),
  running: copy.running,
});

const runningSandbox = (sessionId: string) =>
  Effect.gen(function* () {
    const standing = yield* (yield* Sandbox).get(agentSandboxName(sessionId));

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

const DEVICE_VM_UNREACHED = "the VM's one GitHub token does not reach it";

function copyOf(each: ConnectedRepository, repository: GitHubRepository): AgentCopyRepository {
  return {
    folder: workspaceFolderOf(repository.fullName),
    url: `https://github.com/${repository.fullName}.git`,
    branch: repository.defaultBranch,
    fullName: each.fullName,
    member: each.member,
  };
}

const cloudCopy = (
  agentId: string,
  userId: string,
  place: SandboxRunning,
  workspaceId: string,
  missing: readonly ConnectedRepository[],
) =>
  Effect.map(mintedFor(workspaceId, missing), ({ credentials, reached, unreached }) => ({
    copies: reached.map(({ each, token }) => copyOf(each, token.repository)),
    unreached,
    armed: Effect.andThen(
      credentialsKept(agentId, userId, place, credentials),
      firewallWritten(agentId, userId, place),
    ),
    disarmed: credentialsKept(agentId, userId, place, []),
  }));

const deviceVmCopy = (
  agent: Agent,
  userId: string,
  place: SandboxRunning,
  missing: readonly ConnectedRepository[],
) =>
  Effect.gen(function* () {
    const minted = yield* deviceVmRepositoryToken(
      { userId, conversationId: agent.conversationId },
      agent,
    ).pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`a VM agent's one GitHub token was not minted: ${failure.reason}`),
          Option.none(),
        ),
      ),
    );

    const covered = new Map(
      Option.match(minted, { onNone: () => [], onSome: (token) => token.copies }).map(
        (repository) => [workspaceFolderOf(repository.fullName), repository] as const,
      ),
    );

    const copies = missing.flatMap((each) => {
      const repository = covered.get(workspaceFolderOf(each.fullName));

      return repository === undefined ? [] : [copyOf(each, repository)];
    });

    const unreached = missing.flatMap((each) =>
      covered.has(workspaceFolderOf(each.fullName)) ? [] : [{ each, why: DEVICE_VM_UNREACHED }],
    );

    const armed = Option.isNone(minted)
      ? Effect.void
      : Effect.flatMap(Sandbox, (api) =>
          sandboxFirewall(api).write(firewallSessionOf(place, userId), {
            github: deviceVmCredentialOf(minted.value),
          }),
        );

    return { copies, unreached, armed, disarmed: Effect.void };
  });

export const agentCopyStarted = Effect.fn("web/agentCopyStarted")(function* (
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

  const { copies, unreached, armed, disarmed } = runsInDeviceVm(agent.value)
    ? yield* deviceVmCopy(agent.value, userId, place, missing)
    : yield* cloudCopy(agentId, userId, place, workspaceId, missing);

  yield* Effect.forEach(
    unreached,
    ({ each, why }) =>
      Effect.logWarning(`an agent's repository copy left out ${each.fullName}: ${why}`),
    { discard: true },
  );

  if (copies.length === 0) return null;
  const now = yield* DateTime.nowAsDate;

  yield* Effect.andThen(
    armed,
    Effect.flatMap(Sandbox, (api) => copiesStarted(api, place, run, copies)),
  ).pipe(Effect.onError(() => Effect.ignore(disarmed)));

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

export const agentCopyPolled = Effect.fn("web/agentCopyPolled")(function* (copy: AgentCopy) {
  const place = yield* runningSandbox(copy.sessionId);

  if (place === undefined || place.running !== copy.running) return { ...copy, done: true };
  yield* touchAgentSandbox(place.name);
  const now = (yield* DateTime.nowAsDate).getTime();
  const due = now - copy.credentialsAt >= Duration.toMillis(AGENT_COPY.RENEW_AFTER);
  const agent = due ? yield* readAgent(copy.userId, copy.agentId) : Option.none();

  const inVm = Option.isSome(agent) && runsInDeviceVm(agent.value);

  const minted =
    Option.isSome(agent) && !inVm
      ? yield* mintedFor(agent.value.organizationId, copy.copies)
      : undefined;

  const renewed = inVm || (minted !== undefined && minted.unreached.length === 0);

  if (minted !== undefined && renewed) {
    yield* credentialsKept(copy.agentId, copy.userId, place, minted.credentials);
  }

  if (renewed) yield* firewallWritten(copy.agentId, copy.userId, place);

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

export const agentCopyEnded = Effect.fn("web/agentCopyEnded")(function* (copy: AgentCopy) {
  const place = yield* runningSandbox(copy.sessionId);
  yield* credentialsKept(copy.agentId, copy.userId, placeOf(copy), []);

  if (place !== undefined && place.running === copy.running) {
    yield* firewallWritten(copy.agentId, copy.userId, place);
  }
});

interface AgentRepositoryCopiesService {
  readonly started: (agentId: string, userId: string, sessionId: string) => Effect.Effect<void>;
}

export const AgentRepositoryCopies = Context.Reference<AgentRepositoryCopiesService>(
  "@repo/service/AgentRepositoryCopies",
  {
    defaultValue: () => ({
      started: (agentId) =>
        Effect.logDebug("an agent's repositories are copied only on a Vercel deployment").pipe(
          Effect.annotateLogs({ agentId }),
        ),
    }),
  },
);

export const agentRepositoryCopyStarted = (agentId: string, userId: string, sessionId: string) =>
  Effect.flatMap(AgentRepositoryCopies, (copies) =>
    afterResponse("an agent's repository copy", copies.started(agentId, userId, sessionId)),
  );
