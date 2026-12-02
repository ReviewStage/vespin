import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { WORKSPACE_SWITCHER_WORDS } from "@repo/features/workspace-tile";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  BAR_TITLE,
  FOOTER_TONE,
  GLYPH,
  glyphSymbol,
  ListSection,
  Screen,
  SettingsForm,
  useAsyncAction,
  useColors,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { useCloseSheet } from "../close-sheet.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";

const WORDS = {
  WORKSPACE: "Workspace",
  TEAM_NAME: "Team name",
  CREATE: "Create",
  CREATING: "Creating",
  CANCEL: "Cancel",
} as const;

const NAME_FIELD_ID = "new-workspace-name";

type Said = { words?: string };

export function NewWorkspaceScreen() {
  const colors = useColors();
  const leave = useCloseSheet();
  const acts = useHostActs();
  const write = useWrite();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { choose } = useChosenWorkspace(workspaces);
  const [name, setName] = useState("");
  const create = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const open = useRef(true);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    open.current = true;

    return () => {
      open.current = false;
    };
  }, []);

  const close = () => {
    if (!open.current) return;
    open.current = false;
    setClosing(true);
    leave();
  };

  const make = () => {
    void create.run(() => {
      const said: Said = {};

      return write(
        () =>
          acts[ACT_KIND.WORKSPACE_CREATE]({ name: name.trim() }).then((workspace) => {
            if (!open.current) return;
            choose(workspace.id);
            close();
          }),
        {
          inPlace: (words) => {
            said.words = words;
          },
        },
      ).then(() => said.words);
    });
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: WORKSPACE_SWITCHER_WORDS.NEW_WORKSPACE,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.GROUPED },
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
          disabled={name.trim() === "" || create.running || closing}
          onPress={make}
        >
          {create.running ? WORDS.CREATING : WORDS.CREATE}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen>
        <SettingsForm>
          <ListSection
            title={WORDS.WORKSPACE}
            footer={create.refusal}
            footerTone={FOOTER_TONE.FAILURE}
          >
            <WordsField
              look={WORDS_LOOK.LINE}
              placeholder={WORDS.TEAM_NAME}
              onWords={(words) => {
                setName(words);
                create.clear();
              }}
              autoFocus
              testId={NAME_FIELD_ID}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
