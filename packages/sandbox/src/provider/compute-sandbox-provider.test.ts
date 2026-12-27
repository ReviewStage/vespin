import type { ComputeSandboxConfig } from "../compute-sandbox.js";
import type {
  MemoryCommand,
  MemorySandboxHooks,
  MemorySandboxRecord,
} from "../testing/memory-provider.js";
import { memorySandbox } from "../testing/memory-sandbox.js";
import { type CommandRun, SANDBOX_IDS, SANDBOX_PORT_AUTH } from "../vocabulary.js";
import { computeSandboxProvider } from "./compute-sandbox-provider.js";
import { sandboxProviderContract } from "./provider-contract.js";

function answered(
  { ask }: MemoryCommand,
  sandbox: MemorySandboxRecord,
): CommandRun | Promise<CommandRun> | undefined {
  switch (ask.command) {
    case "sh":
      return { exitCode: 3, stdout: "out", stderr: "err" };

    case "sleep":
      return new Promise(() => {});

    case "printenv": {
      const env = new Map(Object.entries({ ...sandbox.env, ...ask.env }));

      return {
        exitCode: 0,
        stdout: ask.args.map((name) => `${env.get(name) ?? ""}\n`).join(""),
        stderr: "",
      };
    }

    default:
      return undefined;
  }
}

const wrapped = (hooks: MemorySandboxHooks, config?: Partial<ComputeSandboxConfig>) => () =>
  computeSandboxProvider(memorySandbox({ pauses: true, run: answered, ...hooks }, config).service);

sandboxProviderContract("ComputeSDK with labeled names and snapshots", wrapped({}));

sandboxProviderContract(
  "ComputeSDK with snapshots that keep their source running",
  wrapped({ snapshotKeepsSource: true }),
);

sandboxProviderContract(
  "ComputeSDK with opaque names, private ports and no snapshots",
  wrapped(
    { idOf: (label) => `sbx_${label}`, keepsNoSnapshots: true, fixedLifetime: true },
    { ids: SANDBOX_IDS.OPAQUE, portAuth: SANDBOX_PORT_AUTH.TOKEN_RETURNED_ONCE },
  ),
);
