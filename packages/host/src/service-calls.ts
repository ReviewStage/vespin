import {
  accountCall,
  CALL_FAULT,
  type CallAnswer,
  type CallCredential,
  type CallRequest,
  NO_CREDENTIAL,
  sendInSession,
} from "@repo/features";
import { withoutTrailingSlash } from "@repo/wire";
import { Duration, Effect } from "effect";
import * as HttpClient from "effect/http/HttpClient";

export const SERVICE_CALL_AS = {
  ACCOUNT: "account",
  SESSION: "session",
} as const;

export type ServiceCallAs = (typeof SERVICE_CALL_AS)[keyof typeof SERVICE_CALL_AS];

interface ServiceCall extends CallRequest {
  readonly signed?: { readonly as: ServiceCallAs; readonly accountId: string } | undefined;
}

export type CallService = (call: ServiceCall) => Effect.Effect<CallAnswer>;

export interface ServiceCallsDependencies {
  readonly http: HttpClient.HttpClient;
  readonly serviceBaseUrl: string;
  readonly credential: CallCredential;
  readonly sessionCredential: CallCredential;
  readonly accountId: () => string | undefined;
}

const LONGEST_CALL = Duration.minutes(10);

const AUTH_PATH = "/api/auth";

const REFUSED: CallAnswer = { fault: CALL_FAULT.NETWORK, errorName: "ServiceCallRefused" };

export function serviceCalls(dependencies: ServiceCallsDependencies): CallService {
  const { http, credential, sessionCredential, accountId } = dependencies;
  const serviceBaseUrl = withoutTrailingSlash(dependencies.serviceBaseUrl);
  const { origin } = new URL(serviceBaseUrl);

  const callUnder = (held: CallCredential) =>
    accountCall({
      baseUrl: serviceBaseUrl,
      credential: held,
      requestTimeoutMs: Duration.toMillis(LONGEST_CALL),
    });

  const unsigned = callUnder(NO_CREDENTIAL).send;

  const signedAs = {
    [SERVICE_CALL_AS.ACCOUNT]: callUnder(credential).send,
    [SERVICE_CALL_AS.SESSION]: sendInSession(callUnder(sessionCredential), sessionCredential),
  };

  const reaches = (path: string): boolean => {
    const address = `${serviceBaseUrl}${path}`;

    if (!path.startsWith("/") || !URL.canParse(address)) return false;
    const url = new URL(address);
    const asked = decodedPath(url.pathname);

    return (
      url.origin === origin &&
      asked !== undefined &&
      asked !== AUTH_PATH &&
      !asked.startsWith(`${AUTH_PATH}/`)
    );
  };

  return ({ signed, ...request }) =>
    Effect.suspend((): Effect.Effect<CallAnswer> => {
      if (!reaches(request.path)) return Effect.succeed(REFUSED);

      if (signed !== undefined && signed.accountId !== accountId()) {
        return Effect.succeed({ fault: CALL_FAULT.HOLDER_CHANGED });
      }

      return Effect.provideService(
        (signed === undefined ? unsigned : signedAs[signed.as])(request),
        HttpClient.HttpClient,
        http,
      );
    });
}

function decodedPath(pathname: string): string | undefined {
  try {
    return decodeURIComponent(pathname)
      .replace(/\/{2,}/gu, "/")
      .toLowerCase();
  } catch {
    return undefined;
  }
}
