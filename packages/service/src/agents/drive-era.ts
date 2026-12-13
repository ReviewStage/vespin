import { createHash } from "node:crypto";
import {
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  type SandboxVolumeMount,
} from "@repo/sandbox";
import { Duration, Effect } from "effect";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { LINK_SANDBOX_STATE_FOLDER } from "./sandbox-state-folder.js";

const DRIVE_NAME = {
  MOST: 64,
  DIGEST: 16,
  OWN_SUFFIX: "-drive",
  SANDBOX_PREFIX: "agent-sandbox-",
  WORKSPACE_PREFIX: "agent-workspace-drive-",
  BASE_PREFIX: "agent-base-drive-",
  KEY_DIGITS: 32,
} as const;

export const DRIVE_TO_DISK_EXIT = {
  BUSY: 75,
  NO_SPACE: 80,
  COPY_OFF_DRIVE: 81,
  UNMOUNT: 82,
  LINK_ONTO_DISK: 83,
  LINK_STATE: 84,
  WRITE_MARK: 85,
} as const;

function driveToDiskFailure(exitCode: number): string | undefined {
  switch (exitCode) {
    case DRIVE_TO_DISK_EXIT.BUSY:
      return "another migration held the lock";
    case DRIVE_TO_DISK_EXIT.NO_SPACE:
      return "no space left on disk while copying off the drive";
    case DRIVE_TO_DISK_EXIT.COPY_OFF_DRIVE:
      return "copying off the drive failed";
    case DRIVE_TO_DISK_EXIT.UNMOUNT:
      return "unmounting the drive failed";
    case DRIVE_TO_DISK_EXIT.LINK_ONTO_DISK:
      return "linking files onto disk failed";
    case DRIVE_TO_DISK_EXIT.LINK_STATE:
      return "linking the state folder failed";
    case DRIVE_TO_DISK_EXIT.WRITE_MARK:
      return "writing the migration mark failed";
    default:
      return undefined;
  }
}

export const DRIVE_TO_DISK = {
  MIGRATION: "20261209-drive-to-disk",
  MARK: "/var/lib/vespin/migrations/20261209-drive-to-disk",
  KEPT: "/var/tmp/vespin-workspace-kept",
  BOUND: Duration.minutes(20),
  BUSY_EXIT: DRIVE_TO_DISK_EXIT.BUSY,
  DELETES_AT_ONCE: 10,
} as const;

export const DRIVE_MOVE = {
  MOVED: "moved",
  NONE: "none",
} as const;

export type DriveMove = (typeof DRIVE_MOVE)[keyof typeof DRIVE_MOVE];

export const DRIVE_TO_DISK_MODE = {
  MOVE: "move",
  FINISH: "finish",
} as const;

export type DriveToDiskMode = (typeof DRIVE_TO_DISK_MODE)[keyof typeof DRIVE_TO_DISK_MODE];

const DRIVE_TO_DISK_SCRIPT = [
  "set -euo pipefail",
  'workspace="$1"',
  'kept="$2"',
  'mark="$3"',
  'mode="$4"',
  'mkdir -p -- "$(dirname -- "$mark")" "$(dirname -- "$kept")"',
  'exec 9> "$kept.lock"',
  `flock -n 9 || { echo "another drive-to-disk move holds $kept.lock" >&2; exit ${DRIVE_TO_DISK_EXIT.BUSY}; }`,
  'if [ -e "$mark" ]; then rm -rf -- "$kept"; cat -- "$mark"; exit 0; fi',
  `if [ "$mode" = ${DRIVE_TO_DISK_MODE.MOVE} ] && mountpoint -q "$workspace"; then`,
  "  killed=0",
  "  for proc in /proc/[0-9]*; do",
  '    pid="${proc#/proc/}"',
  '    [ "$pid" = "$$" ] && continue',
  '    if readlink "$proc/cwd" 2>/dev/null | grep -q "^$workspace\\(/\\|$\\)" || ls -l "$proc/fd" 2>/dev/null | grep -q " $workspace\\(/\\|$\\)"; then',
  '      if kill -KILL "$pid" 2>/dev/null; then killed=1; fi',
  "    fi",
  "  done",
  '  [ "$killed" = 0 ] || sleep 1',
  '  rm -rf -- "$kept"',
  '  mkdir -p -- "$kept"',
  '  if ! cp_err="$(cp -a -- "$workspace"/. "$kept"/ 2>&1 >/dev/null | head -c 65536)"; then',
  "    printf '%s\\n' \"$cp_err\" >&2",
  '    case "$cp_err" in',
  `      *"No space left on device"*|*"no space left on device"*) exit ${DRIVE_TO_DISK_EXIT.NO_SPACE} ;;`,
  "    esac",
  `    exit ${DRIVE_TO_DISK_EXIT.COPY_OFF_DRIVE}`,
  "  fi",
  "  sync",
  `  umount -- "$workspace" || exit ${DRIVE_TO_DISK_EXIT.UNMOUNT}`,
  "fi",
  `if mountpoint -q "$workspace"; then echo ${DRIVE_MOVE.NONE}; exit 0; fi`,
  'if [ -d "$kept" ]; then',
  `  cp -alf -- "$kept"/. "$workspace"/ || exit ${DRIVE_TO_DISK_EXIT.LINK_ONTO_DISK}`,
  `  moved=${DRIVE_MOVE.MOVED}`,
  "else",
  `  moved=${DRIVE_MOVE.NONE}`,
  "fi",
  `(cd -- "$workspace" && ${LINK_SANDBOX_STATE_FOLDER}) || exit ${DRIVE_TO_DISK_EXIT.LINK_STATE}`,
  `{ printf '%s\\n' "$moved" > "$mark.next" && sync && mv -f -- "$mark.next" "$mark"; } || exit ${DRIVE_TO_DISK_EXIT.WRITE_MARK}`,
  'rm -rf -- "$kept"',
  'echo "$moved"',
].join("\n");

function driveNameOf(name: string): string {
  if (name.length <= DRIVE_NAME.MOST) return name;
  const digest = createHash("sha256").update(name).digest("hex").slice(0, DRIVE_NAME.DIGEST);

  return `${name.slice(0, DRIVE_NAME.MOST - DRIVE_NAME.DIGEST - 1)}-${digest}`;
}

function keyOf(...parts: readonly string[]): string {
  const digest = createHash("sha256");

  for (const part of parts) digest.update(part).update("\0");

  return digest.digest("hex").slice(0, DRIVE_NAME.KEY_DIGITS);
}

export function ownDriveOf(sandboxId: string): string {
  return driveNameOf(`${sandboxId}${DRIVE_NAME.OWN_SUFFIX}`);
}

export function workspaceDrivesOf(
  namespace: string,
  workspaceId: string,
  repositories: readonly string[],
): readonly string[] {
  const bases = new Set(
    repositories.map((fullName) =>
      driveNameOf(
        `${namespace}${DRIVE_NAME.BASE_PREFIX}${keyOf(workspaceId, fullName.toLowerCase())}`,
      ),
    ),
  );

  return [driveNameOf(`${namespace}${DRIVE_NAME.WORKSPACE_PREFIX}${keyOf(workspaceId)}`), ...bases];
}

export interface DriveSweepKnown {
  readonly namespace: string;
  readonly workspaceIds: readonly string[];
  readonly sandboxNames: readonly string[];
}

export interface DriveSweepSorted {
  readonly kept: readonly string[];
  readonly orphaned: readonly string[];
  readonly unknown: readonly string[];
}

export function drivesSorted(listed: readonly string[], known: DriveSweepKnown): DriveSweepSorted {
  const standing = new Set([
    ...known.workspaceIds.flatMap((workspaceId) =>
      workspaceDrivesOf(known.namespace, workspaceId, []),
    ),
    ...known.sandboxNames.map(ownDriveOf),
  ]);

  const driveEra = (name: string) =>
    name.startsWith(`${known.namespace}${DRIVE_NAME.BASE_PREFIX}`) ||
    name.startsWith(`${known.namespace}${DRIVE_NAME.WORKSPACE_PREFIX}`) ||
    (name.startsWith(`${known.namespace}${DRIVE_NAME.SANDBOX_PREFIX}`) &&
      name.endsWith(DRIVE_NAME.OWN_SUFFIX));

  return {
    kept: listed.filter((name) => standing.has(name)),
    orphaned: listed.filter((name) => !standing.has(name) && driveEra(name)),
    unknown: listed.filter((name) => !standing.has(name) && !driveEra(name)),
  };
}

function ownDriveMount(sandboxId: string): SandboxVolumeMount {
  return { volume: ownDriveOf(sandboxId), at: REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE };
}

export const ownDriveStanding = (
  api: SandboxService,
  sandboxId: string,
): Effect.Effect<SandboxVolumeMount | undefined, SandboxUnavailable> =>
  api.capabilities.volumes
    ? api.volumeStands(ownDriveOf(sandboxId)).pipe(
        Effect.map((stands) => (stands ? ownDriveMount(sandboxId) : undefined)),
        Effect.mapError(
          (failure) =>
            new SandboxUnavailable({
              retryable: true,
              detail: `the sandbox's own drive could not be read: ${failure.message}`,
            }),
        ),
      )
    : Effect.succeed(undefined);

export const driveMovedToDisk = (
  api: SandboxService,
  place: SandboxRunning,
  mode: DriveToDiskMode,
): Effect.Effect<DriveMove, SandboxUnavailable> =>
  api
    .run(place, {
      command: "sudo",
      args: [
        "-n",
        "bash",
        "-c",
        DRIVE_TO_DISK_SCRIPT,
        DRIVE_TO_DISK.MIGRATION,
        REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
        DRIVE_TO_DISK.KEPT,
        DRIVE_TO_DISK.MARK,
        mode,
      ],
      within: DRIVE_TO_DISK.BOUND,
    })
    .pipe(
      Effect.mapError(
        (failure) =>
          new SandboxUnavailable({
            retryable: true,
            detail: `the sandbox's drive-to-disk migration did not run: ${failure.message}`,
          }),
      ),
      Effect.flatMap((ran) => {
        if (ran.exitCode === 0) {
          return Effect.succeed(
            ran.stdout.trim().split("\n").at(-1) === DRIVE_MOVE.MOVED
              ? DRIVE_MOVE.MOVED
              : DRIVE_MOVE.NONE,
          );
        }

        const reason = driveToDiskFailure(ran.exitCode);

        return Effect.fail(
          new SandboxUnavailable({
            retryable: true,
            detail:
              reason === undefined
                ? `the sandbox's drive-to-disk migration ended ${ran.exitCode}`
                : `the sandbox's drive-to-disk migration ended ${ran.exitCode}: ${reason}`,
          }),
        );
      }),
      Effect.withSpan("web/sandboxDriveToDisk"),
    );

export const ownDriveReleased = (api: SandboxService, sandboxId: string) =>
  api.capabilities.volumes
    ? api
        .deleteVolume(ownDriveOf(sandboxId))
        .pipe(
          Effect.catch((failure) =>
            Effect.logWarning(`a sandbox's own drive was not deleted: ${failure.message}`),
          ),
        )
    : Effect.void;

export const drivesReleased = (api: SandboxService, names: readonly string[]) =>
  api.capabilities.volumes
    ? Effect.forEach(
        names,
        (name) =>
          api
            .deleteVolume(name)
            .pipe(
              Effect.catch((failure) =>
                Effect.logWarning(`a drive was not deleted: ${failure.message}`),
              ),
            ),
        { concurrency: DRIVE_TO_DISK.DELETES_AT_ONCE, discard: true },
      )
    : Effect.void;
