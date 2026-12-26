import { it } from "@effect/vitest";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { listScriptRuns } from "@repo/database/models/workspace-sandbox-script-run-store";
import {
  getTestDB,
  openAgentOnOwnTask,
  openWorkspace,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { Effect } from "effect";
import { expect } from "vitest";
import { openGithubUser } from "../testing/github-app-fake.js";
import { agentSetupPolled } from "./agent-setup-record.js";

const SESSION = "sbs_setup_record_fixture";

const SANDBOX_NAME = "agent-sandbox-setup-record-fixture";

const RESULTS = "/tmp/vespin-setup-results-fixture";

it.layer(getTestDB())("a cloud setup's run record", (it) => {
  it.effect("records each repository as its setup finishes, while a later one still runs", () =>
    Effect.gen(function* () {
      const owner = yield* openGithubUser();
      const workspaceId = yield* openWorkspace(owner);
      const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
      yield* adoptedSessionSandbox(
        { sessionId: SESSION, agentId, recordedAt: new Date(0) },
        { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX_NAME },
      );

      let written = "install 0\n0 7\n";

      const sandbox = memorySandbox({
        run: ({ ask }) =>
          ask.command === "cat" && ask.args[0] === RESULTS
            ? { exitCode: 0, stdout: written, stderr: "" }
            : undefined,
      });

      const place = sandbox.stand({ name: SANDBOX_NAME });

      const commandId = yield* sandbox.service.start(place, {
        command: "bash",
        args: [],
        sudo: false,
      });

      const recorded = Effect.gen(function* () {
        return (yield* listScriptRuns(yield* workspaceDb(owner, workspaceId, WORKSPACE_ROLE.OWNER)))
          .map(({ repository, exitCode }) => ({ repository, exitCode }))
          .sort((one, other) => (one.repository ?? "").localeCompare(other.repository ?? ""));
      });

      const running = yield* agentSetupPolled({
        agentId,
        organizationId: workspaceId,
        sessionId: SESSION,
        running: place.running,
        commandId,
        results: RESULTS,
        ranAt: 0,
        repositories: ["Acme/Api", "Acme/Web"],
        recorded: 0,
        done: false,
      }).pipe(Effect.provide(sandbox.layer));

      const first = [
        { repository: null, exitCode: 0 },
        { repository: "acme/api", exitCode: 7 },
      ];

      expect({ done: running.done, runs: yield* recorded }).toEqual({ done: false, runs: first });

      written += "1 0\n";
      sandbox.exited(commandId, 7);
      const ended = yield* agentSetupPolled(running).pipe(Effect.provide(sandbox.layer));

      expect({ done: ended.done, runs: yield* recorded }).toEqual({
        done: true,
        runs: [...first, { repository: "acme/web", exitCode: 0 }],
      });
    }),
  );
});
