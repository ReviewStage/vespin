import { activeGitHubAccounts } from "@repo/features/github-held-elsewhere";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import {
  NO_REPOSITORY_DRAFT,
  REPOSITORY_CHOICE_WORDS,
  type RepositoryChecklist,
  repositoriesToggled,
  repositoryChoice,
  repositoryNames,
} from "@repo/features/github-repository-choice";
import { ACT_UNREACHED_WORDS, SELECTION_WORDS } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  ActionRow,
  CHOICE_MARK,
  ConfirmAsk,
  EmptyState,
  FOOTER_TONE,
  GLYPH,
  ListSection,
  LoadingRow,
  type PickOption,
  PickRows,
  SCREEN_GROUND,
  Screen,
  SegmentedRow,
  SettingsForm,
  useAsyncAction,
  useColors,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { useCloseSheet } from "../../../close-sheet.js";
import { GITHUB_WORDS } from "../../../github/github-connection.js";
import {
  useGitHubListing,
  useHoldsGitHubToken,
  useTokenRepositories,
} from "../../../github/github-repositories.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { DISCARD_CHANGES_WORDS, useKeptWords } from "../../../use-kept-words.js";
import { refusalOf, useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const WORDS = {
  ACCESS: "How agents reach your repositories",
  SAVE: "Save",
} as const;

const ACCESS_OPTIONS = [
  { id: GITHUB_ACCESS.APP, label: REPOSITORY_CHOICE_WORDS.APP },
  { id: GITHUB_ACCESS.TOKEN, label: REPOSITORY_CHOICE_WORDS.TOKEN },
] as const;

export default function GitHubRepositoriesScreen() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return <RepositoriesPage key={chosen.id} workspace={chosen} />;
}

function useRepositoryChoice(workspaceId: string) {
  const acts = useHostActs();
  const write = useWrite();
  const listing = useGitHubListing(workspaceId);
  const tokens = useTokenRepositories(workspaceId);
  const [appDraft, setAppDraft] = useState(NO_REPOSITORY_DRAFT);
  const [tokenDraft, setTokenDraft] = useState(NO_REPOSITORY_DRAFT);
  const saving = useAsyncAction(() => ACT_UNREACHED_WORDS);

  const { app, token, appRequest, tokenRequest } = repositoryChoice({
    workspaceId,
    answer: listing.answer,
    tokenListed: tokens.listed,
    appDraft,
    tokenDraft,
  });

  const save = () =>
    saving.run(async () => {
      if (appRequest !== undefined) {
        const refused = await refusalOf(write, () =>
          acts[ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET](appRequest),
        );

        if (refused !== undefined) return refused;
        setAppDraft(NO_REPOSITORY_DRAFT);
        tokens.retry();
      }

      if (tokenRequest !== undefined) {
        const refused = await refusalOf(write, () =>
          acts[ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET](tokenRequest),
        );

        if (refused !== undefined) return refused;
        setTokenDraft(NO_REPOSITORY_DRAFT);
      }

      return undefined;
    });

  return {
    listing,
    tokens,
    lists: { [GITHUB_ACCESS.APP]: app, [GITHUB_ACCESS.TOKEN]: token },
    changed: appRequest !== undefined || tokenRequest !== undefined,
    saving,
    toggle: (access: GitHubAccess, names: readonly string[], checked: boolean) =>
      (access === GITHUB_ACCESS.APP ? setAppDraft : setTokenDraft)(
        repositoriesToggled(names, checked),
      ),
    save,
  };
}

function RepositoriesPage({ workspace }: { readonly workspace: Workspace }) {
  const colors = useColors();
  const choice = useRepositoryChoice(workspace.id);
  const { listing, tokens, changed, saving } = choice;
  const holdsToken = useHoldsGitHubToken();
  const [picked, setPicked] = useState<GitHubAccess | undefined>(undefined);
  const [query, setQuery] = useState("");
  const onApp = managesWorkspace(workspace) && activeGitHubAccounts(workspace).length > 0;
  const onToken = holdsToken || tokens.failed || tokens.listed.length > 0;
  const both = onApp && onToken;

  const access = both
    ? (picked ?? GITHUB_ACCESS.APP)
    : onApp
      ? GITHUB_ACCESS.APP
      : GITHUB_ACCESS.TOKEN;

  const tokenShown = access === GITHUB_ACCESS.TOKEN;
  const failed = listing.failed || (tokenShown && tokens.failed);
  const reading = listing.answer === undefined || (tokenShown && !tokens.read);
  const list = choice.lists[access];
  const listed = !(failed || reading) || (tokenShown && tokens.read && list.rows.length > 0);
  const kept = useKeptWords(changed && !saving.running);
  const close = useCloseSheet(kept);

  const save = () =>
    void choice.save().then((saved) => {
      if (!saved) return;
      kept.release();
      close();
    });

  return (
    <>
      <Stack.Screen>
        <Stack.SearchBar
          placeholder={REPOSITORY_CHOICE_WORDS.SEARCH}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="prominent"
          tintColor={colors.ACCENT}
          disabled={!changed || saving.running}
          onPress={save}
        >
          {WORDS.SAVE}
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
          {both ? (
            <ListSection>
              <SegmentedRow
                label={WORDS.ACCESS}
                options={ACCESS_OPTIONS}
                picked={access}
                onPick={(id) =>
                  setPicked(id === GITHUB_ACCESS.TOKEN ? GITHUB_ACCESS.TOKEN : GITHUB_ACCESS.APP)
                }
              />
            </ListSection>
          ) : null}
          {failed || reading ? (
            <ListSection>
              {failed ? (
                <EmptyState
                  title={REPOSITORY_CHOICE_WORDS.NOT_READ}
                  symbol={GLYPH.FAILED}
                  readFailed
                  retry={() => {
                    if (listing.failed) listing.retry();

                    if (tokens.failed) tokens.retry();
                  }}
                />
              ) : (
                <LoadingRow words={REPOSITORY_CHOICE_WORDS.READING} />
              )}
            </ListSection>
          ) : null}
          {listed ? (
            <ChecklistSection
              list={list}
              query={query}
              refusal={saving.refusal}
              disabled={saving.running}
              onToggle={(names, checked) => choice.toggle(access, names, checked)}
            />
          ) : null}
        </SettingsForm>
      </Screen>
    </>
  );
}

function ChecklistSection({
  list,
  query,
  refusal,
  disabled,
  onToggle,
}: {
  readonly list: RepositoryChecklist;
  readonly query: string;
  readonly refusal: string | undefined;
  readonly disabled: boolean;
  readonly onToggle: (names: readonly string[], checked: boolean) => void;
}) {
  const sought = query.trim().toLowerCase();
  const shown = list.rows.filter((one) => one.fullName.toLowerCase().includes(sought));
  const choosable = shown.flatMap((one) => (one.disabled === undefined ? [one.fullName] : []));
  const checked = new Set(list.checked);
  const every = choosable.every((one) => checked.has(one));

  const options = shown.map((one): PickOption => {
    const { owner, name } = repositoryNames(one.fullName);

    return {
      id: one.fullName,
      label: name,
      hint: [
        owner,
        one.private === true ? REPOSITORY_CHOICE_WORDS.PRIVATE : undefined,
        one.disabled,
      ]
        .filter((part) => part !== undefined)
        .join(" · "),
      lead: { kind: CHOICE_MARK.REPOSITORY, repository: one.fullName, picture: undefined },
      disabled: disabled || one.disabled !== undefined,
    };
  });

  const empty =
    list.rows.length === 0
      ? REPOSITORY_CHOICE_WORDS.NONE
      : shown.length === 0
        ? REPOSITORY_CHOICE_WORDS.NO_MATCH
        : undefined;

  return (
    <ListSection
      title={GITHUB_WORDS.REPOSITORIES}
      count={list.checked.length}
      footer={refusal ?? empty}
      footerTone={refusal === undefined ? FOOTER_TONE.NOTE : FOOTER_TONE.FAILURE}
    >
      {choosable.length === 0 ? null : (
        <ActionRow
          label={every ? SELECTION_WORDS.DESELECT_ALL : SELECTION_WORDS.SELECT_ALL}
          disabled={disabled}
          onPress={() => onToggle(choosable, !every)}
        />
      )}
      <PickRows
        options={options}
        picked={list.checked}
        onPick={(fullName) => onToggle([fullName], !checked.has(fullName))}
      />
    </ListSection>
  );
}
