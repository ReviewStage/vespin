import { activeGitHubAccounts } from "@repo/features/github-held-elsewhere";
import {
  NO_REPOSITORY_DRAFT,
  REPOSITORY_CHOICE_WORDS,
  repositoriesChosen,
  repositoriesSettled,
  repositoryNames,
  shownRepositoryAccounts,
  type WorkspaceRepository,
  type WorkspaceRepositoryAccount,
  workspaceRepositories,
} from "@repo/features/github-repository-choice";
import { ACT_UNREACHED_WORDS, SELECTION_WORDS } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ActionRow,
  CHOICE_MARK,
  ConfirmAsk,
  EmptyState,
  FOOTER_TONE,
  GLYPH,
  glyphSymbol,
  ListSection,
  LoadingRow,
  MenuRow,
  type PickOption,
  PickRows,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  useAsyncAction,
  useColors,
} from "@repo/ui-native";
import { Stack } from "expo-router";
import { useRef, useState } from "react";
import type { SearchBarCommands } from "react-native-screens";
import { useHostActs } from "../host/host-provider.js";
import { DISCARD_CHANGES_WORDS, useKeptWords } from "../use-kept-words.js";
import { refusalOf, useWrite } from "../use-write.js";
import { useGitHubListing, useTokenRepositories } from "./github-repositories.js";

const BAR_WORDS = {
  EDIT: "Edit",
  CANCEL: "Cancel",
  SAVE: "Save",
} as const;

function useRepositoryChoice(workspace: Workspace) {
  const acts = useHostActs();
  const write = useWrite();
  const listing = useGitHubListing(workspace.id);
  const tokens = useTokenRepositories(workspace.id);
  const [draft, setDraft] = useState(NO_REPOSITORY_DRAFT);
  const saving = useAsyncAction(() => ACT_UNREACHED_WORDS);

  const { accounts, tokenRequest, appRequest } = workspaceRepositories({
    workspaceId: workspace.id,
    manages: managesWorkspace(workspace),
    accounts: activeGitHubAccounts(workspace),
    answer: listing.answer,
    tokenListed: tokens.listed,
    draft,
  });

  const save = () =>
    saving.run(async () => {
      if (tokenRequest !== undefined) {
        const refused = await refusalOf(write, () =>
          acts[ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET](tokenRequest),
        );

        if (refused !== undefined) return refused;

        if (tokenRequest.added) setDraft(repositoriesSettled(tokenRequest.repositories));
      }

      if (appRequest !== undefined) {
        const refused = await refusalOf(write, () =>
          acts[ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET](appRequest),
        );

        if (refused !== undefined) return refused;
      }

      setDraft(NO_REPOSITORY_DRAFT);

      return undefined;
    });

  return {
    accounts,
    read: listing.answer !== undefined && tokens.read,
    failed: listing.failed || tokens.failed,
    retry: () => {
      if (listing.failed) listing.retry();

      if (tokens.failed) tokens.retry();
    },
    editable:
      tokens.read && accounts.some(({ repositories }) => repositories.some((one) => !one.locked)),
    changed: appRequest !== undefined || tokenRequest !== undefined,
    saving,
    choose: (repositories: readonly WorkspaceRepository[], checked: boolean) =>
      setDraft(repositoriesChosen(repositories, checked)),
    save,
    reset: () => {
      setDraft(NO_REPOSITORY_DRAFT);
      saving.clear();
    },
  };
}

export function RepositoriesPage({ workspace }: { readonly workspace: Workspace }) {
  const colors = useColors();
  const choice = useRepositoryChoice(workspace);
  const { accounts, read, failed, changed, saving } = choice;
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<SearchBarCommands>(null);
  const [cancelAsked, setCancelAsked] = useState(false);
  const kept = useKeptWords(changed && !saving.running);
  const shown = shownRepositoryAccounts(accounts, { editing, query });

  const leaveEditing = () => {
    search.current?.cancelSearch();
    setQuery("");
    setEditing(false);
  };

  const save = () =>
    void choice.save().then((saved) => {
      if (saved) leaveEditing();
    });

  const stopEditing = () => {
    setCancelAsked(false);
    choice.reset();
    leaveEditing();
  };

  return (
    <>
      <Stack.Screen options={{ headerBackVisible: !editing, gestureEnabled: !editing }}>
        <Stack.SearchBar
          ref={search}
          placeholder={REPOSITORY_CHOICE_WORDS.SEARCH}
          hideNavigationBar={false}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      {editing ? (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button
            icon={glyphSymbol(GLYPH.CLOSE)}
            accessibilityLabel={BAR_WORDS.CANCEL}
            disabled={saving.running}
            onPress={() => (changed ? setCancelAsked(true) : stopEditing())}
          >
            {BAR_WORDS.CANCEL}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
      {editing ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            variant="prominent"
            tintColor={colors.ACCENT}
            disabled={!changed || saving.running}
            onPress={save}
          >
            {BAR_WORDS.SAVE}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : choice.editable ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button onPress={() => setEditing(true)}>
            {BAR_WORDS.EDIT}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
      <ConfirmAsk
        title={DISCARD_CHANGES_WORDS.QUESTION}
        act={DISCARD_CHANGES_WORDS.DISCARD}
        destructive
        presented={kept.asking || cancelAsked}
        onAct={kept.asking ? kept.discard : stopEditing}
        onDismiss={() => {
          setCancelAsked(false);
          kept.stay();
        }}
      />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          {saving.refusal === undefined ? null : (
            <ListSection footer={saving.refusal} footerTone={FOOTER_TONE.FAILURE}>
              {null}
            </ListSection>
          )}
          {failed ? (
            <ListSection>
              <EmptyState
                title={REPOSITORY_CHOICE_WORDS.NOT_READ}
                symbol={GLYPH.FAILED}
                readFailed
                retry={choice.retry}
              />
            </ListSection>
          ) : read ? null : (
            <ListSection>
              <LoadingRow words={REPOSITORY_CHOICE_WORDS.READING} />
            </ListSection>
          )}
          {shown.map((account) =>
            editing ? (
              <AccountChecklistSection
                key={account.login}
                account={account}
                disabled={saving.running}
                onChoose={choice.choose}
              />
            ) : (
              <AccountSection key={account.login} account={account} />
            ),
          )}
          {shown.length > 0 || !read ? null : (
            <ListSection
              footer={
                query.trim() === ""
                  ? REPOSITORY_CHOICE_WORDS.NONE
                  : REPOSITORY_CHOICE_WORDS.NO_MATCH
              }
            >
              {null}
            </ListSection>
          )}
        </SettingsForm>
      </Screen>
    </>
  );
}

interface AccountSectionProps {
  readonly account: WorkspaceRepositoryAccount;
}

function emptyWords({ repositories }: WorkspaceRepositoryAccount): string | undefined {
  return repositories.length === 0 ? REPOSITORY_CHOICE_WORDS.NONE : undefined;
}

function AccountSection({ account }: AccountSectionProps) {
  return (
    <ListSection title={account.login} footer={emptyWords(account)}>
      {account.repositories.map(({ fullName }) => (
        <MenuRow
          key={fullName}
          label={repositoryNames(fullName).name}
          symbol={GLYPH.REPOSITORY}
          lead={{ kind: CHOICE_MARK.REPOSITORY, repository: fullName, picture: undefined }}
          acts={[]}
        />
      ))}
    </ListSection>
  );
}

function AccountChecklistSection({
  account,
  disabled,
  onChoose,
}: AccountSectionProps & {
  readonly disabled: boolean;
  readonly onChoose: (repositories: readonly WorkspaceRepository[], checked: boolean) => void;
}) {
  const { login, repositories } = account;
  const onApp = repositories.filter((one) => one.onApp && !one.locked);
  const every = onApp.every((one) => one.checked);

  const options = repositories.map((one): PickOption => {
    const hints = [
      one.private === true ? REPOSITORY_CHOICE_WORDS.PRIVATE : undefined,
      one.note,
    ].filter((part) => part !== undefined);

    return {
      id: one.fullName,
      label: repositoryNames(one.fullName).name,
      hint: hints.length === 0 ? undefined : hints.join(" · "),
      lead: { kind: CHOICE_MARK.REPOSITORY, repository: one.fullName, picture: undefined },
      disabled: disabled || one.locked,
    };
  });

  return (
    <ListSection title={login} footer={emptyWords(account)}>
      {onApp.length === 0 ? null : (
        <ActionRow
          label={every ? SELECTION_WORDS.DESELECT_ALL : SELECTION_WORDS.SELECT_ALL}
          disabled={disabled}
          onPress={() => onChoose(onApp, !every)}
        />
      )}
      <PickRows
        options={options}
        picked={repositories.flatMap((one) => (one.checked ? [one.fullName] : []))}
        onPick={(fullName) => {
          const picked = repositories.filter((one) => one.fullName === fullName);
          onChoose(
            picked,
            picked.some((one) => !one.checked),
          );
        }}
      />
    </ListSection>
  );
}
