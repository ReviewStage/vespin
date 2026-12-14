import type { CommandRun, SandboxRunning, SandboxService } from "@repo/sandbox";
import { Effect } from "effect";

const RESOLVE_HOST_NAME = `timeout 5 getent hosts "$(uname -n)" > /dev/null || printf '127.0.1.1 %s\\n' "$(uname -n)" >> /etc/hosts`;

const HOST_NAME_UNRESOLVED = "vespin-host-name-unresolved";

export const HOST_NAME_RESOLVED_FIRST = `{ ${RESOLVE_HOST_NAME}; } || echo ${HOST_NAME_UNRESOLVED}`;

const UNRESOLVED_WORDS = "A sandbox's host name was not added to its hosts";

export const hostNameWarned = (ran: CommandRun) =>
  ran.stdout.split("\n").includes(HOST_NAME_UNRESOLVED)
    ? Effect.logWarning(UNRESOLVED_WORDS)
    : Effect.void;

export const hostNameResolved = (api: SandboxService, place: SandboxRunning) =>
  api.run(place, { command: "sudo", args: ["-n", "sh", "-c", RESOLVE_HOST_NAME] }).pipe(
    Effect.flatMap((ran) =>
      ran.exitCode === 0
        ? Effect.void
        : Effect.logWarning(`${UNRESOLVED_WORDS}: exit ${ran.exitCode}`),
    ),
    Effect.catch((failure) => Effect.logWarning(`${UNRESOLVED_WORDS}: ${failure._tag}`)),
  );
