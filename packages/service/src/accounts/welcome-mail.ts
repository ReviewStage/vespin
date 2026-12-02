import { HTTP_METHOD } from "@repo/wire";
import { Clock, Context, Effect, Layer, Option } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { callAnswered } from "../core.js";
import { RESEND, readResendSender, resendCall } from "./resend.js";

export const WELCOME_MAIL_ENVIRONMENT = {
  RESEND_API_KEY: RESEND.API_KEY_ENVIRONMENT,
  FROM: "WELCOME_FROM",
} as const;

const REQUEST_TIMEOUT_MS = 3_000;

const SEND_DELAY_MS = 60 * 60 * 1_000;

const MAIL_UNSET = `${WELCOME_MAIL_ENVIRONMENT.RESEND_API_KEY} or ${WELCOME_MAIL_ENVIRONMENT.FROM} is not set, so new accounts are not sent a welcome email.`;

const WELCOME_TEMPLATE = {
  ALIAS: "founder-welcome",
  GREETING: "GREETING",
} as const;

interface WelcomeLetter {
  readonly email: string;
  readonly name: string;
}

interface WelcomeMailValues {
  readonly send: (letter: WelcomeLetter) => Effect.Effect<void>;
}

export class WelcomeMail extends Context.Service<WelcomeMail, WelcomeMailValues>()("WelcomeMail") {}

export function greetingOf(name: string): string {
  const first = firstNameOf(name);

  return first === "" ? "Hey," : `Hey ${first},`;
}

export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

export const welcomeMailFromEnvironment: Layer.Layer<WelcomeMail, never, HttpClient.HttpClient> =
  Layer.effect(
    WelcomeMail,
    Effect.gen(function* () {
      const sender = yield* readResendSender(WELCOME_MAIL_ENVIRONMENT.FROM);

      if (Option.isNone(sender)) {
        yield* Effect.logWarning(MAIL_UNSET);

        return { send: () => Effect.void };
      }

      const { key, from } = sender.value;
      const client = yield* HttpClient.HttpClient;
      const call = resendCall(key, REQUEST_TIMEOUT_MS);

      return {
        send: (letter: WelcomeLetter) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const scheduledAt = new Date(now + SEND_DELAY_MS).toISOString();

            const answer = yield* call.send({
              method: HTTP_METHOD.POST,
              path: RESEND.EMAILS_PATH,
              body: JSON.stringify({
                from,
                to: [letter.email],
                scheduled_at: scheduledAt,
                template: {
                  id: WELCOME_TEMPLATE.ALIAS,
                  variables: { [WELCOME_TEMPLATE.GREETING]: greetingOf(letter.name) },
                },
              }),
            });

            if (callAnswered(answer) && answer.response.ok) return;
            yield* Effect.logWarning(
              callAnswered(answer)
                ? `Welcome email refused with status ${answer.response.status}`
                : "Welcome email did not reach Resend",
            );
          }).pipe(Effect.provideService(HttpClient.HttpClient, client)),
      };
    }),
  );
