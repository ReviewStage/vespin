import type { ORPCError } from "@orpc/client";
import type { ORPCErrorFromErrorMap } from "@orpc/contract";
import type { UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Predicate, Result, type Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { FAILURE_FACT, type FailureFacts } from "./failure-facts.js";
import {
  HOSTED_CALL_FAILURE,
  type HostedFailed,
  type HostedReading,
  type HostedRenames,
  type NoRenames,
  spelledFailure,
} from "./hosted-failure.js";
import {
  askHosted,
  HOSTED_DEADLINE,
  type HostedClient,
  type HostedDeadline,
  type HostedFailure,
  type HostedProcedure,
  hostedFailureFacts,
  type LivePollInput,
} from "./hosted-link.js";
import {
  type AnyLiveRead,
  LIVE_MODE,
  type LiveReadAnswer,
  type LiveReadAsked,
} from "./live-read.js";
import { LIVE_POLL, LIVE_SIGNED_OUT } from "./live-wire.js";
import { HOSTED_API_ERROR, type HostedApiError } from "./service-wire.js";

export interface HostedPoll {
  readonly after?: string | undefined;
}

export interface HostedCallOptions<As extends HostedRenames, Live extends boolean, Input = unknown>
  extends HostedReading<As, Live> {
  readonly deadline?: HostedDeadline;
  readonly idempotencyKey?: string;
  readonly poll?: Input extends LivePollInput ? HostedPoll : never;
}

type DeclaredBy<Failure> =
  Failure extends ORPCError<infer Code, infer _Data> ? Code & HostedApiError : never;

function polledInput<Input>(input: Input, poll: HostedPoll | undefined): Input {
  if (poll === undefined) return input;

  return {
    ...input,
    [LIVE_POLL.QUERY]: LIVE_POLL.ON,
    ...(poll.after === undefined ? undefined : { [LIVE_POLL.AFTER]: poll.after }),
  };
}

type Failed = { readonly failure: string; readonly cause?: FailureFacts };

function failedOf(failed: HostedFailure, reading: HostedReading<HostedRenames, boolean>): Failed {
  if (Predicate.isTagged(failed, "HostedRefused")) {
    if (reading.live === true && failed.refusal === HOSTED_API_ERROR.INVALID_TOKEN) {
      return LIVE_SIGNED_OUT;
    }

    const failure = spelledFailure(failed.refusal, reading);

    if (failure !== undefined) return { ...failed.data, failure };
  }

  return { failure: HOSTED_CALL_FAILURE.UNANSWERED, cause: hostedFailureFacts(failed) };
}

export function hostedCall<
  Input,
  Output,
  Failure,
  const As extends HostedRenames = Readonly<Record<never, never>>,
  Live extends boolean = false,
>(
  procedure: HostedProcedure<Input, Output, Failure>,
  input: Input,
  options: HostedCallOptions<As, Live, Input> = {},
): Effect.Effect<
  Output | HostedFailed<DeclaredBy<Failure>, As, Live>,
  never,
  HttpClient.HttpClient
> {
  const { poll } = options;
  const held = poll?.after === undefined ? undefined : HOSTED_DEADLINE.LIVE;

  return Effect.catch(
    askHosted(
      procedure,
      polledInput(input, poll),
      options.deadline ?? held,
      options.idempotencyKey,
    ),
    (failed) =>
      // SAFETY: `failedOf` spells the failure as `HostedFailed` types it, from the refusals the link let through, which are the procedure's declared ones.
      Effect.succeed(failedOf(failed, options) as HostedFailed<DeclaredBy<Failure>, As, Live>),
  );
}

export const INPUT_REFUSED = {
  failure: HOSTED_CALL_FAILURE.UNANSWERED,
  cause: { _tag: FAILURE_FACT.INPUT_REFUSED },
} as const;

export function admittedCall<Admitted extends Schema.ConstraintDecoder<unknown>, Answer, Needs>(
  schema: Admitted,
  params: UnparsedWireValue,
  call: (admitted: Admitted["Type"]) => Effect.Effect<Answer, never, Needs>,
): Effect.Effect<Answer | typeof INPUT_REFUSED, never, Needs> {
  return Result.match(readEither(schema)(params), {
    onFailure: () => Effect.succeed(INPUT_REFUSED),
    onSuccess: call,
  });
}

export function askLiveRead<Read extends AnyLiveRead, As extends HostedRenames = NoRenames>(
  live: HostedClient["live"],
  read: Read,
  params: LiveReadAsked<Read>,
  poll?: HostedPoll,
  as?: As,
): Effect.Effect<
  LiveReadAnswer<Read> | HostedFailed<DeclaredBy<ORPCErrorFromErrorMap<Read["errors"]>>, As, true>,
  never,
  HttpClient.HttpClient
> {
  // SAFETY: the live contract's procedure under a declared read's name is `liveProcedure` of that declaration (`contract/live.ts`), which the live reads' contract test holds.
  const procedure = live[read.name as keyof HostedClient["live"]] as HostedProcedure<
    LivePollInput,
    LiveReadAnswer<Read>,
    ORPCErrorFromErrorMap<Read["errors"]>
  >;

  // SAFETY: a read's params are the fields of its input its mode's poll fields stand beside, each as text.
  const input = params as LivePollInput & { readonly [LIVE_POLL.SYNC]?: string };
  const sync = input[LIVE_POLL.SYNC];

  const past = sync !== undefined && sync !== "";
  const follows = sync !== undefined || poll !== undefined;
  const whole = !past && follows && read.mode === LIVE_MODE.DELTA && poll?.after === undefined;
  const deadline = past ? HOSTED_DEADLINE.LIVE : whole ? HOSTED_DEADLINE.WHOLE : undefined;

  return hostedCall(procedure, input, {
    live: true,
    ...(poll !== undefined && { poll }),
    ...(deadline !== undefined && { deadline }),
    ...(as !== undefined && { as }),
  });
}
