import {
  type CommandRun,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  scrubbedOutput,
} from "@repo/sandbox";
import { Effect } from "effect";
import {
  GH_LOGIN_FAILED_EXIT,
  GITHUB_SETUP_SCRIPT,
  type GitHubCredentialSetup,
} from "./github-credential.js";

const SETUP_STDERR_CHARS = 500;

const SETUP_NOT_RUN = "the sandbox's GitHub credential was not set up";

function setupAsk(setup: GitHubCredentialSetup, user: string | undefined) {
  const removed = setup.files.flatMap((file) => (file.contents === undefined ? [file.path] : []));
  const script = ["bash", "-c", GITHUB_SETUP_SCRIPT, "github-setup", setup.mode, ...removed];

  return user === undefined
    ? { command: script[0] ?? "bash", args: script.slice(1) }
    : { command: "sudo", args: ["-n", "-u", user, "-H", ...script] };
}

export const githubSetupSettled = (ran: CommandRun) =>
  Effect.gen(function* () {
    if (ran.exitCode === 0) return;

    if (ran.exitCode === GH_LOGIN_FAILED_EXIT) {
      return yield* Effect.logWarning("gh was not signed in to GitHub in a sandbox");
    }

    yield* Effect.logWarning(
      `${SETUP_NOT_RUN}: exit ${ran.exitCode}, stderr: ${scrubbedOutput(ran.stderr).slice(-SETUP_STDERR_CHARS)}`,
    );

    return yield* new SandboxUnavailable({ detail: SETUP_NOT_RUN });
  });

export const githubSetupRan = (
  api: SandboxService,
  place: SandboxRunning,
  setup: GitHubCredentialSetup,
  user?: string,
) => Effect.flatMap(api.run(place, setupAsk(setup, user)), githubSetupSettled);
