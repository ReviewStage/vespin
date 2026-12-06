import { cliIdentity } from "@repo/credentials/cli";
import { type CallCredential, fixedBearer, NO_CREDENTIAL } from "@repo/features";
import { CLIENT_PLATFORM, layerNamedOnService } from "@repo/features/client-identity";
import { Data, Effect, Layer, Option, Redacted, Ref } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { cliHttp, cliSignIn } from "./cli-transport.js";

export const ENVIRONMENT = {
  URL: "VESPIN_URL",
  TOKEN: "VESPIN_E2E_TOKEN",
  CLI: "VESPIN_E2E_CLI",
  BYPASS: "VERCEL_AUTOMATION_BYPASS_SECRET",
  WORKSPACE: "VESPIN_E2E_WORKSPACE",
  MANAGER: "VESPIN_E2E_MANAGER",
  ANTHROPIC_KEY: "E2E_ANTHROPIC_KEY",
  OPENAI_KEY: "E2E_OPENAI_KEY",
  GEMINI_KEY: "E2E_GEMINI_KEY",
} as const;

const PRODUCTION_HOSTS: readonly string[] = [
  "vespin.dev",
  "vespin.page",
  "fullspin.dev",
  "fullspin.page",
  "tryluke.dev",
  "luke-web-five.vercel.app",
  "vespin-stage-review.vercel.app",
  "vespin-git-main-stage-review.vercel.app",
];

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

const HTTPS = "https:";

const BYPASS_HEADER = "x-vercel-protection-bypass";

const UNAUTHORIZED = 401;

const ACCOUNT_PATH = "/api/auth";

const NO_REDIRECTS: RequestInit = { redirect: "error" };

export const ACCESS = {
  TOKEN: "token",
  CLI: "cli",
} as const;

export type Access =
  | { readonly kind: typeof ACCESS.TOKEN; readonly secret: Redacted.Redacted }
  | { readonly kind: typeof ACCESS.CLI; readonly binary: string };

export interface Preview {
  readonly origin: string;
  readonly access: Access;
  readonly refused: Ref.Ref<boolean>;
}

export class CheckFailed extends Data.TaggedError("CheckFailed")<{ readonly message: string }> {}

function refusedWords(access: Access): string {
  return access.kind === ACCESS.TOKEN
    ? `${ENVIRONMENT.TOKEN} expired or invalid: run vespin login --url $${ENVIRONMENT.URL} and set it again`
    : `The vespin CLI is not signed in to the Preview: run vespin login --url $${ENVIRONMENT.URL}`;
}

function previewHeaders(bypass: Option.Option<Redacted.Redacted>) {
  return Option.match(bypass, {
    onNone: () => ({}),
    onSome: (secret) => ({ [BYPASS_HEADER]: Redacted.value(secret) }),
  });
}

export function previewOrigin(url: string): Effect.Effect<string, CheckFailed> {
  if (!URL.canParse(url)) {
    return Effect.fail(new CheckFailed({ message: `${ENVIRONMENT.URL} is no address.` }));
  }

  const { origin, protocol, hostname } = new URL(url);
  const host = hostname.toLowerCase().replace(/\.$/u, "");

  if (PRODUCTION_HOSTS.some((named) => host === named || host.endsWith(`.${named}`))) {
    return Effect.fail(new CheckFailed({ message: `${origin} is production; name a Preview.` }));
  }

  if (protocol !== HTTPS && !LOOPBACK_HOSTS.has(host)) {
    return Effect.fail(new CheckFailed({ message: `${origin} is not HTTPS.` }));
  }

  return Effect.succeed(origin);
}

export function callCredential(access: Access): CallCredential {
  return access.kind === ACCESS.TOKEN ? fixedBearer(Redacted.value(access.secret)) : NO_CREDENTIAL;
}

export function previewHttp(preview: Preview, bypass: Option.Option<Redacted.Redacted>) {
  const headers = previewHeaders(bypass);
  const own = (url: string) => url.startsWith(`${preview.origin}/`);

  const transport =
    preview.access.kind === ACCESS.TOKEN
      ? layerNamedOnService({ platform: CLIENT_PLATFORM.CLI, version: "" }, preview.origin)
      : cliHttp(preview.access.binary, preview.origin);

  return Layer.effect(
    HttpClient.HttpClient,
    Effect.map(HttpClient.HttpClient, (http) =>
      http.pipe(
        HttpClient.mapRequest((request) =>
          own(request.url) ? HttpClientRequest.setHeaders(request, headers) : request,
        ),
        HttpClient.transform((response, request) =>
          response.pipe(
            Effect.tap(({ status }) =>
              status === UNAUTHORIZED && own(request.url)
                ? Ref.set(preview.refused, true)
                : Effect.void,
            ),
            Effect.provideService(FetchHttpClient.RequestInit, NO_REDIRECTS),
          ),
        ),
      ),
    ),
  ).pipe(Layer.provide(transport));
}

export function credentialHeld(preview: Preview): Effect.Effect<void, CheckFailed> {
  return Effect.flatMap(Ref.get(preview.refused), (refused) =>
    refused ? Effect.fail(new CheckFailed({ message: refusedWords(preview.access) })) : Effect.void,
  );
}

const tokenUserId = Effect.fnUntraced(function* (preview: Preview, secret: Redacted.Redacted) {
  const credential = fixedBearer(Redacted.value(secret));

  const identity = yield* cliIdentity(`${preview.origin}${ACCOUNT_PATH}`, credential).pipe(
    Effect.catch((failed) =>
      Effect.flatMap(credentialHeld(preview), () =>
        Effect.fail(new CheckFailed({ message: failed.message })),
      ),
    ),
  );

  return identity.id;
});

const cliUserId = Effect.fnUntraced(function* (preview: Preview, binary: string) {
  const identity = yield* cliSignIn(binary, preview.origin);

  if ("failure" in identity) {
    return yield* new CheckFailed({ message: `vespin whoami failed: ${identity.failure}` });
  }

  return "id" in identity ? identity.id : undefined;
});

export const signInFresh = Effect.fnUntraced(function* (preview: Preview) {
  const { access } = preview;

  if (access.kind === ACCESS.CLI) yield* cliUserId(preview, access.binary);
});

export const accountId = Effect.fnUntraced(function* (preview: Preview) {
  const { access } = preview;

  const id =
    access.kind === ACCESS.TOKEN
      ? yield* tokenUserId(preview, access.secret)
      : yield* cliUserId(preview, access.binary);

  yield* credentialHeld(preview);

  if (id !== undefined) return id;

  return yield* new CheckFailed({ message: refusedWords(preview.access) });
});
