import { Database, type DatabaseServices } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { HTTP_METHOD, type HttpMethod, type WireRecord } from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import { Context, Effect, Layer, Option, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { SqlSchema } from "effect/sql";
import { callAnswered } from "../core.js";
import { afterResponse } from "../http/after-response.js";
import { readAccountPerson } from "./account-person.js";
import { readResendSender, resendCall } from "./resend.js";
import { firstNameOf, greetingOf, WELCOME_MAIL_ENVIRONMENT } from "./welcome-mail.js";

const RESEND_PATH = {
  EVENTS: "/events/send",
  CONTACTS: "/contacts",
} as const;

const REQUEST_TIMEOUT_MS = 3_000;

const ONBOARDING_EVENT = {
  SIGNED_UP: "vespin.signed_up",
  INVITE_ACCEPTED: "vespin.invite_accepted",
} as const;

const ONBOARDING_PROPERTY = {
  HAS_TASK: "has_task",
  TASK_DAYS: "task_days",
  LAST_TASK_DAY: "last_task_day",
} as const;

const PRODUCT_UPDATES = {
  SEGMENT_ID: "c290144d-226c-4ad4-ab7b-0cf0cca8cd8d",
  TOPIC_ID: "011d1425-2e35-4da4-87f1-f23c4921a019",
} as const;

const TOPIC_SUBSCRIPTION = { OPT_IN: "opt_in" } as const;

const SIGNED_UP_PAYLOAD = { GREETING: "greeting" } as const;

const EVENTS_UNSET = `${WELCOME_MAIL_ENVIRONMENT.RESEND_API_KEY} or ${WELCOME_MAIL_ENVIRONMENT.FROM} is not set, so sign-ups and task activity are not sent to Resend's onboarding emails.`;

const DAY_SECONDS = 24 * 60 * 60;

interface TaskActivity {
  readonly days: number;
  readonly lastDay: number;
}

interface OnboardingEventsValues {
  readonly signedUp: (email: string, name: string) => Effect.Effect<void>;
  readonly inviteAccepted: (email: string) => Effect.Effect<void>;
  readonly taskActivity: (email: string, activity: TaskActivity) => Effect.Effect<void>;
  readonly forget: (email: string) => Effect.Effect<void>;
}

export class OnboardingEvents extends Context.Service<OnboardingEvents, OnboardingEventsValues>()(
  "OnboardingEvents",
) {}

const dayOfSignUp = sql<number>`floor(extract(epoch from (${task.createdAt} - ${user.createdAt})) / ${DAY_SECONDS})`;

const ActivityRowSchema = Schema.Struct({
  days: Schema.Number,
  lastDay: Schema.NullOr(Schema.Number),
});

const findActivity = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: ActivityRowSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({
          days: sql<number>`count(distinct ${dayOfSignUp})::int`,
          lastDay: sql<number | null>`max(${dayOfSignUp})::int`,
        })
        .from(task)
        .innerJoin(user, eq(user.id, task.userId))
        .where(eq(task.userId, userId)),
    ),
});

function contactPath(email: string): string {
  return `${RESEND_PATH.CONTACTS}/${encodeURIComponent(email)}`;
}

export const onboardingEventsFromEnvironment: Layer.Layer<
  OnboardingEvents,
  never,
  HttpClient.HttpClient
> = Layer.effect(
  OnboardingEvents,
  Effect.gen(function* () {
    const sender = yield* readResendSender(WELCOME_MAIL_ENVIRONMENT.FROM);

    if (Option.isNone(sender)) {
      yield* Effect.logWarning(EVENTS_UNSET);

      return {
        signedUp: () => Effect.void,
        inviteAccepted: () => Effect.void,
        taskActivity: () => Effect.void,
        forget: () => Effect.void,
      };
    }

    const client = yield* HttpClient.HttpClient;
    const call = resendCall(sender.value.key, REQUEST_TIMEOUT_MS);

    const send = (asked: string, method: HttpMethod, path: string, body?: WireRecord) =>
      Effect.gen(function* () {
        const answer = yield* call.send({
          method,
          path,
          body: body === undefined ? undefined : JSON.stringify(body),
        });

        if (callAnswered(answer) && answer.response.ok) return;
        yield* Effect.logWarning(
          callAnswered(answer)
            ? `Onboarding ${asked} refused with status ${answer.response.status}`
            : `Onboarding ${asked} did not reach Resend`,
        );
      }).pipe(Effect.provideService(HttpClient.HttpClient, client));

    const sendEvent = (event: string, email: string, payload: Record<string, string>) =>
      send(event, HTTP_METHOD.POST, RESEND_PATH.EVENTS, { event, email, payload });

    return {
      signedUp: (email: string, name: string) =>
        Effect.andThen(
          send("contact", HTTP_METHOD.POST, RESEND_PATH.CONTACTS, {
            email,
            first_name: firstNameOf(name),
            segments: [{ id: PRODUCT_UPDATES.SEGMENT_ID }],
            topics: [{ id: PRODUCT_UPDATES.TOPIC_ID, subscription: TOPIC_SUBSCRIPTION.OPT_IN }],
          }),
          sendEvent(ONBOARDING_EVENT.SIGNED_UP, email, {
            [SIGNED_UP_PAYLOAD.GREETING]: greetingOf(name),
          }),
        ),
      inviteAccepted: (email: string) => sendEvent(ONBOARDING_EVENT.INVITE_ACCEPTED, email, {}),
      taskActivity: (email: string, activity: TaskActivity) =>
        send("task activity", HTTP_METHOD.PATCH, contactPath(email), {
          properties: {
            [ONBOARDING_PROPERTY.HAS_TASK]: 1,
            [ONBOARDING_PROPERTY.TASK_DAYS]: activity.days,
            [ONBOARDING_PROPERTY.LAST_TASK_DAY]: activity.lastDay,
          },
        }),
      forget: (email: string) => send("contact delete", HTTP_METHOD.DELETE, contactPath(email)),
    };
  }),
);

function reportOf(
  label: string,
  userId: string,
  report: (
    events: OnboardingEventsValues,
    person: { readonly email: string; readonly name: string },
  ) => Effect.Effect<void, unknown, DatabaseServices>,
): Effect.Effect<void, never, DatabaseServices> {
  return Effect.flatMap(Effect.serviceOption(OnboardingEvents), (events) =>
    Option.isNone(events)
      ? Effect.void
      : afterResponse(
          label,
          Effect.gen(function* () {
            const person = yield* readAccountPerson(userId);

            if (person === undefined) return;
            yield* report(events.value, person);
          }),
        ),
  );
}

export function signUpReported(userId: string): Effect.Effect<void, never, DatabaseServices> {
  return reportOf("Onboarding sign-up", userId, (events, person) =>
    events.signedUp(person.email, person.name),
  );
}

export function inviteAcceptReported(userId: string): Effect.Effect<void, never, DatabaseServices> {
  return reportOf("Onboarding invitation", userId, (events, person) =>
    events.inviteAccepted(person.email),
  );
}

export function taskActivityReported(userId: string): Effect.Effect<void, never, DatabaseServices> {
  return reportOf("Onboarding task activity", userId, (events, person) =>
    Effect.gen(function* () {
      const activity = Option.getOrUndefined(yield* findActivity(userId));

      if (activity === undefined || activity.lastDay === null) return;
      yield* events.taskActivity(person.email, { days: activity.days, lastDay: activity.lastDay });
    }),
  );
}

export function onboardingForgotten(email: string): Effect.Effect<void> {
  return Effect.flatMap(Effect.serviceOption(OnboardingEvents), (events) =>
    Option.isNone(events) ? Effect.void : events.value.forget(email),
  );
}
