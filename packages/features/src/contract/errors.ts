import { optionalReadingUnknown } from "@repo/wire";
import { ADMIN_ERROR } from "@repo/wire/admin";
import type { HostedErrorMap } from "@repo/wire/operation";
import { Schema as EffectSchema } from "effect";
import { approvalSettledDataSchema } from "../agent-approval-wire.js";
import { localAgentRefusalSchema, refusedDeviceSchema } from "../agent-wire.js";
import { billingRequiredDataSchema } from "../billing-refusal-wire.js";
import {
  hostPairingHeldDataSchema,
  hostRemovedDataSchema,
  hostUpgradeNeededDataSchema,
} from "../host-wire.js";
import { installedSkillRefusedDataSchema } from "../installed-skill-route-wire.js";
import { modelProviderSchema } from "../models-wire.js";
import { repositoryUnreachedSchema } from "../repository-reach-wire.js";
import { HOSTED_API_ERROR, type HostedApiError } from "../service-wire.js";

const repositoryNotReachableDataSchema = EffectSchema.Struct({
  unreached: EffectSchema.optionalKey(repositoryUnreachedSchema),
});

const upstreamErrorDataSchema = EffectSchema.Struct({
  upstreamStatus: EffectSchema.optionalKey(EffectSchema.Int),
});

const handOverRefusedDataSchema = EffectSchema.Struct({
  messageKept: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

const planLimitReachedDataSchema = EffectSchema.Struct({
  ...handOverRefusedDataSchema.fields,
  resetsAt: EffectSchema.optionalKey(EffectSchema.Number),
  capped: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

const credentialMissingDataSchema = EffectSchema.Struct({
  ...handOverRefusedDataSchema.fields,
  provider: EffectSchema.optionalKey(modelProviderSchema),
});

const localAgentRefusedDataSchema = EffectSchema.Struct({
  ...handOverRefusedDataSchema.fields,
  localAgentRefusal: optionalReadingUnknown(localAgentRefusalSchema),
  refusedDevice: EffectSchema.optionalKey(refusedDeviceSchema),
});

export const HOSTED_REFUSAL_DATA = {
  [HOSTED_API_ERROR.INVALID_TOKEN]: hostRemovedDataSchema,
  [HOSTED_API_ERROR.UPSTREAM_ERROR]: upstreamErrorDataSchema,
  [HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE]: repositoryNotReachableDataSchema,
  [HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED]: planLimitReachedDataSchema,
  [HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING]: credentialMissingDataSchema,
  [HOSTED_API_ERROR.SKILL_NAME_TAKEN]: installedSkillRefusedDataSchema,
  [HOSTED_API_ERROR.SKILL_FILES_REFUSED]: installedSkillRefusedDataSchema,
  [HOSTED_API_ERROR.LOCAL_AGENT_REFUSED]: localAgentRefusedDataSchema,
  [HOSTED_API_ERROR.BILLING_REQUIRED]: billingRequiredDataSchema,
  [HOSTED_API_ERROR.HOST_UPGRADE_NEEDED]: hostUpgradeNeededDataSchema,
  [HOSTED_API_ERROR.HOST_PAIRING_HELD]: hostPairingHeldDataSchema,
  [HOSTED_API_ERROR.APPROVAL_SETTLED]: approvalSettledDataSchema,
  [HOSTED_API_ERROR.AGENT_RETIRED]: handOverRefusedDataSchema,
  [HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE]: handOverRefusedDataSchema,
  [HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT]: handOverRefusedDataSchema,
  [HOSTED_API_ERROR.AGENT_PLAN_UNREACHABLE]: handOverRefusedDataSchema,
  [HOSTED_API_ERROR.AGENT_PLAN_INELIGIBLE]: handOverRefusedDataSchema,
  [HOSTED_API_ERROR.AGENT_API_KEY_UNREADABLE]: handOverRefusedDataSchema,
  [HOSTED_API_ERROR.DEVICE_REMOVED]: handOverRefusedDataSchema,
  [HOSTED_API_ERROR.PERMISSION_MODE_REFUSED]: handOverRefusedDataSchema,
} as const satisfies Partial<
  Record<HostedApiError, EffectSchema.Struct<EffectSchema.Struct.Fields>>
>;

export function refusalCarriesData(
  refusal: HostedApiError,
): refusal is keyof typeof HOSTED_REFUSAL_DATA {
  return Object.hasOwn(HOSTED_REFUSAL_DATA, refusal);
}

function declaredData<Type, Encoded>(schema: EffectSchema.Codec<Type, Encoded>) {
  return { data: EffectSchema.toStandardSchemaV1(EffectSchema.flip(schema)) };
}

export const HOSTED_ERRORS = {
  [HOSTED_API_ERROR.INVALID_TOKEN]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.INVALID_TOKEN],
  ),
  [HOSTED_API_ERROR.INVALID_REQUEST]: {},
  [HOSTED_API_ERROR.QUOTA_EXHAUSTED]: {},
  [HOSTED_API_ERROR.UNAVAILABLE]: {},
  [HOSTED_API_ERROR.UPSTREAM_ERROR]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.UPSTREAM_ERROR],
  ),
  [HOSTED_API_ERROR.UPSTREAM_THROTTLED]: {},
  [HOSTED_API_ERROR.REQUEST_TOO_LARGE]: {},
  [HOSTED_API_ERROR.PROMPT_TOO_LARGE]: {},
  [HOSTED_API_ERROR.UNKNOWN_TOOL]: {},
  [HOSTED_API_ERROR.METHOD_NOT_ALLOWED]: {},
  [HOSTED_API_ERROR.NOT_FOUND]: {},
  [HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  ),
  [HOSTED_API_ERROR.GITHUB_UNANSWERED]: {},
  [HOSTED_API_ERROR.NO_REPOSITORY]: {},
  [HOSTED_API_ERROR.BRANCH_NOT_FOUND]: {},
  [HOSTED_API_ERROR.MESSAGE_TOO_LONG]: {},
  [HOSTED_API_ERROR.AGENT_NOT_READY]: {},
  [HOSTED_API_ERROR.AGENT_RETIRED]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.AGENT_RETIRED],
  ),
  [HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE],
  ),
  [HOSTED_API_ERROR.OPENAI_KEY_MISSING]: {},
  [HOSTED_API_ERROR.OPENAI_KEY_REFUSED]: {},
  [HOSTED_API_ERROR.OPENAI_KEY_UNFUNDED]: {},
  [HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT],
  ),
  [HOSTED_API_ERROR.AGENT_PLAN_UNREACHABLE]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.AGENT_PLAN_UNREACHABLE],
  ),
  [HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED],
  ),
  [HOSTED_API_ERROR.AGENT_PLAN_INELIGIBLE]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.AGENT_PLAN_INELIGIBLE],
  ),
  [HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING],
  ),
  [HOSTED_API_ERROR.AGENT_API_KEY_UNREADABLE]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.AGENT_API_KEY_UNREADABLE],
  ),
  [HOSTED_API_ERROR.NOT_PERMITTED]: {},
  [HOSTED_API_ERROR.ALREADY_INVITED]: {},
  [HOSTED_API_ERROR.SANDBOX_STOPPED]: {},
  [HOSTED_API_ERROR.SANDBOX_SNAPSHOT_GONE]: {},
  [HOSTED_API_ERROR.SANDBOX_UNSUPPORTED]: {},
  [HOSTED_API_ERROR.CHECKOUT_SNAPSHOT_MISSING]: {},
  [HOSTED_API_ERROR.SKILL_NAME_TAKEN]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.SKILL_NAME_TAKEN],
  ),
  [HOSTED_API_ERROR.SKILL_FILES_REFUSED]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.SKILL_FILES_REFUSED],
  ),
  [HOSTED_API_ERROR.WORKSPACE_SLUG_MALFORMED]: {},
  [HOSTED_API_ERROR.WORKSPACE_SLUG_RESERVED]: {},
  [HOSTED_API_ERROR.WORKSPACE_SLUG_TAKEN]: {},
  [HOSTED_API_ERROR.LOCAL_AGENT_REFUSED]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.LOCAL_AGENT_REFUSED],
  ),
  [HOSTED_API_ERROR.BILLING_REQUIRED]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.BILLING_REQUIRED],
  ),
  [HOSTED_API_ERROR.HOST_UPGRADE_NEEDED]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.HOST_UPGRADE_NEEDED],
  ),
  [HOSTED_API_ERROR.DEVICE_REMOVED]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.DEVICE_REMOVED],
  ),
  [HOSTED_API_ERROR.TASK_BLOCK_CYCLE]: {},
  [HOSTED_API_ERROR.TASK_PARENT_CYCLE]: {},
  [HOSTED_API_ERROR.TASK_PARENT_HELD]: {},
  [HOSTED_API_ERROR.HOST_PAIRING_HELD]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.HOST_PAIRING_HELD],
  ),
  [HOSTED_API_ERROR.ALREADY_WRITTEN]: {},
  [HOSTED_API_ERROR.MEMORY_OFF]: {},
  [HOSTED_API_ERROR.MEMORY_CREDENTIAL]: {},
  [HOSTED_API_ERROR.MEMORY_FULL]: {},
  [HOSTED_API_ERROR.APPROVAL_SETTLED]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.APPROVAL_SETTLED],
  ),
  [HOSTED_API_ERROR.PERMISSION_MODE_REFUSED]: declaredData(
    HOSTED_REFUSAL_DATA[HOSTED_API_ERROR.PERMISSION_MODE_REFUSED],
  ),
  [HOSTED_API_ERROR.ALLOWED_COMMANDS_FULL]: {},
  [HOSTED_API_ERROR.ID_TAKEN]: {},
  [HOSTED_API_ERROR.UPLOAD_NOT_KEPT]: {},
  [HOSTED_API_ERROR.PHOTO_REFUSED]: {},
  [HOSTED_API_ERROR.SANDBOX_SIZE_FIXED]: {},
  [HOSTED_API_ERROR.TRIGGER_UNAVAILABLE]: {},
  [HOSTED_API_ERROR.TRIGGER_NOT_CONNECTED]: {},
  [ADMIN_ERROR.NOT_SIGNED_IN]: {},
  [ADMIN_ERROR.NOT_AUTHORIZED]: {},
  [ADMIN_ERROR.MISSING_USER_ID]: {},
  [ADMIN_ERROR.INVALID_WINDOW]: {},
  [ADMIN_ERROR.INVALID_SEARCH]: {},
  [ADMIN_ERROR.INVALID_DAY]: {},
  [ADMIN_ERROR.INVALID_MONTH]: {},
  [ADMIN_ERROR.USER_NOT_FOUND]: {},
  [ADMIN_ERROR.MISSING_WORKSPACE_ID]: {},
  [ADMIN_ERROR.WORKSPACE_NOT_FOUND]: {},
} as const satisfies HostedErrorMap;
