import { AGENT_USER } from "@repo/agent-runner/pins";
import {
  SANDBOX_TEMP,
  SANDBOX_TEMP_WRITTEN,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
} from "@repo/sandbox";
import { Duration, Effect } from "effect";
import { SERVICE_TEMP } from "./sandbox-temp-names.js";

const SYSTEM_TEMP = [".ICE-unix", ".X*", ".font-unix", "systemd-private-*"] as const;

const NOT_THE_AGENTS: readonly string[] = [
  ...SANDBOX_TEMP_WRITTEN,
  `${SERVICE_TEMP.BOOT_PREFIX}*`,
  SERVICE_TEMP.COPIES,
  SERVICE_TEMP.COPIES_STAGED,
  `${SERVICE_TEMP.HOME_PREFIX}*`,
  SERVICE_TEMP.RUNNER_UPLOAD,
  SERVICE_TEMP.SETUP,
  SERVICE_TEMP.SKILLS_UPLOAD,
  ...SYSTEM_TEMP,
];

const ARCHIVE = "/var/lib/vespin/temp.tar";

const TAR_KEEPS = "--numeric-owner --acls --xattrs --xattrs-include='*'";

const TEMP_MARK = {
  PACK: "temp-packed",
  UNPACK: "temp-unpacked",
  DROP: "temp-dropped",
  THAW: "temp-thawed",
} as const;

const BOUND = {
  PACK: Duration.seconds(90),
  UNPACK: Duration.minutes(3),
  DROP: Duration.seconds(30),
} as const;

const FAILED = {
  [TEMP_MARK.PACK]: "the sandbox's /tmp could not be packed",
  [TEMP_MARK.UNPACK]: "the sandbox's saved /tmp could not be unpacked",
  [TEMP_MARK.DROP]: "another agent's saved /tmp could not be deleted",
  [TEMP_MARK.THAW]: "the sandbox's agent could not be let run again",
} as const;

const ARCHIVE_WIPED = [
  'for left in "$archive"*; do',
  '  if [ -e "$left" ]; then shred -n 0 -z -u -- "$left"; fi',
  "done",
].join("\n");

const PACK_SCRIPT = [
  "set -eu",
  "umask 077",
  'archive="$1"; temp="$2"; shift 2',
  'mkdir -p -- "$(dirname -- "$archive")"',
  ARCHIVE_WIPED,
  `pkill -STOP -u ${AGENT_USER} || [ "$?" -eq 1 ]`,
  `tar --create --verbose --index-file="$archive.packed" --format=posix --sparse ${TAR_KEEPS} --anchored "$@" --file "$archive" -C "$temp" .`,
  `tar --compare --verbose --index-file="$archive.read" ${TAR_KEEPS} --file "$archive" -C "$temp"`,
  'cmp -- "$archive.packed" "$archive.read"',
  'shred -n 0 -z -u -- "$archive.packed" "$archive.read"',
  "sync",
].join("\n");

const UNPACK_SCRIPT = [
  "set -eu",
  'archive="$1"; temp="$2"',
  '[ -e "$archive" ] || exit 0',
  `tar --extract --preserve-permissions --same-owner ${TAR_KEEPS} --file "$archive" -C "$temp"`,
  ARCHIVE_WIPED,
].join("\n");

const DROP_SCRIPT = ["set -eu", 'archive="$1"', ARCHIVE_WIPED].join("\n");

const THAW_SCRIPT = ["set -eu", `pkill -CONT -u ${AGENT_USER} || [ "$?" -eq 1 ]`, DROP_SCRIPT].join(
  "\n",
);

const ranAsRoot = (
  api: SandboxService,
  place: SandboxRunning,
  mark: (typeof TEMP_MARK)[keyof typeof TEMP_MARK],
  script: string,
  within: Duration.Duration,
  excluded: readonly string[] = [],
) =>
  api
    .run(place, {
      command: "sudo",
      args: ["-n", "bash", "-c", script, mark, ARCHIVE, SANDBOX_TEMP.FOLDER, ...excluded],
      within,
    })
    .pipe(
      Effect.flatMap((ran) =>
        ran.exitCode === 0
          ? Effect.void
          : Effect.andThen(
              Effect.logError(`${FAILED[mark]}: exit ${ran.exitCode}`),
              Effect.fail(new SandboxUnavailable({ retryable: true, detail: FAILED[mark] })),
            ),
      ),
    );

export const tempPacked = (api: SandboxService, place: SandboxRunning) =>
  ranAsRoot(
    api,
    place,
    TEMP_MARK.PACK,
    PACK_SCRIPT,
    BOUND.PACK,
    NOT_THE_AGENTS.map((name) => `--exclude=./${name}`),
  );

export const tempUnpacked = (api: SandboxService, place: SandboxRunning) =>
  ranAsRoot(api, place, TEMP_MARK.UNPACK, UNPACK_SCRIPT, BOUND.UNPACK);

export const tempDropped = (api: SandboxService, place: SandboxRunning) =>
  ranAsRoot(api, place, TEMP_MARK.DROP, DROP_SCRIPT, BOUND.DROP);

export const tempThawed = (api: SandboxService, place: SandboxRunning) =>
  ranAsRoot(api, place, TEMP_MARK.THAW, THAW_SCRIPT, BOUND.DROP);
