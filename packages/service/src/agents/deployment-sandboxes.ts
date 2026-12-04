import { createHash } from "node:crypto";
import { namespacedSandbox, Sandbox } from "@repo/sandbox";
import { namespacedSandboxSessions, SandboxSessions } from "@repo/sandbox/vercel-usage";
import { Effect, Layer } from "effect";
import { DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { DATABASE_ENVIRONMENT } from "../db/index.js";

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

export function deploymentSandboxLayer<E, R>(
  sandboxes: Layer.Layer<Sandbox, E, R>,
  environment: Readonly<Record<string, string | undefined>>,
): Layer.Layer<Sandbox, E, R> {
  const namespace = deploymentSandboxNamespace(environment);

  if (namespace === undefined) return sandboxes;

  return Layer.effect(
    Sandbox,
    Effect.map(Sandbox, (sandbox) => namespacedSandbox(sandbox, namespace)),
  ).pipe(Layer.provide(sandboxes));
}

export function deploymentSandboxSessionsLayer<E, R>(
  sessions: Layer.Layer<SandboxSessions, E, R>,
  environment: Readonly<Record<string, string | undefined>>,
): Layer.Layer<SandboxSessions, E, R> {
  const namespace = deploymentSandboxNamespace(environment);

  if (namespace === undefined) return sessions;

  return Layer.effect(
    SandboxSessions,
    Effect.map(SandboxSessions, (read) => namespacedSandboxSessions(read, namespace)),
  ).pipe(Layer.provide(sessions));
}
