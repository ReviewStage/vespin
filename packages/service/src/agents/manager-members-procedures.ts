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
    list: handle(hostedOperations["managerMembers.list"], function* ({ input, db }) {
      return yield* listManagerMembersAsked(db, yield* pathUuid(input.id));
    }),
    add: handle(hostedOperations["managerMembers.add"], function* ({ input, db }) {
      const managerId = yield* pathUuid(input.params.id);

      return yield* addManagerMemberAsked(db, managerId, input.body.userId);
    }),
    remove: handle(hostedOperations["managerMembers.remove"], function* ({ input, db }) {
      return yield* removeManagerMemberAsked(db, yield* pathUuid(input.id), input.userId);
    }),
    makePrivate: handle(hostedOperations["managerMembers.makePrivate"], function* ({ input, db }) {
      return yield* managerMadePrivateAsked(db, yield* pathUuid(input.id));
    }),
    makePublic: handle(hostedOperations["managerMembers.makePublic"], function* ({ input, db }) {
      return yield* managerMadePublicAsked(db, yield* pathUuid(input.id));
    }),
    handOver: handle(hostedOperations["managerMembers.handOver"], function* ({ input, db }) {
      const managerId = yield* pathUuid(input.params.id);

      return yield* managerHandedOverAsked(db, managerId, input.body.userId);
    }),
    servers: handle(hostedOperations["managerMembers.servers"], function* ({ input, db }) {
      return yield* managerServersAsked(db, yield* pathUuid(input.id));
    }),
    allowServers: handle(
      hostedOperations["managerMembers.allowServers"],
      function* ({ input, db }) {
        return yield* managerServersAllowed(
          db,
          yield* pathUuid(input.params.id),
          input.body.allowedServers,
        );
      },
    ),
  });
}
