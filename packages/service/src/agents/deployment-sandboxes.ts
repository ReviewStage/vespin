import { createHash } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { baseSnapshotBorrowable } from "@repo/database/models/base-snapshots";
import {
  forgetSandboxInNamespace,
  recordSandboxInNamespace,
  sandboxRecordedInNamespace,
} from "@repo/database/models/sandbox-namespace-records";
import { parsedUrl } from "@repo/features/parsed-url";
import {
  guardedSandboxRegistry,
  namespacedSandbox,
  type SandboxRecords,
  SandboxRegistry,
  type SandboxScope,
  type SandboxService,
  SandboxUnavailable,
  standingEnvSandbox,
} from "@repo/sandbox";
import { type Context, DateTime, Duration, Effect, Layer } from "effect";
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

  return parsedUrl(url.trim())?.host || undefined;
}

function onPreview(environment: Readonly<Record<string, string | undefined>>): boolean {
  return environment[NAMESPACE_ENVIRONMENT.ENVIRONMENT]?.trim() === DEPLOYMENT_ENVIRONMENT.PREVIEW;
}

export function deploymentSandboxNamespace(
  environment: Readonly<Record<string, string | undefined>>,
): string | undefined {
  if (!onPreview(environment)) return undefined;

  const owner =
    hostOf(environment[DATABASE_ENVIRONMENT.URL]) ??
    environment[NAMESPACE_ENVIRONMENT.DEPLOYMENT_HOST]?.trim();

  if (!owner) {
    throw new Error(
      `A preview needs a readable ${DATABASE_ENVIRONMENT.URL} or a ${NAMESPACE_ENVIRONMENT.DEPLOYMENT_HOST} to name its sandboxes`,
    );
  }

  const digest = createHash("sha256").update(owner).digest("hex");

  return `${PREVIEW_NAMESPACE.MARK}${digest.slice(0, PREVIEW_NAMESPACE.DIGEST_LENGTH)}${PREVIEW_NAMESPACE.SEPARATOR}`;
}

const RECORDS_UNREAD = "this deployment's record of its sandboxes could not be read";

export function deploymentSandboxNamespaceKnown(
  environment: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const named = environment[NAMESPACE_ENVIRONMENT.ENVIRONMENT]?.trim();

  if (named === DEPLOYMENT_ENVIRONMENT.PRODUCTION) return "";

  return named === DEPLOYMENT_ENVIRONMENT.PREVIEW
    ? deploymentSandboxNamespace(environment)
    : undefined;
}

const PREVIEW_ID = new RegExp(
  `^${PREVIEW_NAMESPACE.MARK}[0-9a-f]{${PREVIEW_NAMESPACE.DIGEST_LENGTH}}${PREVIEW_NAMESPACE.SEPARATOR}`,
);

export function isPreviewNamespaceName(id: string): boolean {
  return PREVIEW_ID.test(id);
}

export function stripPreviewNamespace(id: string): string {
  return id.replace(PREVIEW_ID, "");
}

export function deploymentNamespaceHolds(namespace: string, id: string): boolean {
  return namespace === "" ? !PREVIEW_ID.test(id) : id.startsWith(namespace);
}

function namespaceRecords(services: Context.Context<DatabaseServices>): SandboxRecords {
  const stored = <A>(effect: Effect.Effect<A, StoreFailure, DatabaseServices>) =>
    effect.pipe(
      Effect.provideContext(services),
      Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: RECORDS_UNREAD })),
    );

  return {
    holds: (record) => stored(sandboxRecordedInNamespace(record)),
    borrows: ({ provider, id }) => stored(baseSnapshotBorrowable(provider, id)),
    record: (record, retention) =>
      stored(
        Effect.flatMap(DateTime.nowAsDate, (at) =>
          recordSandboxInNamespace(
            record,
            at,
            retention === undefined
              ? undefined
              : new Date(at.getTime() - Duration.toMillis(retention)),
          ),
        ),
      ),
    forget: (record) => stored(forgetSandboxInNamespace(record)),
  };
}

function deploymentSandboxScope(
  environment: Readonly<Record<string, string | undefined>>,
  services: Context.Context<DatabaseServices>,
): SandboxScope {
  const namespace = deploymentSandboxNamespace(environment);

  if (namespace === undefined) return { namespace: "", holds: (id) => !PREVIEW_ID.test(id) };

  return {
    namespace,
    holds: (id) => id.startsWith(namespace),
    records: namespaceRecords(services),
  };
}

export function deploymentSandboxLayer<E, R>(
  sandboxes: Layer.Layer<SandboxRegistry, E, R>,
  environment: Readonly<Record<string, string | undefined>>,
): Layer.Layer<SandboxRegistry, E, R | DatabaseServices> {
  return Layer.effect(
    SandboxRegistry,
    Effect.gen(function* () {
      const registry = yield* SandboxRegistry;
      const scope = deploymentSandboxScope(environment, yield* Effect.context<DatabaseServices>());

      return guardedSandboxRegistry(registry, scope.namespace, (sandbox: SandboxService) =>
        standingEnvSandbox(namespacedSandbox(sandbox, scope), SANDBOX_ENV),
      );
    }),
  ).pipe(Layer.provide(sandboxes));
}
