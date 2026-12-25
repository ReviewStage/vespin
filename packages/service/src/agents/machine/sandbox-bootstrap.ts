import { shellQuoted } from "@repo/features/shell-quote";
import type { CommandAsk, CommandRun, SandboxFile } from "@repo/sandbox";
import { SANDBOX_TEMP } from "@repo/sandbox";
import { Duration, Effect } from "effect";
import { AGENT_USER_SUDO, SUDO_PRESERVE_ENV } from "../agent-user-command.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { REPOSITORY_SHELL_BOUNDS } from "../repository-shell.js";
import { SERVICE_TEMP } from "../sandbox-temp-names.js";
import { LAUNCH_STEP, type LaunchStep, launchStepLogged, STEP_OUTCOME } from "./launch-steps.js";
import { HOST_NAMED_HANDOVER_BOUND } from "./sandbox-checkout.js";

export const BOOT_STAGE = {
  HANDOVER: "handover",
  CHECKOUT: "checkout",
  CREDENTIAL: "credential",
  READY: "ready",
} as const;

type BootStage = (typeof BOOT_STAGE)[keyof typeof BOOT_STAGE];

const LAUNCH_STEP_OF = {
  [BOOT_STAGE.HANDOVER]: LAUNCH_STEP.WORKSPACE_HANDOVER,
  [BOOT_STAGE.CHECKOUT]: LAUNCH_STEP.CHECKOUT,
  [BOOT_STAGE.CREDENTIAL]: LAUNCH_STEP.GITHUB_TOKEN,
  [BOOT_STAGE.READY]: LAUNCH_STEP.READY_SCRIPT,
} as const satisfies Record<BootStage, LaunchStep>;

const BOOT_STAGES: readonly BootStage[] = Object.values(BOOT_STAGE);

const BOOT_MARK = { MS: "VESPIN_BOOT_MS", FAIL: "VESPIN_BOOT_FAIL" } as const;

const BOOT_FOLDER_PREFIX = `${SANDBOX_TEMP.FOLDER}/${SERVICE_TEMP.BOOT_PREFIX}`;

const BOOTSTRAP_MODE = 0o700;

const READY_BOUND = Duration.minutes(2);

const CHECKOUT_KILL_AFTER_SECONDS = 10;

export const BOOT_BOUND = Duration.sum(
  Duration.sum(HOST_NAMED_HANDOVER_BOUND, REPOSITORY_SHELL_BOUNDS.CHECKOUT_TIMEOUT),
  READY_BOUND,
);

export interface StagedCommand {
  readonly stage: BootStage;
  readonly command: readonly string[];
}

const LANDED_THEN_ROOT = [
  'said="$(bash -c "$1" 2>&1)" || { printf "%s\\n" "$said" >&2; exit 1; }',
  "shift",
  'exec sudo -n "$@"',
].join("\n");

export function landedThenRoot(
  landing: string,
  command: readonly string[],
  env: Readonly<Record<string, string>> = {},
): CommandAsk {
  const names = Object.keys(env);

  return {
    command: "bash",
    args: [
      "-c",
      LANDED_THEN_ROOT,
      "landed",
      landing,
      ...(names.length === 0 ? [] : [`${SUDO_PRESERVE_ENV}${names.join(",")}`]),
      "--",
      ...command,
    ],
    env,
  };
}

export function checkoutCommand(script: string, envNames: readonly string[]): readonly string[] {
  return [
    "sudo",
    ...AGENT_USER_SUDO,
    `${SUDO_PRESERVE_ENV}${envNames.join(",")}`,
    "--",
    "timeout",
    `--kill-after=${CHECKOUT_KILL_AFTER_SECONDS}`,
    String(Duration.toSeconds(REPOSITORY_SHELL_BOUNDS.CHECKOUT_TIMEOUT)),
    "bash",
    "-c",
    script,
  ];
}

export function bootstrapFile(id: string, stages: readonly StagedCommand[]): SandboxFile {
  const folder = `${BOOT_FOLDER_PREFIX}${id}`;

  const script = [
    "#!/usr/bin/env bash",
    "set -uo pipefail",
    `boot=${shellQuoted(folder)}`,
    `trap 'rm -rf -- "$boot"' EXIT`,
    `cd ${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE} || exit 1`,
    'timings=""',
    "staged() {",
    '  local stage="$1" began ended status=0',
    "  shift",
    '  began="$(date +%s%3N)"',
    '  "$@" 2> "$boot/$stage.said" || status=$?',
    '  ended="$(date +%s%3N)"',
    '  timings="$timings $stage=$((ended - began))"',
    '  if [ "$status" -eq 0 ]; then return 0; fi',
    '  cat -- "$boot/$stage.said" >&2',
    `  printf '\\n%s\\n%s\\n' "${BOOT_MARK.MS}$timings" "${BOOT_MARK.FAIL} $stage $status"`,
    "  exit 1",
    "}",
    ...stages.map(({ stage, command }) => `staged ${stage} ${command.map(shellQuoted).join(" ")}`),
    `cat -- "$boot/${BOOT_STAGE.HANDOVER}.said" >&2`,
    `printf '\\n%s\\n' "${BOOT_MARK.MS}$timings"`,
    "",
  ].join("\n");

  return {
    path: `${folder}/bootstrap.sh`,
    contents: new TextEncoder().encode(script),
    mode: BOOTSTRAP_MODE,
  };
}

export interface BootFailed {
  readonly stage: BootStage;
  readonly exitCode: number;
}

const STAGE_PATTERN = BOOT_STAGES.join("|");

const TIMINGS_LINE = new RegExp(`^${BOOT_MARK.MS}((?: (?:${STAGE_PATTERN})=\\d+)*)$`, "u");

const FAIL_LINE = new RegExp(`^${BOOT_MARK.FAIL} (${STAGE_PATTERN}) (\\d+)$`, "u");

const stageNamed = (name: string | undefined) => BOOT_STAGES.find((stage) => stage === name);

export function bootFailedOf(ran: CommandRun): BootFailed | undefined {
  if (ran.exitCode === 0) return undefined;

  const failed = ran.stdout
    .split("\n")
    .map((line) => FAIL_LINE.exec(line))
    .findLast((found) => found !== null);

  const stage = stageNamed(failed?.[1]);

  return stage === undefined ? undefined : { stage, exitCode: Number(failed?.[2]) };
}

export const bootStepsLogged = (ran: CommandRun) => {
  const failed = bootFailedOf(ran);

  const timings = ran.stdout
    .split("\n")
    .map((line) => TIMINGS_LINE.exec(line)?.[1])
    .findLast((found) => found !== undefined);

  return Effect.forEach(
    timings?.trim().split(" ") ?? [],
    (timing) => {
      const [name, ms] = timing.split("=");
      const stage = stageNamed(name);

      return stage === undefined
        ? Effect.void
        : launchStepLogged(
            LAUNCH_STEP_OF[stage],
            Number(ms),
            failed?.stage === stage ? STEP_OUTCOME.FAILED : STEP_OUTCOME.DONE,
          );
    },
    { discard: true },
  );
};
