import { agyInstallScript, agyPath } from "@repo/agent-runner/agy-install";
import { AGENT_USER, AGY_FOLDER, AGY_PIN } from "@repo/agent-runner/pins";
import { shellQuoted } from "@repo/features/shell-quote";

export const AGY_HOME = `/home/${AGENT_USER}`;

const AGY_STATE = `${AGY_HOME}/${AGY_FOLDER.IN_HOME}`;

export const AGY_FILES = {
  TOKEN: `${AGY_STATE}/${AGY_PIN.LOGIN_FILES.TOKEN}`,
  AUTH_STATE: `${AGY_STATE}/${AGY_PIN.LOGIN_FILES.AUTH_STATE}`,
} as const;

export const AGY_BOX_ENV = {
  HOME: AGY_HOME,
  USER: AGENT_USER,
  LOGNAME: AGENT_USER,
  AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true",
  AGY_CLI_DISABLE_AUTO_UPDATE: "true",
} as const;

export const AGY_INSTALLED = `[ -x ${shellQuoted(agyPath())} ] || sudo -n sh -c ${shellQuoted(agyInstallScript())} < /dev/null`;
