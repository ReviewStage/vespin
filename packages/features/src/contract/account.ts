/**
 * account.ts -- the signed-in account's own reads and writes (`account-wire.ts`, `provider-key-wire.ts`), as procedures.
 *
 * Its deletion, its preferences snapshot, its access, a beat that it is
 * active at a client (`presence-wire.ts`), the zone its device reads its
 * clock in (`time-zone-wire.ts`), its own sounds
 * (`sound-clip-wire.ts`), its view choices (`view-choice-wire.ts`), the
 * commands it always allows its coding agents to run
 * (`allowed-command-wire.ts`), its own provider
 * keys, its workspace's memories, and its ChatGPT credentials, each on the path
 * and method it has always answered on; a memory kept in the member's words
 * and a search of them, the member MCP server's `save_memory` and
 * `search_memory` for a member's own client, beside the memories' read. A key is
 * removed by the provider and the kind its query names, since a `DELETE`
 * carries no body. A JSON body is read whole, a key it does not name
 * refused (`exactInput`), but for the preferences write, whose parts the
 * service has always read one by one and whose other keys it passes over.
 *
 * Each declares its own refusals (`declaredProcedure`): the deletion, the
 * preferences, the access, the provider keys, and the account's ChatGPT
 * sign-in refuse only as any procedure may, the key ring a deployment holds
 * among them, but that a device-code login is braked as quota exhausted,
 * and its start refused as an upstream error where OpenAI gave no code; a
 * memories read or forget refuses a workspace the account is not in as not
 * found and a memory it may not forget as not permitted. An always-allowed
 * command's add refuses one past the list's bound as full. A view choice's
 * write refuses a value its key does not hold, or a workspace named for a
 * choice of the account's or none for a workspace's, as invalid, and a
 * workspace the account is not in as not found. A memory's keep
 * and search refuse a workspace the account is not in as not found, and a
 * service from before Memory left Experimental refused them as off while
 * the workspace had it off; a keep also refuses a
 * correction of a memory gone as not found, words that look like a
 * credential, and one past the workspace's bound, and is refused under its
 * method by a service from before it, which served the path's read and
 * forget alone. A memories read, forget, and keep that name a Manager
 * (`managerId`) reach that Manager's own memories in the workspace's place,
 * and a keep naming no Manager of the workspace is refused as not found.
 *
 * The outputs are the wire schemas flipped, so oRPC's output check encodes
 * the handler's value into the bytes the wire carries (`packages/service/src/orpc/base.ts`).
 */

import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  accountAccessAnswerSchema,
  accountPreferencesAnswerSchema,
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
  subscriptionIdSchema,
  subscriptionLabelRequestSchema,
  subscriptionOrderRequestSchema,
} from "../provider-key-wire.js";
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

/** A key's save is a provider and a key at its bound, at JSON's widest escape, with room for their keys, so a body past this is not one. */
const PROVIDER_KEY_BODY_BYTES = 6 * PROVIDER_KEY_BOUNDS.MAX_KEY_CHARS + 1_024;

/** An order names at most fifty subscription ids of at most 64 characters each, so a body past this is not one. */
const SUBSCRIPTION_ORDER_BODY_BYTES = 4_096;

/** A memory's save is a workspace id, a statement at its bound at JSON's widest escape, and an id, with room for their keys, so a body past this is not one. */
const MEMORY_SAVE_BODY_BYTES = 6 * MEMORY_BOUNDS.MAX_CHARS + 1_024;

/** An agent's note is its words at their bound at JSON's widest escape, with room for its key, so a body past this is not one. */
const AGENT_FEEDBACK_BODY_BYTES = 6 * FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH + 1_024;

/** A sound's add is one clip as a `data:` URL at its byte bound, base64 being four characters for every three bytes, with room for its name, its slot, and their keys. */
const SOUND_BODY_BYTES = Math.ceil(SOUND_CLIP_BOUNDS.MAX_BYTES / 3) * 4 + 1_024;

/** A rename or a choice is a sound's id and a name of at most 64 characters at JSON's widest escape, so a body past this is not one. */
const SOUND_RENAME_BODY_BYTES = 1_024;

/** An always-allowed command's add or edit is at most eight tokens of at most 128 characters each at JSON's widest escape, so a body past this is not one. */
const ALLOWED_COMMAND_BODY_BYTES = 8_192;

/** A zone's write is one IANA name of at most 64 characters at JSON's widest escape, so a body past this is not one. */
const TIME_ZONE_BODY_BYTES = 1_024;

/** A view choice's write is its key, a workspace id, and its value at its bound, with room for their keys. */
const VIEW_CHOICE_BODY_BYTES = VIEW_CHOICE_BOUNDS.MAX_VALUE_CHARS + 1_024;

/** A device-code login's poll or cancel is one login id of at most 64 characters, so a body past this is not one. */
const CHATGPT_DEVICE_LOGIN_BODY_BYTES = 512;

/** A Google AI plan login's poll or cancel is one login id, and its code one code of at most 4096 characters beside it, each at JSON's widest escape of six bytes, so a body past this is neither. */
const GEMINI_PLAN_LOGIN_BODY_BYTES = 4_096 * 6 + 1_024;

export const accountContract = {
  preferences: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_PREFERENCES }))
    .output(EffectSchema.flip(accountPreferencesAnswerSchema)),
  writePreferences: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_PREFERENCES }))
    .input(accountPreferencesWriteSchema)
    .output(EffectSchema.flip(accountPreferencesAnswerSchema)),
  access: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_ACCESS }))
    .output(EffectSchema.flip(accountAccessAnswerSchema)),
  /** The member used a desktop or web client just now, which holds their phone's pushes (`presence-wire.ts`); no body. */
  active: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_PRESENCE }))
    .output(EffectSchema.flip(presenceDoneAnswerSchema)),
  /** The zone the member's device reads its clock in, kept on the account for an agent's turn to read their day in (`time-zone-wire.ts`). */
  writeTimeZone: declaredProcedure
    .meta(bodyCap(TIME_ZONE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_TIME_ZONE }))
    .input(exactInput(timeZoneWriteSchema))
    .output(EffectSchema.flip(timeZoneDoneAnswerSchema)),
  providerKeys: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_PROVIDER_KEYS }))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  saveProviderKey: declaredProcedure
    .meta(bodyCap(PROVIDER_KEY_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_PROVIDER_KEYS }))
    .input(exactInput(providerKeySaveRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  setProviderKeyForAgents: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.PATCH, path: HOSTED_SERVICE_PATH.ACCOUNT_PROVIDER_KEYS }))
    .input(exactInput(providerKeyForAgentsRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  /** One of a ChatGPT plan's reset credits spent under the press's key, its limit lifted and its waiting agents carried on, answering the keys as they then stand and how the spend went, which is absent where the account holds no such plan or ChatGPT answered nothing, so the press may be sent again under the same key. */
  useResetCredit: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_RESET_CREDIT }))
    .input(exactInput(providerKeyResetCreditRequestSchema))
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  /** A plan's usage checked again now, however fresh its reading: a Codex plan's asked of its usage endpoint, a Claude plan's read from the rate-limit headers of a one-token quota check on its token. Answers the keys as they then stand; a plan the account does not hold, or one whose provider answered nothing, keeps what it held. */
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
        }),
      }),
    )
    .output(EffectSchema.flip(providerKeysAnswerSchema)),
  /** One of the account's own sounds' clips, as its bytes in base64; null where it keeps no such sound. */
  sound: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_SOUNDS }))
    .input(EffectSchema.Struct({ [SOUND_CLIP_QUERY.ID]: soundIdSchema }))
    .output(EffectSchema.flip(soundClipAnswerSchema)),
  /** A sound added to the account's own under its name, chosen for a sound where the body names one, answered as kept. */
  addSound: declaredProcedure
    .meta(bodyCap(SOUND_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_SOUNDS }))
    .input(exactInput(soundAddRequestSchema))
    .output(EffectSchema.flip(soundAddAnswerSchema)),
  /** One of the account's sounds renamed, answered as it now stands, or null where it keeps no such sound. */
  renameSound: declaredProcedure
    .meta(bodyCap(SOUND_RENAME_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PATCH, path: HOSTED_SERVICE_PATH.ACCOUNT_SOUNDS }))
    .input(exactInput(soundRenameRequestSchema))
    .output(EffectSchema.flip(soundStateSchema)),
  /** One of the account's sounds removed, with every choice of it, whether or not it kept it; the sound rides in the query, since a `DELETE` carries no body. */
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
  /** Which of the account's sounds one of its two sounds plays, or none; answered as the choice now stands. */
  chooseSound: declaredProcedure
    .meta(bodyCap(SOUND_RENAME_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_SOUND_CHOICE }))
    .input(exactInput(soundChoiceRequestSchema))
    .output(EffectSchema.flip(soundChoiceAnswerSchema)),
  /** One of the account's view choices kept, for the workspace the body names or for the account, or forgotten with a null value; answered with the transaction it committed in, where it changed a row. */
  writeViewChoice: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(VIEW_CHOICE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.ACCOUNT_VIEW_CHOICES }))
    .input(exactInput(viewChoiceWriteSchema))
    .output(EffectSchema.flip(viewChoiceWrittenSchema)),
  /** The commands the account always allows its coding agents to run unasked, the earliest added first. */
  allowedCommands: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_ALLOWED_COMMANDS }))
    .output(EffectSchema.flip(allowedCommandsAnswerSchema)),
  /** A command added by hand, naming no agent, answered with the list as it then stands; one already kept stands as it was. */
  addAllowedCommand: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.ALLOWED_COMMANDS_FULL))
    .meta(bodyCap(ALLOWED_COMMAND_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_ALLOWED_COMMANDS }))
    .input(exactInput(allowedCommandAddRequestSchema))
    .output(EffectSchema.flip(allowedCommandsAnswerSchema)),
  /** One of the account's commands given first words typed by hand, standing as added by hand now, answered with the list as it then stands; where the list keeps those words already the edited one goes, and one it keeps not is left as it is. */
  editAllowedCommand: declaredProcedure
    .meta(bodyCap(ALLOWED_COMMAND_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.PATCH, path: HOSTED_SERVICE_PATH.ACCOUNT_ALLOWED_COMMANDS }),
    )
    .input(exactInput(allowedCommandEditRequestSchema))
    .output(EffectSchema.flip(allowedCommandsAnswerSchema)),
  /** One of the account's commands removed, whether or not it kept it, answered with the list as it then stands; the command rides in the query, since a `DELETE` carries no body. */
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
    // Note that a start may send no body, as every desktop before `add` does.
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
    .errors(refuses(HOSTED_API_ERROR.QUOTA_EXHAUSTED, HOSTED_API_ERROR.UPSTREAM_ERROR))
    .meta(bodyCap(GEMINI_PLAN_LOGIN_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_GEMINI_PLAN_LOGIN }),
    )
    // Note that a start may send no body, as every client before the plans' shared list does.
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
