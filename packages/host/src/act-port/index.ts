import type { ContractedRouter, Router } from "@orpc/server";
import { RPCHandler } from "@orpc/server/message-port";
import { sendTraceOf } from "@repo/features/sentry-tracing";
import { Predicate } from "effect";
import {
  ACT_PRESS_HEADER,
  type actContract,
  HOST_ACTS,
  PLATFORM_PORT_ACT_KIND,
} from "../contract/index.js";
import type { HostActTable } from "../host-acts.js";
import { workTimedHandling } from "../ipc-timing.js";
import { type AccountProceduresDependencies, accountProcedures } from "./account-procedures.js";
import { type AgentProceduresDependencies, agentProcedures } from "./agents-procedures.js";
import { type ActPortContext, actPortFor, type PlatformActProcedures } from "./base.js";
import { declaredActProcedures } from "./declared-acts.js";
import {
  ACT_PORT_CROSSING,
  type ActPortCrossing,
  sameProcessHandling,
} from "./in-process-channel.js";
import { liveFollowProcedures } from "./live-follows.js";
import { pushProcedures, type WindowPushes } from "./push-procedures.js";
import { servedAct } from "./served-act.js";
import { type SettingsProceduresDependencies, settingsProcedures } from "./settings-procedures.js";
import { type TasksProceduresDependencies, tasksProcedures } from "./tasks-procedures.js";
import {
  type WorkspaceProceduresDependencies,
  workspaceProcedures,
} from "./workspace-procedures.js";

export type { AgentProceduresDependencies } from "./agents-procedures.js";

export {
  type ActPortContext,
  type ActSender,
  actPortFor,
  type PlatformActProcedures,
  refuseUnlessPanel,
} from "./base.js";

export { browserLiveProcedures } from "./browser-live-procedures.js";

export { feedbackProcedures } from "./feedback-procedures.js";

export { forwardedPlatformProcedures } from "./forwarded-procedures.js";

export {
  ACT_PORT_CROSSING,
  type ActPortCrossing,
  inProcessChannel,
  sameProcessLink,
} from "./in-process-channel.js";

export { createInProcessActLink } from "./in-process-link.js";

export {
  type MacShell,
  type MacShellSignal,
  macShellProcedures,
} from "./mac-shell-procedures.js";

export { WindowPushes } from "./push-procedures.js";

export {
  shellReadProcedures,
  type TerminalPortSeam,
  terminalProcedures,
} from "./terminal-procedures.js";

export type ActPortHandler<Sender = unknown> = RPCHandler<ActPortContext<Sender>>;

export function refusedPlatformProcedures<Sender>(): PlatformActProcedures<Sender> {
  const port = actPortFor<Sender>();
  const procedures: Partial<PlatformActProcedures<Sender>> = {};

  for (const kind of Object.values(PLATFORM_PORT_ACT_KIND)) {
    Object.assign(procedures, {
      [kind]: port[kind].handler(({ errors }) => {
        throw errors.REFUSED();
      }),
    });
  }

  // SAFETY: the loop above gave every platform kind its procedure.
  return procedures as PlatformActProcedures<Sender>;
}

export interface ActRouterDependencies {
  readonly account: AccountProceduresDependencies;
  readonly acts: HostActTable;
  readonly agents: Omit<AgentProceduresDependencies, "acts">;
  readonly pushes?: WindowPushes;
  readonly settings: SettingsProceduresDependencies;
  readonly tasks: TasksProceduresDependencies;
  readonly workspaces: WorkspaceProceduresDependencies;
}

export interface ActPortDependencies extends ActRouterDependencies {
  readonly pushes: WindowPushes;
}

export function createActPortRouter<Sender>(
  dependencies: ActRouterDependencies,
  platformProcedures: PlatformActProcedures<Sender>,
): Router<ActPortContext<Sender>> {
  const router = {
    ...platformProcedures,
    ...accountProcedures(dependencies.account),
    ...declaredActProcedures(HOST_ACTS, dependencies.acts),
    ...liveFollowProcedures(HOST_ACTS, dependencies.acts),
    ...agentProcedures({ ...dependencies.agents, acts: dependencies.acts }),
    ...settingsProcedures(dependencies.settings),
    ...tasksProcedures(dependencies.tasks),
    ...workspaceProcedures(dependencies.workspaces, dependencies.acts),
  } satisfies ContractedRouter<typeof actContract, ActPortContext<Sender>>;

  return dependencies.pushes === undefined
    ? router
    : { ...router, ...pushProcedures(dependencies.pushes) };
}

export function createActPortHandler<Sender>(
  dependencies: ActPortDependencies,
  platformProcedures: PlatformActProcedures<Sender>,
  crossing: ActPortCrossing = ACT_PORT_CROSSING.TEXT,
): ActPortHandler<Sender> {
  return actPortHandlerOf(createActPortRouter(dependencies, platformProcedures), crossing);
}

export function actPortHandlerOf<Sender>(
  router: Router<ActPortContext<Sender>>,
  crossing: ActPortCrossing = ACT_PORT_CROSSING.TEXT,
): ActPortHandler<Sender> {
  const { routingInterceptors, clientInterceptors } = workTimedHandling<ActPortContext<Sender>>();

  const handling =
    crossing === ACT_PORT_CROSSING.SAME_PROCESS
      ? sameProcessHandling<ActPortContext<Sender>>()
      : undefined;

  return new RPCHandler<ActPortContext<Sender>>(router, {
    ...handling,
    routingInterceptors,
    clientInterceptors: [...(handling?.clientInterceptors ?? []), ...clientInterceptors],
    interceptors: [
      ({ next, request, context, procedure, ...options }) => {
        const press = request.headers[ACT_PRESS_HEADER];

        const sent = {
          trace: sendTraceOf(request.headers),
          press: Predicate.isString(press) ? press : undefined,
        };

        return servedAct({ context, procedure, sent }, (served) =>
          next({ ...options, request, procedure, context: served }),
        );
      },
    ],
  });
}
