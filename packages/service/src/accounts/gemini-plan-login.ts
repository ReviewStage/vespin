import { agyPath } from "@repo/agent-runner/agy-install";
import { AGY_PIN } from "@repo/agent-runner/pins";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { shellQuoted } from "@repo/features/shell-quote";
import { Duration, Effect, Option, Redacted, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { AGY_BOX_ENV, AGY_FILES, AGY_HOME, AGY_INSTALLED } from "./gemini-plan-box.js";
import { sealGeminiPlan } from "./gemini-plan-credential.js";
import { keepSignedInUsage } from "./gemini-usage.js";
import { loginFilesRead, sandboxPlanLogin } from "./sandbox-plan-login.js";

const SIGN_IN_ADDRESS = /https:\/\/accounts\.google\.com\/[^\s"'<>]+(?=\s)/u;

const MAX_FILE_BYTES = 65_536;

const GEMINI_PLAN_HINT = "Google AI";

const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";

const USERINFO_TIMEOUT = Duration.seconds(3);

const HTTP_OK = 200;

const EmailClaimSchema = Schema.Struct({
  email: Schema.optionalKey(Schema.NonEmptyString),
});

const LoginFileIdentityJson = Schema.fromJsonString(
  Schema.Struct({
    email: Schema.optionalKey(Schema.NonEmptyString),
    id_token: Schema.optionalKey(Schema.NonEmptyString),
    idToken: Schema.optionalKey(Schema.NonEmptyString),
  }),
);

const JwtEmailClaimsJson = Schema.fromJsonString(EmailClaimSchema);

const AccessTokenJson = Schema.fromJsonString(
  Schema.Struct({
    access_token: Schema.optionalKey(Schema.NonEmptyString),
  }),
);

function readFilesScript(): string {
  return [AGY_FILES.TOKEN, AGY_FILES.AUTH_STATE]
    .map(
      (file) =>
        `if [ -s ${shellQuoted(file)} ] && [ "$(stat -c %s ${shellQuoted(file)})" -le ${MAX_FILE_BYTES} ]; then base64 -w0 ${shellQuoted(file)}; fi; echo`,
    )
    .join("\n");
}

function fileOf(line: string | undefined): string | undefined {
  if (line === undefined || line === "") return undefined;
  const bytes = Buffer.from(line, "base64");

  return bytes.length === 0 || bytes.length > MAX_FILE_BYTES ? undefined : bytes.toString("utf8");
}

interface LoginFiles {
  readonly token: string;
  readonly authState: string | undefined;
}

const loginFilesIn = (printed: string): Option.Option<LoginFiles> => {
  const [tokenLine, authStateLine] = printed.split("\n");
  const token = fileOf(tokenLine);

  return token === undefined
    ? Option.none()
    : Option.some({ token, authState: fileOf(authStateLine) });
};

function normalizedEmail(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();

  return trimmed.includes("@") ? trimmed : undefined;
}

function emailInJwt(token: string | undefined): string | undefined {
  if (token === undefined) return undefined;
  const payload = token.split(".")[1];

  if (payload === undefined) return undefined;

  const claims = Schema.decodeUnknownOption(JwtEmailClaimsJson)(
    Buffer.from(payload, "base64url").toString("utf8"),
  );

  return Option.isSome(claims) ? normalizedEmail(claims.value.email) : undefined;
}

function emailInLoginFile(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const parsed = Schema.decodeUnknownOption(LoginFileIdentityJson)(raw);

  if (Option.isNone(parsed)) return undefined;

  return (
    normalizedEmail(parsed.value.email) ?? emailInJwt(parsed.value.id_token ?? parsed.value.idToken)
  );
}

const fetchGoogleUserinfoEmail = /* @__PURE__ */ Effect.fnUntraced(function* (
  accessToken: Redacted.Redacted<string>,
) {
  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.get(GOOGLE_USERINFO_URL).pipe(
    HttpClientRequest.setHeader("accept", "application/json"),
    HttpClientRequest.bearerToken(Redacted.value(accessToken)),
  );

  const email = yield* client.execute(request).pipe(
    Effect.flatMap((response) =>
      response.status === HTTP_OK
        ? Effect.flatMap(response.json, Schema.decodeUnknownEffect(EmailClaimSchema))
        : Effect.succeed<typeof EmailClaimSchema.Type>({}),
    ),
    Effect.scoped,
    Effect.timeout(USERINFO_TIMEOUT),
    Effect.map((answer) => normalizedEmail(answer.email)),
    Effect.option,
  );

  return Option.getOrUndefined(email);
});

const geminiPlanEmailOf = /* @__PURE__ */ Effect.fnUntraced(function* (files: LoginFiles) {
  const fromFiles = emailInLoginFile(files.authState) ?? emailInLoginFile(files.token);

  if (fromFiles !== undefined) return fromFiles;

  const token = Schema.decodeUnknownOption(AccessTokenJson)(files.token);

  if (Option.isNone(token) || token.value.access_token === undefined) return undefined;

  return yield* fetchGoogleUserinfoEmail(Redacted.make(token.value.access_token));
});

interface GeminiSignIn {
  readonly files: LoginFiles;
  readonly accountEmail: string | undefined;
}

const geminiSignIn = (sandboxName: string) =>
  Effect.gen(function* () {
    const files = loginFilesIn(yield* loginFilesRead(sandboxName, readFilesScript()));

    const credential = Option.isNone(files)
      ? Option.none<GeminiSignIn>()
      : Option.some({
          files: files.value,
          accountEmail: yield* geminiPlanEmailOf(files.value),
        });

    return { credential, refusedFor: undefined };
  });

export const geminiPlanLogin = /* @__PURE__ */ sandboxPlanLogin({
  kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
  provider: PROVIDER_KEY_PROVIDER.GOOGLE,
  planName: "Google AI plan",
  program: "agy",
  box: { label: "gemini-login-", purpose: "gemini-plan-login" },
  output: `${AGY_HOME}/agy-login.out`,
  command: {
    script: `${AGY_INSTALLED} || exit\nexec ${shellQuoted(agyPath())} acp --login`,
    cwd: AGY_HOME,
    env: AGY_BOX_ENV,
  },
  addressIn: (printed) => Option.fromNullishOr(SIGN_IN_ADDRESS.exec(printed)?.[0]),
  typed: (code) => `${code}\n`,
  signIn: geminiSignIn,
  saved: ({ files, accountEmail }, { ring, placement, ...save }) =>
    saveProviderKey({
      ...save,
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
      sealed: sealGeminiPlan(ring, save.userId, files, AGY_PIN.VERSION),
      hint: GEMINI_PLAN_HINT,
      fastAccess: null,
      placement: { ...placement, ...(accountEmail === undefined ? undefined : { accountEmail }) },
    }),
  firstUsage: keepSignedInUsage,
});
