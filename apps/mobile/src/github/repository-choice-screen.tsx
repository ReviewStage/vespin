import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import {
  NO_REPOSITORY_DRAFT,
  ownedBy,
  REPOSITORY_CHOICE_WORDS,
  type RepositoryChecklist,
  repositoriesToggled,
  repositoryChoice,
  repositoryNames,
} from "@repo/features/github-repository-choice";
import { ACT_UNREACHED_WORDS, SELECTION_WORDS } from "@repo/features/words";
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
import { type ReactNode, useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { useHostActs } from "../host/host-provider.js";
import { DISCARD_CHANGES_WORDS, useKeptWords } from "../use-kept-words.js";
import { refusalOf, useWrite } from "../use-write.js";
import { useGitHubListing, useTokenRepositories } from "./github-repositories.js";
import { GITHUB_WORDS } from "./github-words.js";

const BAR_WORDS = {
  EDIT: "Edit",
  CANCEL: "Cancel",
  SAVE: "Save",
} as const;

export function useRepositoryChoice(workspaceId: string) {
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
    reset: () => {
      setAppDraft(NO_REPOSITORY_DRAFT);
      setTokenDraft(NO_REPOSITORY_DRAFT);
      saving.clear();
    },
  };
}

type RepositoryChoice = ReturnType<typeof useRepositoryChoice>;

export interface RepositoryEditMode {
  readonly editing: boolean;
  readonly editable: boolean;
  readonly setEditing: (editing: boolean) => void;
}

interface RepositoryListPlace {
  readonly access: GitHubAccess;
  readonly login?: string | undefined;
}

function repositoryListRead(
  { listing, tokens, lists }: RepositoryChoice,
  { access, login }: RepositoryListPlace,
) {
  const tokenShown = access === GITHUB_ACCESS.TOKEN;
  const failed = listing.failed || (tokenShown && tokens.failed);
  const reading = listing.answer === undefined || (tokenShown && !tokens.read);
  const list = login === undefined ? lists[access] : ownedBy(lists[access], login);
  const listed = !(failed || reading) || (tokenShown && tokens.read && list.rows.length > 0);

  return { failed, reading, list, listed };
}

export function repositoriesEditable(choice: RepositoryChoice, place: RepositoryListPlace) {
  const { list, listed } = repositoryListRead(choice, place);

  return listed && list.rows.some((one) => one.disabled === undefined);
}

export function RepositoryChoiceScreen({
  choice,
  mode,
  children,
}: {
  readonly choice: RepositoryChoice;
  readonly mode?: RepositoryEditMode | undefined;
  readonly children: (query: string) => ReactNode;
}) {
  const colors = useColors();
  const { changed, saving } = choice;
  const [query, setQuery] = useState("");
  const kept = useKeptWords(changed && !saving.running);
  const close = useCloseSheet(kept);
  const [cancelAsked, setCancelAsked] = useState(false);
  const editing = mode?.editing ?? true;

  const save = () =>
    void choice.save().then((saved) => {
      if (!saved) return;

      if (mode !== undefined) {
        mode.setEditing(false);

        return;
      }

      kept.release();
      close();
    });

  const stopEditing = () => {
    setCancelAsked(false);
    choice.reset();
    mode?.setEditing(false);
  };

  return (
    <>
      <Stack.Screen>
        <Stack.SearchBar
          placeholder={REPOSITORY_CHOICE_WORDS.SEARCH}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      {mode?.editing === true ? (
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
      ) : mode?.editable === true ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button onPress={() => mode.setEditing(true)}>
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
        <SettingsForm>{children(query)}</SettingsForm>
      </Screen>
    </>
  );
}

export function RepositoryAccessSections({
  choice,
  access,
  login,
  mode,
  query,
}: RepositoryListPlace & {
  readonly choice: RepositoryChoice;
  readonly mode?: RepositoryEditMode | undefined;
  readonly query: string;
}) {
  const { listing, tokens, saving } = choice;
  const { failed, reading, list, listed } = repositoryListRead(choice, { access, login });

  return (
    <>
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
      {!listed ? null : mode?.editing === false ? (
        <AddedRepositoriesSection
          list={list}
          query={query}
          onAdd={mode.editable ? () => mode.setEditing(true) : undefined}
        />
      ) : (
        <RepositoryChecklistSection
          list={list}
          ownerShown={login === undefined}
          query={query}
          refusal={saving.refusal}
          disabled={saving.running}
          onToggle={(names, checked) => choice.toggle(access, names, checked)}
        />
      )}
    </>
  );
}

function AddedRepositoriesSection({
  list,
  query,
  onAdd,
}: {
  readonly list: RepositoryChecklist;
  readonly query: string;
  readonly onAdd: (() => void) | undefined;
}) {
  const sought = query.trim().toLowerCase();

  const shown = list.checked.filter((fullName) =>
    repositoryNames(fullName).name.toLowerCase().includes(sought),
  );

  const none = list.checked.length === 0;

  return (
    <RepositoryListSection
      fullNames={shown}
      count={list.checked.length}
      footer={
        none
          ? REPOSITORY_CHOICE_WORDS.NONE
          : shown.length === 0
            ? REPOSITORY_CHOICE_WORDS.NO_MATCH
            : undefined
      }
    >
      {none && onAdd !== undefined ? <ActionRow label={GITHUB_WORDS.ADD} onPress={onAdd} /> : null}
    </RepositoryListSection>
  );
}

export function RepositoryListSection({
  fullNames,
  count,
  footer,
  children,
}: {
  readonly fullNames: readonly string[];
  readonly count: number;
  readonly footer: string | undefined;
  readonly children?: ReactNode;
}) {
  return (
    <ListSection title={GITHUB_WORDS.REPOSITORIES} count={count} footer={footer}>
      {fullNames.map((fullName) => (
        <MenuRow
          key={fullName}
          label={repositoryNames(fullName).name}
          symbol={GLYPH.REPOSITORY}
          lead={{ kind: CHOICE_MARK.REPOSITORY, repository: fullName, picture: undefined }}
          acts={[]}
        />
      ))}
      {children}
    </ListSection>
  );
}

function RepositoryChecklistSection({
  list,
  ownerShown,
  query,
  refusal,
  disabled,
  onToggle,
}: {
  readonly list: RepositoryChecklist;
  readonly ownerShown: boolean;
  readonly query: string;
  readonly refusal: string | undefined;
  readonly disabled: boolean;
  readonly onToggle: (names: readonly string[], checked: boolean) => void;
}) {
  const sought = query.trim().toLowerCase();

  const shown = list.rows.filter(({ fullName }) =>
    (ownerShown ? fullName : repositoryNames(fullName).name).toLowerCase().includes(sought),
  );

  const choosable = shown.flatMap((one) => (one.disabled === undefined ? [one.fullName] : []));
  const checked = new Set(list.checked);
  const every = choosable.every((one) => checked.has(one));

  const options = shown.map((one): PickOption => {
    const { owner, name } = repositoryNames(one.fullName);

    const hints = [
      ownerShown ? owner : undefined,
      one.private === true ? REPOSITORY_CHOICE_WORDS.PRIVATE : undefined,
      one.disabled,
    ].filter((part) => part !== undefined);

    return {
      id: one.fullName,
      label: name,
      hint: hints.length === 0 ? undefined : hints.join(" · "),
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
