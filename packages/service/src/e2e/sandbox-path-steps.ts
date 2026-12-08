import { INSTALLED_SKILLS } from "@repo/agent-runner/protocol";
import { BASE_SNAPSHOT_STATE } from "@repo/database/base-snapshot-vocabulary";
import type { DatabaseServices } from "@repo/database/core/query";
import { readAccountAccess } from "@repo/database/models/account-store";
import { agentBootOf } from "@repo/database/models/agent-boot-store";
import { listAgentBrowserTabs } from "@repo/database/models/agent-browser-tabs";
import {
  baseSnapshotBuildOf,
  baseSnapshotExpired,
  readyBaseSnapshotFor,
} from "@repo/database/models/base-snapshots";
import {
  type InstalledSkillNameTaken,
  installSkill,
} from "@repo/database/models/installed-skill-store";
import { latestTurnsOfReached } from "@repo/database/models/message-reads";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { createTask } from "@repo/database/models/task-store";
import { storeWriter } from "@repo/database/models/writer";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { SANDBOX_STATE } from "@repo/features/agent-sandbox-wire";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import {
  INSTALLED_SKILL_BOUNDS,
  INSTALLED_SKILL_MAIN_FILE,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
} from "@repo/features/installed-skill-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { SKILL_FILE_BOUNDS } from "@repo/features/skill-file";
import { failureKind } from "@repo/runtime/effect";
import { SANDBOX_IDS, Sandbox } from "@repo/sandbox";
import { TURN_OPEN, TURN_STATUS } from "@repo/wire";
import { DateTime, Duration, Effect, Option, Predicate, Redacted, Result } from "effect";
import { previewKeysOf } from "../accounts/own-api-key.js";
import { isAdminRole } from "../admin/admin-access.js";
import { deletedAgent } from "../agents/agent-lifecycle.js";
import { providerIdOf, recordedSandboxName } from "../agents/agent-sandbox-open.js";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { NATIVE_SKILLS_PATH } from "../agents/coder-host/native-skills.js";
import { runnerLeaseIfFreeScoped } from "../agents/coder-host/runner-lease.js";
import { sandboxLetGo, sandboxPutAwayClaimed } from "../agents/coder-host/runner-sessions.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { startAgent } from "../agents/coder-host/start.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { sandboxLifecycle } from "../agents/machine/sandbox-machine.js";
import { sandboxHome } from "../agents/sandbox-home.js";
import type { TypedTurn } from "../agents/sessions/agent-sessions.js";
import { AgentSandbox } from "../agents/terminal/agent-sandbox.js";
import { connectedRepositories } from "../agents/workspace-drive.js";
import { HostedEnvironment } from "../environment.js";
import { readConversationPictureBytes } from "../storage/attachment-bytes.js";
import {
  contractBox,
  contractCalls,
  contractCleared,
  contractIo,
  contractRestored,
  contractRunningSleep,
  contractSlept,
  contractSnapshot,
} from "./sandbox-path-contract.js";
import {
  failed,
  passed,
  type StepContext,
  type StepDone,
  waiting,
} from "./sandbox-path-outcome.js";
import { keptSnapshotIds, liveInstanceIds, liveMachines, ranOn } from "./sandbox-path-provider.js";
import {
  GONE_KIND,
  type GoneRecord,
  reportedOutput,
  SANDBOX_PATH_STEP,
  type SandboxPathReport,
  type SandboxPathStep,
} from "./sandbox-path-report.js";
import {
  agentPayerOf,
  finalMessageOf,
  latestPictureOf,
  namespaceInstanceIds,
  SCRATCH,
  scratchAccountDeleted,
  scratchAccountOpened,
  scratchOwnedInstanceIds,
  scratchReach,
  sessionRowOf,
  syntheticSessionDeleted,
  syntheticSessionPlanted,
} from "./sandbox-path-rows.js";

const WORK_FOLDER = "/var/tmp/sandbox-path-check";

const CLONE_FOLDER = `${WORK_FOLDER}/hello-world`;

const CLONE_OWNER = "clone-owner-and-reader";

const PUBLIC_REPOSITORY = "https://github.com/octocat/Hello-World.git";

const PAGE_ADDRESS = "example.com";

const COPIED_INSTANCE_ID = "copied-production-instance";

const LIVE_SEPARATOR = ",";

export const STEP_BOUND: Readonly<Record<SandboxPathStep, Duration.Duration>> = {
  [SANDBOX_PATH_STEP.SCRATCH]: Duration.minutes(5),
  [SANDBOX_PATH_STEP.BASE_EXPIRED]: Duration.minutes(20),
  [SANDBOX_PATH_STEP.BASE_BUILT]: Duration.minutes(40),
  [SANDBOX_PATH_STEP.CONTRACT_CALLS]: Duration.minutes(5),
  [SANDBOX_PATH_STEP.CONTRACT_BOX]: Duration.minutes(10),
  [SANDBOX_PATH_STEP.CONTRACT_IO]: Duration.minutes(10),
  [SANDBOX_PATH_STEP.CONTRACT_SNAPSHOT]: Duration.minutes(15),
  [SANDBOX_PATH_STEP.CONTRACT_RESTORED]: Duration.minutes(15),
  [SANDBOX_PATH_STEP.CONTRACT_RUNNING_SLEEP]: Duration.minutes(10),
  [SANDBOX_PATH_STEP.CONTRACT_SLEPT]: Duration.minutes(45),
  [SANDBOX_PATH_STEP.CONTRACT_CLEARED]: Duration.minutes(10),
  [SANDBOX_PATH_STEP.MACHINES_FREE]: Duration.minutes(5),
  [SANDBOX_PATH_STEP.AGENT_STARTED]: Duration.minutes(5),
  [SANDBOX_PATH_STEP.TURN_SETTLED]: Duration.minutes(25),
  [SANDBOX_PATH_STEP.TURN_READ]: Duration.minutes(5),
  [SANDBOX_PATH_STEP.PUT_AWAY]: Duration.minutes(10),
  [SANDBOX_PATH_STEP.RESUMED]: Duration.minutes(10),
  [SANDBOX_PATH_STEP.GUARD_PLANTED]: Duration.minutes(5),
  [SANDBOX_PATH_STEP.GUARD_CHECKED]: Duration.minutes(5),
  [SANDBOX_PATH_STEP.TORN_DOWN]: Duration.minutes(15),
};

export const STEP_ORDER: readonly SandboxPathStep[] = Object.values(SANDBOX_PATH_STEP);

const PATH_SKILL = {
  NAME: "sandbox-path-check",
  REFERENCES: 600,
  REFERENCE_LINES: 30,
} as const;

const ONE_ARGUMENT_BYTES = 128 * 1024;

const UPLOAD_SCRIPT_NAMINGS = 4;

const PATH_SKILL_FOLDER = `${NATIVE_SKILLS_PATH.INSTALLED}/${INSTALLED_SKILLS.SKILLS}/${PATH_SKILL.NAME}`;

const PATH_SKILL_UPLOAD_FOLDER = `${NATIVE_SKILLS_PATH.UPLOAD}/${INSTALLED_SKILLS.SKILLS}/${PATH_SKILL.NAME}`;

const PATH_SKILL_REFERENCE = `references/part-${PATH_SKILL.REFERENCES - 1}.md`;

const HOME_PROBE = { PATH: ".sandbox-path-check/home.txt", FOLDER: "/home/agent" } as const;

const HOME_PROBE_END = "--- home probe end ---";

const PATH_SKILL_DESCRIPTION =
  "A large skill the sandbox path check installs to reach the agent's machine.";

const encoder = new TextEncoder();

function filledTo(head: readonly string[], bound: number): string {
  const lines = [...head];

  for (let line = 0; ; line += 1) {
    const next = `Line ${line} of the sandbox path check's skill, padded to stand for a long one.`;

    if (encoder.encode([...lines, next].join("\n")).byteLength > bound) return lines.join("\n");
    lines.push(next);
  }
}

function referenceOf(index: number): string {
  return Array.from(
    { length: PATH_SKILL.REFERENCE_LINES },
    (_, line) => `Part ${index}, line ${line} of the sandbox path check's skill.`,
  ).join("\n");
}

const PATH_SKILL_FILES = [
  {
    path: INSTALLED_SKILL_MAIN_FILE,
    bytes: encoder.encode(
      `${filledTo(
        [
          "---",
          `name: ${PATH_SKILL.NAME}`,
          `description: ${JSON.stringify(PATH_SKILL_DESCRIPTION)}`,
          "---",
          "",
        ],
        SKILL_FILE_BOUNDS.MAX_FILE_BYTES - 1,
      )}\n`,
    ),
  },
  ...Array.from({ length: PATH_SKILL.REFERENCES }, (_, index) => ({
    path: `references/part-${index}.md`,
    bytes: encoder.encode(referenceOf(index)),
  })),
];

function bytesAt(path: string): number {
  return PATH_SKILL_FILES.find((file) => file.path === path)?.bytes.byteLength ?? 0;
}

function pathSkillMeasured() {
  const bytes = PATH_SKILL_FILES.reduce((total, file) => total + file.bytes.byteLength, 0);

  const uploadScriptBytes =
    UPLOAD_SCRIPT_NAMINGS *
    PATH_SKILL_FILES.reduce(
      (total, file) =>
        total + encoder.encode(`${PATH_SKILL_UPLOAD_FOLDER}/${file.path}`).byteLength,
      0,
    );

  return {
    skillFiles: PATH_SKILL_FILES.length,
    skillBytes: bytes,
    skillMainBytes: bytesAt(INSTALLED_SKILL_MAIN_FILE),
    skillUploadScriptBytes: uploadScriptBytes,
    skillWithinBounds:
      bytes <= INSTALLED_SKILL_BOUNDS.MAX_IMPORT_BYTES &&
      bytesAt(INSTALLED_SKILL_MAIN_FILE) <= SKILL_FILE_BOUNDS.MAX_FILE_BYTES &&
      PATH_SKILL_FILES.every(
        (file) => file.bytes.byteLength <= INSTALLED_SKILL_BOUNDS.MAX_FILE_BYTES,
      ),
    skillPassesOneArgument: uploadScriptBytes > ONE_ARGUMENT_BYTES,
  };
}

const pathSkillInstalled = installSkill(SCRATCH.USER_ID, {
  owner: { scope: INSTALLED_SKILL_SCOPE.PERSONAL },
  name: PATH_SKILL.NAME,
  description: PATH_SKILL_DESCRIPTION,
  userInvocable: false,
  source: { type: INSTALLED_SKILL_SOURCE.TEXT },
  files: PATH_SKILL_FILES,
}).pipe(
  Effect.map((written) => (Option.isSome(written) ? "installed" : "refused")),
  Effect.catchTag("InstalledSkillNameTaken", (taken: InstalledSkillNameTaken) =>
    Effect.succeed(`already installed: ${taken.name}`),
  ),
);

function turnPrompt(runId: string): string {
  return [
    "This is an automated check of your cloud machine. Do exactly these steps, then reply `done`.",
    `1. Run \`mkdir -p ${WORK_FOLDER} && echo ${runId} > ${WORK_FOLDER}/marker\`.`,
    `2. Run \`{ cat ${WORK_FOLDER}/marker; node -v; docker version; git clone --depth 1 ${PUBLIC_REPOSITORY} ${CLONE_FOLDER} && git -C ${CLONE_FOLDER} log -1 --oneline; } > ${WORK_FOLDER}/turn.txt 2>&1\`.`,
    `3. Open https://${PAGE_ADDRESS} in your cloud Browser, then take a screenshot of the page.`,
    "Do nothing else.",
  ].join("\n");
}

const baseKey = Effect.gen(function* () {
  const sandbox = yield* Sandbox;
  const image = yield* AgentImage;
  const provision = yield* image.provision;

  return {
    provider: sandbox.provider,
    namespace: sandbox.namespace,
    provisionHash: provision.hash,
    vcpus: sandbox.defaultVcpus,
  };
});

const scratchOpened = () =>
  Effect.gen(function* () {
    yield* scratchAccountOpened;
    const reach = yield* scratchReach;
    const access = yield* readAccountAccess(SCRATCH.USER_ID);
    const standIn = yield* previewKeysOf(SCRATCH.USER_ID, yield* HostedEnvironment);

    const repositories = yield* connectedRepositories({
      workspaceId: SCRATCH.WORKSPACE_ID,
      userId: SCRATCH.USER_ID,
    });

    const facts = {
      ...reach,
      admin: isAdminRole(access.role),
      previewAnthropicStandIn: standIn[MODEL_PROVIDER.ANTHROPIC] !== undefined,
      connectedRepositories: repositories.length,
    };

    const reachesNoOne = Object.values(reach).every((n) => n === 0);
    const ids = { userId: SCRATCH.USER_ID, workspaceId: SCRATCH.WORKSPACE_ID };

    return reachesNoOne && facts.admin && facts.previewAnthropicStandIn && repositories.length === 0
      ? passed(facts, { ids })
      : failed(facts, { ids });
  });

const baseExpired = (context: StepContext) =>
  Effect.gen(function* () {
    const key = yield* baseKey;
    const build = yield* baseSnapshotBuildOf(key);
    const image = yield* AgentImage;
    const facts = { namespace: key.namespace, vcpus: key.vcpus, provisionHash: key.provisionHash };

    if (Option.isNone(build)) {
      yield* Effect.ignore(image.base(key.vcpus));

      return passed({ ...facts, previous: "none" });
    }

    const { state, updatedAt, failure } = build.value;
    const ready = yield* readyBaseSnapshotFor(key);

    const snapshotId = Option.match(ready, {
      onNone: () => undefined,
      onSome: (each) => (each.provisionHash === key.provisionHash ? each.snapshotId : undefined),
    });

    if (state === BASE_SNAPSHOT_STATE.READY && snapshotId !== undefined) {
      yield* (yield* Sandbox).deleteSnapshot(snapshotId);
      yield* image.baseGone(snapshotId);

      return passed(
        { ...facts, previous: state, expiredSnapshotId: snapshotId },
        { ids: { snapshotIds: [...context.report.ids.snapshotIds, snapshotId] } },
      );
    }

    if (state === BASE_SNAPSHOT_STATE.FAILED) {
      yield* Effect.ignore(image.base(key.vcpus));

      return waiting({
        ...facts,
        previous: state,
        previousFailure: reportedOutput(failure ?? "", context.secrets),
        failedAt: updatedAt.toISOString(),
        claimableAfterMinutes: 15,
      });
    }

    yield* Effect.ignore(image.base(key.vcpus));

    return passed({ ...facts, previous: state });
  });

const baseBuilt = (context: StepContext) =>
  Effect.gen(function* () {
    const key = yield* baseKey;
    yield* Effect.ignore((yield* AgentImage).base(key.vcpus));
    const build = yield* baseSnapshotBuildOf(key);

    if (Option.isNone(build)) return waiting({ state: "unclaimed" });
    const { state, buildStartedAt, updatedAt, failure } = build.value;
    const facts = { state, buildStartedAt: buildStartedAt.toISOString() };

    if (state === BASE_SNAPSHOT_STATE.FAILED) {
      return failed({ ...facts, failure: reportedOutput(failure ?? "", context.secrets) });
    }

    const ready = yield* readyBaseSnapshotFor(key);

    const snapshotId = Option.match(ready, {
      onNone: () => undefined,
      onSome: (each) => (each.provisionHash === key.provisionHash ? each.snapshotId : undefined),
    });

    const fresh = updatedAt.toISOString() >= context.report.startedAt;

    if (state !== BASE_SNAPSHOT_STATE.READY || snapshotId === undefined || !fresh) {
      return waiting(facts);
    }

    return passed(
      { ...facts, readyAt: updatedAt.toISOString(), baseSnapshotId: snapshotId },
      {
        ids: {
          baseSnapshotId: snapshotId,
          snapshotIds: [...context.report.ids.snapshotIds, snapshotId],
        },
      },
    );
  });

const machinesFree = () =>
  Effect.gen(function* () {
    const live = yield* liveMachines;

    const facts = {
      liveMachines: live.ids.length,
      liveIds: live.ids.join(LIVE_SEPARATOR),
      readFrom: live.source,
    };

    return live.ids.length === 0 ? passed(facts) : waiting(facts);
  });

const agentStarted = (context: StepContext) =>
  Effect.gen(function* () {
    const measured = pathSkillMeasured();

    if (!measured.skillWithinBounds || !measured.skillPassesOneArgument) return failed(measured);
    const skill = yield* pathSkillInstalled;

    if (skill === "refused") return failed({ skill, ...measured });

    const task = yield* createTask(SCRATCH.USER_ID, {
      organizationId: SCRATCH.WORKSPACE_ID,
      name: SCRATCH.NAME,
    });

    const started = yield* startAgent(routedSessions<TypedTurn>(SCRATCH.USER_ID), SCRATCH.USER_ID, {
      taskId: task.id,
      prompt: turnPrompt(context.report.runId),
      idempotencyKey: context.report.runId,
      choice: undefined,
      title: SCRATCH.NAME,
    });

    const { agent } = started;

    return passed(
      {
        model: agent.model,
        machine: agent.machine ?? "unset",
        created: started.created,
        scratchTask: task.id,
        skill,
        ...measured,
      },
      {
        ids: {
          agentId: agent.id,
          conversationId: agent.conversationId,
          taskId: agent.taskId ?? undefined,
        },
      },
    );
  });

const sessionIds = (context: StepContext, conversationId: string) =>
  Effect.gen(function* () {
    const sessionId = yield* recordedRuntimeSession({ userId: SCRATCH.USER_ID, conversationId });

    if (sessionId === undefined) return {};
    const row = yield* sessionRowOf(sessionId);
    const known = context.report.ids.instanceIds;

    return {
      sessionId,
      instanceIds:
        row === undefined || known.includes(row.instanceId) ? known : [...known, row.instanceId],
    };
  });

const BOOT_PROBE = [
  'echo "uploads-left $(ls -A /tmp/.sandbox-uploads 2>/dev/null | wc -l)"',
  'echo "runner-upload $(ls -A /tmp/agent-runner 2>/dev/null | wc -l)"',
  "ps -eo pid,user,etime,args | grep -E 'node|sh /tmp|sudo' | grep -v grep | head -20",
].join("; ");

const settledOr = <A, E, R>(effect: Effect.Effect<A, E, R>, show: (value: A) => string) =>
  Effect.map(Effect.result(effect), (result) =>
    Result.isSuccess(result) ? show(result.success) : `unread: ${failureKind(result.failure)}`,
  );

const bootLeft = (context: StepContext, sessionId: string | undefined) =>
  Effect.gen(function* () {
    if (sessionId === undefined) return { box: "no session" };
    const name = yield* recordedSandboxName(sessionId);

    if (name === undefined) return { box: "no sandbox recorded" };
    const sandbox = yield* Sandbox;
    const lifecycle = sandboxLifecycle(sandbox, yield* Effect.context<DatabaseServices>());
    const found = Option.getOrUndefined(yield* lifecycle.findPlace(SCRATCH.USER_ID, sessionId));
    const runner = found?.runner?.handle;

    const target =
      runner === undefined ? undefined : { name: runner.name, running: runner.running };

    const exit =
      runner === undefined || target === undefined
        ? "no runner recorded"
        : yield* settledOr(sandbox.commandExit(target, runner.command), (code) => String(code));

    const stderr =
      runner === undefined || target === undefined
        ? "no runner recorded"
        : yield* settledOr(
            sandbox.commandStderrTail(target, runner.command, context.secrets),
            (tail) => reportedOutput(tail ?? "none", context.secrets),
          );

    const probed = yield* settledOr(ranOn(name, BOOT_PROBE, context.secrets), (ran) => ran.stdout);

    return { box: name, runnerExit: exit, runnerStderr: stderr, boxProbe: probed };
  }).pipe(Effect.catchCause(() => Effect.succeed({ box: "unread" })));

const turnSettled = (context: StepContext) =>
  Effect.gen(function* () {
    const { agentId, conversationId } = context.report.ids;

    if (agentId === undefined || conversationId === undefined) return failed({ agent: "missing" });
    const turn = (yield* latestTurnsOfReached([conversationId])).get(conversationId);
    const paid = yield* agentPayerOf(agentId);
    const ids = yield* sessionIds(context, conversationId);
    const boot = Option.getOrUndefined(yield* agentBootOf(agentId));

    const facts = {
      status: turn?.status ?? "none",
      payer: paid?.payer ?? "unrecorded",
      bootPhase: boot?.phase ?? "none",
      bootFailure: boot?.failure ?? "none",
    };

    if (turn === undefined && boot?.phase === BOOT_PHASE.FAILED) {
      return failed({ ...facts, ...(yield* bootLeft(context, ids.sessionId)) }, { ids });
    }

    if (paid !== undefined && paid.payer !== null && paid.payer !== AGENT_PAYER.API_KEY)
      return failed(facts, { ids });

    if (turn === undefined || TURN_OPEN.some((open) => open === turn.status)) {
      return waiting(facts, { ids });
    }

    if (turn.status !== TURN_STATUS.SETTLED) {
      return failed(
        {
          ...facts,
          failure: reportedOutput(turn.failure ?? "", context.secrets),
          failureDetail: reportedOutput(turn.failureDetail ?? "", context.secrets),
        },
        { ids },
      );
    }

    const finalMessage = yield* finalMessageOf(conversationId);
    const observedAt = yield* DateTime.nowAsDate;

    return passed(
      {
        ...facts,
        queuedAt: turn.queuedAt.toISOString(),
        startedAt: turn.startedAt?.toISOString() ?? "",
        settledAt: turn.settledAt?.toISOString() ?? "",
        observedAt: observedAt.toISOString(),
        finalMessage: reportedOutput(finalMessage, context.secrets),
      },
      { ids },
    );
  });

const machineAnswer = (id: string) =>
  Effect.flatMap(Sandbox, (sandbox) => sandbox.get(id)).pipe(
    Effect.match({
      onFailure: (refused) => `refused: ${refused.message}`,
      onSuccess: (listed) => listed?.status ?? "gone",
    }),
  );

const readFailedFacts = (context: StepContext, sessionId: string, name: string) =>
  Effect.gen(function* () {
    const row = yield* sessionRowOf(sessionId);
    const ids = [...new Set([name, ...context.report.ids.instanceIds])];

    const answers = yield* Effect.forEach(ids, (id) =>
      Effect.map(machineAnswer(id), (answer) => `${id}=${answer}`),
    );

    return {
      readOn: name,
      rowInstanceId: row?.instanceId ?? "no row",
      rowSnapshotId: row?.snapshotId ?? "none",
      rowSnapshotAt: row?.snapshotAt?.toISOString() ?? "none",
      providerAnswers: reportedOutput(answers.join(LIVE_SEPARATOR), context.secrets),
    };
  });

const screenshotOf = (conversationId: string) =>
  Effect.gen(function* () {
    const id = yield* latestPictureOf(conversationId);

    if (id === undefined) return undefined;
    const picture = yield* readConversationPictureBytes(conversationId, id);

    return Option.match(picture, {
      onNone: () => undefined,
      onSome: (read) => ({
        contentType: read.contentType,
        base64: Buffer.from(read.bytes).toString("base64"),
      }),
    });
  });

const TURN_OUTPUT_END = "--- turn output end ---";

function turnOutputFacts(stdout: string, runId: string) {
  return {
    nodeAnswered: /^v\d+\./mu.test(stdout),
    dockerServerAnswered: /^Server:/mu.test(stdout),
    cloned: /^[0-9a-f]{7,} /mu.test(stdout),
    markerKept: stdout.includes(runId),
  };
}

const TURN_FILE_MODES = "turn-file-modes";

function turnFilesScript(): string {
  const asAgent = "sudo -n -u agent";

  return [
    `${asAgent} cat ${WORK_FOLDER}/turn.txt`,
    `echo '${TURN_OUTPUT_END}'`,
    `echo "${CLONE_OWNER} $(stat -c %U ${CLONE_FOLDER} 2>&1) $(id -un)"`,
    `echo "${TURN_FILE_MODES} $(stat -c '%U %a' ${WORK_FOLDER}/turn.txt 2>&1) | $(stat -c '%U %a' ${WORK_FOLDER} 2>&1)"`,
    `${asAgent} cat ${WORK_FOLDER}/marker && ${asAgent} git -C ${CLONE_FOLDER} log -1 --oneline`,
  ].join("; ");
}

function turnFilesFacts(read: string, ran: { exitCode: number; stderr: string }, runId: string) {
  const [turnOutput = "", kept = ""] = read.split(TURN_OUTPUT_END);
  const output = turnOutputFacts(turnOutput, runId);

  const facts = {
    turnOutput: turnOutput.trim(),
    ...output,
    kept: kept.trim(),
    turnOutputExit: ran.exitCode,
    stderr: ran.stderr,
    cloneOwnerAndReader: lineAfter(kept, CLONE_OWNER),
    turnFileModes: lineAfter(kept, TURN_FILE_MODES),
    markerKept: kept.includes(runId),
    cloneKept: /^[0-9a-f]{7,} /mu.test(kept.trim().split("\n").at(-1) ?? ""),
  };

  const whole =
    ran.exitCode === 0 &&
    Object.values(output).every(Boolean) &&
    facts.markerKept &&
    facts.cloneKept;

  return { facts, whole };
}

function settledAtOf(report: SandboxPathReport): string | undefined {
  const settledAt = report.steps.find((each) => each.step === SANDBOX_PATH_STEP.TURN_SETTLED)?.facts
    .settledAt;

  return settledAt === undefined || settledAt === "" ? undefined : String(settledAt);
}

const putAwayByService = (context: StepContext, sessionId: string) =>
  Effect.gen(function* () {
    const row = yield* sessionRowOf(sessionId);
    const settledAt = settledAtOf(context.report);

    if (row?.snapshotId === null || row?.snapshotId === undefined || row.snapshotAt === null) {
      return undefined;
    }

    if (settledAt !== undefined && row.snapshotAt.toISOString() < settledAt) return undefined;
    const known = context.report.ids.snapshotIds;

    const after =
      settledAt === undefined
        ? "unknown"
        : `${Math.round((row.snapshotAt.getTime() - Date.parse(settledAt)) / 1000)}`;

    return {
      facts: {
        putAwayBy: "the service",
        endOfTurnSnapshotId: row.snapshotId,
        snapshotAt: row.snapshotAt.toISOString(),
        putAwaySecondsAfterSettle: after,
      },
      snapshotIds: known.includes(row.snapshotId) ? known : [...known, row.snapshotId],
    };
  });

type PutAwayByService = NonNullable<Effect.Success<ReturnType<typeof putAwayByService>>>;

const turnRead = (context: StepContext) =>
  Effect.gen(function* () {
    const { agentId, conversationId, sessionId } = context.report.ids;

    if (agentId === undefined || conversationId === undefined || sessionId === undefined) {
      return failed({ session: "missing" });
    }

    const tab = (yield* listAgentBrowserTabs(conversationId)).find((each) =>
      each.address.includes(PAGE_ADDRESS),
    );

    const screenshot = yield* screenshotOf(conversationId);
    const paid = yield* agentPayerOf(agentId);
    const reach = yield* scratchReach;
    const more = { pageTitle: tab?.title, screenshot };

    const recorded = {
      pageTitle: tab?.title ?? "no tab",
      screenshot: screenshot !== undefined,
      payer: paid?.payer ?? "unrecorded",
      model: paid?.model ?? "",
      fanOutDestinations: Object.values(reach).reduce((sum, n) => sum + n, 0),
    };

    const recordedWhole =
      tab !== undefined &&
      screenshot !== undefined &&
      recorded.payer === AGENT_PAYER.API_KEY &&
      recorded.fanOutDestinations === 0;

    const leftToResumed = (service: PutAwayByService, raced: boolean) => {
      const facts = {
        ...recorded,
        ...service.facts,
        ...(raced ? { readRacedPutAway: true } : undefined),
        turnOutput: "read on the resumed machine",
      };

      const ids = { snapshotIds: service.snapshotIds };

      return recordedWhole ? passed(facts, { ...more, ids }) : failed(facts, { ...more, ids });
    };

    const service = yield* putAwayByService(context, sessionId);

    if (service !== undefined) return leftToResumed(service, false);

    const name = yield* recordedSandboxName(sessionId);

    if (name === undefined) return failed({ ...recorded, machine: "unrecorded" }, more);

    const read = yield* Effect.result(
      ranOn(
        name,
        `${skillScript()}; echo '${HOME_PROBE_END}'; ${turnFilesScript()}`,
        context.secrets,
      ),
    );

    const raced =
      Result.isFailure(read) && Predicate.isTagged(read.failure, "SandboxGone")
        ? yield* putAwayByService(context, sessionId)
        : undefined;

    if (raced !== undefined) return leftToResumed(raced, true);

    if (Result.isFailure(read)) {
      return failed(
        {
          ...recorded,
          readError: reportedOutput(read.failure.message, context.secrets),
          ...(yield* readFailedFacts(context, sessionId, name)),
        },
        more,
      );
    }

    const ran = read.success;
    const [probes = "", turnFiles = ""] = ran.stdout.split(HOME_PROBE_END);
    const turn = turnFilesFacts(turnFiles, ran, context.report.runId);
    const skill = skillFacts(probes);
    const facts = { ...recorded, ...turn.facts, ...skill, machine: name };
    const whole = turn.whole && Object.values(skill).every(Boolean) && recordedWhole;

    return whole ? passed(facts, more) : failed(facts, more);
  });

const putAway = (context: StepContext) =>
  Effect.gen(function* () {
    const { agentId, sessionId } = context.report.ids;

    if (agentId === undefined || sessionId === undefined) return failed({ session: "missing" });
    const service = yield* putAwayByService(context, sessionId);

    const triedByCheck =
      context.report.steps.find((each) => each.step === SANDBOX_PATH_STEP.PUT_AWAY)?.facts
        .putAway !== undefined;

    if (service !== undefined) {
      const facts = triedByCheck ? { ...service.facts, putAwayBy: "the check" } : service.facts;

      return passed(facts, { ids: { snapshotIds: service.snapshotIds } });
    }

    const put = yield* Effect.scoped(
      Effect.gen(function* () {
        if (!(yield* runnerLeaseIfFreeScoped(agentId))) return false;

        return yield* sandboxPutAwayClaimed({ userId: SCRATCH.USER_ID, agentId, sessionId });
      }),
    );

    const row = yield* sessionRowOf(sessionId);
    const snapshotId = row?.snapshotId ?? null;

    if (snapshotId === null) return waiting({ putAway: put });
    const listed = yield* (yield* Sandbox).get(row?.instanceId ?? "");
    const known = context.report.ids.snapshotIds;

    return passed(
      {
        putAwayBy: "the check",
        putAway: put,
        endOfTurnSnapshotId: snapshotId,
        machineAfter: listed?.status ?? "gone",
      },
      { ids: { snapshotIds: known.includes(snapshotId) ? known : [...known, snapshotId] } },
    );
  });

const SKILL_PROBE = { MAIN: "skill-main", REFERENCE: "skill-reference" } as const;

function skillScript(): string {
  return [
    `echo ${SKILL_PROBE.MAIN} $(sudo -n -u agent wc -c < ${PATH_SKILL_FOLDER}/${INSTALLED_SKILL_MAIN_FILE})`,
    `echo ${SKILL_PROBE.REFERENCE} $(sudo -n -u agent wc -c < ${PATH_SKILL_FOLDER}/${PATH_SKILL_REFERENCE})`,
  ].join("; ");
}

function skillAndHomeScript(): string {
  return `${skillScript()}; sudo -n -u agent cat ${HOME_PROBE.FOLDER}/${HOME_PROBE.PATH}`;
}

function lineAfter(output: string, probe: string): string {
  const line = output.split("\n").find((each) => each.startsWith(`${probe} `));

  return line?.slice(probe.length + 1).trim() ?? "";
}

function probedBytes(probes: string, probe: string): number {
  return Number(lineAfter(probes, probe)) || 0;
}

function skillFacts(probes: string) {
  return {
    skillMainWhole: probedBytes(probes, SKILL_PROBE.MAIN) === bytesAt(INSTALLED_SKILL_MAIN_FILE),
    skillReferenceKept:
      probedBytes(probes, SKILL_PROBE.REFERENCE) === bytesAt(PATH_SKILL_REFERENCE),
  };
}

function probeFacts(probes: string, runId: string) {
  return { ...skillFacts(probes), homeFileRead: probes.includes(runId) };
}

const homeProbeWritten = (sessionId: string, runId: string) =>
  Effect.gen(function* () {
    const lifecycle = sandboxLifecycle(yield* Sandbox, yield* Effect.context<DatabaseServices>());
    const found = yield* lifecycle.findPlace(SCRATCH.USER_ID, sessionId);
    const place = Option.getOrUndefined(found)?.running;

    if (place === undefined) return "no running place";

    return yield* lifecycle
      .writeHomeFiles(place, [{ path: HOME_PROBE.PATH, contents: Redacted.make(runId) }])
      .pipe(
        Effect.as("written"),
        Effect.catch((failure) => Effect.succeed(`refused: ${failureKind(failure)}`)),
      );
  });

const liveUnnamed = Effect.gen(function* () {
  const live = yield* liveInstanceIds;
  const named = yield* namespaceInstanceIds((yield* Sandbox).namespace);

  return live.filter((id) => !named.includes(id));
});

const resumed = (context: StepContext) =>
  Effect.gen(function* () {
    const { sessionId, conversationId } = context.report.ids;

    if (sessionId === undefined || conversationId === undefined) {
      return failed({ session: "missing" });
    }

    const state = yield* (yield* AgentSandbox).resume(sessionId);
    const ids = yield* sessionIds(context, conversationId);

    if (state !== SANDBOX_STATE.RUNNING) return waiting({ state }, { ids });
    const name = yield* recordedSandboxName(sessionId);

    if (name === undefined) return waiting({ state, machine: "unrecorded" }, { ids });
    const homeWrite = yield* homeProbeWritten(sessionId, context.report.runId);

    const ran = yield* ranOn(
      name,
      `${skillAndHomeScript()}; echo '${HOME_PROBE_END}'; ${turnFilesScript()}`,
      context.secrets,
    );

    const unnamed = yield* liveUnnamed;
    const [probes = "", turnFiles = ""] = ran.stdout.split(HOME_PROBE_END);
    const turn = turnFilesFacts(turnFiles, ran, context.report.runId);
    const probed = probeFacts(probes, context.report.runId);

    const facts = {
      state,
      machine: name,
      ...turn.facts,
      homeWrite,
      probes: probes.trim(),
      ...probed,
      liveUnnamed: unnamed.join(LIVE_SEPARATOR),
    };

    const whole =
      turn.whole &&
      Object.values(probed).every(Boolean) &&
      homeWrite === "written" &&
      unnamed.length === 0;

    return whole ? passed(facts, { ids }) : failed(facts, { ids });
  });

const guardPlanted = (context: StepContext) =>
  Effect.gen(function* () {
    const { agentId } = context.report.ids;

    if (agentId === undefined) return failed({ agent: "missing" });
    const sandbox = yield* Sandbox;
    const home = yield* sandboxHome;
    const syntheticSessionId = `${SCRATCH.SLUG}-${context.report.runId}`;
    const before = yield* liveInstanceIds;

    yield* syntheticSessionPlanted({
      sessionId: syntheticSessionId,
      agentId,
      provider: home.provider,
      instanceId: COPIED_INSTANCE_ID,
    });

    const read = yield* recordedSandboxName(syntheticSessionId);
    yield* sandboxLetGo(syntheticSessionId);

    const idGuard =
      sandbox.ids === SANDBOX_IDS.OPAQUE
        ? "not applicable (opaque ids): deployments are kept apart by the rows' namespace"
        : yield* sandbox.get(COPIED_INSTANCE_ID).pipe(
            Effect.match({
              onFailure: (refused) => `refused before any provider call: ${refused.message}`,
              onSuccess: () => "answered: the guard let an unprefixed id through",
            }),
          );

    const facts = {
      copiedRowRead: read ?? "skipped",
      idGuard,
      snapshotDeletes: "not id-guarded by design; scoped by the rows that name them",
      liveBefore: before.join(LIVE_SEPARATOR),
    };

    const held = read === undefined && !idGuard.startsWith("answered");

    return held
      ? passed(facts, { ids: { syntheticSessionId } })
      : failed(facts, { ids: { syntheticSessionId } });
  });

const guardChecked = (context: StepContext) =>
  Effect.gen(function* () {
    const { syntheticSessionId } = context.report.ids;

    if (syntheticSessionId === undefined) return failed({ row: "missing" });
    const row = yield* sessionRowOf(syntheticSessionId);
    const after = yield* liveInstanceIds;

    const planted = context.report.steps.find(
      (each) => each.step === SANDBOX_PATH_STEP.GUARD_PLANTED,
    );

    const before = String(planted?.facts.liveBefore ?? "");
    yield* syntheticSessionDeleted(syntheticSessionId);

    const facts = {
      copiedRowUntouched: row?.instanceId === COPIED_INSTANCE_ID && row.namespace === "",
      liveBefore: before,
      liveAfter: after.join(LIVE_SEPARATOR),
      providerListUnchanged: before === after.join(LIVE_SEPARATOR),
      copiedRowDeleted: true,
    };

    return facts.copiedRowUntouched && facts.providerListUnchanged ? passed(facts) : failed(facts);
  });

const agentDeleted = (agentId: string | undefined) =>
  agentId === undefined
    ? Effect.succeed("no agent")
    : deletedAgent(storeWriter({ tools: CODER_TOOL_SET }), SCRATCH.USER_ID, agentId).pipe(
        Effect.as("deleted"),
        Effect.catch((refusal) => Effect.succeed(`not deleted: ${failureKind(refusal)}`)),
      );

const instanceGone = (id: string) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const listed = yield* sandbox.get(id);

    if (listed === undefined) {
      return { kind: GONE_KIND.INSTANCE, id, gone: true, said: "the provider answers not found" };
    }

    yield* sandbox.delete(id);
    const after = yield* sandbox.get(id);

    return {
      kind: GONE_KIND.INSTANCE,
      id,
      gone: after === undefined,
      said: after === undefined ? "deleted now; the provider answers not found" : "still listed",
    };
  });

const snapshotsGone = (ids: readonly string[]) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const kept = yield* keptSnapshotIds;
    const standing = ids.filter((id) => kept.includes(id));
    yield* Effect.forEach(standing, (id) => sandbox.deleteSnapshot(id), { discard: true });
    const after = standing.length === 0 ? kept : yield* keptSnapshotIds;

    return ids.map(
      (id): GoneRecord => ({
        kind: GONE_KIND.SNAPSHOT,
        id,
        gone: !after.includes(id),
        said: after.includes(id)
          ? "still in the provider's snapshot list"
          : standing.includes(id)
            ? "deleted now; absent from the provider's snapshot list"
            : "absent from the provider's snapshot list",
      }),
    );
  });

const tornDown = (context: StepContext) =>
  Effect.gen(function* () {
    const { ids } = context.report;
    const sandbox = yield* Sandbox;
    const owned = yield* scratchOwnedInstanceIds;
    const recorded = [...new Set([...ids.instanceIds, ...owned])];
    const instanceIds = recorded.filter((id) => providerIdOf(sandbox, id) !== undefined);
    const labels = recorded.filter((id) => providerIdOf(sandbox, id) === undefined);

    if (ids.syntheticSessionId !== undefined)
      yield* syntheticSessionDeleted(ids.syntheticSessionId);
    const agent = yield* agentDeleted(ids.agentId);
    const instances = yield* Effect.forEach(instanceIds, instanceGone);
    const snapshots = yield* snapshotsGone([...new Set(ids.snapshotIds)]);

    if (ids.baseSnapshotId !== undefined) {
      yield* baseSnapshotExpired(yield* sandboxHome, ids.baseSnapshotId, yield* DateTime.nowAsDate);
    }

    const live = yield* liveInstanceIds;
    const listed = yield* namespaceInstanceIds(sandbox.namespace);
    const named = listed.filter((id) => live.includes(id));
    const gone = [...instances, ...snapshots];
    const whole = gone.every((each) => each.gone) && named.length === 0;

    const facts = {
      agent,
      scratchOwned: owned.join(LIVE_SEPARATOR),
      labelsNoProviderAnswers: labels.join(LIVE_SEPARATOR),
      rowsNamingLiveMachines: named.join(LIVE_SEPARATOR),
      liveMachines: live.join(LIVE_SEPARATOR),
    };

    const kept = { gone, ids: { instanceIds } };

    if (!whole) return waiting(facts, kept);
    yield* scratchAccountDeleted;

    return passed({ ...facts, scratchAccountDeleted: true }, kept);
  });

const asStep = <R>(run: (context: StepContext) => Effect.Effect<StepDone, unknown, R>) => run;

const STEPS = {
  [SANDBOX_PATH_STEP.SCRATCH]: asStep(scratchOpened),
  [SANDBOX_PATH_STEP.BASE_EXPIRED]: asStep(baseExpired),
  [SANDBOX_PATH_STEP.BASE_BUILT]: asStep(baseBuilt),
  [SANDBOX_PATH_STEP.CONTRACT_CALLS]: asStep(contractCalls),
  [SANDBOX_PATH_STEP.CONTRACT_BOX]: asStep(contractBox),
  [SANDBOX_PATH_STEP.CONTRACT_IO]: asStep(contractIo),
  [SANDBOX_PATH_STEP.CONTRACT_SNAPSHOT]: asStep(contractSnapshot),
  [SANDBOX_PATH_STEP.CONTRACT_RESTORED]: asStep(contractRestored),
  [SANDBOX_PATH_STEP.CONTRACT_RUNNING_SLEEP]: asStep(contractRunningSleep),
  [SANDBOX_PATH_STEP.CONTRACT_SLEPT]: asStep(contractSlept),
  [SANDBOX_PATH_STEP.CONTRACT_CLEARED]: asStep(contractCleared),
  [SANDBOX_PATH_STEP.MACHINES_FREE]: asStep(machinesFree),
  [SANDBOX_PATH_STEP.AGENT_STARTED]: asStep(agentStarted),
  [SANDBOX_PATH_STEP.TURN_SETTLED]: asStep(turnSettled),
  [SANDBOX_PATH_STEP.TURN_READ]: asStep(turnRead),
  [SANDBOX_PATH_STEP.PUT_AWAY]: asStep(putAway),
  [SANDBOX_PATH_STEP.RESUMED]: asStep(resumed),
  [SANDBOX_PATH_STEP.GUARD_PLANTED]: asStep(guardPlanted),
  [SANDBOX_PATH_STEP.GUARD_CHECKED]: asStep(guardChecked),
  [SANDBOX_PATH_STEP.TORN_DOWN]: asStep(tornDown),
} as const;

export type StepServices = Effect.Services<ReturnType<(typeof STEPS)[SandboxPathStep]>>;

export const STEP_RUN: Readonly<
  Record<SandboxPathStep, (context: StepContext) => Effect.Effect<StepDone, unknown, StepServices>>
> = STEPS;
