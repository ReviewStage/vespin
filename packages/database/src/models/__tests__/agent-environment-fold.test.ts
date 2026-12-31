import { randomBytes } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Effect, Redacted, Result } from "effect";
import { SqlClient } from "effect/sql";
import { memberDb } from "../../core/scoped-db.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openPrivateManager,
  openWorkspace,
} from "../../testing/index.js";
import {
  listAgentVariables,
  openAgentEnvironment,
  setAgentVariables,
} from "../agent-environment-store.js";
import { removeManagerMember } from "../manager-member-store.js";
import { parseKeyRing, sealAgentVariable } from "../provider-key-seal.js";
import { listWorkspaceVariables } from "../workspace-environment-store.js";

const MIGRATION = "20261231180613_agent_environment_variable_fold";

it.layer(getTestDB())("managers' variables in the table they moved out of", (it) => {
  it.effect(
    "are copied to their manager alone, still open, and a second copy changes nothing",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const userId = yield* openAccount;
        const organizationId = yield* openWorkspace(userId);
        const { id: agentId } = yield* openPrivateManager(userId, organizationId);
        const member = yield* memberDb(userId);

        const ring = Result.getOrThrow(
          parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
        );

        const sealed = (name: string, value: string) =>
          sealAgentVariable(ring, { organizationId, agentId, name }, Redacted.make(value));

        for (const name of ["BANK", "REGION"]) {
          const { keyVersion, sealedDataKey, sealedValue } = sealed(name, "old");
          yield* client`insert into agent_environment_variable (agent_id, name, key_version, sealed_data_key, sealed_value, secret, created_by, created_at) values (${agentId}, ${name}, ${keyVersion}, ${sealedDataKey}, ${sealedValue}, ${name === "BANK"}, ${userId}, '2026-12-01T00:00:00Z')`;
        }

        const statements = yield* migrationStatements(MIGRATION);

        const copied = client.withTransaction(
          Effect.forEach(statements, (statement) => client.unsafe(statement)),
        );

        yield* copied;
        yield* setAgentVariables(
          member,
          agentId,
          [{ name: "REGION", sealed: sealed("REGION", "new") }],
          false,
          new Date("2026-12-31T00:00:00Z"),
        );
        yield* copied;

        expect(yield* openAgentEnvironment(ring, organizationId, agentId)).toEqual({
          environment: { BANK: "old", REGION: "new" },
          secrets: ["BANK"],
        });
        expect((yield* listAgentVariables(member, agentId))[0]).toMatchObject({
          createdAt: new Date("2026-12-01T00:00:00Z"),
          createdBy: { userId },
        });
        expect(yield* listWorkspaceVariables(organizationId)).toEqual([]);

        yield* removeManagerMember(member, agentId, userId);
        expect(
          yield* client`select name from agent_environment_variable where agent_id = ${agentId}`,
        ).toEqual([]);
        expect((yield* openAgentEnvironment(ring, organizationId, agentId)).environment).toEqual(
          {},
        );
      }),
  );
});
