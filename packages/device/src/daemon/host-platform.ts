import { RUNNER_ENV, RUNNER_PLACE } from "@repo/agent-runner/protocol";
import { DEVICE_CAPABILITY, type DeviceArch } from "@repo/features/device-agent-wire";
import type { LocalAgentClis, LocalAgentPlatformSeam } from "@repo/host/seams";
import { Effect } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { agentOnBox } from "../local-agent-box.js";
import { localAgentClis } from "../local-agent-setup.js";
import { freshFileWritten } from "../node/fresh-file.js";
import {
  agentSnapshotScript,
  agentWorktreeScript,
  cloneFolder,
  isWorktreeOf,
  repositoryReachedScript,
  worktreesRoot,
} from "../node/open-on-mac.js";
import type { HostOs } from "./host-os.js";

const RUNNER_BUNDLE = "lib/agent-runner.mjs";

const ROOT = 0;

const CLAUDE_CODE_SANDBOXED = "IS_SANDBOX";

interface HostPlatformOptions {
  readonly os: HostOs;
  readonly installFolder: string;
  readonly node: string;
  readonly arch: DeviceArch;
  readonly stateRoot: string;
  readonly tempFolder: string;
  readonly user: { readonly uid: number; readonly gid: number };
  readonly clis?: LocalAgentClis | undefined;
}

export const hostPlatform = Effect.fnUntraced(function* (
  options: HostPlatformOptions,
): Effect.fn.Return<LocalAgentPlatformSeam, never, ChildProcessSpawner.ChildProcessSpawner> {
  const clis =
    options.clis ?? localAgentClis(options.stateRoot, options.os.agentClis(options.arch));

  return {
    launch: (runner) =>
      agentOnBox(
        {
          command: runner.node,
          args: [runner.bundle],
          env: runner.env,
        },
        clis.paths.gh,
      ),
    tools: {
      node: options.node,
      claude: clis.paths.claude,
      codex: clis.paths.codex,
      cursorSdk: clis.paths.cursor,
    },
    clis,
    runnerBundle: `${options.installFolder}/${RUNNER_BUNDLE}`,
    runnerEnv: {
      [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST,
      ...(options.user.uid === ROOT && { [CLAUDE_CODE_SANDBOXED]: "1" }),
    },
    tempFolder: options.tempFolder,
    deviceName: yield* options.os.deviceName,
    deviceMachine: yield* options.os.machine,
    devicePlatform: options.os.platform,
    deviceCapabilities: [
      DEVICE_CAPABILITY.DISCARD,
      DEVICE_CAPABILITY.PERMISSION_MODES,
      DEVICE_CAPABILITY.DIFF_CHECKOUT,
      DEVICE_CAPABILITY.GITHUB_SIGN_IN,
      DEVICE_CAPABILITY.KEEPS_IDENTITY,
      DEVICE_CAPABILITY.ACCOUNT_CREDENTIALS,
      DEVICE_CAPABILITY.UPLOAD_FILE,
      DEVICE_CAPABILITY.FETCH_FILE,
      DEVICE_CAPABILITY.FILE_IMAGES,
      DEVICE_CAPABILITY.REPOSITORY_WORKTREES,
    ],
    deviceArch: options.arch,
    worktreeScript: ({ home, repository, worktree, agentId, branch }) =>
      agentWorktreeScript({
        repository,
        clone: cloneFolder(worktreesRoot(home), repository),
        worktree,
        agentId,
        branch,
      }),
    snapshotScript: agentSnapshotScript,
    isWorktreeOf,
    repositoryReachedScript: (repository) => repositoryReachedScript({ repository }),
    freshFile: freshFileWritten,
  };
});
