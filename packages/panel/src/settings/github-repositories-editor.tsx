import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { readFailedWords } from "@repo/features/words";
import {
  EditActions,
  GAP,
  Inline,
  JUSTIFY,
  SETTINGS_SECTION_FRAME,
  SettingsSection,
  Stack,
} from "@repo/ui";
import { useState } from "react";
import { repositoryListsQuery, useLiveRead } from "../live-reads.js";
import {
  AppRepositories,
  RepositoryAccessBar,
  type RepositorySelection,
  SelectionRefusal,
  TokenRepositoryChecklist,
  useHeldToken,
  useManages,
  useRepositorySelection,
} from "./github-repositories.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { TOKEN_REPOSITORIES_READ, type TokenRepositories } from "./workspace-token-repositories.js";

const WORDS = {
  NOT_READ: readFailedWords("the repositories"),
  CANCEL: "Cancel",
} as const;

function SelectionReadFailed({
  workspaceId,
  selection,
}: {
  workspaceId: string;
  selection: RepositorySelection;
}): React.JSX.Element {
  const { listing, tokens } = selection;
  const { held, retry: retryListing } = useLiveRead(repositoryListsQuery(workspaceId));
  const listingFailed = listing.data === undefined && listing.isError;

  return (
    <SettingsSection>
      <ReadFailed
        line={WORDS.NOT_READ}
        surface={FAILURE_SURFACE.WORKSPACE_REPOSITORIES_READ}
        error={listingFailed ? held : tokens.error}
        onRetry={() => {
          if (listingFailed) void retryListing();

          if (tokens.read === TOKEN_REPOSITORIES_READ.FAILED) tokens.retry();
        }}
      />
    </SettingsSection>
  );
}

export function useEditsRepositories(
  workspaceId: string,
  connected: boolean,
  tokens: TokenRepositories,
): boolean {
  const manages = useManages(workspaceId);
  const held = useHeldToken();

  return (connected && manages) || held === true || tokens.listed.some((one) => one.removable);
}

export function GitHubRepositoriesEditor({
  workspaceId,
  connected,
  onClose,
}: {
  workspaceId: string;
  connected: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const selection = useRepositorySelection(workspaceId);
  const { listing, tokens, changed, saving } = selection;
  const [chosen, setChosen] = useState<GitHubAccess>();
  const held = useHeldToken();
  const tokensFailed = tokens.read === TOKEN_REPOSITORIES_READ.FAILED;
  const onToken = held === true || tokensFailed || tokens.listed.length > 0;
  const both = connected && onToken;

  const access = both
    ? (chosen ?? GITHUB_ACCESS.APP)
    : connected
      ? GITHUB_ACCESS.APP
      : GITHUB_ACCESS.TOKEN;

  const onApp = access === GITHUB_ACCESS.APP;
  const listingFailed = listing.data === undefined && listing.isError;
  const failed = listingFailed || (!onApp && tokensFailed);
  const removable = !onApp && !tokensFailed && selection.token.rows.length > 0;

  const save = () => {
    void selection.save().then((saved) => {
      if (saved) onClose();
    });
  };

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.GITHUB_ACCOUNTS)}
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      <Stack gap={GAP.CONTROL}>
        {both ? (
          <RepositoryAccessBar selection={selection} value={access} onChange={setChosen} />
        ) : null}
        {failed ? <SelectionReadFailed workspaceId={workspaceId} selection={selection} /> : null}
        {failed && !removable ? null : onApp ? (
          <AppRepositories workspaceId={workspaceId} selection={selection} />
        ) : (
          <TokenRepositoryChecklist selection={selection} />
        )}
        <SelectionRefusal selection={selection} />
        <Inline justify={JUSTIFY.END}>
          <EditActions
            leave={WORDS.CANCEL}
            saving={saving}
            canSave={changed}
            onLeave={onClose}
            onSave={save}
          />
        </Inline>
      </Stack>
    </SettingsSection>
  );
}
