import { createHash, randomUUID } from "node:crypto";
import {
  AGENT_USER,
  AGY_FOLDER,
  CLAUDE_CODE_PIN,
  CODEX_PIN,
  CURSOR_SDK_ENTRY,
  RUNNER_DIRECTORY,
  RUNNER_UNIT,
  SANDBOX_TOOLS_DIRECTORY,
  SANDBOX_TOOLS_DIRECTORY_BEFORE_RENAME,
  SHARED_FILES_DIRECTORY,
} from "@repo/agent-runner/pins";
import { LAUNCH_PATH, type LaunchPath } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AgentRunnerRecord,
  type AgentRunnerRecordWrite,
  forgetAgentRunnerRecord,
  readAgentRunnerRecord,
  writeAgentRunnerRecord,
} from "@repo/database/models/agent-runner-record";
import {
  forgetSessionSandboxCheckedOut,
  forgetSessionSandboxReadied,
  recordSessionSandboxCheckedOut,
  recordSessionSandboxReadied,
  recordSessionSourceMissed,
  type SessionSandboxRunning,
  sessionSandboxCheckedOut,
  sessionSandboxReadiedRunner,
} from "@repo/database/models/agent-session-sandboxes";
import {
  type Agent,
  hasRepository,
  readAgent,
  type WithRepository,
  worksAcrossWorkspace,
} from "@repo/database/models/agent-store";
import { tombstoneUnwrittenUploads } from "@repo/database/models/attachment-blob-tombstones";
import { withSessionClaim } from "@repo/database/models/session-claims";
import { pushQueuedPickup } from "@repo/database/models/turn-state";
import { readWorkspaceSandboxVcpus } from "@repo/database/models/workspace-sandbox-size-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { BOOT_STEP } from "@repo/features/agent-boot";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  CHECKOUT_IDENTITY_SCRIPT,
  type CheckoutIdentity,
  checkoutIdentityEnv,
  SANDBOX_IDENTITY_SCRIPT,
} from "@repo/features/checkout-identity";
import { shellQuoted } from "@repo/features/shell-quote";
import { MAX_MEDIA_FILE_BYTES, streamableMp4 } from "@repo/features/video-signature";
import { CLOUD_SETUP_SCRIPT } from "@repo/features/workspace-sandbox-setup-wire";
import {
  type CommandAsk,
  type CommandRun,
  type OpenedSandbox,
  SANDBOX_GIT_CREDENTIAL,
  SANDBOX_TEMP,
  Sandbox,
  type SandboxError,
  type SandboxFile,
  type SandboxPlanLimit,
  SandboxRegistry,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  scrubbedOutput,
  sudoCommand,
} from "@repo/sandbox";
import type { SandboxVcpus } from "@repo/wire";
import {
  Brand,
  Context,
  DateTime,
  Duration,
  Effect,
  Exit,
  Fiber,
  Option,
  Predicate,
  Redacted,
  Result,
} from "effect";
import { AfterResponse, afterResponse } from "../../http/after-response.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { isBlobStoreUnconfigured, logBlobStoreFailure } from "../../storage/blob-store.js";
import { agentRepositoryCopyStarted, copiesInBackground } from "../agent-repository-copy.js";
import {
  type AgentSandbox,
  agentSandboxOf,
  agentSandboxTags,
  discardedSessionForgotten,
  isRecordedSandbox,
  openAgentSandbox,
  pausedResumed,
  putAwaySandbox,
  recordedSandboxName,
  reopenedOf,
  sandboxErrorOfClaimed,
  settledSandboxName,
  snapshotTakingStands,
  startSnapshotReleased,
  withRecordedSandbox,
} from "../agent-sandbox-open.js";
import { agentSetupRecorded, setupResultsFile } from "../agent-setup-record.js";
import { AGENT_USER_SUDO, agentUserCommand } from "../agent-user-command.js";
import { boxCredentials, boxGitEnv } from "../box-git-env.js";
import { AgentImage, type AgentSnapshotSource, type ImageFile } from "../coder-host/agent-image.js";
import { keptFailureWords } from "../coder-host/agent-log.js";
import {
  type AgentRepositoryRead,
  agentBootCheckout,
  agentGitHubCredential,
  agentRepositoryRead,
  bootCheckoutFellBack,
  bootCheckoutRefused,
  CheckoutRefused,
  type CheckoutServices,
  cloneAgentRepository,
  finishCheckoutWith,
  identityOn,
  openWorkingFolder,
  repositoryCredentialOf,
  workspaceIdentity,
} from "../coder-host/checkout.js";
import { NATIVE_SKILLS_PATH } from "../coder-host/native-skills.js";
import { carriesSourceWork } from "../coder-host/source-missed.js";
import {
  credentialStagingFolder,
  folderReadyBeforeRunner,
  ranBeforeRunner,
  ranWithCredentialFolder,
  secretEnv,
  withCredentialFolder,
} from "../credential-folder.js";
import { ownDriveReleased } from "../drive-era.js";
import {
  cloneCommandEnv,
  githubCommandEnv,
  githubHeaderFiles,
  type RepositoryCredential,
} from "../github-credential.js";
import { launchSeedLost, launchSeedOf } from "../host-workspace-seed.js";
import { BURN_LAYOUT } from "../recording-burn.js";
import {
  agentCwdOf,
  copyFailedMarkOf,
  foldersOfSession,
  ownFolderOf,
} from "../repository-folder.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  bootCheckoutScript,
  CHECKOUT_SOURCE,
  type CheckoutSource,
  GROUP_WRITES,
  REPOSITORY_REFUSAL,
} from "../repository-shell.js";
import { forkStartSnapshot, homeOf } from "../sandbox-home.js";
import {
  HOST_NAME_RESOLVED_FIRST,
  hostNameResolved,
  hostNameWarned,
} from "../sandbox-host-name.js";
import {
  agentOpenedSandbox,
  agentPlacedSandbox,
  sessionPlacedSandbox,
} from "../sandbox-placement.js";
import { SANDBOX_STATE_FOLDER } from "../sandbox-state-folder.js";
import { SERVICE_TEMP } from "../sandbox-temp-names.js";
import {
  recordedBootStep,
  recordedSandboxBooted,
  recordedSandboxBootFailed,
  recordedSandboxBooting,
  recordedSandboxDiscarded,
  recordedSandboxOpen,
} from "../sandbox-use.js";
import { seedGoneForgotten, seedStanding, workspaceFolderOf } from "../workspace-drive.js";
import { seedBuilderLiveSince } from "../workspace-drive-build.js";
import { DRIVE_BUILD_LIMIT } from "../workspace-drive-build-vocabulary.js";
import {
  type AgentMachineService,
  ATTACHMENT_FILE_MODE,
  type FoundPlace,
  HOME_FILE_MODE,
  type HomeFile,
  type MachineKept,
  type MachineLayout,
  type MachineLifecycle,
  type MachineName,
  type MachinePlace,
  type MachineRunning,
  PHONE_COPY,
  type RecordedRunner,
  type RepositorySetup,
  RUNNER_ABSENCE,
  RUNNER_RECORD,
  type RunnerAbsence,
  type RunnerDigests,
  type RunnerHandle,
  type RunnerMark,
  type RunnerRecord,
  type SandboxSetup,
} from "./agent-machine.js";
import { runsInCloudSandbox, runsOnHostVm } from "./in-sandbox.js";
import { LAUNCH_STEP, launchStepsSummed, launchStepTimed } from "./launch-steps.js";
import { copyUploaded, phoneAudioUploadAsk, phoneVideoUploadAsk } from "./phone-video.js";
import {
  burnComparisonAsk,
  burnComparisonMp4UploadAsk,
  burnedComparisonSizesOf,
  burnedGifOf,
  burnRecordingGifAsk,
  burnRecordingMp4UploadAsk,
  validBurnedGifBytes,
} from "./recording-burn-script.js";
import {
  BOOT_BOUND,
  BOOT_STAGE,
  bootFailedOf,
  bootStepsLogged,
  bootstrapFile,
  checkoutCommand,
  landedThenRoot,
} from "./sandbox-bootstrap.js";
import {
  HOST_NAMED_WORKSPACE_TO_AGENT,
  handoverWarned,
  NEW_BOX_HANDOVER_SCRIPT,
  repositorySandboxOver,
  SAFE_DIRECTORY_DECLARED,
  type SandboxRunner,
  WORKSPACE_OPENED_TO_AGENT,
} from "./sandbox-checkout.js";
import {
  DOWN_CAUSE,
  hasEnded,
  isAwaitingResume,
  listedState,
  SANDBOX_KNOWN,
  type SandboxState,
  servingSession,
} from "./sandbox-state.js";
import { fileProbeOf, probeFileAsk, uploadFileAsk } from "./sandbox-upload.js";
import {
  fetchesMissed,
  fetchFileAsk,
  fileFetched,
  fileFetches,
  withStagedFiles,
} from "./stored-file-fetch.js";

const DRIVE_STATE_FOLDER = `${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/${SANDBOX_STATE_FOLDER}`;

const ATTACHMENT_DIRECTORY = `${DRIVE_STATE_FOLDER}/attachments`;

const STATE_SHARED_FILES = `${DRIVE_STATE_FOLDER}/shared`;

const STATE_AGY_SESSIONS = `${DRIVE_STATE_FOLDER}/agy`;

const STATE_FOLDERS_MADE = [
  `if [ ! -d ${DRIVE_STATE_FOLDER} ]; then install -d -o "$(stat -L -c %u ${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE})" -g "$(stat -L -c %g ${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE})" -m 0775 ${DRIVE_STATE_FOLDER}; fi`,
  `install -d -o ${AGENT_USER} -g ${AGENT_USER} -m 0755 ${STATE_SHARED_FILES}`,
  `install -d -o ${AGENT_USER} -g ${AGENT_USER} -m 0700 ${STATE_AGY_SESSIONS} ${AGY_FOLDER.SESSIONS.map((folder) => `${STATE_AGY_SESSIONS}/${folder}`).join(" ")}`,
  `[ -e ${SHARED_FILES_DIRECTORY} ] || [ -L ${SHARED_FILES_DIRECTORY} ] || ln -s ${STATE_SHARED_FILES} ${SHARED_FILES_DIRECTORY}`,
];

export const SANDBOX_LAYOUT: Omit<MachineLayout, "cwd" | "checkoutPath"> = {
  installedSkills: NATIVE_SKILLS_PATH.INSTALLED,
  skillsUpload: NATIVE_SKILLS_PATH.UPLOAD,
  attachments: ATTACHMENT_DIRECTORY,
  sharedFiles: SHARED_FILES_DIRECTORY,
  claudeExecutable: undefined,
  codexExecutable: CODEX_PIN.LINK,
  cursorSdk: CURSOR_SDK_ENTRY,
  agyExecutable: undefined,
  codexHome: CODEX_PIN.HOME,
  linesRead: true,
  diskSessions: false,
  permissionModes: true,
  fetchesFiles: true,
  fileImages: true,
};

export function sandboxLayoutOf(agent: Agent): MachineLayout {
  return {
    ...SANDBOX_LAYOUT,
    ...(runsOnHostVm(agent) ? { claudeExecutable: CLAUDE_CODE_PIN.LINK } : undefined),
    cwd: agentCwdOf(agent),
    checkoutPath: ownFolderOf(agent),
  };
}

type LayoutFolders = Pick<MachineLayout, "cwd" | "checkoutPath">;

const RUNNER_SCRIPT = `${RUNNER_DIRECTORY}/${RUNNER_UNIT.BUNDLE}`;

const RUNNER_UPLOAD = `${SANDBOX_TEMP.FOLDER}/${SERVICE_TEMP.RUNNER_UPLOAD}`;

const RUNNER_UPLOAD_MODE = 0o644;

const NO_SKILLS: Effect.Effect<readonly SandboxFile[]> = Effect.succeed([]);

const RUNNER_UPLOADS = Object.values(RUNNER_UNIT).map((name) => `${RUNNER_UPLOAD}/${name}`);

const LINK_TOOLS_DIRECTORY = `if [ -d ${SANDBOX_TOOLS_DIRECTORY_BEFORE_RENAME} ] && [ ! -e ${SANDBOX_TOOLS_DIRECTORY} ] && [ ! -L ${SANDBOX_TOOLS_DIRECTORY} ]; then ln -s ${SANDBOX_TOOLS_DIRECTORY_BEFORE_RENAME} ${SANDBOX_TOOLS_DIRECTORY}; fi`;

const JOIN_DOCKER_GROUP = `if getent group docker > /dev/null && ! id -nG ${AGENT_USER} | grep -qw docker; then usermod -aG docker ${AGENT_USER}; fi`;

function sharedCheckout(path: string): string {
  return `if [ -d ${path}/.git ] && ! git -C ${path} config --get core.sharedRepository | grep -Fxq group; then git -C ${path} config core.sharedRepository group; fi`;
}

const CHECKOUT_AWAIT = {
  SECONDS: Duration.toSeconds(Duration.hours(6)),
  STEP_SECONDS: 1,
  IDENTITY_TRIES: 10,
} as const;

function checkoutAwaited(
  script: string,
  { folder, failedMark }: { readonly folder: string; readonly failedMark?: string },
): string {
  return [
    "waited=0",
    `until [ -e ${shellQuoted(`${folder}/.git`)} ]; do`,
    ...(failedMark === undefined
      ? []
      : [
          `  if [ -e ${shellQuoted(failedMark)} ]; then echo "the repository was not copied:"; cat ${shellQuoted(failedMark)}; exit 1; fi`,
        ]),
    `  if [ "$waited" -ge ${CHECKOUT_AWAIT.SECONDS} ]; then exit 1; fi`,
    `  sleep ${CHECKOUT_AWAIT.STEP_SECONDS}`,
    `  waited=$((waited + ${CHECKOUT_AWAIT.STEP_SECONDS}))`,
    "done",
    script,
  ].join("\n");
}

const identityAwaitedScript = (folder: string) =>
  checkoutAwaited(
    [
      "tries=0",
      'until bash -c "$1"; do',
      "  tries=$((tries + 1))",
      `  if [ "$tries" -ge ${CHECKOUT_AWAIT.IDENTITY_TRIES} ]; then exit 1; fi`,
      `  sleep ${CHECKOUT_AWAIT.STEP_SECONDS}`,
      "done",
    ].join("\n"),
    { folder },
  );

const identityCommand = (identity: CheckoutIdentity) =>
  agentUserCommand({
    command: "bash",
    args: ["-c", SANDBOX_IDENTITY_SCRIPT],
    env: checkoutIdentityEnv(identity),
  });

const RESTORE_IDENTITY_UNREAD = "the restored checkout's commit identity could not be read";

const READIED_MARK = "/var/lib/vespin/readied";

const READIED_PROBE: CommandAsk = {
  command: "sudo",
  args: ["-n", "sh", "-c", `${HOST_NAME_RESOLVED_FIRST}\ntest -e ${READIED_MARK}`],
};

const STANDING_HOST_NAME = {
  RESOLVED_ON_OPEN: "resolved on open",
  RESOLVED_WITH_PROBE: "resolved with probe",
} as const;

type StandingHostName = (typeof STANDING_HOST_NAME)[keyof typeof STANDING_HOST_NAME];

const RUNNER_DIGEST_LINE = /^([0-9a-f]{64}) [ *](.+)$/u;

function runnerDigestsIn(listing: string): RunnerDigests {
  const standing = new Map<string, string>();

  for (const line of listing.split("\n")) {
    const found = RUNNER_DIGEST_LINE.exec(line.trim());

    if (found?.[1] !== undefined && found[2] !== undefined) standing.set(found[2], found[1]);
  }

  return standing;
}

function runnerStanding(files: readonly ImageFile[], standing: RunnerDigests): boolean {
  return (
    files.length > 0 &&
    files.every(
      (file) =>
        standing.get(file.name) === createHash("sha256").update(file.contents).digest("hex"),
    )
  );
}

function runnerDigestOf(files: readonly ImageFile[]): string {
  const digest = createHash("sha256");

  for (const file of files) {
    digest.update(file.name).update("\0").update(file.contents).update("\0");
  }

  return digest.digest("hex");
}

function readiedPlaceOf(place: MachinePlace): SessionSandboxRunning {
  return { sessionId: place.session, instanceId: place.name, running: place.running };
}

const readiedRunnerIn = (place: MachinePlace) =>
  sessionSandboxReadiedRunner(readiedPlaceOf(place)).pipe(
    Effect.map(Option.getOrUndefined),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`A sandbox's readied runner was not read: ${failure._tag}`),
        undefined,
      ),
    ),
  );

const readiedRecorded = (place: MachinePlace, runner: string) =>
  recordSessionSandboxReadied(readiedPlaceOf(place), runner).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`A sandbox's readied runner was not recorded: ${failure._tag}`),
    ),
  );

const READIED_UNFORGOTTEN = "the sandbox's readied runner could not be forgotten";

const readiedForgotten = (session: string, name: string) =>
  forgetSessionSandboxReadied(session, name).pipe(
    Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: READIED_UNFORGOTTEN })),
  );

const checkoutRecorded = (place: MachinePlace) =>
  sessionSandboxCheckedOut(readiedPlaceOf(place)).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`A sandbox's finished checkout was not read: ${failure._tag}`),
        false,
      ),
    ),
  );

const checkedOutRecorded = (running: SessionSandboxRunning) =>
  recordSessionSandboxCheckedOut(running).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`A sandbox's finished checkout was not recorded: ${failure._tag}`),
    ),
  );

const CHECKOUT_UNFORGOTTEN = "the sandbox's finished checkout could not be forgotten";

const checkoutForgotten = (session: string, name: string) =>
  forgetSessionSandboxCheckedOut(session, name).pipe(
    Effect.mapError(
      () => new SandboxUnavailable({ retryable: true, detail: CHECKOUT_UNFORGOTTEN }),
    ),
  );

function readyScript(uploaded: boolean, { cwd, checkoutPath }: LayoutFolders): string {
  return [
    "set -euo pipefail",
    LINK_TOOLS_DIRECTORY,
    JOIN_DOCKER_GROUP,
    ...(uploaded
      ? [`install -o root -g root -m 0444 -t ${RUNNER_DIRECTORY} ${RUNNER_UPLOADS.join(" ")}`]
      : []),
    `rm -rf ${RUNNER_UPLOAD}`,
    `if [ -d ${NATIVE_SKILLS_PATH.UPLOAD} ]; then rm -rf ${NATIVE_SKILLS_PATH.INSTALLED} && mkdir -p $(dirname ${NATIVE_SKILLS_PATH.INSTALLED}) && mv ${NATIVE_SKILLS_PATH.UPLOAD} ${NATIVE_SKILLS_PATH.INSTALLED} && chown -R root:root ${NATIVE_SKILLS_PATH.INSTALLED} && chmod -R u=rwX,go=rX ${NATIVE_SKILLS_PATH.INSTALLED}; fi`,
    SAFE_DIRECTORY_DECLARED,
    sharedCheckout(checkoutPath),
    `sudo ${AGENT_USER_SUDO.join(" ")} -- mkdir -p ${cwd} ${checkoutPath}`,
    ...STATE_FOLDERS_MADE,
    `install -d -m 0755 $(dirname ${READIED_MARK}) && : > ${READIED_MARK}`,
  ].join("\n");
}

const SETUP_FOLDER = `${SANDBOX_TEMP.FOLDER}/${SERVICE_TEMP.SETUP}`;

const INSTALL_FILE = `${SETUP_FOLDER}/install.sh`;

const SETUP_RAN_MARK = `${DRIVE_STATE_FOLDER}/setup-ran`;

const { SETUP_LOG } = REPOSITORY_SANDBOX_CONTRACT.PATH;

function setupFileOf(index: number): string {
  return `${SETUP_FOLDER}/setup-${index}.sh`;
}

function setupRanMarkOf({ repository, folder }: RepositorySetup): string {
  return folder === REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT
    ? SETUP_RAN_MARK
    : `${SETUP_RAN_MARK}-${workspaceFolderOf(repository).replace("/", "+")}`;
}

function repositorySetupLines(
  setup: RepositorySetup,
  index: number,
  results: string,
): readonly string[] {
  const mark = shellQuoted(setupRanMarkOf(setup));
  const folder = shellQuoted(setup.folder);

  return [
    `if [ "$installed" -eq 0 ] && [ ! -e ${mark} ]; then`,
    `  echo ${shellQuoted(`--- setup script ${setup.repository}`)} >> ${SETUP_LOG}`,
    "  ran=0",
    "  (",
    checkoutAwaited(`cd ${folder} && exec bash -e -o pipefail ${setupFileOf(index)}`, {
      folder: setup.folder,
      failedMark: copyFailedMarkOf(setup.folder),
    }),
    `  ) >> ${SETUP_LOG} 2>&1 || ran=$?`,
    `  echo "${index} $ran" >> ${results}`,
    `  if [ "$ran" -eq 0 ]; then mkdir -p ${DRIVE_STATE_FOLDER} && : > ${mark}; else status=$ran; fi`,
    "fi",
  ];
}

function setupRunScript(
  repositories: readonly RepositorySetup[],
  preserved: readonly string[],
  results: string,
  awaited: string | undefined,
): string {
  const install = sudoCommand(["-n"], preserved, ["bash", "-e", "-o", "pipefail", INSTALL_FILE])
    .map(shellQuoted)
    .join(" ");

  return [
    GROUP_WRITES,
    `: > ${SETUP_LOG}`,
    "installed=0",
    ...(awaited !== undefined
      ? [
          "(",
          checkoutAwaited(":", {
            folder: awaited,
            failedMark: copyFailedMarkOf(awaited),
          }),
          ") > /dev/null || :",
        ]
      : []),
    `if [ -f ${INSTALL_FILE} ]; then echo "--- install script" >> ${SETUP_LOG}; (cd ${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE} && ${install}) >> ${SETUP_LOG} 2>&1 || installed=$?; echo "${CLOUD_SETUP_SCRIPT.INSTALL} $installed" >> ${results}; fi`,
    "status=$installed",
    ...repositories.flatMap((setup, index) => repositorySetupLines(setup, index, results)),
    `echo "--- exit $status" >> ${SETUP_LOG}`,
    'exit "$status"',
  ].join("\n");
}

const IDENTITY_RECORD_WAIT = Duration.minutes(3);

const workspaceVcpusOf = (
  agent: Agent,
  unchosen: SandboxVcpus,
): Effect.Effect<SandboxVcpus | undefined, never, DatabaseServices> =>
  readWorkspaceSandboxVcpus(agent.organizationId, unchosen).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`an agent's sandbox size was not read: ${failure._tag}`),
        undefined,
      ),
    ),
  );

function seedStillBuilding(minutes: number): string {
  return `the workspace's seed is still building (started ${minutes} min ago) on the sandbox provider's last machine; the turn starts once it finishes`;
}

const SEED_BUILDER_UNREAD =
  "the workspace's seed builder could not be read while the sandbox provider's machines are all in use; the turn tries again";

const seedBuildAwaited = (api: SandboxService, agent: Agent, refused: SandboxPlanLimit) =>
  Effect.gen(function* () {
    const builder = yield* seedBuilderLiveSince(agent.organizationId).pipe(
      Effect.provideService(Sandbox, api),
      Effect.tapError((failure) =>
        Effect.logWarning(`a turn's seed builder lookup failed: ${failure._tag}`),
      ),
      Effect.mapError(
        () => new SandboxUnavailable({ retryable: true, detail: SEED_BUILDER_UNREAD }),
      ),
    );

    if (Option.isNone(builder)) return yield* refused;
    const startedAt = builder.value.getTime();
    const now = yield* DateTime.nowAsDate;

    yield* pushQueuedPickup(
      { userId: agent.userId, conversationId: agent.conversationId },
      new Date(startedAt + Duration.toMillis(DRIVE_BUILD_LIMIT)),
    ).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`a turn waiting on the seed build kept its pickup: ${failure._tag}`),
      ),
    );

    return yield* new SandboxUnavailable({
      retryable: true,
      detail: seedStillBuilding(
        Math.floor(Duration.toMinutes(Duration.millis(now.getTime() - startedAt))),
      ),
    });
  });

const NOT_READIED = "the sandbox could not be readied for the agent's runner";

const AGENT_FILES_NOT_WRITTEN = "the agent's files could not be written";

export interface SandboxMachineOptions {
  readonly run: SandboxRunner;
}

const runningOfSession = Brand.nominal<MachineRunning>();
const nameOfSandbox = Brand.nominal<MachineName>();

function sandboxPlace(session: string, name: string, sandboxSessionId: string): MachinePlace {
  return {
    machine: AGENT_MACHINE.VERCEL,
    session,
    name: nameOfSandbox(name),
    running: runningOfSession(sandboxSessionId),
  };
}

const CREATED_FROM = {
  SOURCE: "source",
  WORKSPACE: "workspace",
  IMAGE: "image",
  SAVED: "saved",
} as const;

type CreatedFrom = (typeof CREATED_FROM)[keyof typeof CREATED_FROM];

const FALLS_BACK: ReadonlySet<CreatedFrom> = new Set([CREATED_FROM.SOURCE, CREATED_FROM.WORKSPACE]);

const LAUNCH_PATH_OF = {
  [CREATED_FROM.SOURCE]: LAUNCH_PATH.SOURCE_SNAPSHOT,
  [CREATED_FROM.WORKSPACE]: LAUNCH_PATH.WORKSPACE_DRIVE,
  [CREATED_FROM.IMAGE]: LAUNCH_PATH.IMAGE,
  [CREATED_FROM.SAVED]: LAUNCH_PATH.RESUMED,
} as const satisfies Record<CreatedFrom, LaunchPath>;

interface HostSeedDrive {
  readonly fork: { readonly base: string };
  readonly at: string;
}

interface CreateAttempt {
  readonly from: CreatedFrom;
  readonly snapshot: AgentSnapshotSource | undefined;
  readonly savedAs?: string;
  readonly drive?: HostSeedDrive;
  readonly whenGone?: Effect.Effect<void, never, DatabaseServices>;
}

const FROM_IMAGE: CreateAttempt = { from: CREATED_FROM.IMAGE, snapshot: undefined };

function snapshotUnusable(failure: { readonly _tag: string }): boolean {
  return Predicate.isTagged(failure, "SnapshotGone") || Predicate.isTagged(failure, "SandboxGone");
}

interface AgentCheckoutReads {
  readonly agent: WithRepository<Agent>;
  readonly read: AgentRepositoryRead;
}

interface BoxBoot {
  readonly runner: readonly ImageFile[];
  readonly skills: readonly SandboxFile[];
  readonly setup: SandboxSetup | undefined;
  readonly credentials: readonly RepositoryCredential[];
  readonly identity: CheckoutIdentity | undefined;
}

function runnerFilesOf(runner: readonly ImageFile[]): readonly SandboxFile[] {
  return runner.map((file) => ({
    path: `${RUNNER_UPLOAD}/${file.name}`,
    contents: file.contents,
    mode: RUNNER_UPLOAD_MODE,
  }));
}

function setupFilesOf(setup: SandboxSetup | undefined): readonly SandboxFile[] {
  const encoder = new TextEncoder();

  return [
    { path: INSTALL_FILE, script: setup?.install },
    ...(setup?.repositories ?? []).map(({ script }, index) => ({
      path: setupFileOf(index),
      script,
    })),
  ].flatMap(({ path, script }) =>
    script === undefined ? [] : [{ path, contents: encoder.encode(script), mode: 0o644 }],
  );
}

function checkoutSourceOf(attempt: CreateAttempt, read: AgentRepositoryRead): CheckoutSource {
  if (attempt.from === CREATED_FROM.IMAGE) return { kind: CHECKOUT_SOURCE.ORIGIN };

  if (attempt.from !== CREATED_FROM.WORKSPACE) return { kind: CHECKOUT_SOURCE.SNAPSHOT };
  const folder = workspaceFolderOf(read.fullName);

  return {
    kind: CHECKOUT_SOURCE.WORKSPACE,
    folder,
    heldAt: attempt.drive === undefined ? folder : `${attempt.drive.at}/${folder}`,
  };
}

function markOf(record: AgentRunnerRecord): RunnerMark {
  return {
    firstSequence: record.firstSequence,
    ...(record.fingerprint !== null && { fingerprint: record.fingerprint }),
    ...(record.permissionMode !== null && { permissionMode: record.permissionMode }),
    linesRead: true,
  };
}

function storedRecord(
  name: string,
  agentId: string,
  record: RunnerRecord,
): AgentRunnerRecordWrite | undefined {
  if (record.kind === RUNNER_RECORD.NONE) return undefined;
  const mark = record.kind === RUNNER_RECORD.LAUNCHED ? record.mark : record.runner.mark;
  const runner = record.kind === RUNNER_RECORD.RUNNING ? record.runner.handle : undefined;

  return {
    agentId,
    sandboxName: name,
    firstSequence: mark.firstSequence,
    fingerprint: mark.fingerprint ?? null,
    permissionMode: mark.permissionMode ?? null,
    sandboxSessionId: runner?.running ?? null,
    ...(runner !== undefined && { commandId: runner.command }),
  };
}

function recordedIn(
  place: {
    readonly session: string;
    readonly name: string;
    readonly userId: string;
    readonly agentId: string;
  },
  record: RunnerRecord,
) {
  const stored = storedRecord(place.name, place.agentId, record);

  return stored === undefined
    ? forgetAgentRunnerRecord(place.userId, place.session, place.name)
    : writeAgentRunnerRecord(place.userId, place.session, stored);
}

function absenceIn(state: SandboxState, running: string): RunnerAbsence | undefined {
  switch (state.kind) {
    case SANDBOX_KNOWN.UNKNOWN:
      return RUNNER_ABSENCE.SANDBOX_UNKNOWN;
    case SANDBOX_KNOWN.DOWN:
      return state.cause === DOWN_CAUSE.FAILED
        ? RUNNER_ABSENCE.SANDBOX_FAILED
        : RUNNER_ABSENCE.SANDBOX_DOWN;
    case SANDBOX_KNOWN.UP:
      if (state.starting) return RUNNER_ABSENCE.SANDBOX_STARTING;

      return state.running === running ? undefined : RUNNER_ABSENCE.SANDBOX_RESTARTED;
  }
}

function runnerInSession(
  session: string,
  sandbox: AgentSandbox,
  record: AgentRunnerRecord | undefined,
  keepsRunner: boolean,
): Pick<FoundPlace, "runner" | "runnerAbsence" | "frozen"> {
  if (record === undefined || record.sandboxSessionId === null || record.commandId === null) {
    return { runner: undefined, runnerAbsence: RUNNER_ABSENCE.UNRECORDED };
  }

  const recorded: RecordedRunner = {
    handle: {
      ...sandboxPlace(session, sandbox.name, record.sandboxSessionId),
      command: record.commandId,
    },
    mark: markOf(record),
  };

  const runnerAbsence = absenceIn(sandbox.state, record.sandboxSessionId);

  if (runnerAbsence === undefined) return { runner: recorded };

  return {
    runner: undefined,
    runnerAbsence,
    frozen: keepsRunner && isAwaitingResume(sandbox.state) ? recorded : undefined,
  };
}

interface KeptPlace {
  readonly userId: string;
  readonly sandbox: AgentSandbox;
}

function foundOf(
  userId: string,
  session: string,
  sandbox: AgentSandbox,
  record: Option.Option<AgentRunnerRecord>,
  keepsRunner: boolean,
): FoundPlace {
  const own = Option.getOrUndefined(
    Option.filter(record, (each) => each.sandboxName === sandbox.name),
  );

  const serving = servingSession(sandbox.state);

  const running = serving === undefined ? undefined : sandboxPlace(session, sandbox.name, serving);

  const kept: KeptPlace = { userId, sandbox };

  return {
    machine: AGENT_MACHINE.VERCEL,
    session,
    agentId: sandbox.agentId,
    name: nameOfSandbox(sandbox.name),
    running,
    ended: hasEnded(sandbox.state),
    pauseKeepsRunner: keepsRunner,
    ...runnerInSession(session, sandbox, own, keepsRunner),
    launch: own === undefined ? undefined : markOf(own),
    // SAFETY: what is kept is this machine's own to read back in `discard` and `resume`; no caller reads it.
    kept: kept as KeptPlace & MachineKept,
    ...(sandbox.provider === undefined ? undefined : { sandboxProvider: sandbox.provider }),
  };
}

function keptOf(found: FoundPlace): KeptPlace {
  // SAFETY: a place this machine found keeps what `foundOf` kept.
  return found.kept as MachineKept & KeptPlace;
}

const AGENT_HOME = `/home/${AGENT_USER}`;

const HOME_STAGING_FOLDER = SANDBOX_TEMP.FOLDER;

const HOME_STAGING_PREFIX = SERVICE_TEMP.HOME_PREFIX;

const HOME_STAGING_STALE_MINUTES = 10;

const HOME_STAGING_MODE = 0o640;

const HOME_FILE_ACTION = { WRITE: "write", REMOVE: "remove" } as const;

const HOME_FRESH_PREFIX = ".vespin-home.";

const HOME_NOT_STAGED_EXIT = 3;

const HOME_OUTSIDE_EXIT = 4;

const HOME_COPY_SCRIPT = [
  "set -eu",
  "umask 077",
  'home="$1"; staging="$2"; mode="$3"; shift 3',
  'within="$(realpath -m -- "$home")"',
  'fresh=""',
  'unstaged() { [ -z "$fresh" ] || rm -f -- "$fresh"; }',
  "trap unstaged EXIT",
  'trap "exit 1" HUP INT TERM',
  "swept() {",
  `  for stale in "$1/${HOME_FRESH_PREFIX}"*; do`,
  '    [ -e "$stale" ] || continue',
  `    owner="\${stale#"$1/${HOME_FRESH_PREFIX}"}"; owner="\${owner%%.*}"`,
  '    case "$owner" in "" | *[!0-9]*) ;; *) if kill -0 "$owner" 2>/dev/null; then continue; fi ;; esac',
  '    rm -f -- "$stale"',
  "  done",
  "}",
  "index=0",
  'while [ "$#" -gt 0 ]; do',
  '  action="$1"; target="$home/$2"; shift 2',
  '  folder="$(dirname -- "$target")"',
  `  case "$(realpath -m -- "$folder")/" in "$within"/*) ;; *) exit ${HOME_OUTSIDE_EXIT} ;; esac`,
  '  case "$action" in',
  `    ${HOME_FILE_ACTION.WRITE})`,
  `      [ -f "$staging/$index" ] && [ -r "$staging/$index" ] || exit ${HOME_NOT_STAGED_EXIT}`,
  '      mkdir -p -- "$folder"',
  '      swept "$folder"',
  `      fresh="$(mktemp -- "$folder/${HOME_FRESH_PREFIX}$$.XXXXXX")"`,
  '      cat -- "$staging/$index" > "$fresh"',
  '      chmod "$mode" -- "$fresh"',
  '      mv -fT -- "$fresh" "$target"',
  '      fresh=""',
  "      ;;",
  `    ${HOME_FILE_ACTION.REMOVE}) rm -f -- "$target" ;;`,
  `    *) exit ${HOME_NOT_STAGED_EXIT} ;;`,
  "  esac",
  "  index=$((index + 1))",
  "done",
].join("\n");

const HOME_FILE_VARIABLE = "VESPIN_HOME_FILE_";

const HOME_WRITE_SCRIPT = [
  'staging="$1"; root="$2"; mode="$3"; shift 3',
  "held=()",
  `for name in "\${!${HOME_FILE_VARIABLE}@}"; do held[\${name#${HOME_FILE_VARIABLE}}]="\${!name}"; unset "$name"; done`,
  'mkdir -p -- "$staging"',
  'for index in "${!held[@]}"; do (umask 077; printf %s "${held[$index]}" > "$staging/$index") || exit 1; done',
  `sudo -n find "$(dirname -- "$staging")" -mindepth 1 -maxdepth 1 -name "${HOME_STAGING_PREFIX}*" -mmin +${HOME_STAGING_STALE_MINUTES} ! -path "$staging" -exec rm -rf -- {} + || true`,
  `sudo -n chown -R ${AGENT_USER}:${AGENT_USER} -- "$staging"`,
  'sudo -n chmod 0700 -- "$staging"',
  `sudo -n -u ${AGENT_USER} sh -c '${HOME_COPY_SCRIPT}' home-copy "$root" "$staging" "$mode" "$@"`,
  "copied=$?",
  'sudo -n rm -rf -- "$staging"',
  'exit "$copied"',
].join("\n");

const HOME_COPY_STDERR_CHARS = 500;

interface AgentFile {
  readonly path: string;
  readonly contents: Uint8Array | undefined;
}

function homeFileContents(file: HomeFile): Uint8Array | undefined {
  return file.contents === undefined
    ? undefined
    : new TextEncoder().encode(Redacted.value(file.contents));
}

function homeFileSecrets(files: readonly HomeFile[]) {
  return secretEnv(
    Object.fromEntries(
      files.flatMap((file, index) =>
        file.contents === undefined
          ? []
          : [[`${HOME_FILE_VARIABLE}${index}`, Redacted.value(file.contents)]],
      ),
    ),
  );
}

function stagedHomeFiles(staging: string, files: readonly AgentFile[]): readonly SandboxFile[] {
  return files.flatMap((file, index) =>
    file.contents === undefined
      ? []
      : [{ path: `${staging}/${index}`, contents: file.contents, mode: HOME_STAGING_MODE }],
  );
}

function homeWriteArgs(
  staging: string,
  root: string,
  mode: number,
  files: readonly AgentFile[],
): readonly string[] {
  return [
    "-c",
    HOME_WRITE_SCRIPT,
    "home-write",
    staging,
    root,
    mode.toString(8),
    ...files.flatMap((file) => [
      file.contents === undefined ? HOME_FILE_ACTION.REMOVE : HOME_FILE_ACTION.WRITE,
      file.path,
    ]),
  ];
}

const agentFilesWritten = (
  api: SandboxService,
  place: SandboxRunning,
  stagingFolder: string,
  mode: number,
  files: readonly AgentFile[],
  stagedBy: SandboxService["writeFiles"],
  writtenBy: (write: (root: string) => CommandAsk) => Effect.Effect<CommandRun, SandboxError>,
) =>
  Effect.gen(function* () {
    if (files.length === 0) return;
    const staging = `${stagingFolder}/${HOME_STAGING_PREFIX}${randomUUID()}`;

    const staged = stagedHomeFiles(staging, files);

    const written = Effect.gen(function* () {
      if (staged.length > 0) yield* stagedBy(place, staged);

      const ran = yield* writtenBy((root) => ({
        command: "bash",
        args: homeWriteArgs(staging, root, mode, files),
      }));

      if (ran.exitCode === 0) return;
      yield* Effect.logWarning(
        `The agent's files were not written: exit ${ran.exitCode}, stderr: ${scrubbedOutput(ran.stderr).slice(-HOME_COPY_STDERR_CHARS)}`,
      );

      return yield* new SandboxUnavailable({ detail: AGENT_FILES_NOT_WRITTEN });
    });

    yield* written.pipe(
      Effect.onError(() =>
        Effect.ignore(
          api.run(place, { command: "sudo", args: ["-n", "rm", "-rf", "--", staging] }),
        ),
      ),
    );
  });

const homeFilesWritten = (api: SandboxService, place: SandboxRunning, files: readonly HomeFile[]) =>
  agentFilesWritten(
    api,
    place,
    credentialStagingFolder(api),
    HOME_FILE_MODE,
    files.map((file) => ({ path: file.path, contents: homeFileContents(file) })),
    api.gitCredential === SANDBOX_GIT_CREDENTIAL.HEADER_FILE ? api.writeFiles : () => Effect.void,
    (write) =>
      ranWithCredentialFolder(api, place, (folder) => ({
        ...write(folder.agentHome),
        env: folder.inMemory ? folder.opened(homeFileSecrets(files)) : {},
      })),
  );

const claimsOf = ({ session, name, running }: MachinePlace) => ({ session, name, running });

const githubCredentialsWritten = <E, R>(
  api: SandboxService,
  place: MachinePlace,
  credentials: Effect.Effect<readonly RepositoryCredential[], E, R>,
) =>
  api.gitCredential === SANDBOX_GIT_CREDENTIAL.HEADER_FILE
    ? credentials.pipe(
        Effect.flatMap((held) => boxCredentials(claimsOf(place), held)),
        Effect.flatMap((held) => homeFilesWritten(api, place, githubHeaderFiles(held))),
      )
    : Effect.void;

const boxEnv = (
  api: SandboxService,
  place: MachinePlace,
  { userId, agentId }: { readonly userId: string; readonly agentId: string },
) =>
  Effect.gen(function* () {
    if (api.gitCredential !== SANDBOX_GIT_CREDENTIAL.HELPER) return undefined;
    const agent = yield* readAgent(userId, agentId);

    return yield* boxGitEnv(claimsOf(place), Option.getOrUndefined(agent));
  });

const READ_COPY_PREFIX = `${SANDBOX_TEMP.FOLDER}/${SERVICE_TEMP.READ_PREFIX}`;

const READ_COPY_EXIT = { NO_FILE: 3 } as const;

const READ_COPY_SCRIPT = [
  `[ -f "$1" ] || exit ${READ_COPY_EXIT.NO_FILE}`,
  'umask 0022; head -c "$2" -- "$1" > "$3"',
].join("\n");

const agentFileRead = (
  api: SandboxService,
  running: SandboxRunning,
  path: string,
  maxBytes: number,
) => {
  const copy = `${READ_COPY_PREFIX}${randomUUID()}`;

  return Effect.gen(function* () {
    const { exitCode } = yield* api.run(
      running,
      agentUserCommand({
        command: "bash",
        args: ["-c", READ_COPY_SCRIPT, "read-copy", path, String(maxBytes), copy],
      }),
    );

    if (exitCode === READ_COPY_EXIT.NO_FILE) return undefined;

    if (exitCode !== 0) {
      return yield* new SandboxUnavailable({
        detail: `the agent's file could not be copied to be read (exit ${exitCode})`,
      });
    }

    return yield* api.readFile(running, copy, maxBytes);
  }).pipe(
    Effect.ensuring(
      api
        .run(running, agentUserCommand({ command: "rm", args: ["-f", "--", copy] }))
        .pipe(Effect.ignore),
    ),
  );
};

function lifecycleOver(
  api: SandboxService,
  context: Context.Context<DatabaseServices | SandboxRegistry>,
): MachineLifecycle {
  const runningSession = (sessionId: string) =>
    Effect.gen(function* () {
      const up = yield* Effect.provideContext(agentSandboxOf(api, sessionId), context);

      if (up?.state.kind !== SANDBOX_KNOWN.UP || up.state.running === undefined) {
        return yield* new SandboxUnavailable({});
      }

      if (yield* Effect.provideContext(snapshotTakingStands(api, sessionId), context)) {
        return yield* new SandboxUnavailable({});
      }

      return { name: up.name, running: up.state.running } satisfies SandboxRunning;
    });

  const tombstoneStaged = (keys: readonly string[], ttlSeconds: number) =>
    tombstoneUnwrittenUploads([{ id: randomUUID(), keys }], ttlSeconds).pipe(
      Effect.provide(context),
      Effect.as(true),
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => false),
    );

  const fetchedStagedFiles = (
    place: SandboxRunning,
    files: readonly SandboxFile[],
    root: string,
    asAgentUser: boolean,
  ) =>
    Effect.map(
      withStagedFiles(
        files,
        (staged) =>
          Effect.flatMap(fileFetches(staged), (fetches) =>
            fetchesMissed(fetches, (fetch) => {
              const ask = fetchFileAsk(fetch, root);

              return ask === undefined
                ? Effect.succeed(false)
                : Effect.map(
                    api.run(place, asAgentUser ? agentUserCommand(ask) : ask),
                    fileFetched,
                  );
            }),
          ),
        tombstoneStaged,
      ),
      Option.getOrElse(() => files.map((file) => file.path)),
    );

  const stagedToTemp = (place: SandboxRunning, files: readonly SandboxFile[]) =>
    Effect.gen(function* () {
      const missed = yield* fetchedStagedFiles(place, files, HOME_STAGING_FOLDER, false).pipe(
        Effect.catchTag("BlobStoreFailure", (failure) =>
          Effect.andThen(
            isBlobStoreUnconfigured(failure) ? Effect.void : logBlobStoreFailure(failure),
            Effect.succeed(files.map((file) => file.path)),
          ),
        ),
      );

      if (missed.length === 0) return;
      const missedSet = new Set(missed);
      const fallback = files.filter((file) => missedSet.has(file.path));

      if (fallback.length > 0) yield* api.writeFiles(place, fallback);
    });

  return {
    findPlace: (userId, session) =>
      Effect.map(
        Effect.all([agentSandboxOf(api, session), readAgentRunnerRecord(userId, session)], {
          concurrency: "unbounded",
        }),
        ([sandbox, record]) =>
          Option.map(Option.fromNullishOr(sandbox), (found) =>
            foundOf(userId, session, found, record, api.capabilities.pauseKeepsMemory),
          ),
      ),

    recordRunner: recordedIn,

    writeGitHubCredentials: (place, credentials) =>
      githubCredentialsWritten(api, place, credentials),

    wake: (found) =>
      Effect.asVoid(Effect.provideContext(pausedResumed(api, found.session), context)).pipe(
        Effect.withSpan("web/wakeFrozenRunner"),
      ),

    stop: (place) => Effect.provideContext(putAwaySandbox(api, place), context),

    discard: (found) =>
      withSessionClaim(
        found.session,
        Effect.gen(function* () {
          yield* api.delete(found.name);
          yield* ownDriveReleased(api, found.name);
          yield* recordedSandboxDiscarded(found.name);
          yield* forgetAgentRunnerRecord(keptOf(found).userId, found.session, found.name);
          const recorded = yield* recordedSandboxName(found.session);

          if (recorded !== undefined && recorded !== found.name) {
            yield* api.delete(recorded);
            yield* ownDriveReleased(api, recorded);
          }

          yield* discardedSessionForgotten(api, found.session, recorded ?? found.name);

          if (found.agentId !== undefined) yield* startSnapshotReleased(api, found.agentId);
        }),
      ).pipe(
        Effect.mapError(sandboxErrorOfClaimed),
        Effect.provideService(SandboxRegistry, Context.get(context, SandboxRegistry)),
      ),

    writeFiles: (place, files) => api.writeFiles(place, files),

    writeHomeFiles: (place, files) => homeFilesWritten(api, place, files),

    fetchFiles: (place, files) =>
      Effect.flatMap(fileFetches(files), (fetches) =>
        fetchesMissed(fetches, (fetch) => {
          const ask = fetchFileAsk(fetch, REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE);

          return ask === undefined
            ? Effect.succeed(false)
            : Effect.map(api.run(place, agentUserCommand(ask)), fileFetched);
        }),
      ),

    writeLine: () => Effect.die(new Error("a sandbox's runner reads its lines from the service")),

    wrote: () => Effect.succeed(false),

    runnerExit: (handle, within) => api.commandExit(handle, handle.command, within),

    kill: (handle) => api.kill(handle, handle.command),

    onSession: (session) =>
      Effect.succeed({
        readFile: (path, bound) =>
          Effect.flatMap(runningSession(session), (running) =>
            agentFileRead(api, running, path, bound + 1),
          ),

        checkoutPath: Effect.map(
          Effect.provideContext(foldersOfSession(session), context),
          ownFolderOf,
        ),

        writeFile: (file) =>
          Effect.gen(function* () {
            const running = yield* runningSession(session);
            const path = `${ATTACHMENT_DIRECTORY}/${file.name}`;

            const missed = yield* fetchedStagedFiles(
              running,
              [{ path, contents: file.contents, mode: ATTACHMENT_FILE_MODE }],
              ATTACHMENT_DIRECTORY,
              true,
            ).pipe(
              Effect.catchTag("BlobStoreFailure", (failure) =>
                Effect.andThen(
                  isBlobStoreUnconfigured(failure) ? Effect.void : logBlobStoreFailure(failure),
                  Effect.succeed([path]),
                ),
              ),
            );

            if (missed.length > 0) {
              yield* agentFilesWritten(
                api,
                running,
                HOME_STAGING_FOLDER,
                ATTACHMENT_FILE_MODE,
                [{ path: file.name, contents: file.contents }],
                api.writeFiles,
                (write) => api.run(running, write(ATTACHMENT_DIRECTORY)),
              );
            }

            return path;
          }),

        renderRecordingGif: (options) =>
          Effect.flatMap(runningSession(session), (running) =>
            Effect.gen(function* () {
              const safeExt = options.extension.replace(/[^a-z0-9]/giu, "") || "webm";
              const tempPath = `/tmp/vespin-gif-${crypto.randomUUID()}.${safeExt}`;

              return yield* Effect.gen(function* () {
                yield* stagedToTemp(running, [
                  { path: tempPath, contents: options.bytes, mode: ATTACHMENT_FILE_MODE },
                ]);
                const run = yield* api.run(running, burnRecordingGifAsk(tempPath, options.marks));

                return burnedGifOf(run);
              }).pipe(
                Effect.ensuring(
                  api.run(running, { command: "rm", args: ["-f", tempPath] }).pipe(Effect.ignore),
                ),
              );
            }),
          ),

        renderComparison: (options) =>
          Effect.flatMap(runningSession(session), (running) =>
            Effect.gen(function* () {
              const id = crypto.randomUUID();
              const beforeExt = options.beforeExtension.replace(/[^a-z0-9]/giu, "") || "webm";
              const afterExt = options.afterExtension.replace(/[^a-z0-9]/giu, "") || "webm";
              const beforePath = `/tmp/vespin-cmp-before-${id}.${beforeExt}`;
              const afterPath = `/tmp/vespin-cmp-after-${id}.${afterExt}`;
              const outPath = `/tmp/vespin-cmp-out-${id}.mp4`;
              const previewPath = `/tmp/vespin-cmp-preview-${id}.gif`;

              return yield* Effect.gen(function* () {
                yield* stagedToTemp(running, [
                  { path: beforePath, contents: options.beforeBytes, mode: ATTACHMENT_FILE_MODE },
                  { path: afterPath, contents: options.afterBytes, mode: ATTACHMENT_FILE_MODE },
                ]);

                const sizes = burnedComparisonSizesOf(
                  yield* api.run(
                    running,
                    burnComparisonAsk(
                      beforePath,
                      afterPath,
                      {
                        beforeMarks: options.beforeMarks,
                        afterMarks: options.afterMarks,
                        beforeLabel: options.beforeLabel,
                        afterLabel: options.afterLabel,
                      },
                      outPath,
                      previewPath,
                    ),
                  ),
                );

                if (sizes === undefined) return undefined;
                const video = yield* api.readFile(running, outPath, MAX_MEDIA_FILE_BYTES + 1);

                if (video?.byteLength !== sizes.video || !streamableMp4(video)) return undefined;

                const preview =
                  sizes.preview === 0
                    ? undefined
                    : validBurnedGifBytes(
                        yield* api
                          .readFile(running, previewPath, BURN_LAYOUT.GIF_MAX_BYTES + 1)
                          .pipe(Effect.orElseSucceed(() => undefined)),
                        sizes.preview,
                      );

                return { video, preview };
              }).pipe(
                Effect.ensuring(
                  api
                    .run(running, {
                      command: "rm",
                      args: ["-f", beforePath, afterPath, outPath, previewPath],
                    })
                    .pipe(Effect.ignore),
                ),
              );
            }),
          ),

        selfUpload: Effect.succeed({
          probe: (path, headBytes) =>
            Effect.flatMap(runningSession(session), (running) =>
              Effect.map(api.run(running, probeFileAsk(path, headBytes)), fileProbeOf),
            ),
          upload: (path, upload) =>
            Effect.flatMap(runningSession(session), (running) =>
              Effect.asVoid(api.run(running, uploadFileAsk(path, upload))),
            ),
          uploadPhoneCopy: (path, kind, upload) =>
            Effect.flatMap(runningSession(session), (running) =>
              Effect.map(
                api.run(
                  running,
                  kind === PHONE_COPY.VIDEO
                    ? phoneVideoUploadAsk(path, upload)
                    : phoneAudioUploadAsk(path, upload),
                ),
                copyUploaded,
              ),
            ),
          uploadBurnedVideo: (path, marks, upload) =>
            Effect.flatMap(runningSession(session), (running) =>
              Effect.map(
                api.run(running, burnRecordingMp4UploadAsk(path, marks, upload)),
                copyUploaded,
              ),
            ),
          uploadBurnedComparisonVideo: (options, upload) =>
            Effect.flatMap(runningSession(session), (running) =>
              Effect.map(
                api.run(
                  running,
                  burnComparisonMp4UploadAsk(
                    options.beforePath,
                    options.afterPath,
                    {
                      beforeMarks: options.beforeMarks,
                      afterMarks: options.afterMarks,
                      beforeLabel: options.beforeLabel,
                      afterLabel: options.afterLabel,
                    },
                    upload,
                  ),
                ),
                copyUploaded,
              ),
            ),
        }),
      }),
  };
}

type PlacedMachine = Pick<
  AgentMachineService,
  "open" | "resume" | "checkOutMissing" | "launchRunner"
>;

function machineOver(
  api: SandboxService,
  run: SandboxRunner,
  context: Context.Context<DatabaseServices | SandboxRegistry>,
): PlacedMachine {
  const checkoutIn = (sandbox: SandboxRunning) => repositorySandboxOver(api, sandbox, run);

  const runningOf = (opened: OpenedSandbox) => ({
    name: opened.name,
    running: opened.running,
  });

  const setUp = (
    agent: Agent,
    opened: MachinePlace,
    setup: SandboxSetup | undefined,
    github?: RepositoryCredential,
    landed?: { readonly awaitsCheckout: boolean },
  ) =>
    Effect.gen(function* () {
      if (setup === undefined) return;
      const ranAt = yield* DateTime.nowAsDate;

      const [credential] = yield* boxCredentials(
        claimsOf(opened),
        github === undefined ? [] : [github],
      );

      const held = githubCommandEnv(credential);
      const results = setupResultsFile();

      if (landed === undefined) yield* api.writeFiles(opened, setupFilesOf(setup));

      const script = setupRunScript(
        setup.repositories,
        held.names,
        results,
        landed?.awaitsCheckout === true ? ownFolderOf(agent) : undefined,
      );

      const commandId = yield* api.start(
        opened,
        withCredentialFolder(api, (folder) => ({
          command: "bash",
          args: ["-c", script],
          cwd: ownFolderOf(agent),
          env: { ...setup.environment, ...folder.opened(held) },
          user: AGENT_USER,
        })),
      );

      yield* agentSetupRecorded({
        agentId: agent.id,
        organizationId: agent.organizationId,
        sessionId: opened.session,
        running: opened.running,
        commandId,
        results,
        ranAt: ranAt.getTime(),
        repositories: setup.repositories.map(({ repository }) => repository),
        recorded: 0,
        done: false,
      });
    }).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`A sandbox's cloud setup did not start: ${failure._tag}`),
      ),
      Effect.withSpan("web/sandboxSetup"),
    );

  const workspaceHanded = (opened: SandboxRunning, handover: CommandAsk) =>
    Effect.flatMap(api.run(opened, handover), (ran) =>
      Effect.andThen(
        hostNameWarned(ran),
        ran.exitCode === 0
          ? Effect.as(handoverWarned(ran), runnerDigestsIn(ran.stdout))
          : Effect.fail(new CheckoutRefused({ reason: REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE })),
      ),
    );

  const bootstrapped = (
    agent: Agent,
    checkout: AgentCheckoutReads | undefined,
    attempt: CreateAttempt,
    opened: MachinePlace,
    boot: BoxBoot,
    cloning: boolean,
  ) =>
    Effect.gen(function* () {
      const id = randomUUID();
      const homeStaging = `${HOME_STAGING_FOLDER}/${HOME_STAGING_PREFIX}${id}`;

      const credential =
        api.gitCredential === SANDBOX_GIT_CREDENTIAL.HEADER_FILE
          ? githubHeaderFiles(yield* boxCredentials(claimsOf(opened), boot.credentials)).map(
              (file) => ({
                path: file.path,
                contents: homeFileContents(file),
              }),
            )
          : [];

      const cloned =
        checkout === undefined || boot.identity === undefined || cloning
          ? undefined
          : {
              env: cloneCommandEnv(
                yield* boxCredentials(claimsOf(opened), [repositoryCredentialOf(checkout.read)]),
              ),
              script: bootCheckoutScript(
                agentBootCheckout(
                  checkout.agent,
                  checkout.read,
                  boot.identity,
                  checkoutSourceOf(attempt, checkout.read),
                ),
              ),
            };

      const identifying = boot.identity === undefined ? undefined : identityCommand(boot.identity);

      const bootstrap = bootstrapFile(id, [
        { stage: BOOT_STAGE.HANDOVER, command: ["bash", "-c", NEW_BOX_HANDOVER_SCRIPT] },
        ...(cloned === undefined
          ? []
          : [
              {
                stage: BOOT_STAGE.CHECKOUT,
                command: checkoutCommand(cloned.script, cloned.env.names),
              },
            ]),
        ...(identifying === undefined
          ? []
          : [{ stage: BOOT_STAGE.IDENTITY, command: [identifying.command, ...identifying.args] }]),
        ...(credential.length === 0
          ? []
          : [
              {
                stage: BOOT_STAGE.CREDENTIAL,
                command: [
                  "bash",
                  ...homeWriteArgs(homeStaging, AGENT_HOME, HOME_FILE_MODE, credential),
                ],
              },
            ]),
        {
          stage: BOOT_STAGE.READY,
          command: ["bash", "-c", readyScript(true, sandboxLayoutOf(agent))],
        },
      ]);

      const landing = yield* api
        .stageFiles(opened, [
          bootstrap,
          ...runnerFilesOf(boot.runner),
          ...boot.skills,
          ...setupFilesOf(boot.setup),
          ...stagedHomeFiles(homeStaging, credential),
        ])
        .pipe(
          launchStepTimed(
            boot.skills.length === 0
              ? LAUNCH_STEP.RUNNER_UPLOAD
              : LAUNCH_STEP.RUNNER_AND_SKILLS_UPLOAD,
          ),
        );

      const ran = yield* ranWithCredentialFolder(api, opened, (folder) => ({
        ...landedThenRoot(landing, ["bash", bootstrap.path], {
          ...folder.opened(cloned?.env),
          ...identifying?.env,
        }),
        within: BOOT_BOUND,
      })).pipe(launchStepTimed(LAUNCH_STEP.BOOTSTRAP));

      yield* bootStepsLogged(ran);
      yield* hostNameWarned(ran);

      if (ran.exitCode === 0) {
        yield* bootCheckoutFellBack(ran.stdout);

        return yield* handoverWarned(ran);
      }

      const failed = bootFailedOf(ran);

      if (failed?.stage === BOOT_STAGE.CHECKOUT) {
        return yield* bootCheckoutRefused({ ...ran, exitCode: failed.exitCode });
      }

      yield* Effect.logWarning(
        `A new sandbox's bootstrap failed at ${failed?.stage ?? "its start"}: exit ${failed?.exitCode ?? ran.exitCode}, stderr: ${scrubbedOutput(ran.stderr).slice(-HOME_COPY_STDERR_CHARS)}`,
      );

      return yield* new SandboxUnavailable({ detail: NOT_READIED });
    }).pipe(Effect.withSpan("web/bootstrapSandbox"));

  const identityAwaited = (
    opened: SandboxRunning,
    folder: string,
    identity: CheckoutIdentity,
    recorded: Effect.Effect<void>,
  ) =>
    Effect.gen(function* () {
      const commandId = yield* api.start(opened, {
        command: "bash",
        args: ["-c", identityAwaitedScript(folder), "identity", CHECKOUT_IDENTITY_SCRIPT],
        cwd: folder,
        env: checkoutIdentityEnv(identity),
        user: AGENT_USER,
      });

      const later = yield* Effect.serviceOption(AfterResponse);

      if (Option.isNone(later)) return;
      yield* afterResponse(
        "A background checkout's identity",
        api.commandExit(opened, commandId, IDENTITY_RECORD_WAIT).pipe(
          Effect.flatMap((exit) =>
            exit === 0
              ? recorded
              : Predicate.isNumber(exit)
                ? Effect.logWarning(
                    `A checkout cloned in the background was not handed its identity: it exited ${exit}`,
                  )
                : Effect.void,
          ),
          Effect.catch((failure) =>
            Effect.logDebug(`A background checkout's identity was not read: ${failure._tag}`),
          ),
        ),
      ).pipe(Effect.provideService(AfterResponse, later.value));
    }).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(
          `A checkout cloned in the background was not handed its identity: ${failure._tag}`,
        ),
      ),
    );

  const identityHeld = (opened: SandboxRunning, identity: CheckoutIdentity) =>
    Effect.flatMap(api.run(opened, identityCommand(identity)), (ran) =>
      ran.exitCode === 0
        ? Effect.void
        : Effect.logWarning(`An agent's commit identity was not set: exit ${ran.exitCode}`),
    );

  const setUpFailedDeleted = (name: string) =>
    api
      .delete(name)
      .pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`a sandbox whose set-up failed was not deleted: ${failure._tag}`),
        ),
      );

  const gotOn = <BE extends { readonly _tag: string }>(
    agent: Agent,
    sessionId: string,
    attempt: CreateAttempt,
    checkout: AgentCheckoutReads | undefined,
    boot: Effect.Effect<BoxBoot, BE> | undefined,
    standing: StandingHostName,
  ) =>
    Effect.gen(function* () {
      const { sandbox, created } = yield* openAgentSandbox({
        sessionId,
        agentId: agent.id,
        tags: agentSandboxTags(sessionId, agent),
        vcpus: yield* workspaceVcpusOf(agent, api.defaultVcpus),
        ...(attempt.snapshot === undefined ? undefined : { snapshot: attempt.snapshot }),
        provider: agent.sandboxProvider ?? undefined,
        ...(attempt.savedAs === undefined ? undefined : { savedAs: attempt.savedAs }),
        ...(attempt.drive === undefined ? undefined : { drive: attempt.drive }),
        hostNameFolded: true,
        ...(attempt.from === CREATED_FROM.WORKSPACE && attempt.drive === undefined
          ? { seeded: true }
          : undefined),
      }).pipe(
        Effect.provideService(Sandbox, api),
        Effect.catchTag("SandboxPlanLimit", (refused) => seedBuildAwaited(api, agent, refused)),
      );

      const opened = runningOf(sandbox);

      const place = sandboxPlace(sessionId, opened.name, opened.running);

      const cloning =
        created &&
        checkout !== undefined &&
        attempt.from === CREATED_FROM.IMAGE &&
        runsInCloudSandbox(agent) &&
        (yield* copiesInBackground);

      if (created) yield* recordedSandboxBooting(agent.id, opened.name);

      const booted =
        created && boot !== undefined
          ? yield* Effect.gen(function* () {
              if (checkout !== undefined) {
                yield* recordedBootStep(agent.id, BOOT_STEP.REPOSITORY);
              }

              const held = yield* boot;
              yield* bootstrapped(agent, checkout, attempt, place, held, cloning);
              yield* readiedRecorded(place, runnerDigestOf(held.runner));

              return held;
            }).pipe(Effect.tapError(() => setUpFailedDeleted(opened.name)))
          : undefined;

      const runnerDigests =
        created && boot === undefined
          ? yield* workspaceHanded(opened, HOST_NAMED_WORKSPACE_TO_AGENT).pipe(
              launchStepTimed(LAUNCH_STEP.WORKSPACE_HANDOVER),
              Effect.tapError(() => setUpFailedDeleted(opened.name)),
            )
          : undefined;

      if (!created && standing === STANDING_HOST_NAME.RESOLVED_ON_OPEN) {
        yield* hostNameResolved(api, opened).pipe(launchStepTimed(LAUNCH_STEP.HOST_NAME));
      }

      yield* recordedSandboxOpen(agent.id, opened.name);

      return { ...opened, created, from: attempt.from, runnerDigests, booted, cloning };
    });

  const openedFromFirst = <BE extends { readonly _tag: string }>(
    agent: Agent,
    sessionId: string,
    attempts: readonly CreateAttempt[],
    checkout: AgentCheckoutReads | undefined,
    boot: Effect.Effect<BoxBoot, BE> | undefined,
    standing: StandingHostName,
  ) =>
    Effect.gen(function* () {
      for (const attempt of attempts) {
        const opened = yield* Effect.result(
          gotOn(agent, sessionId, attempt, checkout, boot, standing),
        );

        const gone =
          Result.isFailure(opened) &&
          FALLS_BACK.has(attempt.from) &&
          snapshotUnusable(opened.failure) &&
          (yield* recordedSandboxName(sessionId).pipe(
            Effect.flatMap((recorded) =>
              recorded === undefined ? Effect.succeed(undefined) : api.get(recorded),
            ),
            Effect.map((standing) => standing === undefined),
            Effect.orElseSucceed(() => false),
          ));

        if (!gone) return opened;
        const lostSeed = attempt.drive?.fork.base;

        if (lostSeed !== undefined) {
          yield* launchSeedLost(agent, lostSeed).pipe(
            Effect.catch((failure) =>
              Effect.logWarning(`a Mac's lost workspace seed was not forgotten: ${failure._tag}`),
            ),
          );
        }

        yield* attempt.whenGone ?? Effect.void;
        yield* Effect.logWarning(
          `An agent's sandbox was not created from its ${attempt.from}, which was gone`,
        );
      }

      return yield* Effect.die(new Error("an agent's sandbox was opened from nothing"));
    });

  const openedCheckout = <BE extends { readonly _tag: string }>(
    agent: Agent,
    sessionId: string,
    repositoryRead: Effect.Effect<AgentRepositoryRead | undefined, CheckoutRefused>,
    boot: Effect.Effect<BoxBoot, BE>,
  ) =>
    Effect.gen(function* () {
      const read = yield* repositoryRead;

      const snapshots = api.capabilities.snapshot;
      const source = snapshots ? forkStartSnapshot(agent.startedFrom, homeOf(api)) : undefined;

      if (agent.startedFrom?.sourceUnreachable === true) {
        yield* Effect.logWarning(
          "An agent's sandbox was not created from its source, which named a drive no deployment keeps",
        );
      }

      const checkout = hasRepository(agent) && read !== undefined ? { agent, read } : undefined;

      const workspaceId = checkout !== undefined ? checkout.read.workspaceId : agent.organizationId;

      const seed =
        !snapshots || source !== undefined
          ? undefined
          : yield* seedStanding(workspaceId).pipe(
              Effect.map((standing) => standing.seed),
              Effect.catch((failure) =>
                Effect.as(
                  Effect.logWarning(`a workspace's seed size was not read: ${failure._tag}`),
                  undefined,
                ),
              ),
            );

      const hostSeed = yield* launchSeedOf(agent).pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(`a Mac's workspace seed was not read: ${failure._tag}`),
            undefined,
          ),
        ),
      );

      const attempts: readonly CreateAttempt[] = [
        ...(source === undefined
          ? []
          : [{ from: CREATED_FROM.SOURCE, snapshot: { snapshotId: source } }]),
        ...(seed === undefined
          ? []
          : [
              {
                from: CREATED_FROM.WORKSPACE,
                snapshot: { snapshotId: seed.snapshotId },
                whenGone: seedGoneForgotten(workspaceId, seed.snapshotId),
              },
            ]),
        ...(hostSeed === undefined
          ? []
          : [
              {
                from: CREATED_FROM.WORKSPACE,
                snapshot: undefined,
                drive: { fork: { base: hostSeed }, at: REPOSITORY_SANDBOX_CONTRACT.PATH.SEED },
              },
            ]),
        FROM_IMAGE,
      ];

      const opened = yield* openedFromFirst(
        agent,
        sessionId,
        attempts,
        checkout,
        boot,
        STANDING_HOST_NAME.RESOLVED_ON_OPEN,
      );

      if (Result.isFailure(opened)) return yield* Effect.fail(opened.failure);
      const { created, from } = opened.success;

      if (created && carriesSourceWork(agent.startedFrom) && from !== CREATED_FROM.SOURCE) {
        yield* recordSessionSourceMissed(sessionId, yield* DateTime.nowAsDate).pipe(
          Effect.catch((failure) =>
            Effect.logWarning(`a session's missed source was not recorded: ${failure._tag}`),
          ),
        );
      }

      return opened.success;
    });

  const ownCheckoutRestored = (
    place: MachinePlace,
    target: ConversationTarget,
    agent: WithRepository<Agent>,
  ) =>
    Effect.gen(function* () {
      const folder = ownFolderOf(agent);
      const gitPath = `${folder}/.git`;

      const finished = yield* api.run(place, {
        command: "git",
        args: ["config", "--file", `${gitPath}/config`, "--get", "user.email"],
      });

      if (finished.exitCode === 0) return false;
      const holds = yield* api.run(place, { command: "test", args: ["-d", gitPath] });
      const read = yield* agentRepositoryRead(target, agent);
      const sandbox = checkoutIn(place);

      const [, identity] = yield* Effect.all(
        [
          holds.exitCode === 0
            ? Effect.void
            : Effect.flatMap(
                boxCredentials(claimsOf(place), [repositoryCredentialOf(read)]),
                (credentials) => cloneAgentRepository(agent, sandbox, read, credentials),
              ),
          identityOn(target, agent, read).pipe(
            Effect.mapError((failure) =>
              failure instanceof CheckoutRefused
                ? failure
                : new CheckoutRefused({ reason: RESTORE_IDENTITY_UNREAD }),
            ),
          ),
        ],
        { concurrency: "unbounded" },
      );

      yield* identityHeld(place, identity);
      yield* finishCheckoutWith(sandbox, folder, identity);
      yield* Effect.logWarning(
        holds.exitCode === 0
          ? "A relaunch found its agent's checkout unfinished and finished it"
          : "A relaunch found no checkout of its agent's repository and cloned it",
      );

      return holds.exitCode !== 0;
    });

  return {
    open: (ask, use) =>
      launchStepsSummed((launching) =>
        Effect.gen(function* () {
          const sandboxName = yield* settledSandboxName(ask.session, ask.agent.id);
          yield* recordedSandboxBooting(ask.agent.id, sandboxName);
          const agent = ask.agent;

          if (!runsOnHostVm(agent)) yield* recordedBootStep(agent.id, BOOT_STEP.SANDBOX);

          const identifying = yield* Effect.forkChild(
            Effect.exit(
              hasRepository(agent)
                ? Effect.flatMap(ask.repositoryToken, (read) =>
                    read === undefined
                      ? Effect.die(new Error("an agent with a repository read none"))
                      : identityOn(ask.target, agent, read),
                  )
                : worksAcrossWorkspace(agent)
                  ? workspaceIdentity(ask.target, agent)
                  : Effect.succeed(undefined),
            ),
          );

          const booting = yield* Effect.forkChild(
            Effect.exit(
              Effect.all(
                {
                  runner: Effect.flatMap(AgentImage, (agentImage) => agentImage.runner),
                  skills: ask.skills ?? NO_SKILLS,
                  setup: ask.setup ?? Effect.succeed(undefined),
                  credentials:
                    api.gitCredential === SANDBOX_GIT_CREDENTIAL.HEADER_FILE
                      ? (ask.credentials ?? Effect.succeed([]))
                      : Effect.succeed([]),
                  identity: Effect.flatten(Fiber.join(identifying)),
                },
                { concurrency: "unbounded" },
              ),
            ),
          );

          const [{ name, running, created, from, booted, cloning }, [identity, beside]] =
            yield* Effect.all(
              [
                openedCheckout(
                  agent,
                  ask.session,
                  ask.repositoryToken,
                  Effect.flatten(Fiber.join(booting)),
                ),
                Effect.all([Fiber.join(identifying), ask.beside], { concurrency: "unbounded" }),
              ],
              { concurrency: "unbounded" },
            );

          const services = yield* Effect.context<CheckoutServices | Sandbox | SandboxRegistry>();
          const opened = { name, running };

          const checkoutFinished = checkedOutRecorded({
            sessionId: ask.session,
            instanceId: name,
            running,
          });

          const copyStarted = agentRepositoryCopyStarted(agent.id, agent.userId, ask.session).pipe(
            launchStepTimed(LAUNCH_STEP.REPOSITORY_COPY_START),
          );

          const standingCheckout = Effect.gen(function* () {
            yield* checkoutForgotten(ask.session, name);
            yield* readiedForgotten(ask.session, name);
            const read = yield* identity;

            if (read === undefined) return;
            yield* identityHeld(opened, read);

            if (!hasRepository(agent)) return;
            yield* finishCheckoutWith(checkoutIn(opened), ownFolderOf(agent), read);
            yield* checkoutFinished;
          });

          const finishCheckout =
            booted === undefined
              ? standingCheckout
              : Effect.andThen(
                  copyStarted,
                  booted.identity === undefined || cloning || !hasRepository(agent)
                    ? Effect.void
                    : checkoutFinished,
                );

          const besideRunner =
            booted === undefined
              ? Effect.void
              : Effect.gen(function* () {
                  const read = yield* ask.repositoryToken;

                  yield* Effect.all(
                    [
                      setUp(
                        agent,
                        sandboxPlace(ask.session, name, running),
                        booted.setup,
                        read === undefined ? undefined : repositoryCredentialOf(read),
                        { awaitsCheckout: cloning },
                      ),
                      cloning && booted.identity !== undefined
                        ? identityAwaited(
                            opened,
                            ownFolderOf(agent),
                            booted.identity,
                            Effect.provideContext(checkoutFinished, services),
                          )
                        : Effect.void,
                    ],
                    { concurrency: "unbounded", discard: true },
                  );
                });

          yield* launching;
          yield* recordedBootStep(agent.id, BOOT_STEP.AGENT);

          const [used] = yield* Effect.all(
            [
              use(
                {
                  place: sandboxPlace(ask.session, name, running),
                  name: nameOfSandbox(name),
                  checkoutPath: ownFolderOf(agent),
                  finishCheckout: Effect.provideContext(finishCheckout, services),
                  path: created ? LAUNCH_PATH_OF[from] : LAUNCH_PATH.RESUMED,
                  booted: booted !== undefined,
                  sourceMissed:
                    created && carriesSourceWork(agent.startedFrom) && from !== CREATED_FROM.SOURCE,
                },
                beside,
              ),
              Effect.uninterruptible(besideRunner),
            ],
            { concurrency: "unbounded" },
          );

          return used;
        }),
      ).pipe(
        Effect.annotateLogs({ agentId: ask.agent.id, provider: api.provider }),
        Effect.tapError(() =>
          withRecordedSandbox(ask.session, (sandboxName) => recordedSandboxBootFailed(sandboxName)),
        ),
        Effect.provideService(Sandbox, api),
        Effect.provideService(SandboxRegistry, Context.get(context, SandboxRegistry)),
      ),

    resume: (found, agent) =>
      Effect.gen(function* () {
        const legacy = !(yield* isRecordedSandbox(found.session, found));

        if (legacy && found.running !== undefined) return { place: found.running, created: false };
        yield* recordedSandboxBooting(agent.id, yield* settledSandboxName(found.session, agent.id));

        const listed = legacy ? yield* api.get(found.name) : undefined;

        const standing =
          listed === undefined ? keptOf(found).sandbox : { ...listed, state: listedState(listed) };

        const { snapshot, savedAs } = yield* reopenedOf(found.session, standing);

        const attempts: readonly CreateAttempt[] =
          snapshot === undefined || savedAs === undefined
            ? [FROM_IMAGE]
            : [{ from: CREATED_FROM.SAVED, snapshot, savedAs }];

        const opened = yield* openedFromFirst<never>(
          agent,
          found.session,
          attempts,
          undefined,
          undefined,
          STANDING_HOST_NAME.RESOLVED_WITH_PROBE,
        );

        if (Result.isFailure(opened)) return yield* opened.failure;
        const { name, running, created, from, runnerDigests } = opened.success;

        const readied =
          !created &&
          (yield* readiedRunnerIn(sandboxPlace(found.session, name, running))) !== undefined;

        const remade =
          !created &&
          !readied &&
          (yield* api.run({ name, running }, READIED_PROBE).pipe(Effect.tap(hostNameWarned)))
            .exitCode !== 0;

        if (remade) yield* workspaceHanded({ name, running }, WORKSPACE_OPENED_TO_AGENT);

        if (created || remade) {
          yield* agentRepositoryCopyStarted(agent.id, agent.userId, found.session).pipe(
            launchStepTimed(LAUNCH_STEP.REPOSITORY_COPY_START),
          );
        }

        return {
          place: sandboxPlace(found.session, name, running),
          runnerDigests,
          created: (created && from === CREATED_FROM.IMAGE) || remade,
          setUpDue: remade,
        };
      }).pipe(
        Effect.annotateLogs({ agentId: agent.id, provider: api.provider }),
        Effect.tapError(() =>
          withRecordedSandbox(found.session, (sandboxName) =>
            recordedSandboxBootFailed(sandboxName),
          ),
        ),
        Effect.provideService(Sandbox, api),
        Effect.provideService(SandboxRegistry, Context.get(context, SandboxRegistry)),
      ),

    checkOutMissing: (place, target, agent, setup, setUpDue) =>
      Effect.gen(function* () {
        if (!hasRepository(agent) && setUpDue)
          yield* openWorkingFolder(checkoutIn(place), agentCwdOf(agent));
        const checkedOut = hasRepository(agent) && !setUpDue && (yield* checkoutRecorded(place));

        if (setUpDue || (hasRepository(agent) && !checkedOut)) {
          yield* folderReadyBeforeRunner(api, place);
        }

        if (hasRepository(agent) && !checkedOut) {
          yield* checkoutForgotten(place.session, place.name);
          yield* readiedForgotten(place.session, place.name);
        }

        const restored =
          hasRepository(agent) && !checkedOut && (yield* ownCheckoutRestored(place, target, agent));

        if (hasRepository(agent) && !checkedOut) yield* checkedOutRecorded(readiedPlaceOf(place));

        if (worksAcrossWorkspace(agent) && setUpDue) {
          const identity = yield* workspaceIdentity(target, agent);

          if (identity !== undefined) yield* identityHeld(place, identity);
        }

        if (restored || setUpDue) {
          const credential = yield* agentGitHubCredential(target, agent);

          if (setup !== undefined) yield* setUp(agent, place, yield* setup, credential);
        }
      }).pipe(Effect.provideService(SandboxRegistry, Context.get(context, SandboxRegistry))),

    launchRunner: (place, launch) =>
      Effect.gen(function* () {
        const earlier = Option.getOrUndefined(
          yield* readAgentRunnerRecord(launch.userId, place.session),
        );

        const runner = yield* Effect.flatMap(AgentImage, (agentImage) => agentImage.runner);
        const digest = runnerDigestOf(runner);
        const readied = yield* readiedRunnerIn(place);

        const runnerListed = api
          .run(place, {
            command: "sudo",
            args: ["-n", "-u", AGENT_USER, "sha256sum", "--", ...runner.map((file) => file.name)],
            cwd: RUNNER_DIRECTORY,
          })
          .pipe(
            Effect.map((listed) => runnerDigestsIn(listed.stdout)),
            Effect.orElseSucceed((): RunnerDigests => new Map()),
            launchStepTimed(LAUNCH_STEP.RUNNER_CHECK),
          );

        const runnerDue = Effect.gen(function* () {
          if (readied !== undefined) return readied !== digest;

          return !runnerStanding(runner, launch.runnerDigests ?? (yield* runnerListed));
        });

        const uploaded = Effect.gen(function* () {
          const [due, skills] = yield* Effect.all([runnerDue, launch.skills ?? NO_SKILLS], {
            concurrency: "unbounded",
          });

          if (due) {
            yield* readiedForgotten(place.session, place.name);

            const landing = yield* api
              .stageFiles(place, [...runnerFilesOf(runner), ...skills])
              .pipe(
                launchStepTimed(
                  skills.length === 0
                    ? LAUNCH_STEP.RUNNER_UPLOAD
                    : LAUNCH_STEP.RUNNER_AND_SKILLS_UPLOAD,
                ),
              );

            return { landing, skills: skills.length > 0 };
          }

          if (skills.length > 0) {
            yield* api.writeFiles(place, skills).pipe(
              launchStepTimed(LAUNCH_STEP.SKILLS_UPLOAD),
              Effect.catch((failure) =>
                Effect.logWarning(
                  `An agent's installed skills were not written: ${keptFailureWords(failure.message)}`,
                ),
              ),
            );
          }

          return { landing: undefined, skills: skills.length > 0 };
        }).pipe(Effect.withSpan("web/uploadRunner"));

        const started = Effect.gen(function* () {
          const [, wrote] = yield* Effect.all([launch.started ?? Effect.void, uploaded], {
            concurrency: "unbounded",
          });

          if (
            wrote.landing === undefined &&
            !wrote.skills &&
            readied === digest &&
            (yield* readiedRunnerIn(place)) === digest
          ) {
            return;
          }

          yield* ranBeforeRunner(api, place, () =>
            wrote.landing === undefined
              ? { command: "sudo", args: ["-n", "bash", "-c", readyScript(false, launch.layout)] }
              : landedThenRoot(wrote.landing, ["bash", "-c", readyScript(true, launch.layout)]),
          ).pipe(
            Effect.flatMap((readied) =>
              readied.exitCode === 0
                ? Effect.void
                : Effect.fail(new SandboxUnavailable({ detail: NOT_READIED })),
            ),
            launchStepTimed(LAUNCH_STEP.READY_SCRIPT),
            Effect.withSpan("web/readyRunnerSandbox"),
          );
          yield* readiedRecorded(place, digest);
        });

        const earlierEnded =
          earlier?.sandboxName === launch.name && earlier.commandId !== null
            ? api.kill(place, earlier.commandId)
            : Effect.void;

        const [readyExit] = yield* Effect.all([Effect.exit(launch.ready), started, earlierEnded], {
          concurrency: "unbounded",
        });

        if (Exit.isFailure(readyExit)) return yield* Effect.failCause(readyExit.cause);
        const box = yield* boxEnv(api, place, launch);

        const commandId = yield* Effect.acquireRelease(
          api
            .start(
              place,
              withCredentialFolder(api, (folder) => ({
                user: AGENT_USER,
                command: "node",
                args: [RUNNER_SCRIPT],
                cwd: launch.layout.cwd,
                env: {
                  HOME: `/home/${AGENT_USER}`,
                  USER: AGENT_USER,
                  LOGNAME: AGENT_USER,
                  ...launch.env,
                  ...folder.runnerEnv,
                  ...folder.opened(box),
                },
              })),
            )
            .pipe(launchStepTimed(LAUNCH_STEP.RUNNER_START), Effect.withSpan("web/startRunner")),
          (commandId, exit) =>
            Exit.isFailure(exit) ? Effect.ignore(api.kill(place, commandId)) : Effect.void,
        );

        const ready = readyExit.value;
        const handle: RunnerHandle = { ...place, command: commandId };
        yield* Effect.gen(function* () {
          yield* recordedIn(
            {
              session: place.session,
              name: launch.name,
              userId: launch.userId,
              agentId: launch.agentId,
            },
            { kind: RUNNER_RECORD.RUNNING, runner: { handle, mark: launch.mark } },
          );
          const unread = yield* launch.firstLines(ready, handle);

          if (unread !== undefined) {
            return yield* Effect.die(
              new Error("a sandbox's runner reads its lines from the service"),
            );
          }

          yield* recordedSandboxBooted(launch.name);
        }).pipe(
          launchStepTimed(LAUNCH_STEP.FIRST_LINES),
          Effect.withSpan("web/handRunnerFirstLines"),
          Effect.onError(() => Effect.ignore(launch.abandon(ready))),
        );

        return { handle, ready };
      }).pipe(
        Effect.scoped,
        launchStepTimed(LAUNCH_STEP.LAUNCH),
        Effect.annotateLogs({ agentId: launch.agentId, provider: api.provider }),
        Effect.tapError(() => recordedSandboxBootFailed(launch.name)),
      ),
  };
}

export function sandboxLifecycle(
  context: Context.Context<DatabaseServices | SandboxRegistry>,
): MachineLifecycle {
  const at = <A, E, R>(
    session: string,
    call: (lifecycle: MachineLifecycle) => Effect.Effect<A, E, R>,
  ) =>
    Effect.flatMap(Effect.provideContext(sessionPlacedSandbox(session), context), (api) =>
      call(lifecycleOver(api, context)),
    );

  return {
    findPlace: (userId, session) => at(session, (on) => on.findPlace(userId, session)),

    recordRunner: recordedIn,

    writeGitHubCredentials: (place, credentials) =>
      at(place.session, (on) => on.writeGitHubCredentials(place, credentials)),

    wake: (found) => at(found.session, (on) => on.wake(found)),

    stop: (place) => at(place.session, (on) => on.stop(place)),

    discard: (found) => at(found.session, (on) => on.discard(found)),

    writeFiles: (place, files) => at(place.session, (on) => on.writeFiles(place, files)),

    writeHomeFiles: (place, files) => at(place.session, (on) => on.writeHomeFiles(place, files)),

    fetchFiles: (place, files) => at(place.session, (on) => on.fetchFiles(place, files)),

    writeLine: () => Effect.die(new Error("a sandbox's runner reads its lines from the service")),

    wrote: () => Effect.succeed(false),

    runnerExit: (handle, within) => at(handle.session, (on) => on.runnerExit(handle, within)),

    kill: (handle) => at(handle.session, (on) => on.kill(handle)),

    onSession: (session) => at(session, (on) => on.onSession(session)),
  };
}

export function sandboxMachine(
  run: SandboxRunner,
  context: Context.Context<DatabaseServices | SandboxRegistry>,
): AgentMachineService {
  const over = <A, E, R>(
    placed: Effect.Effect<SandboxService, SandboxUnavailable, DatabaseServices | SandboxRegistry>,
    call: (machine: PlacedMachine) => Effect.Effect<A, E, R>,
  ) =>
    Effect.flatMap(Effect.provideContext(placed, context), (api) =>
      call(machineOver(api, run, context)),
    );

  const on = <A, E, R>(agentId: string, call: (machine: PlacedMachine) => Effect.Effect<A, E, R>) =>
    over(agentPlacedSandbox(agentId), call);

  const placing = <A, E, R>(
    agentId: string,
    call: (machine: PlacedMachine) => Effect.Effect<A, E, R>,
  ) => over(agentOpenedSandbox(agentId), call);

  return {
    ...sandboxLifecycle(context),

    layout: (agent) => Effect.succeed(sandboxLayoutOf(agent)),

    open: (ask, use) => placing(ask.agent.id, (machine) => machine.open(ask, use)),

    resume: (found, agent) => placing(agent.id, (machine) => machine.resume(found, agent)),

    checkOutMissing: (place, target, agent, setup, setUpDue) =>
      on(agent.id, (machine) => machine.checkOutMissing(place, target, agent, setup, setUpDue)),

    launchRunner: (place, launch) =>
      on(launch.agentId, (machine) => machine.launchRunner(place, launch)),
  };
}
