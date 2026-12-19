import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, noneYetWords, readFailedWords, TERM } from "@repo/features/words";
import type { WorkspaceSandboxSetupAnswer } from "@repo/features/workspace-sandbox-setup-wire";
import { isRepositorySubPage, type RepositorySubPage } from "@repo/settings/settings-views";
import {
  AVATAR_SIZE,
  GlyphSlot,
  OneLine,
  RepositoryPicture,
  SETTINGS_ROW_INDENT,
  SettingsLinkRow,
  SettingsRow,
  SettingsRowMark,
  type SettingsRowSkeletonLayout,
  SettingsRowsFold,
  SettingsRowsSkeleton,
  SettingsSection,
  ShowMoreRow,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import {
  repositoryListsQuery,
  repositoryListsRetryMutation,
  repositoryScope,
} from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import {
  type CloudRepository,
  type CloudRepositoryOwner,
  cloudOwnerLine,
  cloudRepositoryLine,
  cloudRepositoryOwners,
} from "./cloud-repositories-model.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { AccountMark } from "./workspace-github-accounts.js";

const UNCONFIGURED_SHOWN = 8;

const OPENED_ONCE = 1;

const NOT_LISTED = readFailedWords(TERM.REPOSITORY.many);

const NO_REPOSITORIES: readonly string[] = [];

const OWNER_ROW_SKELETON: SettingsRowSkeletonLayout = { described: true, controls: [], end: [] };

type OpenRepository = (repository: RepositorySubPage) => void;

function RepositoryRow({
  repository,
  pictures,
  onOpen,
}: {
  repository: CloudRepository;
  pictures: boolean;
  onOpen: OpenRepository | undefined;
}): React.JSX.Element {
  const sub = isRepositorySubPage(repository.repository) ? repository.repository : undefined;

  const shown = {
    leading: (
      <SettingsRowMark>
        <GlyphSlot>
          <RepositoryPicture
            repository={repository.repository}
            pictures={pictures}
            size={AVATAR_SIZE.GLYPH}
          />
        </GlyphSlot>
      </SettingsRowMark>
    ),
    label: (
      <ReplayMask>
        <OneLine>{repository.name}</OneLine>
      </ReplayMask>
    ),
    description: cloudRepositoryLine(repository),
    indent: SETTINGS_ROW_INDENT.MARK,
  };

  if (onOpen === undefined || sub === undefined) return <SettingsRow {...shown} />;

  return <SettingsLinkRow {...shown} onOpen={() => onOpen(sub)} />;
}

function OwnerRows({
  owner,
  pictures,
  onOpen,
}: {
  owner: CloudRepositoryOwner;
  pictures: boolean;
  onOpen: OpenRepository | undefined;
}): React.JSX.Element {
  const [all, setAll] = useState(false);
  const limit = owner.configured + UNCONFIGURED_SHOWN;
  const shown = all ? owner.repositories : owner.repositories.slice(0, limit);
  const label = `${owner.login}'s repositories`;

  return (
    <SettingsRowsFold
      label={label}
      opened={owner.configured > 0 ? OPENED_ONCE : undefined}
      rows={
        owner.repositories.length === 0 ? undefined : (
          <>
            {shown.map((repository) => (
              <RepositoryRow
                key={repository.repository.toLowerCase()}
                repository={repository}
                pictures={pictures}
                onOpen={onOpen}
              />
            ))}
            <ShowMoreRow
              more={owner.repositories.length - limit}
              shown={all}
              onToggle={() => setAll((now) => !now)}
            />
          </>
        )
      }
      head={(chevron) => (
        <MenuRow
          thing={owner.login}
          actions={[]}
          row={{
            leading: <AccountMark login={owner.login} />,
            label: <ReplayMask>{owner.login}</ReplayMask>,
            description: cloudOwnerLine(owner),
            end: chevron,
          }}
        />
      )}
    />
  );
}

export function CloudRepositoriesSection({
  workspaceId,
  setup,
  read,
  onOpen,
}: {
  workspaceId: string;
  setup: WorkspaceSandboxSetupAnswer | undefined;
  read: ReactNode;
  onOpen: OpenRepository | undefined;
}): React.JSX.Element {
  const list = useQuery(repositoryListsQuery(workspaceId));
  const retry = useMutation(repositoryListsRetryMutation());
  const pictures = useRepositoryPictures();
  const failed = list.data === undefined && list.isError;

  const listed = list.data?.repositories.map((each) => each.fullName) ?? NO_REPOSITORIES;

  const owners = cloudRepositoryOwners(listed, setup);
  const listing = list.data === undefined && !failed;
  const none = read === undefined && list.data !== undefined && owners.length === 0;

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.ENVIRONMENT_REPOSITORIES)}
      empty={none ? noneYetWords(TERM.REPOSITORY) : undefined}
    >
      {read ??
        (listing && owners.length === 0 ? (
          <SettingsRowsSkeleton
            label={loadingWords(TERM.REPOSITORY.many)}
            rows={[OWNER_ROW_SKELETON]}
          />
        ) : (
          <>
            {owners.map((owner) => (
              <OwnerRows
                key={owner.login.toLowerCase()}
                owner={owner}
                pictures={pictures}
                onOpen={onOpen}
              />
            ))}
            {failed ? (
              <ReadFailed
                line={NOT_LISTED}
                surface={FAILURE_SURFACE.WORKSPACE_REPOSITORIES_READ}
                error={list.error}
                onRetry={() => retry.mutate(repositoryScope(workspaceId))}
              />
            ) : null}
          </>
        ))}
    </SettingsSection>
  );
}
