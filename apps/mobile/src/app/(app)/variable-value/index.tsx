// index.tsx -- a secret variable's value typed into the system's secure field, as a short sheet over Settings › Cloud environment, by the workspace and the name its route names: Cancel, and Save, which adds the variable as a secret.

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
import { useCloseSheet } from "../../../close-sheet.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useSheetAtHalf } from "../../../sheet-stack.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

/** The sheet's own words beside the shared ones. */
const WORDS = { CANCEL: "Cancel", SAVE: "Save" } as const;

/** What a flow finds the field by. */
const VALUE_FIELD_ID = "variable-value-field";

export default function VariableValueRoute() {
  const { workspaceId = "", name = "" } = useLocalSearchParams<{
    workspaceId: string;
    name: string;
  }>();

  // Note that a route naming no variable, as a stale link might, goes back to the app rather than drawing a sheet for nothing.
  if (workspaceId === "" || name === "") return <Redirect href="/" />;

  return <VariableValueSheet workspaceId={workspaceId} name={name} />;
}

/**
 * The sheet: the variable's name as its title, the secure field its value
 * is typed into, what a secret is in the footer, and Save in the bar, dimmed
 * while the field is empty. Save adds the variable as a secret: the host
 * draws the variable beneath as saving the moment Save is pressed and the
 * sheet closes at once; a refusal takes it back and is said in the failure
 * notice, since no sheet stands to hold it. The value is sent once and held
 * nowhere but the field, never kept on the phone.
 */
function VariableValueSheet({
  workspaceId,
  name,
}: {
  readonly workspaceId: string;
  readonly name: string;
}) {
  const colors = useColors();
  const half = useSheetAtHalf();
  const acts = useHostActs();
  const write = useWrite();
  const close = useCloseSheet();
  const [value, setValue] = useState("");
  // Whether a save drawn at once was sent, claimed before the sheet closes, so a second tap while the keyboard lets go sends nothing again.
  const sentAtOnce = useRef(false);

  const send = () => {
    if (value === "" || sentAtOnce.current) return;
    sentAtOnce.current = true;
    const request = { workspaceId, secret: true, variables: [{ name, value }] };
    close();
    void write(() => acts[ACT_KIND.WORKSPACE_ENVIRONMENT_SAVE](request), { went: BUZZ.SUCCESS });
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
          <ListSection title={VARIABLE_WORDS.VALUE} footer={SECRET_VARIABLE_WORDS.DETAIL}>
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
