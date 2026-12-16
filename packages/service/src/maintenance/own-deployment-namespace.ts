import { SandboxRegistry } from "@repo/sandbox";
import { Config, Effect, Option } from "effect";
import { deploymentSandboxNamespaceKnown } from "../agents/deployment-sandboxes.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { DATABASE_ENVIRONMENT } from "../db/index.js";

const DEPLOYMENT_KEYS = [
  AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT,
  AUTH_DEPLOYMENT_ENVIRONMENT.DEPLOYMENT_HOST,
  DATABASE_ENVIRONMENT.URL,
] as const;

export const ownDeploymentNamespace = Effect.gen(function* () {
  const pairs = yield* Effect.forEach(DEPLOYMENT_KEYS, (key) =>
    Effect.map(Config.option(Config.String(key)), (value) => [key, Option.getOrUndefined(value)]),
  );

  const namespace = deploymentSandboxNamespaceKnown(Object.fromEntries(pairs));
  const registry = yield* SandboxRegistry;

  return namespace !== undefined && namespace === registry.namespace ? namespace : undefined;
});
