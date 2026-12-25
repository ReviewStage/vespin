import { HTTP_STATUS } from "@repo/wire";
import type { HostedApiError } from "../core.js";

export { HOSTED_API_ERROR, type HostedApiError } from "../core.js";

export const HOSTED_HTTP_STATUS = {
  ...HTTP_STATUS,
  OK: 200,
  CREATED: 201,
  ACCEPTED: 202,
  NO_CONTENT: 204,
  FOUND: 302,
  BAD_REQUEST: 400,
  PAYLOAD_TOO_LARGE: 413,
  UPGRADE_REQUIRED: 426,
  INTERNAL_ERROR: 500,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
} as const;

export function jsonResponse<Body extends object>(status: number, body: Body): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function errorResponse(status: number, error: HostedApiError): Response {
  return jsonResponse(status, { error });
}
