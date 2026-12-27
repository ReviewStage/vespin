import { LINK_HOME } from "@repo/features/link-home";
import { WORKSPACE_URL_WORDS } from "@repo/features/workspace-settings-words";
import {
  WORKSPACE_ROLE,
  type Workspace,
  workspaceSlugProblemOf,
} from "@repo/features/workspace-wire";
import { ACT_KIND, WORKSPACE_SLUG_REFUSAL } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  BUZZ,
  ConfirmAsk,
  FOOTER_TONE,
  ListSection,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  useColors,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { useCloseSheet } from "../../../close-sheet.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { heldNote } from "../../../refusal-place.js";
import { DISCARD_CHANGES_WORDS, useKeptWords } from "../../../use-kept-words.js";
import { useWrite } from "../../../use-write.js";
import { useBackWhenGone } from "../../../workspace-people.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const PATH_TEST_ID = "workspace-url-path";

export default function WorkspaceUrlScreen() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return <WorkspaceUrlPage key={chosen.id} workspace={chosen} />;
}

function WorkspaceUrlPage({ workspace }: { readonly workspace: Workspace }) {
  const workspaceId = workspace.id;
  const colors = useColors();
  const acts = useHostActs();
  const write = useWrite();
  const close = useCloseSheet();
  const standing = workspace.slug ?? "";
  const [slug, setSlug] = useState(standing);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [note] = useState(() => heldNote(setRefusal));
  const problem = workspaceSlugProblemOf(slug);
  const changed = slug !== standing;
  const kept = useKeptWords(changed && !saving);
  useBackWhenGone(workspace.role !== WORKSPACE_ROLE.OWNER);

  useEffect(() => {
    note.hold();

    return note.letGo;
  }, [note]);

  const type = (next: string) => {
    setRefusal(undefined);
    setSlug(next);
  };

  const save = () => {
    setRefusal(undefined);
    setSaving(true);

    void write(() => acts[ACT_KIND.WORKSPACE_SLUG_SET]({ workspaceId, slug }), {
      inPlace: note.inPlace,
      went: BUZZ.SUCCESS,
    }).then((went) => {
      setSaving(false);

      if (!went) return;
      kept.release();
      close();
    });
  };

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="prominent"
          tintColor={colors.ACCENT}
          disabled={saving || !changed || problem !== undefined}
          onPress={save}
        >
          {WORKSPACE_URL_WORDS.SAVE}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <ConfirmAsk
        title={DISCARD_CHANGES_WORDS.QUESTION}
        act={DISCARD_CHANGES_WORDS.DISCARD}
        destructive
        presented={kept.asking}
        onAct={kept.discard}
        onDismiss={kept.stay}
      />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          <ListSection
            footer={changed && problem !== undefined ? WORKSPACE_SLUG_REFUSAL[problem] : refusal}
            footerTone={FOOTER_TONE.FAILURE}
          >
            <WordsField
              look={WORDS_LOOK.LINE}
              prefix={`${LINK_HOME.HOST}/`}
              placeholder={WORKSPACE_URL_WORDS.FIELD}
              label={WORKSPACE_URL_WORDS.FIELD}
              initialWords={standing}
              onWords={type}
              autoFocus
              verbatim
              disabled={saving}
              testId={PATH_TEST_ID}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
