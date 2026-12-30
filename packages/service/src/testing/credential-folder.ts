import { type CommandAsk, SANDBOX_GIT_CREDENTIAL } from "@repo/sandbox";
import { type SecretEnv, withCredentialFolder } from "../agents/credential-folder.js";

const CLOUD = { gitCredential: SANDBOX_GIT_CREDENTIAL.HELPER } as const;

const BARE = withCredentialFolder(CLOUD, () => ({ command: "", args: [] }));

const OPENING = [BARE.command, ...BARE.args.slice(0, -1)];

export function readiesCredentialFolder(ask: CommandAsk): boolean {
  const words = [ask.command, ...ask.args];

  return OPENING.every((word, index) => words[index] === word);
}

export function pastCredentialFolder<A extends CommandAsk>(ask: A): A {
  if (!readiesCredentialFolder(ask)) return ask;
  const [command = "", ...args] = [ask.command, ...ask.args].slice(OPENING.length);

  return { ...ask, command, args };
}

export function openedSecrets(secrets: SecretEnv | undefined): Readonly<Record<string, string>> {
  const opened = withCredentialFolder(
    { gitCredential: SANDBOX_GIT_CREDENTIAL.HEADER_FILE },
    (folder) => ({ command: "", args: [], env: folder.opened(secrets) }),
  );

  return opened.env;
}
