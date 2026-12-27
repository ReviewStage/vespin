import { MANAGER_VARIABLES_WORDS } from "@repo/features/agent-environment-view";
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
import { useVariablesSection } from "../variables-section.js";
import { PushedBar } from "./manager-sheets.js";
import { VariableScreen } from "./variable-screen.js";

const VARIABLE_ROUTE = "/manager-settings/variable";

const WORDS = {
  secretDetail: MANAGER_VARIABLES_WORDS.SECRET_DETAIL,
  configDetail: MANAGER_VARIABLES_WORDS.CONFIG_DETAIL,
  sealBody: MANAGER_VARIABLES_WORDS.SEAL_BODY,
} as const;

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
    onOpen: (name) =>
      router.push({
        pathname: VARIABLE_ROUTE,
        params: { agent: agentId, ...(name !== undefined && { name }) },
      }),
    onDelete: remove,
  });

  return (
    <>
      <PushedBar title={CLOUD_ENVIRONMENT_HEAD.PAGE} />
      {variables.search}
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm privateContent>{variables.section}</SettingsForm>
      </Screen>
      {variables.ask}
    </>
  );
}

export function ManagerVariableScreen() {
  const { agent: agentId = "", name } = useLocalSearchParams<{ agent: string; name?: string }>();
  const read = useManagerEnvironment(agentId);
  const writes = useManagerVariableWrites(agentId);

  return <VariableScreen read={read} name={name} manages words={WORDS} writes={writes} />;
}
