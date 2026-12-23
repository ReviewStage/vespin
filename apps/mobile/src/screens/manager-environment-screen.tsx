import { CLOUD_ENVIRONMENT_HEAD } from "@repo/features/cloud-environment-words";
import { selectAccountId } from "@repo/host/app-state-reads";
import { SCREEN_GROUND, Screen, SettingsForm } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  useManagerEnvironment,
  useManagerVariableWrites,
} from "../agents/use-manager-environment.js";
import { appStateQuery } from "../host/app-state-query.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { useVariablesSection } from "../variables-section.js";
import { PushedBar } from "./manager-sheets.js";

export function ManagerEnvironmentScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const router = useRouter();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const { remove } = useManagerVariableWrites(agentId);

  const variables = useVariablesSection({
    read: useManagerEnvironment(agentId),
    readerId,
    standalone: true,
    adds: true,
    manages: true,
    onAdd: (name) =>
      router.push({ pathname: SETTINGS_ROUTE.VARIABLE_VALUE, params: { agentId, name } }),
    onDelete: remove,
  });

  return (
    <>
      <PushedBar title={CLOUD_ENVIRONMENT_HEAD.PAGE} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm privateContent>{variables.section}</SettingsForm>
      </Screen>
      {variables.ask}
    </>
  );
}
