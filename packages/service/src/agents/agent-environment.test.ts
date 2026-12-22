import { expect, it } from "@effect/vitest";
import { readAgent } from "@repo/database/models/agent-store";
import {
  getTestDB,
  joinManager,
  joinWorkspace,
  openAccount,
  openManagerAgent,
  openPrivateManager,
  openPrivateTask,
  openTaskAgent,
  openWorkspace,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { Effect, Layer, Option } from "effect";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { RIG_ENVIRONMENT, rigKeyRing } from "../testing/runner-rig.js";
import { saveWorkspaceVariables } from "../workspace-environment/workspace-environment.js";
import {
  deleteAgentVariable,
  listAgentEnvironment,
  saveAgentVariables,
} from "./agent-environment.js";
import {
  agentEnvironmentOf,
  environmentStampsOf,
  workspaceEnvironmentOf,
} from "./workspace-environment.js";

const ring = rigKeyRing();

const SECRET = { name: "BANK_TOKEN", value: "synthetic-bank-value-0000" };

const SHARED = { name: "REGION", value: "us-east-1" };

const SUITE = Layer.merge(getTestDB(), Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT));

const openTeam = Effect.gen(function* () {
  const owner = yield* openAccount;
  const admin = yield* openAccount;
  const creator = yield* openAccount;
  const invited = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, admin, WORKSPACE_ROLE.ADMIN);
  yield* joinWorkspace(workspace, creator);
  yield* joinWorkspace(workspace, invited);
  const manager = yield* openPrivateManager(creator, workspace);
  yield* joinManager(manager.id, invited);

  return { owner, admin, creator, invited, workspace, manager };
});

const agentOf = (userId: string, agentId: string) =>
  Effect.map(readAgent(userId, agentId), Option.getOrThrow);

it.layer(SUITE)("a private Manager's secrets", (it) => {
  it.effect("answer its members their names alone, and a workspace owner or admin not found", () =>
    Effect.gen(function* () {
      const { owner, admin, creator, invited, manager } = yield* openTeam;
      const request = { variables: [SECRET] };

      const saved = yield* saveAgentVariables(ring, creator, manager.id, request);
      expect(saved.variables).toMatchObject([{ name: SECRET.name, secret: true }]);
      expect(yield* listAgentEnvironment(invited, manager.id)).toEqual(saved);
      expect(JSON.stringify(saved)).not.toContain(SECRET.value);

      for (const userId of [owner, admin]) {
        for (const asked of [
          listAgentEnvironment(userId, manager.id),
          saveAgentVariables(ring, userId, manager.id, request),
          deleteAgentVariable(userId, manager.id, SECRET.name),
        ]) {
          expect(yield* Effect.flip(asked)).toEqual(HOSTED_REFUSAL.NOT_FOUND);
        }
      }

      expect(yield* deleteAgentVariable(invited, manager.id, SECRET.name)).toEqual({
        variables: [],
      });
    }),
  );

  it.effect("are refused, and none saved, when the runner would not redact one", () =>
    Effect.gen(function* () {
      const { creator, manager } = yield* openTeam;

      for (const value of ["", "a1b2c3d", "correct_horse_battery"]) {
        const refused = yield* Effect.flip(
          saveAgentVariables(ring, creator, manager.id, {
            variables: [SECRET, { name: "WEAK", value }],
          }),
        );

        expect(refused).toEqual({
          error: HOSTED_API_ERROR.SECRET_NOT_REDACTABLE,
          message:
            "WEAK wasn't saved. Use at least 8 characters, with a number or a symbol other than _, so it can be hidden in transcripts.",
        });
      }

      expect(yield* listAgentEnvironment(creator, manager.id)).toEqual({ variables: [] });
    }),
  );

  it.effect("reach its own sandbox, and no other agent's nor a workspace's script", () =>
    Effect.gen(function* () {
      const { owner, creator, workspace, manager } = yield* openTeam;
      yield* saveWorkspaceVariables(ring, owner, {
        workspaceId: workspace,
        secret: false,
        variables: [SHARED],
      });

      const other = yield* openPrivateManager(creator, workspace);
      const shared = yield* openManagerAgent(creator, workspace);
      const task = yield* openPrivateTask(creator, workspace, manager.id, "Raise");
      const coder = yield* openTaskAgent(creator, workspace, task.id);
      const own = yield* agentOf(creator, manager.id);
      const before = yield* environmentStampsOf(own, AGENT_MACHINE.VERCEL);
      yield* saveAgentVariables(ring, creator, manager.id, { variables: [SECRET] });

      expect(yield* agentEnvironmentOf(own, AGENT_MACHINE.VERCEL)).toEqual({
        [SHARED.name]: SHARED.value,
        [SECRET.name]: SECRET.value,
        APP_RUNNER_SECRET_NAMES: SECRET.name,
      });
      expect(yield* environmentStampsOf(own, AGENT_MACHINE.VERCEL)).not.toEqual(before);

      const workspaceOnly = { [SHARED.name]: SHARED.value };
      expect(yield* workspaceEnvironmentOf(own, AGENT_MACHINE.VERCEL)).toEqual(workspaceOnly);

      for (const id of [other.id, shared.id, coder]) {
        const agent = yield* agentOf(creator, id);
        expect(yield* agentEnvironmentOf(agent, AGENT_MACHINE.VERCEL)).toEqual(workspaceOnly);
      }
    }),
  );
});
