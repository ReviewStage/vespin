import type { SettingsUpdateResult } from "@repo/settings/wire";
import { type Mutation, useMutationState } from "@tanstack/react-query";
import { type SettingWrite, settingMutation } from "../act-mutations.js";

export function usePendingSettingWrites(): readonly (SettingWrite | undefined)[] {
  return useMutationState<
    SettingWrite | undefined,
    Mutation<SettingsUpdateResult, Error, SettingWrite>
  >({
    filters: { mutationKey: settingMutation().mutationKey, status: "pending" },
    select: (mutation) => mutation.state.variables,
  });
}
