import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { NEW_WORKSPACE_WORDS } from "@repo/features/workspace-settings-words";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  FOOTER_TONE,
  ListSection,
  Screen,
  SettingsForm,
  useAsyncAction,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { useCloseSheet } from "../close-sheet.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { SheetBar } from "../sheet-bar.js";
import { useWrite } from "../use-write.js";

export const NEW_WORKSPACE_FORM_WORDS = {
  TITLE: NEW_WORKSPACE_WORDS.TITLE,
  WORKSPACE: "Workspace",
  NAME: NEW_WORKSPACE_WORDS.NAME,
  CREATE: "Create",
  CREATING: "Creating",
} as const;

const NAME_FIELD_ID = "new-workspace-name";

type Said = { words?: string };

export interface NewWorkspaceForm {
  readonly name: string;
  readonly onName: (words: string) => void;
  readonly creatable: boolean;
  readonly createLabel: string;
  readonly refusal: string | undefined;
  readonly create: () => void;
}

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
      <SheetBar
        title={NEW_WORKSPACE_FORM_WORDS.TITLE}
        act={{
          words: form.createLabel,
          disabled: !form.creatable || closing,
          onPress: form.create,
        }}
        onCancel={close}
      />
      <Screen>
        <SettingsForm>
          <NewWorkspaceSection form={form} autoFocus />
        </SettingsForm>
      </Screen>
    </>
  );
}
