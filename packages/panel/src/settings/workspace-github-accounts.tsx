import type { GitHubRepositoriesAnswer } from "@repo/features/github-repositories-wire";
import {
  NO_REPOSITORY_DRAFT,
  REPOSITORY_CHOICE_WORDS,
  repositoriesChosen,
  repositoriesSelectAll,
  repositoriesSettled,
  repositoryNames,
  type ShownGitHubAccount,
  shownRepositoryAccounts,
  type WorkspaceRepository,
  type WorkspaceRepositoryAccount,
  workspaceRepositories,
} from "@repo/features/github-repository-choice";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { githubAccountPictureUrl } from "@repo/features/tasks-model";
import {
  DISCARD_CHANGES_WORDS,
  loadingWords,
  noneYetWords,
  readFailedWords,
  TERM,
} from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  ANNOUNCE,
  Badge,
  BUTTON_VARIANT,
  Button,
  CHOICE_DENSITY,
  CHOICE_LOOK,
  CHOICE_SELECT,
  ChoiceList,
  CONFIRM_LOSS,
  ConfirmDialog,
  EditActions,
  ErrorLine,
  OneLine,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SECTION_FRAME,
  SearchField,
  SettingsLine,
  SettingsRowMark,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
  TextButton,
  useConfirmDialog,
} from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation } from "@tanstack/react-query";
import { useId, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { TILE_SIZE, type TileSize, WorkspaceTile } from "../desktop/workspace-tile.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { repositoryListsQuery, useLiveRead } from "../live-reads.js";
import { leaveQuestion, useLeaveQuestion } from "../places/leave-question.js";
import { useStandingPlaceLeave } from "../places/place-leave.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { useHeldToken } from "./github-repositories.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { TOKEN_REPOSITORIES_READ, useTokenRepositories } from "./workspace-token-repositories.js";

const WORDS = {
  EDIT: "Edit",
  CANCEL: "Cancel",
  LIST: "Repositories agents reach",
  READING: loadingWords(TERM.REPOSITORY.many),
  NOT_READ: readFailedWords(TERM.REPOSITORY.many),
  TOKEN_READING: loadingWords("token repositories"),
  TOKEN_NOT_READ: readFailedWords("the token repositories"),
} as const;

const NOTHING_READ: GitHubRepositoriesAnswer = {
  installed: false,
  repositories: [],
  installationUrl: "",
};

const ACCOUNT_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  mark: SETTINGS_ROW_MARK_WIDTH,
  controls: [],
};

function AccountTile({ login, size }: { login: string; size: TileSize }): React.JSX.Element {
  const pictures = useRepositoryPictures();

  return (
    <WorkspaceTile
      workspace={{
        id: `github:${login}`,
        name: login,
        ...(pictures ? { pictureUrl: githubAccountPictureUrl(login) } : undefined),
      }}
      size={size}
    />
  );
}

export function AccountMark({ login }: { login: string }): React.JSX.Element {
  return (
    <SettingsRowMark>
      <AccountTile login={login} size={TILE_SIZE.NESTED} />
    </SettingsRowMark>
  );
}

function useRepositoryEdit(workspace: Workspace, connections: readonly ShownGitHubAccount[]) {
  const { held, retry } = useLiveRead(repositoryListsQuery(workspace.id));
  const tokens = useTokenRepositories(workspace.id);
  const holdsToken = useHeldToken() === true;
  const setApp = useMutation(actMutation(ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET));
  const setToken = useMutation(actMutation(ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET));
  const [draft, setDraft] = useState(NO_REPOSITORY_DRAFT);
  const saving = useAsyncAction(rejectionWords);
  const answer = heldValue(held);
  const asked = connections.length > 0 || holdsToken;
  const failed = asked && held.standing === HELD_STANDING.NEVER_FAILED;

  const { accounts, tokenRequest, appRequest } = workspaceRepositories({
    workspaceId: workspace.id,
    manages: managesWorkspace(workspace),
    accounts: connections,
    answer: answer ?? NOTHING_READ,
    tokenListed: tokens.listed,
    draft,
  });

  const save = () =>
    saving.run(async () => {
      if (tokenRequest !== undefined) {
        await setToken.mutateAsync(tokenRequest);

        if (tokenRequest.added) setDraft(repositoriesSettled(tokenRequest.repositories));
      }

      if (appRequest !== undefined) await setApp.mutateAsync(appRequest);
      setDraft(NO_REPOSITORY_DRAFT);
    });

  return {
    accounts,
    tokens,
    listing: { held, retry, failed, reading: asked && answer === undefined && !failed },
    offered: asked || tokens.read === TOKEN_REPOSITORIES_READ.FAILED || tokens.listed.length > 0,
    editable:
      tokens.read === TOKEN_REPOSITORIES_READ.READY &&
      accounts.some(({ repositories }) => repositories.some((one) => !one.locked)),
    changed: appRequest !== undefined || tokenRequest !== undefined,
    saving,
    save,
    choose: (repositories: readonly WorkspaceRepository[], checked: boolean) =>
      setDraft(repositoriesChosen(repositories, checked)),
    reset: () => {
      setDraft(NO_REPOSITORY_DRAFT);
      saving.clear();
    },
  };
}

type RepositoryEdit = ReturnType<typeof useRepositoryEdit>;

function RepositoryRows({ repositories, headId }: RepositoryRowsProps): React.JSX.Element {
  return (
    <ul aria-labelledby={headId} className="col-start-2 m-0 flex min-w-0 list-none flex-col p-0">
      {repositories.map(({ fullName }) => (
        <li key={fullName} className="flex min-w-0 items-center py-row-inset">
          <ReplayPrivate>
            <OneLine>{repositoryNames(fullName).name}</OneLine>
          </ReplayPrivate>
        </li>
      ))}
    </ul>
  );
}

interface RepositoryRowsProps {
  repositories: readonly WorkspaceRepository[];
  headId: string;
}

function RepositoryChecks({
  repositories,
  headId,
  edit,
}: RepositoryRowsProps & { edit: RepositoryEdit }): React.JSX.Element {
  return (
    <div className="col-span-2 min-w-0">
      <ChoiceList
        legend={WORDS.LIST}
        describedBy={headId}
        options={repositories.map((one) => ({
          value: one.fullName,
          label: repositoryNames(one.fullName).name,
          after:
            one.private === true ? <Badge>{REPOSITORY_CHOICE_WORDS.PRIVATE}</Badge> : undefined,
          badge: one.note,
          locked: one.locked,
          replayMasked: true,
        }))}
        value={repositories.flatMap((one) => (one.checked ? [one.fullName] : []))}
        select={CHOICE_SELECT.MANY}
        look={CHOICE_LOOK.ROWS}
        density={CHOICE_DENSITY.COMPACT}
        flush
        nested
        disabled={edit.saving.running}
        onChange={(next) => {
          const pressed = repositories.filter((one) => next.includes(one.fullName) !== one.checked);

          edit.choose(
            pressed,
            pressed.some((one) => !one.checked),
          );
        }}
      />
    </div>
  );
}

function SelectAll({
  repositories,
  edit,
}: {
  repositories: readonly WorkspaceRepository[];
  edit: RepositoryEdit;
}): React.JSX.Element | null {
  const all = repositoriesSelectAll(repositories);

  if (all === undefined) return null;

  return (
    <TextButton
      disabled={edit.saving.running}
      onClick={() => edit.choose(all.repositories, all.checked)}
    >
      {all.label}
    </TextButton>
  );
}

function AccountRepositories({
  account,
  line,
  edit,
}: {
  account: WorkspaceRepositoryAccount;
  line: string | undefined;
  edit: RepositoryEdit | undefined;
}): React.JSX.Element {
  const { login, repositories } = account;
  const headId = useId();

  return (
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-ui-12 px-settings-row-inline py-ui-4 text-body">
      <div className="flex items-center">
        <AccountTile login={login} size={TILE_SIZE.ROW} />
      </div>
      <div className="flex min-h-ui-24 min-w-0 items-center justify-between gap-control-gap py-row-inset">
        <div id={headId} className="flex min-w-0 font-label">
          <ReplayPrivate>
            <OneLine>{login}</OneLine>
          </ReplayPrivate>
        </div>
        {edit === undefined ? null : <SelectAll repositories={repositories} edit={edit} />}
      </div>
      {repositories.length === 0 ? null : edit === undefined ? (
        <RepositoryRows repositories={repositories} headId={headId} />
      ) : (
        <RepositoryChecks repositories={repositories} headId={headId} edit={edit} />
      )}
      {line === undefined ? null : (
        <div className="col-start-2 py-row-inset text-muted-foreground">{line}</div>
      )}
    </div>
  );
}

function RepositoryReads({ edit }: { edit: RepositoryEdit }): React.JSX.Element {
  const { accounts, listing, tokens } = edit;

  return (
    <>
      {listing.failed ? (
        <ReadFailed
          line={WORDS.NOT_READ}
          surface={FAILURE_SURFACE.WORKSPACE_REPOSITORIES_READ}
          error={listing.held}
          onRetry={listing.retry}
        />
      ) : null}
      {listing.reading && accounts.length === 0 ? (
        <SettingsRowsSkeleton label={WORDS.READING} rows={[ACCOUNT_SKELETON]} />
      ) : tokens.read === TOKEN_REPOSITORIES_READ.READING ? (
        <SettingsRowsSkeleton label={WORDS.TOKEN_READING} rows={[ACCOUNT_SKELETON]} />
      ) : tokens.read === TOKEN_REPOSITORIES_READ.FAILED ? (
        <ReadFailed
          line={WORDS.TOKEN_NOT_READ}
          surface={FAILURE_SURFACE.WORKSPACE_REPOSITORIES_READ}
          error={tokens.error}
          onRetry={tokens.retry}
        />
      ) : null}
    </>
  );
}

export function WorkspaceRepositories({
  workspace,
  connections,
}: {
  workspace: Workspace;
  connections: readonly ShownGitHubAccount[];
}): React.JSX.Element | null {
  const edit = useRepositoryEdit(workspace, connections);
  const { accounts, listing, tokens, changed, saving } = edit;
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const shown = shownRepositoryAccounts(accounts, { editing, query });
  useAnnounceShown(ANNOUNCE.POLITE, listing.reading ? WORDS.READING : "");

  const leaving = useLeaveQuestion(
    changed && !saving.running,
    useStandingPlaceLeave(),
    FAILURE_SURFACE.WORKSPACE_GITHUB,
  );

  const close = () => {
    setQuery("");
    setEditing(false);
  };

  const cancel = () => {
    edit.reset();
    close();
  };

  const discarding = useConfirmDialog(
    neverBusyAct(cancel),
    confirmFailure(FAILURE_SURFACE.WORKSPACE_GITHUB),
  );

  const save = () =>
    void edit.save().then((saved) => {
      if (saved) close();
    });

  if (!edit.offered) return null;

  const settled =
    !listing.reading && !listing.failed && tokens.read === TOKEN_REPOSITORIES_READ.READY;

  const actions = editing ? (
    <EditActions
      leave={WORDS.CANCEL}
      saving={saving.running}
      canSave={changed}
      onLeave={changed ? discarding.ask : cancel}
      onSave={save}
    />
  ) : edit.editable ? (
    <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => setEditing(true)}>
      {WORDS.EDIT}
    </Button>
  ) : null;

  if (!editing && query === "" && shown.length === 0 && settled) {
    return (
      <SettingsSection
        {...settingsSectionHead(SECTION.GITHUB_ACCOUNTS)}
        action={actions}
        empty={noneYetWords(TERM.REPOSITORY)}
      />
    );
  }

  const lineOf = ({ connected, repositories }: WorkspaceRepositoryAccount) => {
    if (listing.reading && connected) return WORDS.READING;

    return listing.failed || repositories.length > 0 ? undefined : REPOSITORY_CHOICE_WORDS.NONE;
  };

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.GITHUB_ACCOUNTS)}
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      <div className="sticky top-0 z-3 -my-ui-8 bg-sticky-ground py-ui-8">
        <div className="flex items-center gap-control-gap">
          <div className="min-w-0 flex-1">
            <SearchField
              label={REPOSITORY_CHOICE_WORDS.SEARCH}
              placeholder={REPOSITORY_CHOICE_WORDS.SEARCH}
              value={query}
              onChange={setQuery}
              onClear={() => setQuery("")}
            />
          </div>
          {actions}
        </div>
        <ErrorLine
          level={ANNOUNCE.ALERT}
          error={replayMaskedError(refusedShown(saving.refusal, FAILURE_SURFACE.WORKSPACE_GITHUB))}
        />
      </div>
      <SettingsSection>
        {shown.map((account) => (
          <AccountRepositories
            key={account.login}
            account={account}
            line={lineOf(account)}
            edit={editing ? edit : undefined}
          />
        ))}
        {shown.length === 0 && accounts.length > 0 ? (
          <SettingsLine>
            {query.trim() === "" ? REPOSITORY_CHOICE_WORDS.NONE : REPOSITORY_CHOICE_WORDS.NO_MATCH}
          </SettingsLine>
        ) : null}
        <RepositoryReads edit={edit} />
      </SettingsSection>
      <ConfirmDialog
        open
        confirm={leaving}
        question={leaveQuestion("Your changes to these repositories are lost.")}
      />
      <ConfirmDialog
        open
        confirm={discarding}
        question={{
          title: DISCARD_CHANGES_WORDS.QUESTION,
          verb: DISCARD_CHANGES_WORDS.DISCARD,
          running: "Discarding",
          loss: CONFIRM_LOSS.IRREVERSIBLE,
        }}
      />
    </SettingsSection>
  );
}
