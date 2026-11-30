import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { storeFailureLoggedRule } from "./store-failure-logged.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const SERVICE_FILE = path.join(REPOSITORY_ROOT, "packages/service/src/agents/example.ts");

const IMPORTS = [
  'import { Effect, Option } from "effect";',
  'import { readAgentContext } from "@repo/database/models/agent-store";',
  'import { readLocal } from "./local.js";',
  'import { hostedStoreOrUnavailable } from "../http/http-effect.js";',
  'import { logStoreFailure, logStoreFailureAmong } from "../http/store-failure.js";',
].join("\n");

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

function service(code: string): { code: string; filename: string } {
  return { code: `${IMPORTS}\n${code}`, filename: SERVICE_FILE };
}

function unlogged(code: string, recovery: string) {
  return {
    ...service(code),
    errors: [{ messageId: "unlogged" as const, data: { recovery, read: "readAgentContext" } }],
  };
}

tester.run("store-failure-logged", storeFailureLoggedRule, {
  valid: [
    // Tapped ahead of the recovery, piped or data-first, with either logger.
    service(
      [
        "readAgentContext(u, a).pipe(Effect.tapError(logStoreFailure), Effect.orElseSucceed(() => Option.none()));",
        "Effect.option(Effect.tapError(readAgentContext(u, a), logStoreFailureAmong));",
        "Effect.result(readAgentContext(u, a).pipe(Effect.map(f), Effect.tapError(logStoreFailure)));",
        "Effect.orElseSucceed(hostedStoreOrUnavailable(readAgentContext(u, a)), () => undefined);",
      ].join("\n"),
    ),
    // A recovery that writes the failure down itself, or recovers nothing.
    service(
      [
        "readAgentContext(u, a).pipe(Effect.catch((failure) => Effect.as(logStoreFailure(failure), undefined)));",
        'readAgentContext(u, a).pipe(Effect.catchCause((cause) => Effect.logWarning("lost", cause)));',
        "readAgentContext(u, a).pipe(Effect.ignore({ log: true }));",
        "Effect.catch(readAgentContext(u, a), () => Effect.fail(REFUSED));",
        "Effect.catch(readAgentContext(u, a), refused);",
        "Effect.catch(readAgentContext(u, a), function () { return Effect.fail(REFUSED); });",
        'readAgentContext(u, a).pipe(Effect.ignore({ "log": "Warning" }));',
        "readAgentContext(u, a).pipe(Effect.catch((e) => Effect.gen(function* () { yield* logStoreFailure(e); })));",
        'readAgentContext(u, a).pipe(Effect.catch((e) => Effect.suspend(() => Effect.logWarning("lost", e))));',
        "readAgentContext(u, a).pipe(Effect.mapError(() => REFUSED), Effect.orElseSucceed(() => undefined));",
      ].join("\n"),
    ),
    // A read of the service's own is not seen: the rule knows the store only by its models.
    service("readLocal(u).pipe(Effect.orElseSucceed(() => undefined));"),
  ],
  invalid: [
    unlogged(
      "readAgentContext(u, a).pipe(Effect.orElseSucceed(() => Option.none()));",
      "orElseSucceed",
    ),
    unlogged("readAgentContext(u, a).pipe(Effect.ignore);", "ignore"),
    // Effect's options log only where `log` is truthy.
    unlogged('Effect.ignore(readAgentContext(u, a), { message: "lost" });', "ignore"),
    unlogged("readAgentContext(u, a).pipe(Effect.ignore({ log: false }));", "ignore"),
    unlogged("readAgentContext(u, a).pipe(Effect.ignore({ log: undefined }));", "ignore"),
    // Logging inside a function the handler only defines never runs.
    unlogged(
      "readAgentContext(u, a).pipe(Effect.catch((e) => { const later = () => logStoreFailure(e); return Effect.void; }));",
      "catch",
    ),
    // `tapCause` hands its handler a Cause, which a store logger passes over.
    unlogged(
      "readAgentContext(u, a).pipe(Effect.tapCause(logStoreFailureAmong), Effect.ignore);",
      "ignore",
    ),
    unlogged("readAgentContext(u, a).pipe(Effect.orElseSucceed(constNone));", "orElseSucceed"),
    unlogged("Effect.option(readAgentContext(u, a).pipe(Effect.map(f)));", "option"),
    // A tap after the recovery is too late: the failure is gone by then.
    unlogged(
      "readAgentContext(u, a).pipe(Effect.orElseSucceed(() => undefined), Effect.tapError(logStoreFailure));",
      "orElseSucceed",
    ),
    unlogged("Effect.catch(readAgentContext(u, a), () => Effect.succeed(undefined));", "catch"),
    // An alias of the model's function is still the store's read.
    {
      code: `${IMPORTS.replace("{ readAgentContext }", "{ readAgentContext as context }")}\nEffect.result(context(u, a));`,
      filename: SERVICE_FILE,
      errors: [{ messageId: "unlogged", data: { recovery: "result", read: "context" } }],
    },
  ],
});
