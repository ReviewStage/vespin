import { agyInstallScript, agyPath } from "@repo/agent-runner/agy-install";
import { AGENT_USER } from "@repo/agent-runner/pins";
import { recordSandboxLeftBehind } from "@repo/database/models/sandbox-release-tombstones";
import { shellQuoted } from "@repo/features/shell-quote";
import { Sandbox } from "@repo/sandbox";
import { type Duration, Effect } from "effect";
import type { AgentSnapshotSource } from "../agents/coder-host/agent-image.js";
import type { CredentialFolder } from "../agents/credential-folder.js";
import { AGY_SIGN_IN } from "../agents/sandbox-credentials.js";
import { homeOf } from "../agents/sandbox-home.js";
import { leftBehindRecorded } from "../agents/sandbox-left-behind.js";
import { claimPooledSandbox, POOL_OF, type PoolHolder } from "../agents/sandbox-pool.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";

export const AGY_HOME = `/home/${AGENT_USER}`;

export const agyFilesIn = ({ agentHome }: CredentialFolder) => ({
  token: `${agentHome}/${AGY_SIGN_IN.TOKEN}`,
  authState: `${agentHome}/${AGY_SIGN_IN.AUTH_STATE}`,
});

export const AGY_BOX_ENV = {
  USER: AGENT_USER,
  LOGNAME: AGENT_USER,
  AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true",
  AGY_CLI_DISABLE_AUTO_UPDATE: "true",
} as const;

export const agyRun = ({ agentHome }: CredentialFolder, args: readonly string[]): string =>
  [
    `export HOME=${shellQuoted(agentHome)}`,
    `exec ${shellQuoted(agyPath())} ${args.join(" ")}`,
  ].join("\n");

export const AGY_INSTALLED = `[ -x ${shellQuoted(agyPath())} ] || sudo -n sh -c ${shellQuoted(agyInstallScript())} < /dev/null`;

const TAG_PURPOSE = "purpose";

export const planBoxClaimed = (
  from: AgentSnapshotSource,
  box: {
    readonly label: string;
    readonly purpose: string;
    readonly lifetime: Duration.Duration;
  },
  holder?: PoolHolder,
) =>
  Effect.flatMap(Sandbox, (api) =>
    claimPooledSandbox(
      api,
      from.snapshotId,
      leftBehindRecorded(api)(
        api.create({
          label: box.label,
          from: { snapshotId: from.snapshotId },
          tags: { [TAG_PURPOSE]: box.purpose },
          env: {},
          lifetime: box.lifetime,
        }),
      ),
      POOL_OF.BASE,
      holder,
    ),
  );

export const planBoxDeleted = (sandboxName: string) =>
  Effect.flatMap(Sandbox, (api) =>
    api.delete(sandboxName).pipe(
      Effect.catch((failure) =>
        Effect.andThen(
          Effect.logWarning(
            `A Google AI plan's sandbox delete failed: ${failure._tag}: ${failure.message}`,
          ),
          recordSandboxLeftBehind(homeOf(api), sandboxName),
        ),
      ),
      Effect.catch(logStoreFailure),
    ),
  );

export const planBoxDeletedLater = (sandboxName: string) =>
  afterResponse("A Google AI plan's sandbox delete", planBoxDeleted(sandboxName));
