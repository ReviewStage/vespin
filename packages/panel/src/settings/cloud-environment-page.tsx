import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, readFailedWords } from "@repo/features/words";
import {
  isRepositorySubPage,
  type RepositorySubPage,
  type SettingsSubPage,
} from "@repo/settings/settings-views";
import { SettingsRowsSkeleton, SettingsSection } from "@repo/ui";
import { Fragment } from "react";
import {
  CloudRepositoryPage,
  CloudSetupSections,
  SetUpWithAgentButton,
} from "./cloud-setup-sections.js";
import {
  EnvironmentVariablesSection,
  VARIABLE_ROW_SKELETON,
} from "./environment-variables-section.js";
import { ReadFailed } from "./marks.js";
import { SandboxSizeSection } from "./sandbox-size-section.js";
import { shownWorkspace } from "./settings-rows.js";
import type { WorkspaceSettingsControl } from "./workspace-page.js";

export function CloudEnvironmentPage({
  control,
  readerId,
  sub,
  onSubChange,
}: {
  control: WorkspaceSettingsControl | undefined;
  readerId: string | undefined;
  sub?: SettingsSubPage | undefined;
  onSubChange?: ((sub: SettingsSubPage | undefined) => void) | undefined;
}): React.JSX.Element | null {
  if (control === undefined) return null;
  const workspace = shownWorkspace(control);

  if (workspace === undefined) {
    return control.listFailed ? (
      <SettingsSection>
        <ReadFailed
          line={readFailedWords("your workspaces")}
          surface={FAILURE_SURFACE.WORKSPACES_READ}
          error={undefined}
          onRetry={control.onRetryList}
        />
      </SettingsSection>
    ) : (
      <SettingsRowsSkeleton
        label={loadingWords("the cloud environment")}
        rows={[VARIABLE_ROW_SKELETON]}
      />
    );
  }

  if (sub !== undefined && isRepositorySubPage(sub)) {
    return (
      <Fragment key={workspace.id}>
        <CloudRepositoryPage key={sub.toLowerCase()} workspace={workspace} repository={sub} />
      </Fragment>
    );
  }

  const openRepository =
    onSubChange === undefined
      ? undefined
      : (repository: RepositorySubPage) => onSubChange(repository);

  return (
    <Fragment key={workspace.id}>
      <SetUpWithAgentButton workspace={workspace} />
      <SandboxSizeSection workspace={workspace} />
      <EnvironmentVariablesSection workspace={workspace} readerId={readerId} />
      <CloudSetupSections workspace={workspace} onOpenRepository={openRepository} />
    </Fragment>
  );
}
