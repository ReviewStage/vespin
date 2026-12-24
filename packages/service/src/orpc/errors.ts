import { COMMON_ERROR_STATUS_MAP } from "@orpc/openapi";
import { type AnyProcedure, ORPCError } from "@orpc/server";
import { localAgentRefusalSchema, refusedDeviceSchema } from "@repo/features/agent-wire";
import { billingRequiredDataSchema } from "@repo/features/billing-refusal-wire";
import { installedSkillRefusedDataSchema } from "@repo/features/installed-skill-route-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { repositoryUnreachedSchema } from "@repo/features/repository-reach-wire";
import { Cause, type Context, Data, Effect, ErrorReporter, Schema } from "effect";
import { ADMIN_REFUSAL_STATUS } from "../admin/http-effect.js";
import { HOSTED_REFUSAL, HOSTED_REFUSAL_STATUS } from "../http/http-effect.js";
import type { WebServices } from "../runtime.js";
import type { HostedContext } from "./base.js";

const REFUSAL_STATUS = { ...ADMIN_REFUSAL_STATUS, ...HOSTED_REFUSAL_STATUS };

const REFUSAL_SLUGS = [
  ...Object.values(HOSTED_REFUSAL).map((refusal) => refusal.error),
  ...Object.keys(ADMIN_REFUSAL_STATUS),
];

const ORPC_BAD_REQUEST = "BAD_REQUEST";

const ORPC_PAYLOAD_TOO_LARGE = "PAYLOAD_TOO_LARGE";

export const HOSTED_ERROR_STATUS = { ...COMMON_ERROR_STATUS_MAP, ...REFUSAL_STATUS };

const isHostedRefusal = Schema.is(
  Schema.Struct({
    error: Schema.Literals(REFUSAL_SLUGS),
    unreached: Schema.optionalKey(repositoryUnreachedSchema),
    upstreamStatus: Schema.optionalKey(Schema.Int),
    resetsAt: Schema.optionalKey(Schema.Number),
    provider: Schema.optionalKey(Schema.Literals(Object.values(MODEL_PROVIDER))),
    ...installedSkillRefusedDataSchema.fields,
    localAgentRefusal: Schema.optionalKey(localAgentRefusalSchema),
    refusedDevice: Schema.optionalKey(refusedDeviceSchema),
    ...billingRequiredDataSchema.fields,
    minimumVersion: Schema.optionalKey(Schema.String),
    hostRemoved: Schema.optionalKey(Schema.Literal(true)),
  }),
);

const isRefusalFields = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

function refusalError(refusal: { readonly error: string }): ORPCError<string, object> {
  const { error, ...data } = refusal;

  return new ORPCError(error, { data });
}

export class UndeclaredRefusal extends Data.TaggedError("UndeclaredRefusal")<{
  readonly procedure: string;
  readonly refusal: string;
}> {
  override get message(): string {
    return `${this.procedure} refused with ${this.refusal}, which its contract does not declare`;
  }

  override get [ErrorReporter.attributes]() {
    return { procedure: this.procedure, refusal: this.refusal };
  }
}

export function hostedRefusalWrap(
  services: Context.Context<WebServices>,
): NonNullable<HostedContext["effect/wrap"]> {
  return <A, E>(
    effect: Effect.Effect<A, E>,
    { path, procedure }: { path: string[]; procedure: AnyProcedure },
  ) =>
    effect.pipe(
      Effect.withErrorReporting({ defectsOnly: true }),
      Effect.provide(services),
      Effect.tapError((failure) =>
        isHostedRefusal(failure) && !Object.hasOwn(procedure["~orpc"].errorMap, failure.error)
          ? Effect.provide(
              ErrorReporter.report(
                Cause.die(
                  new UndeclaredRefusal({ procedure: path.join("."), refusal: failure.error }),
                ),
              ),
              services,
            )
          : Effect.void,
      ),
      Effect.mapError(
        (failure): E =>
          // SAFETY: oRPC reads the wrapped effect's failure as `unknown` and settles an `ORPCError` among it; the generic `E` is the caller's view alone.
          isHostedRefusal(failure) ? (refusalError(failure) as E) : failure,
      ),
    );
}

export function encodeHostedError(error: ORPCError<string, unknown>): object | null {
  if (Object.hasOwn(REFUSAL_STATUS, error.code)) {
    return isRefusalFields(error.data)
      ? { error: error.code, ...error.data }
      : { error: error.code };
  }

  if (error.code === ORPC_BAD_REQUEST) return HOSTED_REFUSAL.INVALID_REQUEST;

  if (error.code === ORPC_PAYLOAD_TOO_LARGE) return HOSTED_REFUSAL.REQUEST_TOO_LARGE;

  return null;
}
