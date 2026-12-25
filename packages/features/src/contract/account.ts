import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  accountAccessAnswerSchema,
  accountPreferencesAnswerSchema,
  accountPreferencesReadSchema,
  accountPreferencesWriteSchema,
} from "../account-wire.js";
import {
  ALLOWED_COMMAND_QUERY,
  allowedCommandAddRequestSchema,
  allowedCommandEditRequestSchema,
  allowedCommandIdSchema,
  allowedCommandsAnswerSchema,
} from "../allowed-command-wire.js";
import { FEEDBACK_LIMITS } from "../feedback/submission.js";
import { agentFeedbackAnswerSchema, agentFeedbackRequestSchema } from "../feedback-wire.js";
import {
  MEMORY_BOUNDS,
  MEMORY_QUERY,
  memoriesAnswerSchema,
  memoryIdSchema,
  memoryManagerIdSchema,
  memorySaveAnswerSchema,
  memorySaveRequestSchema,
  memorySearchAnswerSchema,
  memorySearchQuerySchema,
} from "../memory-wire.js";
import { presenceDoneAnswerSchema } from "../presence-wire.js";
import {
  chatGptDeviceLoginRequestSchema,
  chatGptDevicePollAnswerSchema,
  chatGptDeviceStartAnswerSchema,
  chatGptDeviceStartRequestSchema,
  geminiPlanLoginCodeRequestSchema,
  geminiPlanLoginPollAnswerSchema,
  geminiPlanLoginRequestSchema,
  geminiPlanLoginStartAnswerSchema,
  geminiPlanLoginStartRequestSchema,
  PROVIDER_KEY_BOUNDS,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_QUERY,
  planUsageRefreshRequestSchema,
  providerKeyForAgentsRequestSchema,
  providerKeyKindSchema,
  providerKeyResetCreditRequestSchema,
  providerKeySaveRequestSchema,
  providerKeysAnswerSchema,
  providerKeysCopyRequestSchema,
  providerKeysRequestSchema,
  subscriptionIdSchema,
  subscriptionLabelRequestSchema,
  subscriptionOrderRequestSchema,
  subscriptionStopAtRequestSchema,
} from "../provider-key-wire.js";
import { rolloutsAnswerSchema } from "../rollouts.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  SOUND_CLIP_BOUNDS,
  SOUND_CLIP_QUERY,
  soundAddAnswerSchema,
  soundAddRequestSchema,
  soundChoiceAnswerSchema,
  soundChoiceRequestSchema,
  soundClipAnswerSchema,
  soundIdSchema,
  soundRenameRequestSchema,
  soundStateSchema,
} from "../sound-clip-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import { timeZoneDoneAnswerSchema, timeZoneWriteSchema } from "../time-zone-wire.js";
import {
  VIEW_CHOICE_BOUNDS,
  viewChoiceWriteSchema,
  viewChoiceWrittenSchema,
} from "../view-choice-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const PROVIDER_KEY_BODY_BYTES = 6 * PROVIDER_KEY_BOUNDS.MAX_KEY_CHARS + 1_024;

const SUBSCRIPTION_ORDER_BODY_BYTES = 4_096;

const MEMORY_SAVE_BODY_BYTES = 6 * MEMORY_BOUNDS.MAX_CHARS + 1_024;

const AGENT_FEEDBACK_BODY_BYTES = 6 * FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH + 1_024;

const SOUND_BODY_BYTES = Math.ceil(SOUND_CLIP_BOUNDS.MAX_BYTES / 3) * 4 + 1_024;

const SOUND_RENAME_BODY_BYTES = 1_024;

const ALLOWED_COMMAND_BODY_BYTES = 8_192;

const TIME_ZONE_BODY_BYTES = 1_024;

const VIEW_CHOICE_BODY_BYTES = VIEW_CHOICE_BOUNDS.MAX_VALUE_CHARS + 1_024;

const CHATGPT_DEVICE_LOGIN_BODY_BYTES = 512;

const GEMINI_PLAN_LOGIN_BODY_BYTES = 4_096 * 6 + 1_024;

export const accountContract = {
  preferences: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_PREFERENCES }))
    .input(accountPreferencesReadSchema)
    .output(EffectSchema.flip(accountPreferencesAnswerSchema)),
  writePreferences: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_PREFERENCES }))
    .input(accountPreferencesWriteSchema)
    .output(EffectSchema.flip(accountPreferencesAnswerSchema)),
  access: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_ACCESS }))
    .output(EffectSchema.flip(accountAccessAnswerSchema)),
  rollouts: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_ROLLOUTS }))
    .output(EffectSchema.flip(rolloutsAnswerSchema)),
  active: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_PRESENCE }))
    .output(EffectSchema.flip(presenceDoneAnswerSchema)),
  writeTimeZone: declaredProcedure
    .meta(bodyCap(TIME_ZONE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_TIME_ZONE }))
    .input(exactInput(timeZoneWriteSchema))
    .output(EffectSchema.flip(timeZoneDoneAnswerSchema)),
  providerKeys: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_PROVIDER_KEYS }))
    .input(exactInput(EffectSchema.UndefinedOr(providerKeysRequestSchema)))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  saveProviderKey: declaredProcedure
    .meta(bodyCap(PROVIDER_KEY_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_PROVIDER_KEYS }))
    .input(exactInput(providerKeySaveRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  copyProviderKeys: declaredProcedure
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_PROVIDER_KEYS_COPY }),
    )
    .input(exactInput(providerKeysCopyRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  setProviderKeyForAgents: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.PATCH, path: HOSTED_SERVICE_PATH.ACCOUNT_PROVIDER_KEYS }))
    .input(exactInput(providerKeyForAgentsRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  useResetCredit: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_RESET_CREDIT }))
    .input(exactInput(providerKeyResetCreditRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  refreshPlanUsage: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_PLAN_USAGE }))
    .input(exactInput(planUsageRefreshRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  renameSubscription: declaredProcedure
    .meta(bodyCap(PROVIDER_KEY_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_SUBSCRIPTION_LABEL }),
    )
    .input(exactInput(subscriptionLabelRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  setSubscriptionStopAt: declaredProcedure
    .meta(
      openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_SUBSCRIPTION_STOP_AT }),
    )
    .input(exactInput(subscriptionStopAtRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  reorderSubscriptions: declaredProcedure
    .meta(bodyCap(SUBSCRIPTION_ORDER_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_SUBSCRIPTION_ORDER }),
    )
    .input(exactInput(subscriptionOrderRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  removeProviderKey: declaredProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.DELETE,
        path: HOSTED_SERVICE_PATH.ACCOUNT_PROVIDER_KEYS,
        inputStructure: "detailed",
      }),
    )
    .input(
      EffectSchema.Struct({
        query: EffectSchema.Struct({
          [PROVIDER_KEY_QUERY.PROVIDER]: EffectSchema.Literals(
            Object.values(PROVIDER_KEY_PROVIDER),
          ),
          [PROVIDER_KEY_QUERY.KIND]: EffectSchema.optionalKey(providerKeyKindSchema),
          [PROVIDER_KEY_QUERY.SUBSCRIPTION_ID]: EffectSchema.optionalKey(subscriptionIdSchema),
          [PROVIDER_KEY_QUERY.WORKSPACE_ID]: EffectSchema.optionalKey(workspaceIdSchema),
        }),
      }),
    )
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  sound: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_SOUNDS }))
    .input(EffectSchema.Struct({ [SOUND_CLIP_QUERY.ID]: soundIdSchema }))
    .output(EffectSchema.flip(soundClipAnswerSchema)),
  addSound: declaredProcedure
    .meta(bodyCap(SOUND_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_SOUNDS }))
    .input(exactInput(soundAddRequestSchema))
    .output(EffectSchema.flip(soundAddAnswerSchema)),
  renameSound: declaredProcedure
    .meta(bodyCap(SOUND_RENAME_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PATCH, path: HOSTED_SERVICE_PATH.ACCOUNT_SOUNDS }))
    .input(exactInput(soundRenameRequestSchema))
    .output(EffectSchema.flip(soundStateSchema)),
  removeSound: declaredProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.DELETE,
        path: HOSTED_SERVICE_PATH.ACCOUNT_SOUNDS,
        inputStructure: "detailed",
      }),
    )
    .input(
      EffectSchema.Struct({
        query: EffectSchema.Struct({ [SOUND_CLIP_QUERY.ID]: soundIdSchema }),
      }),
    )
    .output(EffectSchema.flip(soundStateSchema)),
  chooseSound: declaredProcedure
    .meta(bodyCap(SOUND_RENAME_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_SOUND_CHOICE }))
    .input(exactInput(soundChoiceRequestSchema))
    .output(EffectSchema.flip(soundChoiceAnswerSchema)),
  writeViewChoice: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(VIEW_CHOICE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_VIEW_CHOICES }))
    .input(exactInput(viewChoiceWriteSchema))
    .output(EffectSchema.flip(viewChoiceWrittenSchema)),
  allowedCommands: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_ALLOWED_COMMANDS }))
    .output(EffectSchema.flip(allowedCommandsAnswerSchema)),
  addAllowedCommand: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.ALLOWED_COMMANDS_FULL))
    .meta(bodyCap(ALLOWED_COMMAND_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_ALLOWED_COMMANDS }))
    .input(exactInput(allowedCommandAddRequestSchema))
    .output(EffectSchema.flip(allowedCommandsAnswerSchema)),
  editAllowedCommand: declaredProcedure
    .meta(bodyCap(ALLOWED_COMMAND_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.PATCH, path: HOSTED_SERVICE_PATH.ACCOUNT_ALLOWED_COMMANDS }),
    )
    .input(exactInput(allowedCommandEditRequestSchema))
    .output(EffectSchema.flip(allowedCommandsAnswerSchema)),
  removeAllowedCommand: declaredProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.DELETE,
        path: HOSTED_SERVICE_PATH.ACCOUNT_ALLOWED_COMMANDS,
        inputStructure: "detailed",
      }),
    )
    .input(
      EffectSchema.Struct({
        query: EffectSchema.Struct({ [ALLOWED_COMMAND_QUERY.ID]: allowedCommandIdSchema }),
      }),
    )
    .output(EffectSchema.flip(allowedCommandsAnswerSchema)),
  memories: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_MEMORIES }))
    .input(
      EffectSchema.Struct({
        [MEMORY_QUERY.WORKSPACE_ID]: workspaceIdSchema,
        [MEMORY_QUERY.MANAGER_ID]: memoryManagerIdSchema,
      }),
    )
    .output(EffectSchema.flip(memoriesAnswerSchema)),
  forgetMemory: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(
      openapi({
        method: HTTP_METHOD.DELETE,
        path: HOSTED_SERVICE_PATH.ACCOUNT_MEMORIES,
        inputStructure: "detailed",
      }),
    )
    .input(
      EffectSchema.Struct({
        query: EffectSchema.Struct({
          [MEMORY_QUERY.WORKSPACE_ID]: workspaceIdSchema,
          [MEMORY_QUERY.ID]: memoryIdSchema,
          [MEMORY_QUERY.MANAGER_ID]: memoryManagerIdSchema,
        }),
      }),
    )
    .output(EffectSchema.flip(memoriesAnswerSchema)),
  saveMemory: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.MEMORY_OFF,
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.MEMORY_CREDENTIAL,
        HOSTED_API_ERROR.MEMORY_FULL,
        HOSTED_API_ERROR.ID_TAKEN,
        HOSTED_API_ERROR.METHOD_NOT_ALLOWED,
      ),
    )
    .meta(bodyCap(MEMORY_SAVE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_MEMORIES }))
    .input(exactInput(memorySaveRequestSchema))
    .output(EffectSchema.flip(memorySaveAnswerSchema)),
  searchMemories: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.MEMORY_OFF, HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_MEMORIES_SEARCH }))
    .input(
      EffectSchema.Struct({
        [MEMORY_QUERY.WORKSPACE_ID]: workspaceIdSchema,
        [MEMORY_QUERY.QUERY]: memorySearchQuerySchema,
      }),
    )
    .output(EffectSchema.flip(memorySearchAnswerSchema)),
  sendFeedback: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.UPSTREAM_ERROR))
    .meta(bodyCap(AGENT_FEEDBACK_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_FEEDBACK }))
    .input(exactInput(agentFeedbackRequestSchema))
    .output(EffectSchema.flip(agentFeedbackAnswerSchema)),
  startChatGptDeviceLogin: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.QUOTA_EXHAUSTED, HOSTED_API_ERROR.UPSTREAM_ERROR))
    .meta(bodyCap(CHATGPT_DEVICE_LOGIN_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_CHATGPT_DEVICE }))
    .input(exactInput(EffectSchema.UndefinedOr(chatGptDeviceStartRequestSchema)))
    .output(EffectSchema.flip(chatGptDeviceStartAnswerSchema)),
  pollChatGptDeviceLogin: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.QUOTA_EXHAUSTED))
    .meta(bodyCap(CHATGPT_DEVICE_LOGIN_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_CHATGPT_DEVICE_POLL }),
    )
    .input(exactInput(chatGptDeviceLoginRequestSchema))
    .output(EffectSchema.flip(chatGptDevicePollAnswerSchema)),
  cancelChatGptDeviceLogin: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.QUOTA_EXHAUSTED))
    .meta(bodyCap(CHATGPT_DEVICE_LOGIN_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_CHATGPT_DEVICE_CANCEL,
      }),
    )
    .input(exactInput(chatGptDeviceLoginRequestSchema))
    .output(EffectSchema.flip(chatGptDevicePollAnswerSchema)),
  startGeminiPlanLogin: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.QUOTA_EXHAUSTED,
        HOSTED_API_ERROR.UPSTREAM_ERROR,
        HOSTED_API_ERROR.SANDBOX_UNSUPPORTED,
      ),
    )
    .meta(bodyCap(GEMINI_PLAN_LOGIN_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_GEMINI_PLAN_LOGIN }),
    )
    .input(exactInput(EffectSchema.UndefinedOr(geminiPlanLoginStartRequestSchema)))
    .output(EffectSchema.flip(geminiPlanLoginStartAnswerSchema)),
  pollGeminiPlanLogin: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.QUOTA_EXHAUSTED))
    .meta(bodyCap(GEMINI_PLAN_LOGIN_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_GEMINI_PLAN_LOGIN_POLL,
      }),
    )
    .input(exactInput(geminiPlanLoginRequestSchema))
    .output(EffectSchema.flip(geminiPlanLoginPollAnswerSchema)),
  sendGeminiPlanLoginCode: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.QUOTA_EXHAUSTED))
    .meta(bodyCap(GEMINI_PLAN_LOGIN_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_GEMINI_PLAN_LOGIN_CODE,
      }),
    )
    .input(exactInput(geminiPlanLoginCodeRequestSchema))
    .output(EffectSchema.flip(geminiPlanLoginPollAnswerSchema)),
  cancelGeminiPlanLogin: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.QUOTA_EXHAUSTED))
    .meta(bodyCap(GEMINI_PLAN_LOGIN_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_GEMINI_PLAN_LOGIN_CANCEL,
      }),
    )
    .input(exactInput(geminiPlanLoginRequestSchema))
    .output(EffectSchema.flip(geminiPlanLoginPollAnswerSchema)),
};
