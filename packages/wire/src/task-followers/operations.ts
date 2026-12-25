import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactBodyInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { TASK_PATH } from "../tasks/paths.js";
import {
  taskFollowerAddRequestSchema,
  taskFollowerMachinesRequestSchema,
  taskFollowersAnswerSchema,
} from "./task-followers-wire.js";
import { taskMachinesAnswerSchema } from "./task-machines-wire.js";

const BODY_BYTES = 1_024;

const FOLLOWERS_PATH = `${TASK_PATH}/followers` as const;

const FOLLOWING_PATH = `${TASK_PATH}/following` as const;

const SINCE = 36;

const taskParams = EffectSchema.Struct({ id: EffectSchema.String });

const followerParams = EffectSchema.Struct({
  id: EffectSchema.String,
  userId: EffectSchema.String,
});

export const taskFollowerOperations = [
  mutation({
    name: "taskFollowers.follow",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: FOLLOWING_PATH,
    input: taskParams,
    output: taskFollowersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "taskFollowers.unfollow",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: FOLLOWING_PATH,
    input: taskParams,
    output: taskFollowersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "taskFollowers.setMachines",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${FOLLOWING_PATH}/machines`,
    input: exactBodyInput(taskParams, taskFollowerMachinesRequestSchema),
    output: taskFollowersAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "taskFollowers.add",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: FOLLOWERS_PATH,
    input: exactBodyInput(taskParams, taskFollowerAddRequestSchema),
    output: taskFollowersAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "taskFollowers.machines",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${FOLLOWERS_PATH}/machines`,
    input: taskParams,
    output: taskMachinesAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "taskFollowers.remove",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: `${FOLLOWERS_PATH}/{userId}`,
    input: followerParams,
    output: taskFollowersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
] as const;
