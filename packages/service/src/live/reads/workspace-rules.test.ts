import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import {
  addWorkspaceRule,
  approveWorkspaceRule,
  editWorkspaceRule,
  proposeWorkspaceRule,
} from "@repo/database/models/workspace-rule-store";
import { user } from "@repo/database/schemas/auth";
import {
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import {
  WORKSPACE_RULES_READ,
  workspaceRulesOfLiveRows,
} from "@repo/features/workspace-rules-live";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { readWorkspaceRules } from "../../workspace-rules/workspace-rules.js";
import { workspaceRulesRead } from "./workspace-rules.js";

const openUser = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

const liveRulesOf = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const statement = Option.getOrThrow(workspaceRulesRead.statements({ userId, workspaceId }));

    const rows = yield* Schema.decodeUnknownEffect(WORKSPACE_RULES_READ.rows)({
      rules: yield* runLive(statement.rules),
    });

    return workspaceRulesOfLiveRows(rows.rules);
  });

const ruleIdOf = (outcome: { readonly kind: string; readonly rule?: { readonly id: string } }) =>
  outcome.rule === undefined
    ? Effect.die(`no rule written: ${outcome.kind}`)
    : Effect.succeed(outcome.rule.id);

it.layer(getTestDB())("a workspace's rules followed live", (it) => {
  it.effect("answer what the list answers as rules are written, and nothing to an outsider", () =>
    Effect.gen(function* () {
      const owner = yield* openUser("Olive Owner");
      const teammate = yield* openUser("Tom Teammate");
      const outsider = yield* openUser("Ola Outsider");
      const workspaceId = yield* openWorkspace(owner);
      yield* joinWorkspace(workspaceId, teammate);
      yield* openWorkspace(outsider);

      const agrees = (reader: string) =>
        Effect.gen(function* () {
          const listed = yield* readWorkspaceRules(reader, workspaceId);
          expect(yield* liveRulesOf(reader, workspaceId)).toEqual(listed);

          return listed;
        });

      expect(yield* agrees(owner)).toEqual({ pinned: [], proposed: [] });

      const pinned = yield* ruleIdOf(
        yield* addWorkspaceRule(workspaceId, owner, "Never push to main."),
      );

      yield* editWorkspaceRule(workspaceId, teammate, pinned, "Never push to main directly.");
      const agentId = yield* openAgentOnOwnTask(owner, workspaceId);

      const proposed = yield* ruleIdOf(
        yield* proposeWorkspaceRule(workspaceId, "Ask before adding a dependency.", { agentId }),
      );

      yield* proposeWorkspaceRule(workspaceId, "Squash every pull request.", { agentId });
      yield* approveWorkspaceRule(workspaceId, teammate, proposed);

      const rules = yield* agrees(owner);
      expect(
        rules.pinned.map((rule) => [rule.text, rule.addedBy?.name, rule.editedBy?.name]),
      ).toEqual([
        ["Never push to main directly.", "Olive Owner", "Tom Teammate"],
        ["Ask before adding a dependency.", "Tom Teammate", undefined],
      ]);
      expect(rules.proposed.map((rule) => rule.text)).toEqual(["Squash every pull request."]);
      yield* agrees(teammate);
      expect(yield* liveRulesOf(outsider, workspaceId)).toEqual({ pinned: [], proposed: [] });
    }),
  );
});
