import { createHash } from "node:crypto";
import {
  guardedSandboxRegistry,
  namespacedSandbox,
  SandboxRegistry,
  type SandboxScope,
  type SandboxService,
  standingEnvSandbox,
} from "@repo/sandbox";
import { Effect, Layer } from "effect";
import { DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { DATABASE_ENVIRONMENT } from "../db/index.js";
import { SANDBOX_ENV } from "./agent-sandbox-open.js";

const NAMESPACE_ENVIRONMENT = {
  ENVIRONMENT: "VERCEL_ENV",
  DEPLOYMENT_HOST: "VERCEL_URL",
} as const;

const PREVIEW_NAMESPACE = {
  MARK: "pv",
  DIGEST_LENGTH: 6,
  SEPARATOR: "-",
} as const;

function hostOf(url: string | undefined): string | undefined {
  if (url === undefined || url.trim() === "") return undefined;

  try {
    return new URL(url.trim()).host || undefined;
  } catch {
    return undefined;
  }
}

export function deploymentSandboxNamespace(
  environment: Readonly<Record<string, string | undefined>>,
): string | undefined {
  if (environment[NAMESPACE_ENVIRONMENT.ENVIRONMENT]?.trim() !== DEPLOYMENT_ENVIRONMENT.PREVIEW) {
    return undefined;
  }

  const owner =
    hostOf(environment[DATABASE_ENVIRONMENT.URL]) ??
    environment[NAMESPACE_ENVIRONMENT.DEPLOYMENT_HOST]?.trim() ??
    "";

  const digest = createHash("sha256").update(owner).digest("hex");

  return `${PREVIEW_NAMESPACE.MARK}${digest.slice(0, PREVIEW_NAMESPACE.DIGEST_LENGTH)}${PREVIEW_NAMESPACE.SEPARATOR}`;
}

const PREVIEW_ID = new RegExp(
  `^${PREVIEW_NAMESPACE.MARK}[0-9a-f]{${PREVIEW_NAMESPACE.DIGEST_LENGTH}}${PREVIEW_NAMESPACE.SEPARATOR}`,
);

function deploymentSandboxScope(
  environment: Readonly<Record<string, string | undefined>>,
): SandboxScope {
  const namespace = deploymentSandboxNamespace(environment);

  if (namespace === undefined) return { namespace: "", holds: (id) => !PREVIEW_ID.test(id) };

  return { namespace, holds: (id) => id.startsWith(namespace) };
}

export function deploymentSandboxLayer<E, R>(
  sandboxes: Layer.Layer<SandboxRegistry, E, R>,
  environment: Readonly<Record<string, string | undefined>>,
): Layer.Layer<SandboxRegistry, E, R> {
  const scope = deploymentSandboxScope(environment);

  const guarded = (sandbox: SandboxService) =>
    standingEnvSandbox(namespacedSandbox(sandbox, scope), SANDBOX_ENV);

  return Layer.effect(
    SandboxRegistry,
    Effect.map(SandboxRegistry, (registry) =>
      guardedSandboxRegistry(registry, scope.namespace, guarded),
    ),
  ).pipe(Layer.provide(sandboxes));
}
