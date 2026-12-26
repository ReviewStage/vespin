import { hostedOperations } from "@repo/features/contract";
import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import {
  addAgentFollowerAsked,
  followAgentAsked,
  listAgentFollowersAsked,
  removeAgentFollowerAsked,
  setAgentFollowerMachinesAsked,
  unfollowAgentAsked,
} from "./agent-following.js";

export interface AgentFollowersProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function agentFollowersProcedures(seams: AgentFollowersProcedureSeams) {
  const resource = hosted.agentFollowers.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    list: handle(hostedOperations["agentFollowers.list"], function* ({ input, db }) {
      return yield* listAgentFollowersAsked(db, yield* pathUuid(input.id));
    }),
    follow: handle(hostedOperations["agentFollowers.follow"], function* ({ input, db }) {
      return yield* followAgentAsked(db, yield* pathUuid(input.id));
    }),
    unfollow: handle(hostedOperations["agentFollowers.unfollow"], function* ({ input, db }) {
      return yield* unfollowAgentAsked(db, yield* pathUuid(input.id));
    }),
    setMachines: handle(hostedOperations["agentFollowers.setMachines"], function* ({ input, db }) {
      const agentId = yield* pathUuid(input.params.id);

      return yield* setAgentFollowerMachinesAsked(db, agentId, input.body.machines);
    }),
    add: handle(hostedOperations["agentFollowers.add"], function* ({ input, db }) {
      const agentId = yield* pathUuid(input.params.id);

      return yield* addAgentFollowerAsked(db, agentId, input.body.userId);
    }),
    remove: handle(hostedOperations["agentFollowers.remove"], function* ({ input, db }) {
      return yield* removeAgentFollowerAsked(db, yield* pathUuid(input.id), input.userId);
    }),
  });
}
