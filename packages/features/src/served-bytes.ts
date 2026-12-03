import { HTTP_METHOD, type UnparsedWireValue, unparsedWire } from "@repo/wire";
import { Effect, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { type AccountCallEffects, type CallAnswer, callAnswered, jsonOf } from "./account-call.js";
import {
  AGENT_CALL_FAILURE,
  type AgentCallFailure,
  type AgentGitHubImageView,
  githubImageTypeSchema,
} from "./agent-view.js";
import type { FailureFacts } from "./failure-facts.js";
import { HostedUnanswered, hostedFailureFacts } from "./hosted-link.js";
import {
  type ImageBody,
  type ImageBodyUnread,
  imageBodyOf,
  imageBodyUnread,
} from "./image-body.js";
import { HOSTED_API_ERROR, hostedErrorSchema, readServiceAnswer } from "./service-wire.js";

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

type ServedFailed = {
  readonly failure: AgentCallFailure;
  readonly cause?: FailureFacts;
};

export function servedRefusal(payload: UnparsedWireValue): ServedFailed {
  const refusal = Result.getOrUndefined(readServiceAnswer(hostedErrorSchema)(payload));

  return refusal === HOSTED_API_ERROR.NOT_FOUND
    ? { failure: AGENT_CALL_FAILURE.NOT_FOUND }
    : UNANSWERED;
}

export function unansweredCall(
  answer: Exclude<CallAnswer, { readonly response: Response }>,
): ServedFailed {
  const { fault, errorName } = answer;

  const unanswered = new HostedUnanswered({
    fault,
    ...(errorName === undefined ? undefined : { errorName }),
  });

  return { ...UNANSWERED, cause: hostedFailureFacts(unanswered) };
}

export function imageAnswerOf<Type extends string>(
  read: ImageBody<Type> | ImageBodyUnread | undefined,
): ImageBody<Type> | ServedFailed {
  if (read === undefined) return UNANSWERED;

  return imageBodyUnread(read) ? unansweredCall(read) : read;
}

export function servedGitHubImage(
  call: AccountCallEffects,
  path: string,
): Effect.Effect<AgentGitHubImageView, never, HttpClient.HttpClient> {
  return Effect.flatMap(
    call.send({ method: HTTP_METHOD.GET, path }),
    (answer): Effect.Effect<AgentGitHubImageView> => {
      if (!callAnswered(answer)) return Effect.succeed(unansweredCall(answer));

      if (!answer.response.ok) {
        return Effect.map(jsonOf(answer.response), (body) => servedRefusal(unparsedWire(body)));
      }

      return Effect.map(imageBodyOf(answer.response, githubImageTypeSchema), imageAnswerOf);
    },
  );
}
