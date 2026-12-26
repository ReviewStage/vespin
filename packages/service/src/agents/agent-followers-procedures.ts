import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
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
  const followers = hosted.agentFollowers.use(accountMiddleware(seams.resolveUserId));

  return {
    list: followers.list.effect(function* ({ input, context }) {
      return yield* listAgentFollowersAsked(context.db, yield* pathUuid(input.id));
    }),
    follow: followers.follow.effect(function* ({ input, context }) {
      return yield* followAgentAsked(context.db, yield* pathUuid(input.id));
    }),
    unfollow: followers.unfollow.effect(function* ({ input, context }) {
      return yield* unfollowAgentAsked(context.db, yield* pathUuid(input.id));
    }),
    setMachines: followers.setMachines.effect(function* ({ input, context }) {
      const agentId = yield* pathUuid(input.params.id);

      return yield* setAgentFollowerMachinesAsked(context.db, agentId, input.body.machines);
    }),
    add: followers.add.effect(function* ({ input, context }) {
      const agentId = yield* pathUuid(input.params.id);

      return yield* addAgentFollowerAsked(context.db, agentId, input.body.userId);
    }),
    remove: followers.remove.effect(function* ({ input, context }) {
      return yield* removeAgentFollowerAsked(context.db, yield* pathUuid(input.id), input.userId);
    }),
  };
}
