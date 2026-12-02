import type { AccountSnapshot } from "@repo/credentials/snapshot";
import { Cause, Effect, Option } from "effect";
import { ACCOUNT_ACT_KIND, ACCOUNT_ACTS } from "../contract/index.js";
import type { HostActTable } from "../host-acts.js";
import type { HostOperator } from "../host-operator.js";
import { actPort } from "./base.js";
import { declaredAnswer } from "./declared-acts.js";

export interface AccountProceduresDependencies {
  host: Pick<HostOperator, "accountSnapshot">;
  acts: Pick<HostActTable, "ACCOUNT_SIGN_OUT" | "ACCOUNT_DELETE">;
  askBeforeSignOut?: () => Promise<boolean>;
  haltSessionReplay: () => void;
  resumeSessionReplay: () => void;
}

export function accountProcedures(dependencies: AccountProceduresDependencies) {
  const { host, acts, haltSessionReplay, resumeSessionReplay, askBeforeSignOut } = dependencies;

  const halted = (
    action: Effect.Effect<AccountSnapshot, unknown>,
  ): Effect.Effect<AccountSnapshot, unknown> =>
    Effect.suspend(() => {
      haltSessionReplay();

      return Effect.tapCause(action, (cause) =>
        Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.sync(resumeSessionReplay),
      );
    });

  return {
    [ACCOUNT_ACT_KIND.ACCOUNT_SIGN_OUT]: actPort[ACCOUNT_ACT_KIND.ACCOUNT_SIGN_OUT].effect(
      function* ({ input }) {
        if (askBeforeSignOut !== undefined && !(yield* Effect.promise(askBeforeSignOut))) {
          const standing = yield* host.accountSnapshot();

          if (Option.isSome(standing)) return standing.value;
        }

        return yield* halted(
          declaredAnswer(ACCOUNT_ACTS.ACCOUNT_SIGN_OUT, acts.ACCOUNT_SIGN_OUT, input),
        );
      },
    ),
    [ACCOUNT_ACT_KIND.ACCOUNT_DELETE]: actPort[ACCOUNT_ACT_KIND.ACCOUNT_DELETE].effect(function* ({
      input,
    }) {
      return yield* halted(declaredAnswer(ACCOUNT_ACTS.ACCOUNT_DELETE, acts.ACCOUNT_DELETE, input));
    }),
  };
}
