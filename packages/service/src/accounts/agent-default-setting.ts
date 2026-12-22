import { choiceAtModel, choiceRequest, effortLabel, effortsOf } from "@repo/features/model-effort";
import { modelLabel } from "@repo/features/model-label";
import { choiceModelId, offeredModels, readModelChoice } from "@repo/features/model-search";
import { MODEL_SPEED, type ModelChoice } from "@repo/features/models-wire";
import type { SettingValue } from "@repo/settings/setting-tiers";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { Effect, Schema } from "effect";
import { accountModelChoices } from "../agents/coder-host/start.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import type { OfferedModel } from "../providers/model-catalog.js";
import { writeOwnPreferences } from "./account-preferences.js";
import { accountProcedureSeams } from "./account-seams.js";
import type { SettingReach } from "./setting-writes.js";

const AGENT_DEFAULT_KEYS = [
  SETTINGS_SEARCH_ROW.AGENT_MODEL,
  SETTINGS_SEARCH_ROW.AGENT_EFFORT,
  SETTINGS_SEARCH_ROW.AGENT_FAST,
] as const;

type AgentDefaultKey = (typeof AGENT_DEFAULT_KEYS)[number];

export const isAgentDefaultKey = Schema.is(Schema.Literals(AGENT_DEFAULT_KEYS));

const isSwitch = Schema.is(Schema.Boolean);

interface StandingDefault {
  readonly offered: readonly OfferedModel[];
  readonly choice: ModelChoice;
}

function standingDefault(reach: SettingReach) {
  return Effect.map(accountModelChoices(reach.userId, reach.workspaceId), (choices) => ({
    offered: choices.offered,
    choice: choices.defaultChoice,
  }));
}

function baseOf(standing: StandingDefault) {
  const { base } = readModelChoice(standing.offered, standing.choice.model);

  return offeredModels(standing.offered).find((each) => each.model.id === base);
}

function standingValue(key: AgentDefaultKey, standing: StandingDefault): SettingValue {
  const read = readModelChoice(standing.offered, standing.choice.model);

  switch (key) {
    case SETTINGS_SEARCH_ROW.AGENT_MODEL:
      return read.base;
    case SETTINGS_SEARCH_ROW.AGENT_EFFORT:
      return standing.choice.effort;
    case SETTINGS_SEARCH_ROW.AGENT_FAST:
      return read.speed !== MODEL_SPEED.STANDARD;
  }
}

function choicesOf(key: AgentDefaultKey, standing: StandingDefault) {
  switch (key) {
    case SETTINGS_SEARCH_ROW.AGENT_MODEL:
      return offeredModels(standing.offered)
        .filter((each) => each.model.credentialMissing !== true)
        .map((each) => ({
          value: each.model.id,
          label: modelLabel(each.model.id, standing.offered),
        }));
    case SETTINGS_SEARCH_ROW.AGENT_EFFORT:
      return effortsOf(standing.offered, standing.choice.model).map((effort) => ({
        value: effort,
        label: effortLabel(effort),
      }));
    case SETTINGS_SEARCH_ROW.AGENT_FAST:
      return undefined;
  }
}

function nextChoice(
  key: AgentDefaultKey,
  standing: StandingDefault,
  value: SettingValue,
): ModelChoice | undefined {
  const { offered, choice } = standing;

  if (key === SETTINGS_SEARCH_ROW.AGENT_EFFORT) {
    return effortsOf(offered, choice.model).includes(String(value))
      ? { ...choice, effort: String(value) }
      : undefined;
  }

  if (key === SETTINGS_SEARCH_ROW.AGENT_FAST) {
    const base = baseOf(standing);

    if (base === undefined || !isSwitch(value) || (value && base.fast === undefined)) {
      return undefined;
    }

    const speed = value ? MODEL_SPEED.FAST : MODEL_SPEED.STANDARD;

    return choiceAtModel(offered, choiceModelId(base, speed), choice);
  }

  const picked = choicesOf(key, standing)?.some((each) => each.value === value)
    ? offeredModels(offered).find((each) => each.model.id === value)
    : undefined;

  if (picked === undefined) return undefined;
  const { speed } = readModelChoice(offered, choice.model);

  return choiceAtModel(offered, choiceModelId(picked, speed), choice);
}

export function agentDefaultRead(reach: SettingReach, key: AgentDefaultKey) {
  return Effect.map(standingDefault(reach), (standing) => standingValue(key, standing));
}

export function agentDefaultChoices(reach: SettingReach, key: AgentDefaultKey) {
  return Effect.map(standingDefault(reach), (standing) => choicesOf(key, standing));
}

export function agentDefaultAccepts(
  reach: SettingReach,
  key: AgentDefaultKey,
  value: SettingValue,
) {
  return Effect.map(
    standingDefault(reach),
    (standing) => nextChoice(key, standing, value) !== undefined,
  );
}

export const agentDefaultWrite = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SettingReach,
  key: AgentDefaultKey,
  value: SettingValue,
) {
  const next = nextChoice(key, yield* standingDefault(reach), value);

  if (next === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  yield* writeOwnPreferences(accountProcedureSeams(), reach.userId, {
    workspaceId: reach.workspaceId,
    agent: choiceRequest(next),
  });
});
