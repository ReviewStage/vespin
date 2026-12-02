import { Config, Effect, Option, Redacted } from "effect";
import { accountCall, fixedBearer } from "../core.js";
import { present } from "../environment.js";

export const RESEND = {
  BASE_URL: "https://api.resend.com",
  EMAILS_PATH: "/emails",
  API_KEY_ENVIRONMENT: "RESEND_API_KEY",
} as const;

interface ResendSender {
  readonly key: string;
  readonly from: string;
}

export function readResendSender(fromVariable: string): Effect.Effect<Option.Option<ResendSender>> {
  return Effect.gen(function* () {
    const read = yield* Config.all({
      key: Config.option(Config.Redacted(RESEND.API_KEY_ENVIRONMENT)),
      from: Config.option(Config.String(fromVariable)),
    }).pipe(Effect.orElseSucceed(() => ({ key: Option.none(), from: Option.none() })));

    const key = present(Option.map(read.key, Redacted.value));
    const from = present(read.from);

    return key === undefined || from === undefined ? Option.none() : Option.some({ key, from });
  });
}

export function resendCall(key: string, requestTimeoutMs: number) {
  return accountCall({
    baseUrl: RESEND.BASE_URL,
    credential: fixedBearer(key),
    requestTimeoutMs,
  });
}
