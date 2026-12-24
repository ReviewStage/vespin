import "@orpc/experimental-effect/extensions/effect";
import type { InferSchemaOutput } from "@orpc/contract";
import { implement } from "@orpc/server";
import { Database } from "@repo/database/core/query";
import { scopedDb } from "@repo/database/core/scoped-db";
import { declaredProcedure } from "@repo/features/contract";
import type { Viewer } from "@repo/wire";
import { type AnsweredOnce, type OperationInput, toProcedure } from "@repo/wire/operation";
import type { Effect } from "effect";
import type { WebServices } from "../runtime.js";
import type { HostedContext } from "./base.js";

interface ViewerContext extends HostedContext {
  readonly viewer: Viewer;
}

interface OperationRequest<Entry extends AnsweredOnce> {
  readonly viewer: Viewer;
  readonly db: ReturnType<ReturnType<typeof scopedDb>["for"]>;
  readonly input: InferSchemaOutput<OperationInput<Entry>>;
}

type OperationHandler<Entry extends AnsweredOnce> = (
  request: OperationRequest<Entry>,
) => Generator<Effect.Effect<unknown, unknown, WebServices>, Entry["output"]["Type"], unknown>;

export function handle<Entry extends AnsweredOnce>(operation: Entry, fn: OperationHandler<Entry>) {
  return implement(toProcedure(operation, declaredProcedure))
    .$context<ViewerContext>()
    .effect(function* ({ context: { viewer }, input }) {
      const db = scopedDb(yield* Database).for(viewer);

      return yield* fn({ viewer, db, input });
    });
}
