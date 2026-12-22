import { MANAGER_VARIABLES_WORDS } from "@repo/features/agent-environment-view";
import { SECRET_VARIABLE_WORDS, VARIABLE_WORDS } from "@repo/features/cloud-environment-words";
import { ACT_KIND } from "@repo/host/acts";
import {
  BAR_TITLE,
  BUZZ,
  GLYPH,
  glyphSymbol,
  ListSection,
  NO_GROUND,
  Screen,
  SettingsForm,
  useColors,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { Redirect, Stack, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { useManagerVariableWrites } from "../../../agents/use-manager-environment.js";
import { useCloseSheet } from "../../../close-sheet.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useSheetAtHalf } from "../../../sheet-stack.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const WORDS = { CANCEL: "Cancel", SAVE: "Save" } as const;

const VALUE_FIELD_ID = "variable-value-field";

export default function VariableValueRoute() {
  const {
    workspaceId = "",
    agentId = "",
    name = "",
  } = useLocalSearchParams<{
    workspaceId?: string;
    agentId?: string;
    name: string;
  }>();

  if (name === "") return <Redirect href="/" />;

  if (agentId !== "") return <ManagerVariableValue agentId={agentId} name={name} />;

  if (workspaceId === "") return <Redirect href="/" />;

  return <WorkspaceVariableValue workspaceId={workspaceId} name={name} />;
}

function ManagerVariableValue({
  agentId,
  name,
}: {
  readonly agentId: string;
  readonly name: string;
}) {
  const { add } = useManagerVariableWrites(agentId);

  return (
    <VariableValueSheet
      name={name}
      detail={MANAGER_VARIABLES_WORDS.SECRET_DETAIL}
      onSave={(value) => add(name, value)}
    />
  );
}

function WorkspaceVariableValue({
  workspaceId,
  name,
}: {
  readonly workspaceId: string;
  readonly name: string;
}) {
  const acts = useHostActs();
  const write = useWrite();

  const save = (value: string) => {
    const request = { workspaceId, secret: true, variables: [{ name, value }] };
    void write(() => acts[ACT_KIND.WORKSPACE_ENVIRONMENT_SAVE](request), { went: BUZZ.SUCCESS });
  };

  return <VariableValueSheet name={name} detail={SECRET_VARIABLE_WORDS.DETAIL} onSave={save} />;
}

function VariableValueSheet({
  name,
  detail,
  onSave,
}: {
  readonly name: string;
  readonly detail: string;
  readonly onSave: (value: string) => void;
}) {
  const colors = useColors();
  const half = useSheetAtHalf();
  const close = useCloseSheet();
  const [value, setValue] = useState("");
  const sentAtOnce = useRef(false);

  const send = () => {
    if (value === "" || sentAtOnce.current) return;
    sentAtOnce.current = true;
    close();
    onSave(value);
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: name,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: half ? NO_GROUND : colors.GROUPED },
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={WORDS.CANCEL}
          onPress={close}
        >
          {WORDS.CANCEL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="prominent"
          tintColor={colors.ACCENT}
          disabled={value === ""}
          onPress={send}
        >
          {WORDS.SAVE}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen clear={half}>
        <SettingsForm clear={half}>
          <ListSection title={VARIABLE_WORDS.VALUE} footer={detail}>
            <WordsField
              look={WORDS_LOOK.SECRET}
              placeholder={VARIABLE_WORDS.VALUE}
              label={VARIABLE_WORDS.VALUE}
              onWords={setValue}
              autoFocus
              testId={VALUE_FIELD_ID}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
