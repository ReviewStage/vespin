import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  taskFollowerAddRequestSchema,
  taskFollowerMachinesRequestSchema,
  taskFollowersAnswerSchema,
} from "../task-wire.js";
import { taskMachinesAnswerSchema } from "../workspace-tools-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, refuses } from "./base.js";

const FOLLOWER_BODY_BYTES = 1_024;

const FOLLOWERS = `${HOSTED_SERVICE_PATH.TASKS}/{id}/followers` as const;
const FOLLOWING = `${HOSTED_SERVICE_PATH.TASKS}/{id}/following` as const;

const taskParams = EffectSchema.Struct({ id: EffectSchema.String });

const followerParams = EffectSchema.Struct({
  id: EffectSchema.String,
  userId: EffectSchema.String,
});

const answer = EffectSchema.flip(taskFollowersAnswerSchema);

export const taskFollowersContract = {
  follow: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: FOLLOWING }))
    .input(taskParams)
    .output(answer),
  unfollow: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: FOLLOWING }))
    .input(taskParams)
    .output(answer),
  setMachines: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(FOLLOWER_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PUT,
        path: `${FOLLOWING}/machines`,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(taskParams, taskFollowerMachinesRequestSchema))
    .output(answer),
  add: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(FOLLOWER_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: FOLLOWERS, inputStructure: "detailed" }))
    .input(exactBodyInput(taskParams, taskFollowerAddRequestSchema))
    .output(answer),
  machines: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${FOLLOWERS}/machines` }))
    .input(taskParams)
    .output(EffectSchema.flip(taskMachinesAnswerSchema)),
  remove: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: `${FOLLOWERS}/{userId}` }))
    .input(followerParams)
    .output(answer),
};
