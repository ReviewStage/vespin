import "@orpc/experimental-effect/extensions/effect";
import type { InferSchemaOutput } from "@orpc/contract";
import { implement } from "@orpc/server";
import type { DeviceDatabase, MemberDatabase } from "@repo/database/core/scoped-db";
import { declaredProcedure, HOSTED_ERRORS } from "@repo/features/contract";
import { type AnsweredOnce, type OperationInput, toProcedure } from "@repo/wire/operation";
import type { Effect } from "effect";
import type { WebServices } from "../runtime.js";
import type {
  DeviceCaller,
  HostedContext,
  MemberCaller,
  PairingHost,
  PollingHost,
} from "./base.js";

type MemberRequest = MemberCaller & { readonly db: MemberDatabase };

type DeviceRequest = DeviceCaller & { readonly db: DeviceDatabase };

type OperationRequest<Entry extends AnsweredOnce, Caller> = Caller & {
  readonly request: Request;
  readonly input: InferSchemaOutput<OperationInput<Entry>>;
};

type OperationHandler<Entry extends AnsweredOnce, Caller> = (
  request: OperationRequest<Entry, Caller>,
) => Generator<Effect.Effect<unknown, unknown, WebServices>, Entry["output"]["Type"], unknown>;

const implemented = <Entry extends AnsweredOnce>(operation: Entry) =>
  implement(toProcedure(operation, declaredProcedure, HOSTED_ERRORS));

export function handle<Entry extends AnsweredOnce>(
  operation: Entry,
  fn: OperationHandler<Entry, MemberRequest>,
) {
  return implemented(operation)
    .$context<HostedContext & MemberRequest>()
    .effect(function* ({ context: { userId, viewer, db, request }, input }) {
      return yield* fn({ userId, viewer, db, request, input });
    });
}

export function handleDevice<Entry extends AnsweredOnce>(
  operation: Entry,
  fn: OperationHandler<Entry, DeviceRequest>,
) {
  return implemented(operation)
    .$context<HostedContext & DeviceRequest>()
    .effect(function* ({ context: { userId, deviceId, viewer, db, request }, input }) {
      return yield* fn({ userId, deviceId, viewer, db, request, input });
    });
}

export function handlePairing<Entry extends AnsweredOnce>(
  operation: Entry,
  fn: OperationHandler<Entry, PairingHost>,
) {
  return implemented(operation)
    .$context<HostedContext & PairingHost>()
    .effect(function* ({ context: { hostVersion, request }, input }) {
      return yield* fn({ hostVersion, request, input });
    });
}

export function handlePolling<Entry extends AnsweredOnce>(
  operation: Entry,
  fn: OperationHandler<Entry, PollingHost>,
) {
  return implemented(operation)
    .$context<HostedContext & PollingHost>()
    .effect(function* ({ context: { pollSecret, hostVersion, request }, input }) {
      return yield* fn({ pollSecret, hostVersion, request, input });
    });
}
