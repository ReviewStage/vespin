import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { NEW_WORKSPACE_WORDS } from "@repo/features/workspace-settings-words";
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

/** What a new workspace's form says beyond the title and name field it shares with the desktop's onboarding. */
export const NEW_WORKSPACE_FORM_WORDS = {
  TITLE: NEW_WORKSPACE_WORDS.TITLE,
  WORKSPACE: "Workspace",
  NAME: NEW_WORKSPACE_WORDS.NAME,
  CREATE: "Create",
  CREATING: "Creating",
} as const;

const CANCEL = "Cancel";

const NAME_FIELD_ID = "new-workspace-name";

type Said = { words?: string };

/** A new workspace's form: the name typed, whether Create may be pressed, what it is labeled, why the service refused it, and Create, which hands the workspace made to `made`. */
export interface NewWorkspaceForm {
  readonly name: string;
  readonly onName: (words: string) => void;
  readonly creatable: boolean;
  readonly createLabel: string;
  readonly refusal: string | undefined;
  readonly create: () => void;
}

/**
 * The form a new workspace is made in, as the New workspace sheet and
 * setup's team step both hold it: Create sends the name typed, and the
 * workspace the service makes goes to `made`; a refusal stands under the
 * field until the name is typed again.
 */
export function useNewWorkspaceForm(made: (workspaceId: string) => void): NewWorkspaceForm {
  const acts = useHostActs();
  const write = useWrite();
  const [name, setName] = useState("");
  const create = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const named = name.trim();

  const make = () => {
    void create.run(() => {
      const said: Said = {};

      return write(
        () => acts[ACT_KIND.WORKSPACE_CREATE]({ name: named }).then((one) => made(one.id)),
        {
          inPlace: (words) => {
            said.words = words;
          },
        },
      ).then(() => said.words);
    });
  };

  return {
    name: named,
    onName: (words) => {
      setName(words);
      create.clear();
    },
    creatable: named !== "" && !create.running,
    createLabel: create.running
      ? NEW_WORKSPACE_FORM_WORDS.CREATING
      : NEW_WORKSPACE_FORM_WORDS.CREATE,
    refusal: create.refusal,
    create: make,
  };
}

/** A new workspace's name field under Workspace, its refusal under it. */
export function NewWorkspaceSection({
  form,
  autoFocus = false,
}: {
  readonly form: NewWorkspaceForm;
  readonly autoFocus?: boolean | undefined;
}) {
  return (
    <ListSection
      title={NEW_WORKSPACE_FORM_WORDS.WORKSPACE}
      footer={form.refusal}
      footerTone={FOOTER_TONE.FAILURE}
    >
      <WordsField
        look={WORDS_LOOK.LINE}
        placeholder={NEW_WORKSPACE_FORM_WORDS.NAME}
        onWords={form.onName}
        autoFocus={autoFocus}
        testId={NAME_FIELD_ID}
      />
    </ListSection>
  );
}

export function NewWorkspaceScreen() {
  const colors = useColors();
  const leave = useCloseSheet();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { choose } = useChosenWorkspace(workspaces);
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

  const form = useNewWorkspaceForm((workspaceId) => {
    if (!open.current) return;
    choose(workspaceId);
    close();
  });

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: NEW_WORKSPACE_FORM_WORDS.TITLE,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.GROUPED },
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={CANCEL}
          onPress={close}
        >
          {CANCEL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="prominent"
          tintColor={colors.ACCENT}
          disabled={!form.creatable || closing}
          onPress={form.create}
        >
          {form.createLabel}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen>
        <SettingsForm>
          <NewWorkspaceSection form={form} autoFocus />
        </SettingsForm>
      </Screen>
    </>
  );
}
