import { instabox } from "@computesdk/instabox";
import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import {
  DEVICE_ARCH,
  SANDBOX_PROVIDER,
  type SandboxProviderKey,
  sandboxProviderOf,
} from "@repo/wire";
import { Config, Duration, Effect } from "effect";
import type { SandboxProviderEntry } from "../registry.js";
import { SANDBOX_UNEXTENDED_LIFETIME } from "../sandbox.js";
import { SANDBOX_IDS, SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { instaboxRefusal, sailRefusal, vercelRefusal } from "./refusals.js";
import { instaboxStateOf, sailStateOf } from "./states.js";
import { deploymentCredential } from "./vercel-credential.js";

const DEPLOYMENT_PROVIDER_ENVIRONMENT = "SANDBOX_PROVIDER";

const INSTABOX_PLAN_ENVIRONMENT = "INSTABOX_PLAN";

export const INSTABOX_PLAN = {
  FREE: "free",
  PRO: "pro",
  BUILDER: "builder",
  TEAM: "team",
} as const;

type InstaboxPlan = (typeof INSTABOX_PLAN)[keyof typeof INSTABOX_PLAN];

const INSTABOX_CALLS_AT_ONCE = {
  [INSTABOX_PLAN.FREE]: 32,
  [INSTABOX_PLAN.PRO]: 64,
  [INSTABOX_PLAN.BUILDER]: 256,
  [INSTABOX_PLAN.TEAM]: 256,
} as const satisfies Record<InstaboxPlan, number>;

const instaboxPlan = Config.Literals(Object.values(INSTABOX_PLAN), INSTABOX_PLAN_ENVIRONMENT).pipe(
  Config.withDefault(INSTABOX_PLAN.FREE),
);

const VERCEL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.VERCEL,
  open: () =>
    vercel(
      Object.assign(deploymentCredential(), {
        timeout: Duration.toMillis(SANDBOX_UNEXTENDED_LIFETIME),
        ports: [SANDBOX_ROUTED_PORT],
        daemonSsePort: false as const,
      }),
    ),
  lifetime: SANDBOX_UNEXTENDED_LIFETIME,
  ids: SANDBOX_IDS.LABELED,
  vcpus: 2,
  classify: vercelRefusal,
  stateOf: undefined,
  createOptions: { tags: true, restoreEnv: true },
  declared: { ports: [SANDBOX_ROUTED_PORT], billed: true },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
};

const SAIL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.SAIL,
  open: () => sail({}),
  lifetime: undefined,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: 2,
  classify: sailRefusal,
  stateOf: sailStateOf,
  createOptions: { tags: false, restoreEnv: false },
  declared: { ports: [SANDBOX_ROUTED_PORT], billed: true },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
};

const INSTABOX_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.INSTABOX,
  open: () => instabox({}),
  lifetime: undefined,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: 4,
  classify: instaboxRefusal,
  stateOf: instaboxStateOf,
  createOptions: { tags: true, restoreEnv: true },
  declared: { ports: [SANDBOX_ROUTED_PORT], billed: true },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
};

export const cloudSandboxEntries: Effect.Effect<
  readonly SandboxProviderEntry[],
  Config.ConfigError
> = Effect.map(instaboxPlan, (plan) => [
  VERCEL_SANDBOX_ENTRY,
  SAIL_SANDBOX_ENTRY,
  { ...INSTABOX_SANDBOX_ENTRY, callBound: INSTABOX_CALLS_AT_ONCE[plan] },
]);

export function deploymentSandboxProvider(
  environment: Readonly<Record<string, string | undefined>>,
): SandboxProviderKey | undefined {
  return sandboxProviderOf(environment[DEPLOYMENT_PROVIDER_ENVIRONMENT]);
}
