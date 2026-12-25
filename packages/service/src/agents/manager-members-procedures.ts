import { hostedOperations } from "@repo/features/contract";
import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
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

  return members.router({
    list: handle(hostedOperations["managerMembers.list"], function* ({ input, userId }) {
      return yield* listManagerMembersAsked(userId, yield* pathUuid(input.id));
    }),
    add: handle(hostedOperations["managerMembers.add"], function* ({ input, userId }) {
      const managerId = yield* pathUuid(input.params.id);

      return yield* addManagerMemberAsked(userId, managerId, input.body.userId);
    }),
    remove: handle(hostedOperations["managerMembers.remove"], function* ({ input, userId }) {
      return yield* removeManagerMemberAsked(userId, yield* pathUuid(input.id), input.userId);
    }),
    makePrivate: handle(
      hostedOperations["managerMembers.makePrivate"],
      function* ({ input, userId }) {
        return yield* managerMadePrivateAsked(userId, yield* pathUuid(input.id));
      },
    ),
    makePublic: handle(
      hostedOperations["managerMembers.makePublic"],
      function* ({ input, userId }) {
        return yield* managerMadePublicAsked(userId, yield* pathUuid(input.id));
      },
    ),
    handOver: handle(hostedOperations["managerMembers.handOver"], function* ({ input, userId }) {
      const managerId = yield* pathUuid(input.params.id);

      return yield* managerHandedOverAsked(userId, managerId, input.body.userId);
    }),
    servers: handle(hostedOperations["managerMembers.servers"], function* ({ input, userId }) {
      return yield* managerServersAsked(userId, yield* pathUuid(input.id));
    }),
    allowServers: handle(
      hostedOperations["managerMembers.allowServers"],
      function* ({ input, userId }) {
        return yield* managerServersAllowed(
          userId,
          yield* pathUuid(input.params.id),
          input.body.allowedServers,
        );
      },
    ),
  });
}
