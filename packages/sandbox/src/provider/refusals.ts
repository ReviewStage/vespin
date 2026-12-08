import { APIError } from "@vercel/sandbox";
import {
  answeredRefusal,
  errorWords,
  type ProviderRefusal,
  REFUSAL,
  refused,
  statusRefusal,
} from "../refusal.js";

const VERCEL_CREDENTIAL_SAID =
  /^(?:Vercel authentication failed|Vercel team\/project configuration failed|Missing Vercel)/u;

export function vercelRefusal(cause: unknown): ProviderRefusal {
  if (cause instanceof APIError) return statusRefusal(cause.response.status, cause.message);

  if (VERCEL_CREDENTIAL_SAID.test(errorWords(cause))) return refused(REFUSAL.CREDENTIAL);

  return answeredRefusal(cause);
}
