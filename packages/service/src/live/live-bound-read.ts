import { syncStanding } from "@repo/database/models/sync-log";
import { TOPIC } from "@repo/database/sync/notification";
import { presentedClient } from "@repo/features/client-identity";
import {
  type AnyLiveRead,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveReadInput,
  type LiveReadParams,
} from "@repo/features/live-read";
import { LIVE_FIRST_PAGE, LIVE_POLL, LIVE_USER_QUERY } from "@repo/features/live-wire";
import { Effect, Option } from "effect";
import { lanedUnheld } from "../http/held-read.js";
import { HOSTED_REFUSAL, pathUuid } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { LIVE_ANSWER_ATTRIBUTE, WHOLE_REASON } from "./answer-span.js";
import { liveDeltaParts } from "./live-delta-parts.js";
import { topicsOf } from "./live-parts.js";
import { liveCursorParts, liveQueryParts } from "./live-query-parts.js";
import type { BoundLiveRead, PartOf } from "./live-read-binding.js";
import { AdmittedTopics } from "./live-watches.js";

export const sameUser = (
  input: { readonly [LIVE_USER_QUERY]?: string | undefined },
  userId: string,
) => (input[LIVE_USER_QUERY] === userId ? Effect.void : Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN));

const UNNAMED_CLIENT = "unnamed";

function asksUnheld(asked: Readonly<Record<string, string | undefined>>) {
  return asked[LIVE_POLL.HOLD] === LIVE_POLL.UNHELD;
}

function boundParts<Read extends AnyLiveRead>(
  read: BoundLiveRead<Read>,
  bound: LiveReadParams<Read>,
  asked: Readonly<Record<string, string | undefined>>,
  request: Request,
) {
  const { heldOn, olderParts } = read.declaration;
  // SAFETY: a declaration names its held and older parts among its own (`LiveReadDeclaration`).
  const held = heldOn as readonly PartOf<Read>[] | undefined;
  // SAFETY: a declaration names its held and older parts among its own (`LiveReadDeclaration`).
  const older = olderParts as readonly PartOf<Read>[] | undefined;
  const sync = asked[LIVE_POLL.SYNC];
  const page = read.delta?.page === undefined ? undefined : asked[LIVE_POLL.PAGE];

  const unheld = asksUnheld(asked);
  const client = presentedClient(request.headers)?.platform ?? UNNAMED_CLIENT;

  if (read.delta !== undefined && (sync !== undefined || page !== undefined)) {
    return liveDeltaParts(read, bound, { sync, page, unheld }, client);
  }

  if (read.cursor !== undefined) {
    return liveCursorParts(read, bound, asked, read.look, read.woken, older);
  }

  const parts = liveQueryParts(read, bound, asked, read.look, held, older);

  if (read.delta === undefined) return parts;

  return Effect.flatMap(
    Effect.option(lanedUnheld(unheld, Effect.tapError(syncStanding(), logStoreFailure))),
    (standing) =>
      Effect.annotateSpans(parts, {
        [LIVE_ANSWER_ATTRIBUTE.WHOLE_BECAUSE]: WHOLE_REASON.ASKED_WITHOUT_SYNC,
        [LIVE_ANSWER_ATTRIBUTE.CLIENT]: client,
        [LIVE_ANSWER_ATTRIBUTE.HELD]: asked[LIVE_POLL.AFTER] !== undefined && !unheld,
        ...Option.match(standing, {
          onNone: () => undefined,
          onSome: ({ behind }) => ({ [LIVE_ANSWER_ATTRIBUTE.SETTLED_BEHIND]: behind }),
        }),
      }),
  );
}

function namesTopics<Read extends AnyLiveRead>(
  read: BoundLiveRead<Read>,
  asked: Readonly<Record<string, string | undefined>>,
) {
  const page = read.delta?.page === undefined ? undefined : asked[LIVE_POLL.PAGE];

  if (read.delta !== undefined && (asked[LIVE_POLL.SYNC] !== undefined || page !== undefined)) {
    return page === undefined || page === LIVE_FIRST_PAGE;
  }

  return asked[LIVE_POLL.AFTER] !== undefined;
}

function admittedBeside<Read extends AnyLiveRead>(
  read: BoundLiveRead<Read>,
  bound: LiveReadParams<Read>,
  asked: Readonly<Record<string, string | undefined>>,
  admittedFirst: boolean,
) {
  if (read.admitTopics === undefined || admittedFirst) return Effect.void;

  return Effect.asVoid(lanedUnheld(asksUnheld(asked), read.admitTopics(bound, asked)));
}

export function answerBoundRead<Read extends AnyLiveRead>(read: BoundLiveRead<Read>) {
  return function* ({
    input,
    context,
  }: {
    readonly input: LiveReadInput<Read>;
    readonly context: { readonly userId: string; readonly request: Request };
  }) {
    // SAFETY: a read's query names each of its params and its mode's fields under their own keys, as text.
    const asked = input as Readonly<Record<string, string | undefined>>;
    const params: Record<string, string> = {};

    for (const [key, param] of Object.entries(read.declaration.params)) {
      if (param === LIVE_PARAM.USER) {
        yield* sameUser({ [LIVE_USER_QUERY]: asked[key] }, context.userId);
        params[key] = context.userId;
      } else if (param === LIVE_PARAM.ID) {
        params[key] = yield* pathUuid(asked[key] ?? "");
      } else if (param === LIVE_PARAM.OPTIONAL_ID) {
        const named = asked[key];
        params[key] = named === undefined ? "" : yield* pathUuid(named);
      } else if (param !== LIVE_PARAM.SERVED) {
        params[key] = asked[key] ?? "";
      }
    }

    const unheld = asksUnheld(asked);

    // SAFETY: every param the query names is bound above, and the binding serves the rest (`bindLiveRead` holds it to).
    const served =
      read.serve === undefined
        ? undefined
        : yield* lanedUnheld(unheld, read.serve(params as never, asked, context.request));

    // SAFETY: every param the declaration names is bound above or served, and no other.
    const bound = { ...params, ...served } as LiveReadParams<Read>;

    if (read.admit !== undefined) yield* lanedUnheld(unheld, read.admit(bound, asked));

    const watch = yield* AdmittedTopics;

    const admitted =
      read.admitTopics !== undefined && (watch !== undefined || namesTopics(read, asked))
        ? yield* lanedUnheld(unheld, read.admitTopics(bound, asked))
        : undefined;

    const topics =
      admitted ?? (watch === undefined ? undefined : yield* topicsOf(read, bound, unheld));

    if (watch !== undefined && topics !== undefined) {
      yield* watch([...topics, [TOPIC.ACCOUNT, context.userId]]);
    }

    const looked = topics === undefined ? read : { ...read, topics: () => topics };

    const parts = boundParts(looked, bound, asked, context.request).pipe(Effect.result);

    const [, partsRead] = yield* Effect.all(
      [admittedBeside(read, bound, asked, admitted !== undefined), parts],
      {
        concurrency: 2,
      },
    );

    const sealed = yield* Effect.fromResult(partsRead);

    if (read.answered !== undefined) yield* read.answered(sealed.queries);

    const beside =
      read.beside === undefined
        ? undefined
        : yield* read.beside({ request: context.request, params: bound });

    // SAFETY: the sealed parts are the declaration's, and the fields beside them its `beside`, as its answer names them.
    return { ...sealed, ...beside } as LiveReadAnswer<Read>;
  };
}
