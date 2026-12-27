import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { noPositionalScopeRule } from "./no-positional-scope.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const at = (file: string, code: string) => ({ code, filename: path.join(REPOSITORY_ROOT, file) });

const model = (code: string) => at("packages/database/src/models/example.ts", code);

const HOME_WORKSPACE = "packages/database/src/models/home-workspace.ts";

const refused = (code: string, name: string, parameter: string) => ({
  ...model(code),
  errors: [{ messageId: "positionalScope", data: { name, parameter } }],
});

tester.run("no-positional-scope", noPositionalScopeRule, {
  valid: [
    at(HOME_WORKSPACE, "export function homeWorkspaceOf(userId: string) {}"),
    model("function own(userId: string) {}"),
    model("export function tasksOf(db: ScopedDatabase, taskId: string) {}"),
    model("export function record(write: { userId: string }) {}"),
    model("export const named = Effect.map(found, (userId) => userId);"),
    at("packages/service/src/agents/example.ts", "export function own(userId: string) {}"),
    at("packages/database/src/models/example.test.ts", "export function own(userId: string) {}"),
  ],
  invalid: [
    refused("export function tasksOf(userId: string) {}", "tasksOf", "userId"),
    refused(
      "export const tasksOf = (id: string, organizationId = home) => id;",
      "tasksOf",
      "organizationId",
    ),
    refused(
      "export const turnsOf = Effect.fnUntraced(function* (agentId: string) {});",
      "turnsOf",
      "agentId",
    ),
    refused(
      'export const turnsOf = Effect.fn("turnsOf")(function* (agentId: string) {});',
      "turnsOf",
      "agentId",
    ),
    refused("function own(userId: string) {}\nexport { own as tasksOf };", "own", "userId"),
    {
      ...at(HOME_WORKSPACE, "export function homeWorkspaceOf(db: ScopedDatabase) {}"),
      errors: [{ messageId: "staleBaseline", data: { name: "homeWorkspaceOf" } }],
    },
  ],
});
