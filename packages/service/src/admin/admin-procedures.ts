import "@orpc/experimental-effect/extensions/effect";
import type { InferSchemaOutput } from "@orpc/contract";
import { implement } from "@orpc/server";
import type { DatabaseServices } from "@repo/database/core/query";
import type { AdminCatalog } from "@repo/features/admin-catalog-wire";
import { declaredProcedure, HOSTED_ERRORS, hostedOperations } from "@repo/features/contract";
import { type AnsweredOnce, type OperationInput, toProcedure } from "@repo/wire/operation";
import { Clock, Effect } from "effect";
import { type HostedContext, hosted } from "../orpc/base.js";
import type { ModelCatalog } from "../providers/model-catalog.js";
import type { WebServices } from "../runtime.js";
import type { AdminViewer } from "./admin-access.js";
import { type AdminBillingOptions, handleAdminBilling } from "./admin-billing.js";
import { type AdminCostOptions, handleAdminCost } from "./admin-cost.js";
import { type AdminDayOptions, handleAdminDay } from "./admin-day.js";
import { type AdminFavoriteOptions, handleAdminFavorite } from "./admin-favorite.js";
import { type AdminMetricsOptions, handleAdminMetrics } from "./admin-metrics.js";
import { type AdminReliabilityOptions, handleAdminReliability } from "./admin-reliability.js";
import { type AdminUserOptions, handleAdminUser } from "./admin-user.js";
import { type AdminUsersOptions, handleAdminUsers } from "./admin-users.js";
import { type AdminWorkspaceOptions, handleAdminWorkspace } from "./admin-workspace.js";
import { type AdminWorkspacesOptions, handleAdminWorkspaces } from "./admin-workspaces.js";
import { type AdminCaller, type AdminViewerResolver, adminGateMiddleware } from "./gate.js";

export interface AdminProcedureSeams {
  resolveViewer: AdminViewerResolver;
  readCatalog: (now: number) => Effect.Effect<AdminCatalog>;
  readMetrics: AdminMetricsOptions["readMetrics"];
  readCost: AdminCostOptions<DatabaseServices | ModelCatalog>["readCost"];
  readBilling: AdminBillingOptions["readBilling"];
  readUsers: AdminUsersOptions["readUsers"];
  readUser: AdminUserOptions["readUser"];
  readDay: AdminDayOptions["readDay"];
  readWorkspaces: AdminWorkspacesOptions["readWorkspaces"];
  readWorkspace: AdminWorkspaceOptions["readWorkspace"];
  readReliability: AdminReliabilityOptions["readReliability"];
  writeFavorite: AdminFavoriteOptions["writeFavorite"];
}

interface AdminRequest<Entry extends AnsweredOnce> {
  readonly viewer: AdminViewer;
  readonly input: InferSchemaOutput<OperationInput<Entry>>;
}

type AdminHandler<Entry extends AnsweredOnce> = (
  request: AdminRequest<Entry>,
) => Generator<Effect.Effect<unknown, unknown, WebServices>, Entry["output"]["Type"], unknown>;

function handleAdmin<Entry extends AnsweredOnce>(operation: Entry, fn: AdminHandler<Entry>) {
  return implement(toProcedure(operation, declaredProcedure, HOSTED_ERRORS))
    .$context<HostedContext & AdminCaller>()
    .effect(function* ({ context: { viewer }, input }) {
      return yield* fn({ viewer, input });
    });
}

export function adminProcedures(seams: AdminProcedureSeams) {
  const gated = hosted.admin.use(adminGateMiddleware(seams.resolveViewer));

  return gated.router({
    billing: handleAdmin(hostedOperations["admin.billing"], function* ({ input }) {
      return yield* handleAdminBilling({ query: input, readBilling: seams.readBilling });
    }),
    catalog: handleAdmin(hostedOperations["admin.catalog"], function* () {
      return yield* Effect.flatMap(Clock.currentTimeMillis, seams.readCatalog);
    }),
    cost: handleAdmin(hostedOperations["admin.cost"], function* ({ input }) {
      return yield* handleAdminCost({ query: input, readCost: seams.readCost });
    }),
    day: handleAdmin(hostedOperations["admin.day"], function* ({ input }) {
      return yield* handleAdminDay({ query: input, readDay: seams.readDay });
    }),
    favorite: handleAdmin(hostedOperations["admin.favorite"], function* ({ viewer, input }) {
      return yield* handleAdminFavorite({
        favorite: true,
        query: input.query,
        viewer,
        writeFavorite: seams.writeFavorite,
      });
    }),
    metrics: handleAdmin(hostedOperations["admin.metrics"], function* ({ input }) {
      return yield* handleAdminMetrics({ query: input, readMetrics: seams.readMetrics });
    }),
    reliability: handleAdmin(hostedOperations["admin.reliability"], function* ({ input }) {
      return yield* handleAdminReliability({
        query: input,
        readReliability: seams.readReliability,
      });
    }),
    unfavorite: handleAdmin(hostedOperations["admin.unfavorite"], function* ({ viewer, input }) {
      return yield* handleAdminFavorite({
        favorite: false,
        query: input.query,
        viewer,
        writeFavorite: seams.writeFavorite,
      });
    }),
    user: handleAdmin(hostedOperations["admin.user"], function* ({ input }) {
      return yield* handleAdminUser({ query: input, readUser: seams.readUser });
    }),
    users: handleAdmin(hostedOperations["admin.users"], function* ({ viewer, input }) {
      return yield* handleAdminUsers({
        query: input,
        viewer,
        readUsers: seams.readUsers,
      });
    }),
    workspace: handleAdmin(hostedOperations["admin.workspace"], function* ({ input }) {
      return yield* handleAdminWorkspace({ query: input, readWorkspace: seams.readWorkspace });
    }),
    workspaces: handleAdmin(hostedOperations["admin.workspaces"], function* ({ input }) {
      return yield* handleAdminWorkspaces({ query: input, readWorkspaces: seams.readWorkspaces });
    }),
  });
}
