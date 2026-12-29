import { Schema as EffectSchema } from "effect";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { call, OPERATION_SCOPE } from "../operation/operation.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { modelsAnswerSchema } from "./models-wire.js";
import { MODELS_PATH } from "./paths.js";

const modelsRequestSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.optionalKey(workspaceIdSchema),
});

const SINCE = 36;

export const modelOperations = [
  call({
    name: "models.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: MODELS_PATH,
    input: exactInput(EffectSchema.UndefinedOr(modelsRequestSchema)),
    output: modelsAnswerSchema,
    expose: {
      agentTool: {
        name: "list_models",
        description:
          "List the models you may start an agent on with start_agent, as the member you act for is offered them: each with its catalog id, its name, its efforts, and its contextWindows, the standard and the long with each one's size in tokens and what the long one costs as a multiple of the standard price, or none where it runs on one window; and its payers, the kinds of credential the member keeps that pay for it (subscription, api_key, both, or none where nothing does), which a start never picks between, since each turn of a cloud agent takes the first with room; and the member's default, with the window it runs on, which the app's own Starts and start_agent without model run on. Call it before you name a model, an effort, or a context window, which you name only where the developer asked for one or their instructions or memory name it. Name an agentId, your own included, to list instead what that agent may move to with update_agent: any provider's its machine, permission mode, and payer allow, with only the speeds and context windows each one's harness takes.",
      },
      cli: {
        command: ["models"],
        description:
          "List the models and efforts `vespin agent start` takes, your default marked *",
        flagByInput: {},
      },
      memberTool: {
        name: "list_models",
        description:
          "List the models the member may start an agent on, as they are offered them: each with its catalog id, the model's name to say it by, the efforts it lists, its contextWindows, the standard and the long with each one's size in tokens and what the long one costs as a multiple of the standard price, or none where it runs on one window, and its payers, the kinds of credential the member keeps that pay for it (subscription, api_key, both, or none where nothing does), which a start never picks between, since each turn of a cloud agent takes the first with room; the member's default model, effort, and the window it runs on, which the app's own Starts and a fresh cloud start_agent call without model run on, and whether it is still offered; and chaptersProviders, the providers whose API key the member saved, which generate_pull_request_chapters may run on, none where they saved none. The models are those of the member's most recently active workspace.",
      },
    },
  }),
] as const;
