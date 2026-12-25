import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  addManagerMemberAsked,
  listManagerMembersAsked,
  managerHandedOverAsked,
  managerMadePrivateAsked,
  managerMadePublicAsked,
  managerServersAllowed,
  managerServersAsked,
  removeManagerMemberAsked,
} from "./manager-members.js";

export interface ManagerMembersProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function managerMembersProcedures(seams: ManagerMembersProcedureSeams) {
  const members = hosted.managerMembers.use(accountMiddleware(seams.resolveUserId));

  return {
    list: members.list.effect(function* ({ input, context }) {
      return yield* listManagerMembersAsked(context.userId, yield* pathUuid(input.id));
    }),
    add: members.add.effect(function* ({ input, context }) {
      const managerId = yield* pathUuid(input.params.id);

      return yield* addManagerMemberAsked(context.userId, managerId, input.body.userId);
    }),
    remove: members.remove.effect(function* ({ input, context }) {
      return yield* removeManagerMemberAsked(
        context.userId,
        yield* pathUuid(input.id),
        input.userId,
      );
    }),
    makePrivate: members.makePrivate.effect(function* ({ input, context }) {
      return yield* managerMadePrivateAsked(context.userId, yield* pathUuid(input.id));
    }),
    makePublic: members.makePublic.effect(function* ({ input, context }) {
      return yield* managerMadePublicAsked(context.userId, yield* pathUuid(input.id));
    }),
    handOver: members.handOver.effect(function* ({ input, context }) {
      const managerId = yield* pathUuid(input.params.id);

      return yield* managerHandedOverAsked(context.userId, managerId, input.body.userId);
    }),
    servers: members.servers.effect(function* ({ input, context }) {
      return yield* managerServersAsked(context.userId, yield* pathUuid(input.id));
    }),
    allowServers: members.allowServers.effect(function* ({ input, context }) {
      return yield* managerServersAllowed(
        context.userId,
        yield* pathUuid(input.params.id),
        input.body.allowedServers,
      );
    }),
  };
}
