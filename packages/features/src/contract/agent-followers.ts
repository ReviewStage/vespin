import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  agentFollowerAddRequestSchema,
  agentFollowerMachinesRequestSchema,
  agentFollowersAnswerSchema,
} from "../agent-followers-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, refuses } from "./base.js";

const FOLLOWER_BODY_BYTES = 1_024;

const FOLLOWERS = `${HOSTED_SERVICE_PATH.AGENTS}/{id}/followers` as const;
const FOLLOWING = `${HOSTED_SERVICE_PATH.AGENTS}/{id}/following` as const;

const agentParams = EffectSchema.Struct({ id: EffectSchema.String });

const followerParams = EffectSchema.Struct({
  id: EffectSchema.String,
  userId: EffectSchema.String,
});

const answer = EffectSchema.flip(agentFollowersAnswerSchema);

export const agentFollowersContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: FOLLOWERS }))
    .input(agentParams)
    .output(answer),
  follow: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: FOLLOWING }))
    .input(agentParams)
    .output(answer),
  unfollow: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: FOLLOWING }))
    .input(agentParams)
    .output(answer),
  setMachines: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(FOLLOWER_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PUT,
        path: `${FOLLOWING}/machines`,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(agentParams, agentFollowerMachinesRequestSchema))
    .output(answer),
  add: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(FOLLOWER_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: FOLLOWERS, inputStructure: "detailed" }))
    .input(exactBodyInput(agentParams, agentFollowerAddRequestSchema))
    .output(answer),
  remove: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: `${FOLLOWERS}/{userId}` }))
    .input(followerParams)
    .output(answer),
};
