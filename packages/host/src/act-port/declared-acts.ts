import { createORPCErrorConstructorMap } from "@orpc/contract";
import type { AnyProcedure, ContractedRouter } from "@orpc/server";
import { Cause, Effect, Schema as EffectSchema, Option } from "effect";
import {
  ACT_ERROR,
  type ActInput,
  type ActOutput,
  type AnyHostAct,
  type AnyLiveFollow,
  isLiveFollow,
} from "../contract/index.js";
import { type ActHandler, ActRefused, type HostActTable } from "../host-acts.js";
import { type ActPortContext, actPort } from "./base.js";

type DeclaredProcedures<
  Acts extends Readonly<Record<string, AnyHostAct | AnyLiveFollow>>,
  Names extends keyof Acts,
> = ContractedRouter<
  {
    readonly [Name in Names as Acts[Name] extends AnyHostAct
      ? Acts[Name]["byHand"] extends true
        ? never
        : Acts[Name]["kind"]
      : never]: Acts[Name]["procedure"];
  },
  ActPortContext
>;

interface DeclaredProcedureBuilder {
  effect(
    body: (options: { readonly input: unknown }) => Generator<unknown, unknown, never>,
  ): AnyProcedure;
}

function isActRefused(error: unknown): error is ActRefused {
  return error instanceof ActRefused;
}

function refusalOf(act: AnyHostAct, { sentence, cause }: ActRefused) {
  const refused = createORPCErrorConstructorMap(act.procedure["~orpc"].errorMap)[ACT_ERROR.REFUSED];

  if (refused === undefined) throw new Error(`${act.kind} declares no refusal.`);

  return refused({
    ...(sentence === undefined ? undefined : { message: sentence }),
    ...(cause === undefined ? undefined : { data: cause }),
  });
}

export function declaredAnswer<Act extends AnyHostAct>(
  act: Act,
  handler: ActHandler<Act>,
  input: ActInput<Act>,
): Effect.Effect<ActOutput<Act>, unknown> {
  const carries = EffectSchema.is(act.output);

  return Effect.suspend(() => handler(input)).pipe(
    Effect.withErrorReporting({ defectsOnly: true }),
    Effect.filterOrFail(carries, () => new Error(`${act.kind} answered a shape it cannot carry`)),
    Effect.catchCause((cause) => {
      if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);
      const refused = Option.filter(Cause.findErrorOption(cause), isActRefused);

      if (Option.isSome(refused)) return Effect.fail(refusalOf(act, refused.value));

      return Option.match(act.unanswered, {
        onNone: () => Effect.failCause(cause),
        onSome: (unanswered) => Effect.succeed(unanswered),
      });
    }),
  );
}

export function declaredActProcedures<
  const Acts extends Readonly<Record<string, AnyHostAct | AnyLiveFollow>>,
  const Handlers extends Partial<HostActTable<Acts>>,
>(acts: Acts, handlers: Handlers): DeclaredProcedures<Acts, keyof Handlers & keyof Acts> {
  const procedures = new Map<string, unknown>();

  for (const [name, handler] of Object.entries(handlers)) {
    const act = acts[name];

    if (act === undefined || handler === undefined || isLiveFollow(act) || act.byHand) continue;

    // SAFETY: a declared act's kind keys its own procedure in the contract `actPort` implements.
    const builder = actPort[act.kind as keyof typeof actPort] as DeclaredProcedureBuilder;

    procedures.set(
      act.kind,
      builder.effect(function* ({ input }) {
        // SAFETY: the port read `input` with the act's own input schema before this body runs, and the handler is the act's own.
        return yield* declaredAnswer(
          act,
          handler as ActHandler<typeof act>,
          input as ActInput<typeof act>,
        );
      }),
    );
  }

  // SAFETY: the loop above built each handed act's procedure under its own kind.
  return Object.fromEntries(procedures) as DeclaredProcedures<Acts, keyof Handlers & keyof Acts>;
}
