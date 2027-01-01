import { presentedClient } from "@repo/features/client-identity";
import "@orpc/experimental-effect/extensions/effect";
import { middlewareGen, type WithEffectContext } from "@orpc/experimental-effect";
import {
  type AnyProcedure,
  implement,
  type MergedContext,
  os,
  type RouterImplementer,
  type RouterImplementerWithMiddlewares,
} from "@orpc/server";
import type { ResponseHeadersHandlerPluginContext } from "@orpc/server/plugins";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import {
  type DeviceDatabase,
  type MemberDatabase,
  type ScopedDatabase,
  scopedDb,
} from "@repo/database/core/scoped-db";
import { TxidRowSchema } from "@repo/database/core/txid";
import { type KeyRing, parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  KeyedWrite,
  keepWriteReceipt,
  writeReceiptStands,
} from "@repo/database/models/write-receipts";
import { IDEMPOTENCY_KEY } from "@repo/features";
import { type HostedContract, hostedContract } from "@repo/features/contract";
import { Viewer } from "@repo/wire";
import {
  Clock,
  Context,
  Effect,
  Option,
  Predicate,
  Ref,
  References,
  Result,
  Schema,
  Tracer,
} from "effect";
import { Headers } from "effect/http";
import { CallerConnection } from "../auth/caller-connection.js";
import {
  admittedHostVersion,
  hostCallerOf,
  presentedHostVersion,
  presentedPollSecret,
} from "../auth/device-secret.js";
import { droppedLateSessionCookies, SessionCookies } from "../auth/session-cookies.js";
import { sessionCredential } from "../auth/session-credential.js";
import { HostedEnvironment } from "../environment.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedCarriesBearer,
  hostedStoreOrUnavailable,
  resolvedAccount,
  type SessionUserIdResolver,
  type UserIdResolver,
} from "../http/http-effect.js";
import { callerTrace } from "../observability/caller-trace.js";
import { exitRecorded } from "../observability/procedure-exit.js";
import { RequestWorkspace } from "../observability/request-workspace.js";
import type { WebServices } from "../runtime.js";
import { LaneCaller, LookLane } from "../sync/lane.js";

export interface HostedContext
  extends WithEffectContext<WebServices>,
    ResponseHeadersHandlerPluginContext {
  readonly request: Request;
}

interface HostedCaller {
  readonly userId: string;
}

export interface MemberCaller extends HostedCaller {
  readonly viewer: Viewer;
}

type AccountContext<
  Caller extends MemberCaller,
  Db extends ScopedDatabase = MemberDatabase,
> = Caller & {
  readonly db: Db;
} & WithEffectContext<WebServices>;

export interface HostedSessionCaller extends MemberCaller {
  readonly sessionHeaders: Headers;
}

const LATE_HANDOFF_DROPPED = "caller.handoff.dropped";

function lateSessionCookiesDropped(
  services: Context.Context<WebServices>,
  span: Tracer.Span,
  askedAt: number,
): Effect.Effect<void> {
  const place = Context.getOption(services, SessionCookies);

  if (Option.isNone(place)) return Effect.void;

  return Effect.map(Clock.currentTimeMillis, (now) => {
    const dropped = droppedLateSessionCookies(place.value.kept, now - askedAt);

    if (dropped > 0) span.attribute(LATE_HANDOFF_DROPPED, dropped);
  });
}

type TxidRow = typeof TxidRowSchema.Type;

const answeredTxid = Schema.decodeUnknownOption(TxidRowSchema);

function ownWriteRecorded(
  services: Context.Context<WebServices>,
  caller: LaneCaller["Service"],
  answered: Option.Option<TxidRow>,
) {
  if (Option.isNone(answered) || Option.isNone(caller.userId)) return Effect.void;

  return Context.get(services, LookLane).wrote(answered.value.txid, caller.userId.value);
}

function heldOpen(procedure: AnyProcedure): boolean {
  return procedure["~orpc"].orderedMiddlewares.some(
    ({ middleware }) => middleware === heldReadMiddleware,
  );
}

const procedureTraced = middlewareGen<HostedContext, WithEffectContext<WebServices>>(function* ({
  context,
  path,
  procedure: called,
  next,
}) {
  const procedure = path.join(".");
  const caller = callerTrace(Headers.fromInput(context.request.headers));
  const client = presentedClient(context.request.headers);
  const options = { kind: "server", parent: Option.getOrUndefined(caller) } as const;

  return yield* Effect.useSpan(procedure, options, (span) => {
    const services = context["effect/context"];

    const annotated = Context.add(services, References.CurrentLogAnnotations, {
      ...Context.get(services, References.CurrentLogAnnotations),
      procedure,
      traceId: span.traceId,
      ...(client === undefined
        ? undefined
        : { client: `${client.platform}/${client.version}`, apiVersion: client.apiVersion }),
    });

    const caller: LaneCaller["Service"] = { userId: Option.none() };

    const workspace: RequestWorkspace["Service"] = { span, workspaceId: Option.none() };

    const spanned = Context.add(annotated, Tracer.ParentSpan, span).pipe(
      Context.add(RequestWorkspace, workspace),
    );

    const handedOn = next({
      context: {
        "effect/context": Context.add(Context.add(spanned, LaneCaller, caller), CallerConnection, {
          connection: Option.none(),
        }),
      },
    });

    const recorded = Effect.tap(handedOn, (answered) =>
      ownWriteRecorded(services, caller, answeredTxid(answered.output)),
    );

    const answered = Effect.flatMap(Clock.currentTimeMillis, (askedAt) =>
      recorded.pipe(Effect.onExit(() => lateSessionCookiesDropped(services, span, askedAt))),
    );

    return exitRecorded(answered, {
      name: procedure,
      procedure: called,
      span,
      held: heldOpen(called),
      userId: () => caller.userId,
      workspaceId: () => workspace.workspaceId,
    }).pipe(Effect.provide(spanned));
  });
});

function scopedDbOf(context: HostedContext) {
  return scopedDb(Context.get(context["effect/context"], Database));
}

function forViewer<Caller extends MemberCaller, Db extends ScopedDatabase>(
  context: HostedContext,
  caller: Caller,
  db: Db,
): AccountContext<Caller, Db> {
  const { userId } = caller;
  const services = context["effect/context"];

  for (const lane of Option.toArray(Context.getOption(services, LaneCaller)))
    lane.userId = Option.some(userId);

  return {
    ...caller,
    db,
    "effect/context": Context.add(services, References.CurrentLogAnnotations, {
      ...Context.get(services, References.CurrentLogAnnotations),
      userId,
    }),
  };
}

function forMember(context: HostedContext, userId: string): AccountContext<MemberCaller> {
  return forViewer(
    context,
    { userId, viewer: Viewer.cases.Member.make({ userId }) },
    scopedDbOf(context).forMember(userId),
  );
}

export type HostedProcedureContext = MergedContext<HostedContext, WithEffectContext<WebServices>>;

export const hostedRoot: RouterImplementer<HostedContract, HostedContext> =
  implement(hostedContract).$context<HostedContext>();

export const hosted: RouterImplementerWithMiddlewares<
  HostedContract,
  HostedContext,
  WithEffectContext<WebServices>
> = hostedRoot.use(procedureTraced);

export const hostedPart = os.$context<HostedContext>().use(procedureTraced);

export const heldReadMiddleware = middlewareGen<HostedContext, WithEffectContext<WebServices>>(
  function* ({ context, next }) {
    return yield* next({
      context: { "effect/context": Context.omit(SessionCookies)(context["effect/context"]) },
    });
  },
);

export function accountMiddleware(resolveUserId: UserIdResolver) {
  return middlewareGen<HostedContext, AccountContext<MemberCaller>>(function* ({ context, next }) {
    const account = yield* resolvedAccount(resolveUserId, context.request);

    if (Option.isNone(account)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

    return yield* next({ context: forMember(context, account.value) });
  });
}

export function bearerOnlyMiddleware(resolveUserId: UserIdResolver) {
  return middlewareGen<HostedContext, AccountContext<MemberCaller>>(function* ({ context, next }) {
    if (!hostedCarriesBearer(context.request))
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
    const account = yield* resolvedAccount(resolveUserId, context.request);

    if (Option.isNone(account)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

    return yield* next({ context: forMember(context, account.value) });
  });
}

export interface DeviceCaller extends MemberCaller {
  readonly deviceId: string;
}

const deviceCallerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  request: Request,
): Effect.fn.Return<DeviceCaller, HostedRefusal, DatabaseServices> {
  const host = yield* hostCallerOf(request);

  if (Option.isSome(host)) {
    return { ...host.value, viewer: Viewer.cases.Device.make(host.value) };
  }

  return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
});

export function deviceMiddleware() {
  return middlewareGen<HostedContext, AccountContext<DeviceCaller, DeviceDatabase>>(function* ({
    context,
    next,
  }) {
    if (!hostedCarriesBearer(context.request))
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
    const caller = yield* deviceCallerOf(context.request);

    return yield* next({
      context: forViewer(context, caller, scopedDbOf(context).forDevice(caller)),
    });
  });
}

export interface PairingHost {
  readonly hostVersion: string;
}

export const pairingHostMiddleware = middlewareGen<HostedContext, PairingHost>(function* ({
  context,
  next,
}) {
  const hostVersion = yield* admittedHostVersion(presentedHostVersion(context.request));

  return yield* next({ context: { hostVersion } });
});

export interface PollingHost extends PairingHost {
  readonly pollSecret: string;
}

export const pollSecretMiddleware = middlewareGen<HostedContext, PollingHost>(function* ({
  context,
  next,
}) {
  const pollSecret = presentedPollSecret(context.request);

  if (pollSecret === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
  const hostVersion = yield* admittedHostVersion(presentedHostVersion(context.request));

  return yield* next({ context: { pollSecret, hostVersion } });
});

export const hostedKeyRing: Effect.Effect<KeyRing, HostedRefusal, HostedEnvironment> = Effect.gen(
  function* () {
    const environment = yield* HostedEnvironment;
    const ring = parseKeyRing(environment.providerKeyEncryptionKeys);

    if (Result.isFailure(ring)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

    return ring.success;
  },
);

export const keyRingIfHeld = Effect.map(Effect.option(hostedKeyRing), Option.getOrUndefined);

export const keyRingMiddleware = middlewareGen<HostedContext, { readonly ring: KeyRing }>(
  function* ({ next }) {
    const ring = yield* hostedKeyRing;

    return yield* next({ context: { ring } });
  },
);

const RECEIPT_KEPT = {
  ANSWERED: "answered",
  SAVED: "saved",
} as const;

type ReceiptKept = (typeof RECEIPT_KEPT)[keyof typeof RECEIPT_KEPT];

function receiptMiddleware(kept: ReceiptKept) {
  return middlewareGen<HostedContext & HostedCaller>(function* ({ context, next }) {
    const key = context.request.headers.get(IDEMPOTENCY_KEY.HEADER);

    if (key === null) return yield* next();

    if (key.length === 0 || key.length > IDEMPOTENCY_KEY.MAX_LENGTH) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    const { userId } = context;

    if (yield* hostedStoreOrUnavailable(writeReceiptStands(userId, key))) {
      return yield* Effect.fail(HOSTED_REFUSAL.ALREADY_WRITTEN);
    }

    const keptWithWrite = yield* Ref.make(false);

    const keyed = Context.add(context["effect/context"], KeyedWrite, {
      userId,
      key,
      keptMs: IDEMPOTENCY_KEY.RECEIPT_KEPT_MS,
      kept: keptWithWrite,
    });

    const answered = yield* next({ context: { "effect/context": keyed } });

    if (kept === RECEIPT_KEPT.SAVED && !Predicate.hasProperty(answered.output, "task")) {
      return answered;
    }

    if (yield* Ref.get(keptWithWrite)) return answered;

    yield* keepWriteReceipt(userId, key, IDEMPOTENCY_KEY.RECEIPT_KEPT_MS).pipe(
      Effect.catch((failure) => Effect.logWarning("a write's receipt was not kept", failure)),
    );

    return answered;
  });
}

export const writeReceiptMiddleware = receiptMiddleware(RECEIPT_KEPT.ANSWERED);

export const savedReceiptMiddleware = receiptMiddleware(RECEIPT_KEPT.SAVED);

export function sessionMiddleware(resolveSessionUserId: SessionUserIdResolver) {
  return middlewareGen<HostedContext, AccountContext<HostedSessionCaller>>(function* ({
    context,
    next,
  }) {
    const sessionHeaders = sessionCredential(context.request.headers);

    if (sessionHeaders === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
    const credentialed = new Request(context.request.url, { headers: sessionHeaders });

    const account = yield* resolveSessionUserId(credentialed).pipe(
      Effect.tapError((failure) => Effect.logWarning("the auth service read no session", failure)),
      Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
    );

    if (Option.isNone(account)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

    return yield* next({
      context: { sessionHeaders, ...forMember(context, account.value) },
    });
  });
}
