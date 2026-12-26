import "@orpc/experimental-effect/extensions/effect";
import { createORPCErrorConstructorMap } from "@orpc/contract";
import type { WithEffectContext } from "@orpc/experimental-effect";
import {
  type AnyProcedure,
  type ContractedRouter,
  implement,
  ORPCError,
  type RouterImplementerWithMiddlewares,
} from "@orpc/server";
import { Effect } from "effect";
import {
  ACT_ERROR,
  type actContract,
  actPortContract,
  type PlatformPortActKind,
  panelOnlyOf,
} from "../contract/index.js";

export interface ActSender<Sender = unknown> {
  sender: Sender;
  panel: boolean;
}

export interface ActPortContext<Sender = unknown> extends WithEffectContext<never> {
  readonly actor: ActSender<Sender>;
  readonly trusted: boolean;
}

export function refusedBy(procedure: AnyProcedure, cause?: unknown): ORPCError<string, unknown> {
  const errors = createORPCErrorConstructorMap(procedure["~orpc"].errorMap);
  const refused = errors[ACT_ERROR.REFUSED];

  if (refused === undefined) throw new Error("An act procedure declares no refusal.");

  return refused({ cause });
}

export function refuseUnlessPanel<E>(actor: ActSender, refused: () => E): Effect.Effect<void, E> {
  return actor.panel ? Effect.void : Effect.fail(refused());
}

export function isRefusal(error: unknown): error is ORPCError<string, unknown> {
  return error instanceof ORPCError && error.code === ACT_ERROR.REFUSED;
}

type ActPortImplementer<Sender> = RouterImplementerWithMiddlewares<
  typeof actPortContract,
  ActPortContext<Sender>,
  Record<never, never>
>;

export function actPortFor<Sender>(): ActPortImplementer<Sender> {
  return implement(actPortContract)
    .$context<ActPortContext<Sender>>()
    .use(({ context, next, procedure }) => {
      if (!context.trusted) throw refusedBy(procedure);

      if (panelOnlyOf(procedure) === true && !context.actor.panel) throw refusedBy(procedure);

      return next();
    });
}

export const actPort: ActPortImplementer<unknown> = actPortFor<unknown>();

interface DeclaredProcedureBuilder {
  effect(
    body: (options: { readonly input: unknown }) => Generator<unknown, unknown, never>,
  ): AnyProcedure;
}

export function builderOf(kind: string): DeclaredProcedureBuilder {
  // SAFETY: a declared act's or follow's kinds key its own procedures in the contract `actPort` implements.
  return actPort[kind as keyof typeof actPort] as DeclaredProcedureBuilder;
}

export type PlatformActProcedures<Sender> = ContractedRouter<
  Pick<typeof actContract, PlatformPortActKind>,
  ActPortContext<Sender>
>;
