import { CHECKOUT_IDENTITY_VARIABLE } from "@repo/features/checkout-identity";
import type { CommandRun } from "@repo/sandbox";
import { REPOSITORY_SANDBOX_CONTRACT } from "../agents/repository-sandbox-contract.js";
import type { RepositorySandbox, SandboxRunOptions } from "../agents/repository-shell.js";
import { openedSecrets } from "./credential-folder.js";

interface SandboxRun {
  readonly command: string;
  readonly workingDirectory: string | undefined;
  readonly env: Readonly<Record<string, string>> | undefined;
}

export interface SandboxDouble extends RepositorySandbox {
  readonly runs: SandboxRun[];
  checkedOut: string | undefined;
  readonly clones: { repository: string; branch: string; url: string }[];
  readonly identities: { name: string; email: string }[];
}

const EXIT = { OK: 0, FAILED: 1, NOT_FOUND: 127 } as const;

function result(exitCode: number, stdout = "", stderr = ""): CommandRun {
  return { exitCode, stdout, stderr };
}

export function sandboxDouble(): SandboxDouble {
  const { PATH, VARIABLE } = REPOSITORY_SANDBOX_CONTRACT;

  const double: SandboxDouble = {
    runs: [],
    checkedOut: undefined,
    clones: [],
    identities: [],
    run: (run: SandboxRunOptions) => {
      const env =
        run.secrets === undefined ? run.env : { ...run.env, ...openedSecrets(run.secrets) };

      double.runs.push({ command: run.command, workingDirectory: run.workingDirectory, env });

      if (env?.[VARIABLE.URL] === undefined && env?.[VARIABLE.REPOSITORY] !== undefined) {
        const standing = double.checkedOut === env[VARIABLE.REPOSITORY];

        return Promise.resolve(result(standing ? EXIT.OK : EXIT.FAILED));
      }

      const url = env?.[VARIABLE.URL];

      if (url !== undefined) {
        double.clones.push({
          repository: env?.[VARIABLE.REPOSITORY] ?? "",
          branch: env?.[VARIABLE.BRANCH] ?? "",
          url,
        });
        double.checkedOut = env?.[VARIABLE.REPOSITORY];

        return Promise.resolve(result(EXIT.OK));
      }

      if (run.workingDirectory === PATH.CHECKOUT && double.checkedOut === undefined) {
        return Promise.resolve(result(EXIT.FAILED, "", "no checkout stands"));
      }

      const name = env?.[CHECKOUT_IDENTITY_VARIABLE.NAME];

      if (run.workingDirectory === PATH.CHECKOUT && name !== undefined) {
        double.identities.push({ name, email: env?.[CHECKOUT_IDENTITY_VARIABLE.EMAIL] ?? "" });

        return Promise.resolve(result(EXIT.OK));
      }

      const command = env?.[VARIABLE.COMMAND] ?? (env === undefined ? run.command : undefined);

      if (run.workingDirectory === PATH.CHECKOUT && command !== undefined) {
        return Promise.resolve(result(EXIT.NOT_FOUND, "", "command not found"));
      }

      return Promise.reject(new Error(`the sandbox double was handed a run it does not know`));
    },
  };

  return double;
}
