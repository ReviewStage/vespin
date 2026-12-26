import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { mutation, OPERATION_SCOPE } from "../operation/operation.js";
import { SUPPORT_ACCESS_PATH } from "./paths.js";
import { supportAccessAnswerSchema } from "./support-access-wire.js";

const SINCE = 36;

export const supportAccessOperations = [
  mutation({
    name: "supportAccess.grant",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: SUPPORT_ACCESS_PATH,
    input: undefined,
    output: supportAccessAnswerSchema,
    refuses: [
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.ALREADY_INVITED,
      HOSTED_API_ERROR.NOT_FOUND,
    ],
  }),
  mutation({
    name: "supportAccess.revoke",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: SUPPORT_ACCESS_PATH,
    input: undefined,
    output: supportAccessAnswerSchema,
    refuses: [
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.ALREADY_INVITED,
      HOSTED_API_ERROR.NOT_FOUND,
    ],
  }),
] as const;
