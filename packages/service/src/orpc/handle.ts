import "@orpc/experimental-effect/extensions/effect";
import type { InferSchemaOutput } from "@orpc/contract";
import { implement } from "@orpc/server";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { declaredProcedure, HOSTED_ERRORS } from "@repo/features/contract";
import type { Viewer } from "@repo/wire";
import { type AnsweredOnce, type OperationInput, toProcedure } from "@repo/wire/operation";
import type { Effect } from "effect";
import type { WebServices } from "../runtime.js";
import type { HostedContext, MemberCaller } from "./base.js";

type ViewerContext = HostedContext & MemberCaller & { readonly db: MemberDatabase };

interface OperationRequest<Entry extends AnsweredOnce> {
  readonly userId: string;
  readonly viewer: Viewer;
  readonly db: MemberDatabase;
  readonly request: Request;
  readonly input: InferSchemaOutput<OperationInput<Entry>>;
}

type OperationHandler<Entry extends AnsweredOnce> = (
  request: OperationRequest<Entry>,
) => Generator<Effect.Effect<unknown, unknown, WebServices>, Entry["output"]["Type"], unknown>;

export function handle<Entry extends AnsweredOnce>(operation: Entry, fn: OperationHandler<Entry>) {
  return implement(toProcedure(operation, declaredProcedure, HOSTED_ERRORS))
    .$context<ViewerContext>()
    .effect(function* ({ context: { userId, viewer, db, request }, input }) {
      return yield* fn({ userId, viewer, db, request, input });
    });
}
