import { resolveHostedUserId } from "../auth/bearer.js";
import { integrationAccountSeams } from "./integration-account-seams.js";
import type { IntegrationsAppSeams } from "./integrations-app.js";

export function integrationsAppSeams(): IntegrationsAppSeams {
  return { resolveUserId: resolveHostedUserId, ...integrationAccountSeams() };
}
