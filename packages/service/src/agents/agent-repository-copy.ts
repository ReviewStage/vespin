import {
  recordAgentSandboxBeat,
  releaseAgentSandboxBeat,
} from "@repo/database/models/agent-sandbox-holds";
import { forgetSessionSandboxReadied } from "@repo/database/models/agent-session-sandboxes";
import { hasRepository, readAgent } from "@repo/database/models/agent-store";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { Sandbox, type SandboxRunning, type SandboxService, UP_STATUSES } from "@repo/sandbox";
import { Clock, Context, DateTime, Duration, Effect, Option } from "effect";
import { agentMember } from "../github/workspace-repository.js";
import { afterResponse } from "../http/after-response.js";
import { recordedSandboxName } from "./agent-sandbox-open.js";
import { agentUserCommand } from "./agent-user-command.js";
import type { RepositoryCredential } from "./github-credential.js";
import { runsInCloudSandbox } from "./machine/in-sandbox.js";
import {
  COPY_HELD,
  COPY_OUTCOME,
  COPY_STATE,
  type CopyPace,
  copiesCleared,
  copiesStarted,
  copyCredentialsWritten,
  copyPaced,
  copyPaceFrom,
  copyProgress,
  copyStalled,
  type RepositoryCopy,
} from "./repository-copies.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { sessionPlacedSandbox } from "./sandbox-placement.js";
import { SANDBOX_STATE_FOLDER } from "./sandbox-state-folder.js";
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

const { PATH: SANDBOX_PATH } = REPOSITORY_SANDBOX_CONTRACT;

const CHECKOUT_AWAITED = "checkout-awaited";

const HELD_SCRIPT = [
  `for git in ${SANDBOX_PATH.WORKSPACE}/*/*/.git; do [ -d "$git" ] && dirname "$git"; done`,
  `if [ -d ${SANDBOX_PATH.CHECKOUT} ] && [ ! -L ${SANDBOX_PATH.CHECKOUT} ] && [ ! -e ${SANDBOX_PATH.CHECKOUT}/.git ]; then echo ${CHECKOUT_AWAITED}; fi`,
  "exit 0",
].join("\n");

const CHECKOUT_FAILED_SCRIPT = [
  `if [ -e ${SANDBOX_PATH.CHECKOUT}/.git ]; then exit 0; fi`,
  `mkdir -p ${SANDBOX_PATH.WORKSPACE}/${SANDBOX_STATE_FOLDER}`,
  `printf '%s\\n' "$1" > ${SANDBOX_PATH.WORKSPACE}/${SANDBOX_PATH.CHECKOUT_FAILED}`,
].join("\n");

const checkoutFailedMarked = (
  api: SandboxService,
  place: SandboxRunning,
  sessionId: string,
  reason: string,
) =>
  Effect.andThen(
    forgetSessionSandboxReadied(sessionId, place.name).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(
          `an agent's failed checkout copy kept its readied runner: ${failure._tag}`,
        ),
      ),
    ),
    api
      .run(
        place,
        agentUserCommand({
          command: "bash",
          args: ["-c", CHECKOUT_FAILED_SCRIPT, "failed", reason],
        }),
      )
      .pipe(
        Effect.asVoid,
        Effect.catch((failure) =>
          Effect.logWarning(`an agent's failed checkout copy was not marked: ${failure._tag}`),
        ),
      ),
  );

function checkoutFolderOf(path: string): string {
  return path.slice(SANDBOX_PATH.WORKSPACE.length + 1);
}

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
  readonly pace: CopyPace;
  readonly recorded: readonly string[];
  readonly done: boolean;
}

const runningSandbox = (sessionId: string) =>
  Effect.gen(function* () {
    const recorded = yield* recordedSandboxName(sessionId);

    if (recorded === undefined) return undefined;
    const api = yield* sessionPlacedSandbox(sessionId);
    const standing = yield* api.get(recorded);

    if (standing === undefined || !UP_STATUSES.has(standing.status) || !standing.running) {
      return undefined;
    }

    return {
      api,
      place: { name: standing.name, running: standing.running } satisfies SandboxRunning,
    };
  });

const heldIn = (api: SandboxService, place: SandboxRunning) =>
  Effect.gen(function* () {
    const ran = yield* api.run(place, {
      command: "bash",
      args: ["-c", HELD_SCRIPT],
    });

    const prefix = `${SANDBOX_PATH.WORKSPACE}/`;
    const lines = ran.stdout.split("\n");

    return {
      folders: new Set(
        lines.flatMap((line) => (line.startsWith(prefix) ? [line.slice(prefix.length)] : [])),
      ),
      checkoutAwaited: lines.includes(CHECKOUT_AWAITED),
    };
  });

const credentialsKept = (
  { api, place }: { readonly api: SandboxService; readonly place: SandboxRunning },
  run: string,
  credentials: readonly RepositoryCredential[],
) => copyCredentialsWritten(api, place, run, credentials);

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
  const opened = yield* runningSandbox(sessionId);

  if (Option.isNone(agent) || opened === undefined) return null;
  const { api, place } = opened;
  const workspaceId = agent.value.organizationId;

  const [wanted, held] = yield* Effect.all(
    [connectedRepositories({ workspaceId, userId }), heldIn(api, place)],
    { concurrency: "unbounded" },
  );

  const checkout = hasRepository(agent.value) ? agent.value : undefined;
  const own = checkout === undefined ? undefined : workspaceFolderOf(checkout.repository);

  const ownEntry =
    checkout !== undefined && runsInCloudSandbox(checkout) && held.checkoutAwaited
      ? { fullName: checkout.repository, member: agentMember(checkout) }
      : undefined;

  const ownCopied = ownEntry === undefined ? [] : [ownEntry];

  const missing = [
    ...ownCopied,
    ...wanted.filter((each) => {
      const folder = workspaceFolderOf(each.fullName);

      return folder !== own && !held.folders.has(folder);
    }),
  ];

  if (missing.length === 0) return null;
  const { credentials, reached, unreached } = yield* mintedFor(workspaceId, missing);

  const ownReached = reached.find(({ each }) => each === ownEntry);

  const ownFolder =
    ownReached === undefined ? undefined : workspaceFolderOf(ownReached.token.repository.fullName);

  const distinct = reached.filter(
    ({ each, token }) =>
      each === ownEntry || workspaceFolderOf(token.repository.fullName) !== ownFolder,
  );

  const copies = distinct.map(({ each, token }): AgentCopyRepository => {
    const folder = workspaceFolderOf(token.repository.fullName);
    const { defaultBranch } = token.repository;

    const into = each === ownEntry ? checkout : undefined;

    return {
      folder,
      url: `https://github.com/${token.repository.fullName}.git`,
      branch: into?.startBranch ?? defaultBranch,
      fullName: each.fullName,
      member: each.member,
      ...(into === undefined
        ? undefined
        : {
            checkout: {
              into: checkoutFolderOf(SANDBOX_PATH.CHECKOUT),
              recordedAs: into.repository,
              fallback: defaultBranch,
            },
          }),
    };
  });

  yield* Effect.forEach(
    unreached,
    ({ each, why }) =>
      Effect.logWarning(`an agent's repository copy left out ${each.fullName}: ${why}`),
    { discard: true },
  );

  const ownUnreached = unreached.find(({ each }) => each === ownEntry);

  if (ownUnreached !== undefined) {
    yield* checkoutFailedMarked(
      api,
      place,
      sessionId,
      `the repository could not be reached: ${ownUnreached.why}`,
    );
  }

  if (copies.length === 0) return null;
  const now = yield* DateTime.nowAsDate;

  yield* copiesStarted(api, place, run, copies, credentials, COPY_HELD.KEEP).pipe(
    Effect.onError(() =>
      Effect.andThen(
        credentialsKept(opened, run, []).pipe(
          Effect.catch((failure) =>
            Effect.logWarning(
              `an agent's unstarted repository copy kept its credentials: ${failure._tag}`,
            ),
          ),
        ),
        ownEntry === undefined
          ? Effect.void
          : checkoutFailedMarked(api, place, sessionId, "the copy could not be started"),
      ),
    ),
  );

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
    pace: copyPaceFrom(now.getTime()),
    recorded: [],
    done: false,
  } satisfies AgentCopy;
});

export const agentCopyStarted = (agentId: string, userId: string, sessionId: string, run: string) =>
  Effect.tap(copyStartedIn(agentId, userId, sessionId, run), (started) =>
    started === null ? copyLetGo(sessionId) : copyHeld(sessionId),
  );

export const agentCopyPolled = Effect.fn("web/agentCopyPolled")(function* (copy: AgentCopy) {
  const opened = yield* runningSandbox(copy.sessionId);

  if (opened === undefined || opened.place.running !== copy.running) return { ...copy, done: true };
  const { api, place } = opened;
  yield* Effect.provideService(touchAgentSandbox(place.name), Sandbox, api);
  yield* copyHeld(copy.sessionId);
  const now = (yield* DateTime.nowAsDate).getTime();
  const due = now - copy.credentialsAt >= Duration.toMillis(AGENT_COPY.RENEW_AFTER);
  const agent = due ? yield* readAgent(copy.userId, copy.agentId) : Option.none();

  const minted = Option.isSome(agent)
    ? yield* mintedFor(agent.value.organizationId, copy.copies)
    : undefined;

  const renewed = minted !== undefined && minted.unreached.length === 0;

  if (renewed) yield* credentialsKept(opened, copy.run, minted.credentials);

  const progress = yield* copyProgress(api, place, copy.run);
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

  const pace = copyPaced(copy.pace, progress, now);
  const overran = now - copy.startedAt >= Duration.toMillis(AGENT_COPY.LIMIT);
  const stalled = progress.state === COPY_STATE.RUNNING && copyStalled(pace, now);

  const ended = progress.state !== COPY_STATE.RUNNING || overran || stalled;
  const settled = new Set([...copy.recorded, ...fresh.map((each) => each.folder)]);

  if (overran || stalled) {
    yield* Effect.logWarning(
      `an agent's repository copy was stopped: ${overran ? "it overran" : "it stopped making progress"}`,
    );
    yield* copiesCleared(api, place);
  }

  const ownCopy = copy.copies.find((each) => each.checkout !== undefined);

  const ownLanded = progress.outcomes.some(
    (each) => each.folder === ownCopy?.folder && each.outcome === COPY_OUTCOME.LANDED,
  );

  if (ended && ownCopy !== undefined && !ownLanded) {
    yield* checkoutFailedMarked(
      api,
      place,
      copy.sessionId,
      overran || stalled
        ? "the copy was stopped before it landed"
        : "the copy ended before it landed",
    );
  }

  if (ended) {
    yield* Effect.forEach(
      copy.copies.filter((each) => !settled.has(each.folder)),
      (each) =>
        Effect.logWarning(
          `an agent's repository copy ended without copying ${each.folder}: the copy ${progress.state === COPY_STATE.DONE ? "finished without saying how it went" : "stopped first"}`,
        ),
      { discard: true },
    );
  }

  return {
    ...copy,
    credentialsAt: renewed ? now : copy.credentialsAt,
    pace,
    recorded: [...settled],
    done: ended,
  } satisfies AgentCopy;
});

const copyCredentialsCleared = (copy: AgentCopy) =>
  Effect.gen(function* () {
    const opened = yield* runningSandbox(copy.sessionId);

    if (opened !== undefined && opened.place.running === copy.running) {
      yield* credentialsKept(opened, copy.run, []);
    }
  });

export const agentCopyEnded = Effect.fn("web/agentCopyEnded")(function* (copy: AgentCopy) {
  yield* copyCredentialsCleared(copy).pipe(Effect.ensuring(copyLetGo(copy.sessionId)));
});

interface AgentRepositoryCopiesService {
  readonly inBackground: boolean;
  readonly started: (agentId: string, userId: string, sessionId: string) => Effect.Effect<boolean>;
}

export const AgentRepositoryCopies = Context.Reference<AgentRepositoryCopiesService>(
  "@repo/service/AgentRepositoryCopies",
  {
    defaultValue: () => ({
      inBackground: false,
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

export const copiesInBackground = Effect.map(
  AgentRepositoryCopies,
  (copies) => copies.inBackground,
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
