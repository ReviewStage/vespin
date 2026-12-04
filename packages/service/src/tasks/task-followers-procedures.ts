import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  addTaskFollowerAsked,
  followerMachinesAsked,
  followTaskAsked,
  removeTaskFollowerAsked,
  setFollowerMachinesAsked,
  unfollowTaskAsked,
} from "./task-following.js";

export interface TaskFollowersProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function taskFollowersProcedures(seams: TaskFollowersProcedureSeams) {
  const followers = hosted.taskFollowers.use(accountMiddleware(seams.resolveUserId));

  return {
    follow: followers.follow.effect(function* ({ input, context }) {
      return yield* followTaskAsked(context.userId, yield* pathUuid(input.id));
    }),
    unfollow: followers.unfollow.effect(function* ({ input, context }) {
      return yield* unfollowTaskAsked(context.userId, yield* pathUuid(input.id));
    }),
    setMachines: followers.setMachines.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.params.id);

      return yield* setFollowerMachinesAsked(context.userId, taskId, input.body.machines);
    }),
    add: followers.add.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.params.id);

      return yield* addTaskFollowerAsked(context.userId, taskId, input.body.userId);
    }),
    machines: followers.machines.effect(function* ({ input, context }) {
      return yield* followerMachinesAsked(context.userId, yield* pathUuid(input.id));
    }),
    remove: followers.remove.effect(function* ({ input, context }) {
      return yield* removeTaskFollowerAsked(
        context.userId,
        yield* pathUuid(input.id),
        input.userId,
      );
    }),
  };
}
