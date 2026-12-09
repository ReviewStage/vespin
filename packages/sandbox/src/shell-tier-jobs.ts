import { type ProcessHandle, ProcessWaitTimeoutError, type ProviderInstance } from "computesdk";
import { Duration, Option } from "effect";
import { CommandGone, type NativeProcess } from "./native-commands.js";

const SHELL_TIER_JOB_ID = /^j[0-9a-z]{8}[0-9a-f]{16}$/u;

const SHELL_TIER_MISSING = /not found \(expired or never started\)/u;

function goneIfMissing(cause: unknown): never {
  if (cause instanceof Error && SHELL_TIER_MISSING.test(cause.message)) {
    throw new CommandGone({ detail: cause.message });
  }

  throw cause;
}

function shellTierProcess(handle: ProcessHandle): NativeProcess {
  return {
    id: handle.jobId,
    ended: (within, signal) =>
      handle.wait({ timeout: Duration.toMillis(within), signal }).then(
        ({ exitCode }) => Option.some(exitCode),
        (cause: unknown) =>
          cause instanceof ProcessWaitTimeoutError ? Option.none() : goneIfMissing(cause),
      ),
    output: () => handle.status().then(({ stdout, stderr }) => ({ stdout, stderr }), goneIfMissing),
    signaled: (sent) => handle.kill(sent).catch(goneIfMissing),
    stdin: undefined,
    released: () => undefined,
  };
}

export function isShellTierJob(commandId: string): boolean {
  return SHELL_TIER_JOB_ID.test(commandId);
}

export async function shellTierAttached(
  instance: ProviderInstance,
  commandId: string,
): Promise<NativeProcess> {
  if (instance.attachProcess === undefined) {
    throw new CommandGone({ detail: "the provider attaches no shell-tier job" });
  }

  return shellTierProcess(await instance.attachProcess(commandId));
}
