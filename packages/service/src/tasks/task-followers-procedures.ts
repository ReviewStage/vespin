import { hostedOperations } from "@repo/features/contract";
import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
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

  return followers.router({
    follow: handle(hostedOperations["taskFollowers.follow"], function* ({ input, db }) {
      return yield* followTaskAsked(db, yield* pathUuid(input.id));
    }),
    unfollow: handle(hostedOperations["taskFollowers.unfollow"], function* ({ input, db }) {
      return yield* unfollowTaskAsked(db, yield* pathUuid(input.id));
    }),
    setMachines: handle(hostedOperations["taskFollowers.setMachines"], function* ({ input, db }) {
      const taskId = yield* pathUuid(input.params.id);

      return yield* setFollowerMachinesAsked(db, taskId, input.body.machines);
    }),
    add: handle(hostedOperations["taskFollowers.add"], function* ({ input, db }) {
      const taskId = yield* pathUuid(input.params.id);

      return yield* addTaskFollowerAsked(db, taskId, input.body.userId);
    }),
    machines: handle(hostedOperations["taskFollowers.machines"], function* ({ input, db }) {
      return yield* followerMachinesAsked(db, yield* pathUuid(input.id));
    }),
    remove: handle(hostedOperations["taskFollowers.remove"], function* ({ input, db }) {
      return yield* removeTaskFollowerAsked(db, yield* pathUuid(input.id), input.userId);
    }),
  });
}
