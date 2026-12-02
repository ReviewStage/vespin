import { feedbackDelivery } from "@repo/features/feedback";
import { Effect } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { WINDOW_SURFACE_ACT_KIND } from "../contract/index.js";
import { actPortFor, type PlatformActProcedures } from "./base.js";

type FeedbackKind = typeof WINDOW_SURFACE_ACT_KIND.FEEDBACK_SEND;

export function feedbackProcedures<Sender>(
  http: HttpClient.HttpClient,
  baseUrl: string,
): Pick<PlatformActProcedures<Sender>, FeedbackKind> {
  const port = actPortFor<Sender>();
  const feedback = feedbackDelivery({ baseUrl });
  const KIND = WINDOW_SURFACE_ACT_KIND;

  return {
    [KIND.FEEDBACK_SEND]: port[KIND.FEEDBACK_SEND].effect(function* ({ input }) {
      return yield* Effect.provideService(
        feedback.deliver(input.submission),
        HttpClient.HttpClient,
        http,
      );
    }),
  };
}
