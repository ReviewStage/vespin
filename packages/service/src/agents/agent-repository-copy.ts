import { besideOwn, readAgentRepositories } from "@repo/database/models/agent-repositories";
import {
  recordAgentSandboxBeat,
  releaseAgentSandboxBeat,
} from "@repo/database/models/agent-sandbox-holds";
import { type Agent, hasRepository, readAgent } from "@repo/database/models/agent-store";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  type CommandAsk,
  type CommandRun,
  Sandbox,
  type SandboxRunning,
  type SandboxService,
  UP_STATUSES,
} from "@repo/sandbox";
import { sameRepository } from "@repo/wire";
import { Clock, Context, DateTime, Duration, Effect, Option } from "effect";
import { agentMember } from "../github/workspace-repository.js";
import { afterResponse } from "../http/after-response.js";
import { recordedSandboxName } from "./agent-sandbox-open.js";
import { agentUserCommand } from "./agent-user-command.js";
import { boxCredentials } from "./box-git-env.js";
import { ranReadyingFolder } from "./credential-folder.js";
import { runsInCloudSandbox } from "./machine/in-sandbox.js";
import {
  COPY_HELD,
  COPY_OUTCOME,
  COPY_STATE,
  type CopyPace,
  copiesCleared,
  copiesStartedOn,
  copyCredentialsWritten,
  copyPaced,
  copyPaceFrom,
  copyProgress,
  copyStalled,
  type RepositoryCopy,
} from "./repository-copies.js";
import { copyFailedMarkOf, ownFolderOf } from "./repository-folder.js";
import { inWorkspace, REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import type { BoxClaims } from "./sandbox-git-credential-token.js";
import { sessionPlacedSandbox } from "./sandbox-placement.js";
import { touchAgentSandbox } from "./sandbox-use.js";
import { savedSetups } from "./worked-repositories.js";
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
  `if [ -d "$1" ] && [ ! -L "$1" ] && [ ! -e "$1/.git" ]; then echo ${CHECKOUT_AWAITED}; fi`,
  "exit 0",
].join("\n");

const COPIES_FAILED_SCRIPT = [
  'reason="$1"',
  "shift",
  'while [ "$#" -ge 2 ]; do',
  '  if [ ! -e "$1/.git" ] && [ ! -e "$2" ]; then mkdir -p "$(dirname "$2")" && printf \'%s\\n\' "$reason" > "$2"; fi',
  "  shift 2",
  "done",
].join("\n");

const copiesFailedMarked = (
  api: SandboxService,
  place: SandboxRunning,
  folders: readonly string[],
  reason: string,
) =>
  folders.length === 0
    ? Effect.void
    : api
        .run(
          place,
          agentUserCommand({
            command: "bash",
            args: [
              "-c",
              COPIES_FAILED_SCRIPT,
              "failed",
              reason,
              ...folders.flatMap((folder) => [folder, copyFailedMarkOf(folder)]),
            ],
          }),
        )
        .pipe(
          Effect.asVoid,
          Effect.catch((failure) =>
            Effect.logWarning(`an agent's failed copies were not marked: ${failure._tag}`),
          ),
        );

function landingFolderOf(copy: RepositoryCopy): string {
  return `${SANDBOX_PATH.WORKSPACE}/${copy.checkout?.into ?? copy.folder}`;
}

function folderPathOf(fullName: string): string {
  return `${SANDBOX_PATH.WORKSPACE}/${workspaceFolderOf(fullName)}`;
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

export const runningSandbox = (sessionId: string) =>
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

const heldAsk = (checkoutFolder: string): CommandAsk => ({
  command: "bash",
  args: ["-c", HELD_SCRIPT, "held", checkoutFolder],
});

function heldOf({ stdout }: CommandRun) {
  const prefix = `${SANDBOX_PATH.WORKSPACE}/`;
  const lines = stdout.split("\n");

  return {
    folders: new Set(
      lines.flatMap((line) => (line.startsWith(prefix) ? [line.slice(prefix.length)] : [])),
    ),
    checkoutAwaited: lines.includes(CHECKOUT_AWAITED),
  };
}

const extrasMissing = (
  userId: string,
  agent: Agent,
  held: { readonly folders: ReadonlySet<string> },
  connected?: readonly ConnectedRepository[],
) =>
  Effect.gen(function* () {
    const recorded = yield* readAgentRepositories(userId, agent.id);

    const setUp = agent.kind === AGENT_KIND.MANAGER ? [] : yield* savedSetups(agent);

    const beside = [
      ...besideOwn(agent.repository, recorded),
      ...setUp.filter(
        ({ repository }) =>
          !sameRepository(repository, agent.repository) &&
          (connected?.some((each) => sameRepository(each.fullName, repository)) ?? true),
      ),
    ];

    const folders = beside.map((each) => workspaceFolderOf(each.repository));

    return [...new Set(folders)].filter((folder) => !held.folders.has(folder));
  });

const copiesNeverStarted = (agentId: string, userId: string, sessionId: string) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(userId, agentId);
    const opened = yield* runningSandbox(sessionId);

    if (Option.isNone(agent) || opened === undefined) return;
    const checkoutFolder = ownFolderOf(agent.value);
    const held = heldOf(yield* opened.api.run(opened.place, heldAsk(checkoutFolder)));
    const extras = yield* extrasMissing(userId, agent.value, held);

    yield* copiesFailedMarked(
      opened.api,
      opened.place,
      [
        ...(held.checkoutAwaited && hasRepository(agent.value) ? [checkoutFolder] : []),
        ...extras.map((folder) => `${SANDBOX_PATH.WORKSPACE}/${folder}`),
      ],
      "the copy could not be started",
    );
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`an agent's unstarted copies were not marked: ${failure._tag}`),
    ),
  );

const mintedFor = (
  claims: BoxClaims,
  workspaceId: string,
  repositories: readonly ConnectedRepository[],
) =>
  Effect.gen(function* () {
    const { reached, unreached } = yield* credentialsOf(workspaceId, repositories);

    const credentials = yield* boxCredentials(
      claims,
      reached.map(({ token }) => ({
        token: token.bearer.token,
        fullName: token.repository.fullName,
        access: token.access,
      })),
    );

    return { credentials, reached, unreached };
  });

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

  const checkoutFolder = ownFolderOf(agent.value);

  const [wanted, { ran, readied }, repositories] = yield* Effect.all(
    [
      connectedRepositories({ workspaceId, userId }),
      ranReadyingFolder(api, place, heldAsk(checkoutFolder)),
      readAgentRepositories(userId, agentId),
    ],
    { concurrency: "unbounded" },
  );

  const held = heldOf(ran);
  const checkout = hasRepository(agent.value) ? agent.value : undefined;
  const inPlace = wanted.find((each) => folderPathOf(each.fullName) === checkoutFolder);

  const ownEntry = !held.checkoutAwaited
    ? undefined
    : checkout === undefined
      ? inPlace
      : runsInCloudSandbox(checkout)
        ? { fullName: checkout.repository, member: agentMember(checkout) }
        : undefined;

  const ownName = checkout?.repository ?? ownEntry?.fullName;
  const own = ownName === undefined ? undefined : workspaceFolderOf(ownName);

  const ownCopied = ownEntry === undefined ? [] : [ownEntry];

  const missing = [
    ...ownCopied,
    ...wanted.filter((each) => {
      const folder = workspaceFolderOf(each.fullName);

      return folder !== own && !held.folders.has(folder);
    }),
  ];

  const { credentials, reached, unreached } = yield* mintedFor(
    { session: sessionId, ...place },
    workspaceId,
    missing,
  );

  const ownReached = reached.find(({ each }) => each === ownEntry);

  const ownFolder =
    ownReached === undefined ? undefined : workspaceFolderOf(ownReached.token.repository.fullName);

  const distinct = reached.filter(
    ({ each, token }) =>
      each === ownEntry || workspaceFolderOf(token.repository.fullName) !== ownFolder,
  );

  const baseBranches = new Map(
    repositories.map((each) => [workspaceFolderOf(each.repository), each.baseBranch]),
  );

  const copies = distinct.map(({ each, token }): AgentCopyRepository => {
    const folder = workspaceFolderOf(token.repository.fullName);
    const { defaultBranch } = token.repository;

    const isOwn = each === ownEntry;

    return {
      folder,
      url: `https://github.com/${token.repository.fullName}.git`,
      branch: baseBranches.get(workspaceFolderOf(each.fullName)) ?? defaultBranch,
      fullName: each.fullName,
      member: each.member,
      ...(!isOwn
        ? undefined
        : {
            checkout: {
              into: inWorkspace(checkoutFolder),
              recordedAs: each.fullName,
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
    yield* copiesFailedMarked(
      api,
      place,
      [checkoutFolder],
      `the repository could not be reached: ${ownUnreached.why}`,
    );
  }

  const copying = new Set(copies.map((each) => each.folder));
  const extras = yield* extrasMissing(userId, agent.value, held, wanted);

  yield* copiesFailedMarked(
    api,
    place,
    extras
      .filter((folder) => !copying.has(folder))
      .map((folder) => `${SANDBOX_PATH.WORKSPACE}/${folder}`),
    "the repository could not be reached",
  );

  if (copies.length === 0) return null;
  const now = yield* DateTime.nowAsDate;

  yield* copiesStartedOn(readied, api, place, run, copies, credentials, COPY_HELD.KEEP).pipe(
    Effect.onError(() =>
      Effect.andThen(
        copyCredentialsWritten(opened.api, opened.place, run, []).pipe(
          Effect.catch((failure) =>
            Effect.logWarning(
              `an agent's unstarted repository copy kept its credentials: ${failure._tag}`,
            ),
          ),
        ),
        copiesFailedMarked(
          api,
          place,
          copies.map(landingFolderOf),
          "the copy could not be started",
        ),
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
    ? yield* mintedFor(
        { session: copy.sessionId, ...place },
        agent.value.organizationId,
        copy.copies,
      )
    : undefined;

  const renewed = minted !== undefined && minted.unreached.length === 0;

  if (renewed)
    yield* copyCredentialsWritten(opened.api, opened.place, copy.run, minted.credentials);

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

  const landed = new Set(
    progress.outcomes
      .filter((each) => each.outcome === COPY_OUTCOME.LANDED)
      .map((each) => each.folder),
  );

  if (ended) {
    yield* copiesFailedMarked(
      api,
      place,
      copy.copies.filter((each) => !landed.has(each.folder)).map(landingFolderOf),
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
      yield* copyCredentialsWritten(opened.api, opened.place, copy.run, []);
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
          runs
            ? Effect.void
            : Effect.andThen(
                copies.inBackground ? copiesNeverStarted(agentId, userId, sessionId) : Effect.void,
                copyLetGo(sessionId),
              ),
        ),
      ),
    ),
  );
