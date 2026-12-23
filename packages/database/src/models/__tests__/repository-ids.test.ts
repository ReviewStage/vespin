import { expect, it } from "@effect/vitest";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { automation } from "../../schemas/automation.js";
import { githubRepository } from "../../schemas/github-repository.js";
import { repositoryPin } from "../../schemas/repository-pin.js";
import { task } from "../../schemas/task.js";
import { getTestDB, migrationStatements, openAccount, openWorkspace } from "../../testing/index.js";
import { createAutomation, updateAutomation } from "../automation-store.js";
import { noteGitHubRepository } from "../github-repositories.js";
import { setRepositoryPin } from "../repository-pin-store.js";
import { createTask, updateTask } from "../task-store.js";

const BACKFILLS = [
  "20261223165505_repository_id_backfill_agents",
  "20261223165512_repository_id_backfill_tasks",
  "20261223165519_repository_id_backfill_rest",
];

const seen = (id: number, fullName: string, day: number) =>
  noteGitHubRepository({ id, fullName, updatedAt: new Date(Date.UTC(2026, 11, day)) });

const taskRow = (id: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({ repository: task.repository, repositoryId: task.repositoryId })
      .from(task)
      .where(eq(task.id, id)),
  );

const pinsOf = (userId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({ repository: repositoryPin.repository, repositoryId: repositoryPin.repositoryId })
      .from(repositoryPin)
      .where(eq(repositoryPin.userId, userId)),
  );

const repositoryIdsOf = (id: string) =>
  Effect.flatMap(Database, (db) =>
    db.select({ ids: automation.repositoryIds }).from(automation).where(eq(automation.id, id)),
  );

const sweep = (organizationId: string, repositories: readonly string[]) => ({
  organizationId,
  repositories,
  name: "Runway sweep",
  trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
  action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check the runway." },
  guards: AUTOMATION_DEFAULT_GUARDS,
  nextRunAt: new Date("2026-12-24T02:00:00Z"),
  webhookSecretHash: null,
  targetKind: AUTOMATION_TARGET.NEW_AGENT,
  targetAgentId: null,
});

it.layer(getTestDB())("repository ids", (it) => {
  it.effect("a write names its repository by id, and a rename keeps that id", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const organizationId = yield* openWorkspace(owner);
      yield* seen(1, "Acme/Relay", 1);
      yield* seen(2, "acme/site", 1);

      const { id } = yield* createTask(owner, {
        organizationId,
        name: "Relay",
        repository: "acme/relay",
      });

      yield* setRepositoryPin(owner, "acme/relay", true);
      expect(yield* taskRow(id)).toEqual([{ repository: "acme/relay", repositoryId: 1 }]);

      yield* seen(1, "acme/router", 2);
      expect(yield* taskRow(id)).toEqual([{ repository: "acme/router", repositoryId: 1 }]);
      expect(yield* pinsOf(owner)).toEqual([{ repository: "acme/router", repositoryId: 1 }]);

      yield* updateTask(owner, id, { repository: "acme/site" });
      expect(yield* taskRow(id)).toEqual([{ repository: "acme/site", repositoryId: 2 }]);

      yield* updateTask(owner, id, { repository: null });
      expect(yield* taskRow(id)).toEqual([{ repository: null, repositoryId: null }]);
    }),
  );

  it.effect("a name two repositories have held is the one GitHub updated last", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const organizationId = yield* openWorkspace(owner);
      yield* seen(12, "acme/reborn", 1);
      yield* seen(11, "acme/reborn", 2);

      const { id } = yield* createTask(owner, {
        organizationId,
        name: "Reborn",
        repository: "acme/reborn",
      });

      expect(yield* taskRow(id)).toEqual([{ repository: "acme/reborn", repositoryId: 11 }]);
    }),
  );

  it.effect(
    "an automation holds its repositories' ids in order, or none while one is unknown",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const organizationId = yield* openWorkspace(owner);
        yield* seen(21, "acme/one", 1);
        yield* seen(22, "acme/two", 1);

        const made = Option.getOrThrow(
          yield* createAutomation(owner, sweep(organizationId, ["acme/two", "acme/one"])),
        );

        expect(yield* repositoryIdsOf(made.id)).toEqual([{ ids: [22, 21] }]);

        yield* updateAutomation(owner, made.id, { repositories: ["acme/one", "acme/unknown"] });
        expect(yield* repositoryIdsOf(made.id)).toEqual([{ ids: null }]);

        yield* updateAutomation(owner, made.id, { repositories: [] });
        expect(yield* repositoryIdsOf(made.id)).toEqual([{ ids: [] }]);
      }),
  );

  it.effect("the backfill gives rows written without an id the one a write would", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const client = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const organizationId = yield* openWorkspace(owner);

      const { id } = yield* createTask(owner, {
        organizationId,
        name: "Older",
        repository: "Acme/Older",
      });

      const listed = Option.getOrThrow(
        yield* createAutomation(owner, sweep(organizationId, ["acme/older", "acme/newer"])),
      );

      const partly = Option.getOrThrow(
        yield* createAutomation(owner, sweep(organizationId, ["acme/older", "acme/nowhere"])),
      );

      yield* setRepositoryPin(owner, "acme/newer", true);
      yield* setRepositoryPin(owner, "acme/nowhere", true);

      yield* db.insert(githubRepository).values([
        { id: 31, fullName: "acme/older", githubUpdatedAt: new Date(2) },
        { id: 32, fullName: "acme/older", githubUpdatedAt: new Date(1) },
        { id: 33, fullName: "acme/newer", githubUpdatedAt: new Date(1) },
      ]);

      for (const migration of BACKFILLS) {
        const statements = yield* migrationStatements(migration);
        yield* Effect.forEach(statements, (statement) => client.unsafe(statement));
      }

      expect(yield* taskRow(id)).toEqual([{ repository: "Acme/Older", repositoryId: 31 }]);
      expect(yield* repositoryIdsOf(listed.id)).toEqual([{ ids: [31, 33] }]);
      expect(yield* repositoryIdsOf(partly.id)).toEqual([{ ids: null }]);
      expect(yield* pinsOf(owner)).toEqual(
        expect.arrayContaining([
          { repository: "acme/newer", repositoryId: 33 },
          { repository: "acme/nowhere", repositoryId: null },
        ]),
      );
    }),
  );
});
