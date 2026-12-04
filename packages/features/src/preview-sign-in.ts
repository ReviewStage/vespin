import { HOSTED_SERVICE_PATH } from "./service-paths.js";

export const PREVIEW_SIGN_IN = {
  PATH: "/api/previews/sign-in",
  RETURN_PARAM: "return",
} as const;

/** The steps the sign-in page returns to: a shared preview's, and a member's own MCP server's OAuth sign-in's. */
const SIGN_IN_STEPS = [
  PREVIEW_SIGN_IN.PATH,
  HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_BEGIN,
] as const;

export function signInStepReturn(search: string): string | undefined {
  const asked = new URLSearchParams(search).get(PREVIEW_SIGN_IN.RETURN_PARAM);

  if (asked === null || !SIGN_IN_STEPS.some((step) => asked.startsWith(`${step}?`))) {
    return undefined;
  }

  return asked;
}
