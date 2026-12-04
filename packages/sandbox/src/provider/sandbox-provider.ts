import { vercel } from "@computesdk/vercel";
import { Duration } from "effect";
import { SANDBOX_UNEXTENDED_LIFETIME } from "../sandbox.js";
import { SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { deploymentCredential } from "./vercel-credential.js";

export const SANDBOX_PROVIDER = vercel(
  Object.assign(deploymentCredential(), {
    timeout: Duration.toMillis(SANDBOX_UNEXTENDED_LIFETIME),
    ports: [SANDBOX_ROUTED_PORT],
    daemonSsePort: false as const,
  }),
);
