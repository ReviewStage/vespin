/**
 * agent-repository-copy.ts -- an agent's background copy of its workspace's repositories into its own sandbox: started where its disk misses any, polled while it runs, and ended, as a workflow's steps.
 *
 * A cloud agent's sandbox opens at once: on a fork of its workspace's drive
 * where the drive is ready, and on its own drive while the drive builds,
 * its own repository cloned as it opens. Whatever the workspace connects
 * that its disk then lacks is copied in the background, as one detached
 * command in its own sandbox (`repository-copies.ts`), each repository
 * landing whole at `/workspace/<owner>/<name>`, so the agent works at once
 * and sees each repository appear. A Manager copies every repository; a
 * coding agent, whose own repository is already there, copies the rest.
 *
 * The copy is started whenever a sandbox of the agent's is made, and finds
 * what its disk misses itself, so a copy a stopped sandbox cut short is
 * taken up again at its next launch. Each repository's read token is kept
 * at the sandbox's firewall while the copy runs (`sandbox-firewall.ts`'s
 * `keepClones`), so the agent's own launches, which write the firewall
 * whole, keep it there, and renewed before GitHub's hour. Each poll keeps
 * the sandbox up while the copy runs, and moves the agent's copy record on
 * (`agent_repository_copy`), which its panel draws as how far it got.
 */

import {
  beginAgentRepositoryCopy,
  recordAgentRepositoryCopy,
} from "@repo/database/models/agent-repository-copies";
import { readAgent } from "@repo/database/models/agent-store";
import { Sandbox, type SandboxRunning, UP_STATUSES } from "@repo/sandbox";
import { Context, DateTime, Duration, Effect, Option } from "effect";
import { afterResponse } from "../http/after-response.js";
import { agentSandboxName } from "./agent-sandbox-open.js";
import { agentFirewallSources } from "./coder-host/checkout.js";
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
  /** How old the copy's credentials may grow before a poll mints them afresh: well inside the hour GitHub gives an installation token. */
  RENEW_AFTER: Duration.minutes(45),
  /** How long a copy may run before it is ended: past any one repository's clone, so it bounds only a copy gone wrong. */
  LIMIT: Duration.hours(6),
} as const;

/** The repositories a sandbox holds under /workspace, each folder printed on its own line. */
const HELD_SCRIPT = `for git in ${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/*/*/.git; do [ -d "$git" ] && dirname "$git"; done; exit 0`;

/** One repository the copy copies: its copy, and how its read token is minted again. */
interface AgentCopyRepository extends RepositoryCopy {
  readonly fullName: string;
  readonly member: string | undefined;
}

/** An agent's copy as it stands: its agent and sandbox session, its run, its repositories, when it began and their credentials were minted, which outcomes it recorded, how many landed and failed, and whether it ended. */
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
  readonly landed: number;
  readonly failed: number;
  readonly done: boolean;
}

/** The agent's sandbox in the session given, where it stands up. */
const runningSandbox = (sessionId: string) =>
  Effect.gen(function* () {
    const standing = yield* (yield* Sandbox).get(agentSandboxName(sessionId));

    if (standing === undefined || !UP_STATUSES.has(standing.status) || !standing.running) {
      return undefined;
    }

    return { name: standing.name, running: standing.running } satisfies SandboxRunning;
  });

/** The folders under /workspace that hold a repository in the sandbox now. */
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

/**
 * The firewall written whole for the agent's copy: the copy's clone
 * credentials kept, so every later write sends them, and the agent's own
 * credential minted afresh beside them, as each of its launches writes it.
 */
const credentialsKept = (
  agentId: string,
  userId: string,
  place: SandboxRunning,
  credentials: Parameters<ReturnType<typeof sandboxFirewall>["keepClones"]>[2],
) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(userId, agentId);

    if (Option.isNone(agent)) return;
    const api = yield* Sandbox;
    const firewall = sandboxFirewall(api);
    const session = firewallSessionOf(place, userId);
    yield* firewall.keepClones(session, agentId, credentials);

    const sources = yield* agentFirewallSources(
      { userId, conversationId: agent.value.conversationId },
      agent.value,
    );

    yield* firewall.write(session, sources);
  });

/** Each repository's read token minted afresh, as a copy's credentials. */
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

/**
 * An agent's copy started in its sandbox in the session given, under the
 * workflow run's id: the repositories its workspace connects that its disk
 * lacks, each one's read token kept at its firewall and the copy started
 * detached, its record begun. Nothing where the agent or its sandbox is
 * gone, or its disk lacks none.
 */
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

  const missing = wanted.filter((each) => !held.has(workspaceFolderOf(each.fullName)));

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

  const now = yield* DateTime.nowAsDate;
  yield* beginAgentRepositoryCopy(agentId, sessionId, missing.length, now);

  if (copies.length === 0) {
    yield* recordAgentRepositoryCopy(agentId, sessionId, {
      landed: 0,
      failed: unreached.length,
      endedAt: now,
    });

    return null;
  }

  yield* credentialsKept(agentId, userId, place, credentials);
  yield* copiesStarted(yield* Sandbox, place, run, copies);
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
    landed: 0,
    failed: unreached.length,
    done: false,
  } satisfies AgentCopy;
});

/**
 * The agent's copy polled: its sandbox touched so it stands while the copy
 * runs, its credentials minted afresh where they grew old, and its record
 * moved on by each outcome written since. A sandbox no longer up in the
 * session ends the copy, whatever it had not copied left for the agent's
 * next launch; a copy whose process died, or that ran past its limit, ends
 * with what it had not copied counted failed.
 */
export const agentCopyPolled = Effect.fn("web/agentCopyPolled")(function* (copy: AgentCopy) {
  const place = yield* runningSandbox(copy.sessionId);

  if (place === undefined || place.running !== copy.running) return { ...copy, done: true };
  yield* touchAgentSandbox(place.name);
  const now = (yield* DateTime.nowAsDate).getTime();
  const renewed = now - copy.credentialsAt >= Duration.toMillis(AGENT_COPY.RENEW_AFTER);

  if (renewed) {
    const agent = yield* readAgent(copy.userId, copy.agentId);

    if (Option.isSome(agent)) {
      const { credentials } = yield* mintedFor(agent.value.organizationId, copy.copies);
      yield* credentialsKept(copy.agentId, copy.userId, place, credentials);
    }
  }

  const progress = yield* copyProgress(yield* Sandbox, place, copy.run);
  const recorded = new Set(copy.recorded);
  const copying = new Set(copy.copies.map((each) => each.folder));

  const fresh = progress.outcomes.filter(
    (each) => copying.has(each.folder) && !recorded.has(each.folder),
  );

  const settled = new Set([...copy.recorded, ...fresh.map((each) => each.folder)]);
  const overran = now - copy.startedAt >= Duration.toMillis(AGENT_COPY.LIMIT);
  const done = progress.state !== COPY_STATE.RUNNING || overran;
  const abandoned = done && progress.state !== COPY_STATE.DONE ? copying.size - settled.size : 0;
  const landed = copy.landed + fresh.filter((each) => each.outcome === COPY_OUTCOME.LANDED).length;

  const failed =
    copy.failed + fresh.filter((each) => each.outcome === COPY_OUTCOME.FAILED).length + abandoned;

  if (fresh.length > 0 || abandoned > 0) {
    yield* recordAgentRepositoryCopy(copy.agentId, copy.sessionId, {
      landed,
      failed,
      endedAt: null,
    });
  }

  return {
    ...copy,
    credentialsAt: renewed ? now : copy.credentialsAt,
    recorded: [...settled],
    landed,
    failed,
    done,
  } satisfies AgentCopy;
});

/**
 * The agent's copy ended: its credentials taken off its firewall, written
 * whole again where its sandbox still stands, and its record ended, so its
 * panel no longer says it copies.
 */
export const agentCopyEnded = Effect.fn("web/agentCopyEnded")(function* (copy: AgentCopy) {
  const place = yield* runningSandbox(copy.sessionId);

  if (place !== undefined && place.running === copy.running) {
    yield* credentialsKept(copy.agentId, copy.userId, place, []);
  }

  yield* recordAgentRepositoryCopy(copy.agentId, copy.sessionId, {
    landed: copy.landed,
    failed: copy.failed,
    endedAt: yield* DateTime.nowAsDate,
  });
});

interface AgentRepositoryCopiesService {
  /** An agent's copy started in its sandbox in the session given, unless one runs for it already. */
  readonly started: (agentId: string, userId: string, sessionId: string) => Effect.Effect<void>;
}

/**
 * Where an agent's copy is started: its workflow on a Vercel deployment,
 * which the web runtime provides, and nowhere by default, as in a test or a
 * local run, which says so in the log.
 */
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

/** An agent's copy started, past the answer, in its sandbox just made in the session given. */
export const agentRepositoryCopyStarted = (agentId: string, userId: string, sessionId: string) =>
  Effect.flatMap(AgentRepositoryCopies, (copies) =>
    afterResponse("an agent's repository copy", copies.started(agentId, userId, sessionId)),
  );
