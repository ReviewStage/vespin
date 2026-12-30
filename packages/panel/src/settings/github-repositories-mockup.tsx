import { activeGitHubAccounts } from "@repo/features/github-held-elsewhere";
import {
  NO_REPOSITORY_DRAFT,
  REPOSITORY_CHOICE_WORDS,
  repositoriesChosen,
  repositoryNames,
  shownRepositoryAccounts,
  type WorkspaceRepository,
  type WorkspaceRepositoryAccount,
  workspaceRepositories,
} from "@repo/features/github-repository-choice";
import { SELECTION_WORDS } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  BUTTON_VARIANT,
  Button,
  CHOICE_DENSITY,
  CHOICE_LOOK,
  CHOICE_SELECT,
  ChoiceList,
  CountFigure,
  DIALOG_SIZE,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  EditActions,
  OneLine,
  PrivateMark,
  SearchField,
  SettingsLine,
  SettingsLinkRow,
  SettingsPageAction,
  SettingsSection,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { TILE_SIZE, WorkspaceTile } from "../desktop/workspace-tile.js";
import { repositoryListsQuery } from "../live-reads.js";
import { mockDesign, openMockPage, useMockPageOpen } from "./github-repositories-mock.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { GitHubOwnerRow, repositoryCount } from "./workspace-github-accounts.js";
import { useTokenRepositories } from "./workspace-token-repositories.js";

function useChoice(workspace: Workspace) {
  const listing = useQuery(repositoryListsQuery(workspace.id));
  const tokens = useTokenRepositories(workspace.id);
  const [draft, setDraft] = useState(NO_REPOSITORY_DRAFT);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");

  const { accounts, tokenRequest, appRequest } = workspaceRepositories({
    workspaceId: workspace.id,
    manages: managesWorkspace(workspace),
    accounts: activeGitHubAccounts(workspace),
    answer: listing.data,
    tokenListed: tokens.listed,
    draft,
  });

  const leave = () => {
    setDraft(NO_REPOSITORY_DRAFT);
    setQuery("");
    setEditing(false);
  };

  return {
    accounts,
    count: accounts.flatMap((one) => one.repositories).filter((one) => one.saved).length,
    editable: accounts.some((one) => one.repositories.some((each) => !each.locked)),
    changed: appRequest !== undefined || tokenRequest !== undefined,
    editing,
    edit: () => setEditing(true),
    leave,
    query,
    setQuery,
    choose: (repositories: readonly WorkspaceRepository[], checked: boolean) =>
      setDraft(repositoriesChosen(repositories, checked)),
  };
}

type Choice = ReturnType<typeof useChoice>;

function AccountHead({
  account,
  action,
}: {
  account: WorkspaceRepositoryAccount;
  action?: ReactNode;
}) {
  const { login } = account;

  return (
    <div className="flex min-h-ui-24 min-w-0 items-center gap-3 px-settings-row-inline py-row-inset">
      <WorkspaceTile workspace={{ id: `github:${login}`, name: login }} size={TILE_SIZE.ROW} />
      <div className="min-w-0 flex-1 font-label text-body">
        <OneLine>{login}</OneLine>
      </div>
      {action}
    </div>
  );
}

function ViewRows({ account }: { account: WorkspaceRepositoryAccount }) {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {account.repositories.map(({ fullName }) => (
        <li
          key={fullName}
          className="flex min-w-0 items-center py-row-inset pe-settings-row-inline ps-[calc(var(--ui-settings-row-inline)+28px)] text-body"
        >
          <OneLine>{repositoryNames(fullName).name}</OneLine>
        </li>
      ))}
    </ul>
  );
}

function EditRows({ account, choice }: { account: WorkspaceRepositoryAccount; choice: Choice }) {
  const { repositories } = account;
  const value = repositories.flatMap((one) => (one.checked ? [one.fullName] : []));

  return (
    <ChoiceList
      legend={account.login}
      options={repositories.map((one) => ({
        value: one.fullName,
        label: repositoryNames(one.fullName).name,
        after:
          one.private === true ? (
            <PrivateMark label={REPOSITORY_CHOICE_WORDS.PRIVATE} />
          ) : undefined,
        badge: one.note,
        disabled: one.locked,
      }))}
      value={value}
      select={CHOICE_SELECT.MANY}
      look={CHOICE_LOOK.ROWS}
      density={CHOICE_DENSITY.COMPACT}
      onChange={(next) => {
        const moved = repositories.filter((one) => next.includes(one.fullName) !== one.checked);
        choice.choose(
          moved,
          moved.some((one) => !one.checked),
        );
      }}
    />
  );
}

function SelectAll({ account, choice }: { account: WorkspaceRepositoryAccount; choice: Choice }) {
  const onApp = account.repositories.filter((one) => one.onApp && !one.locked);

  if (onApp.length === 0) return null;
  const every = onApp.every((one) => one.checked);

  return (
    <TextButton onClick={() => choice.choose(onApp, !every)}>
      {every ? SELECTION_WORDS.DESELECT_ALL : SELECTION_WORDS.SELECT_ALL}
    </TextButton>
  );
}

function List({ choice, editing }: { choice: Choice; editing: boolean }) {
  const shown = shownRepositoryAccounts(choice.accounts, { editing, query: choice.query });

  if (shown.length === 0) {
    return (
      <SettingsLine>
        {choice.query.trim() === ""
          ? REPOSITORY_CHOICE_WORDS.NONE
          : REPOSITORY_CHOICE_WORDS.NO_MATCH}
      </SettingsLine>
    );
  }

  return shown.map((account) => (
    <div
      key={account.login}
      className="flex min-w-0 flex-col py-ui-4 [&_.ui-choice-card]:border-t-0! [&_.ui-choice-label]:font-normal!"
    >
      <AccountHead
        account={account}
        action={editing ? <SelectAll account={account} choice={choice} /> : undefined}
      />
      {editing ? <EditRows account={account} choice={choice} /> : <ViewRows account={account} />}
    </div>
  ));
}

function Search({ choice }: { choice: Choice }) {
  return (
    <SearchField
      label={REPOSITORY_CHOICE_WORDS.SEARCH}
      placeholder={REPOSITORY_CHOICE_WORDS.SEARCH}
      value={choice.query}
      onChange={choice.setQuery}
      onClear={() => choice.setQuery("")}
    />
  );
}

function Acts({ choice }: { choice: Choice }) {
  return choice.editing ? (
    <EditActions
      leave="Cancel"
      saving={false}
      canSave={choice.changed}
      onLeave={choice.leave}
      onSave={choice.leave}
    />
  ) : choice.editable ? (
    <Button variant={BUTTON_VARIANT.OUTLINE} onClick={choice.edit}>
      Edit
    </Button>
  ) : null;
}

function Counted({ count }: { count: number }) {
  return (
    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      <CountFigure value={count} />
    </Text>
  );
}

function InPlace({ choice }: { choice: Choice }) {
  return (
    <SettingsSection {...settingsSectionHead(SECTION.GITHUB_ACCOUNTS)} frame="none">
      <div className="sticky top-0 z-3 -my-ui-8 flex items-center gap-control-gap bg-ground py-ui-8">
        <div className="min-w-0 flex-1">
          <Search choice={choice} />
        </div>
        <Acts choice={choice} />
      </div>
      <SettingsSection>
        <List choice={choice} editing={choice.editing} />
      </SettingsSection>
    </SettingsSection>
  );
}

function InDialog({ choice }: { choice: Choice }) {
  const { editing, accounts } = choice;
  const rows = shownRepositoryAccounts(accounts, { editing: false, query: "" });

  return (
    <>
      <SettingsSection
        {...settingsSectionHead(SECTION.GITHUB_ACCOUNTS)}
        action={<Acts choice={{ ...choice, editing: false }} />}
      >
        {rows.map(({ login, repositories }) => (
          <GitHubOwnerRow
            key={login}
            login={login}
            line={repositoryCount(repositories.length)}
            repositories={repositories.map(({ fullName }) => ({ repository: fullName }))}
          />
        ))}
      </SettingsSection>
      <Dialog
        open={editing}
        title="Repositories"
        size={DIALOG_SIZE.WIDE}
        onDismiss={choice.leave}
        actions={
          <DialogActions
            onCancel={choice.leave}
            act={{
              verb: "Save",
              running: "Saving",
              tone: DIALOG_TONE.PRIMARY,
              disabled: !choice.changed,
              onPress: choice.leave,
            }}
          />
        }
      >
        <Search choice={choice} />
        <div className="h-[560px]">
          <SettingsSection>
            <div className="max-h-[558px] overflow-y-auto [&>*+*]:border-t [&>*+*]:border-border">
              <List choice={choice} editing />
            </div>
          </SettingsSection>
        </div>
      </Dialog>
    </>
  );
}

function OwnPage({ choice }: { choice: Choice }) {
  return (
    <>
      <SettingsPageAction>
        <Acts choice={choice} />
      </SettingsPageAction>
      <Search choice={choice} />
      {shownRepositoryAccounts(choice.accounts, {
        editing: choice.editing,
        query: choice.query,
      }).map((account) => (
        // oxlint-disable-next-line vespin/settings-section-declared
        <SettingsSection
          key={account.login}
          title={account.login}
          action={choice.editing ? <SelectAll account={account} choice={choice} /> : undefined}
        >
          {choice.editing ? (
            <div className="[&_.ui-choice-card]:border-t-0! [&_.ui-choice-label]:font-normal!">
              <EditRows account={account} choice={choice} />
            </div>
          ) : (
            <ul className="m-0 flex list-none flex-col p-0">
              {account.repositories.map(({ fullName }) => (
                <li
                  key={fullName}
                  className="flex min-w-0 px-settings-row-inline py-row-inset text-body"
                >
                  <OneLine>{repositoryNames(fullName).name}</OneLine>
                </li>
              ))}
            </ul>
          )}
        </SettingsSection>
      ))}
    </>
  );
}

export function useMockOwnPage(): boolean {
  const open = useMockPageOpen();

  return mockDesign() === "c" && open;
}

export function RepositoriesMockup({ workspace }: { workspace: Workspace }) {
  const choice = useChoice(workspace);
  const own = useMockOwnPage();
  const design = mockDesign();

  if (design === "a") return <InPlace choice={choice} />;

  if (design === "b") return <InDialog choice={choice} />;

  if (own) return <OwnPage choice={choice} />;

  return (
    <SettingsSection>
      <SettingsLinkRow
        label="Repositories"
        control={() => <Counted count={choice.count} />}
        onOpen={() => openMockPage(true)}
      />
    </SettingsSection>
  );
}
