import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { SettingsRowsSkeleton, SettingsSection } from "@repo/ui";
import { Fragment } from "react";
import type { SettingsSearchInput } from "../settings-search.js";
import { CloudSetupSections, SetUpWithAgentButton } from "./cloud-setup-sections.js";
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
  view,
  readerId,
}: {
  control: WorkspaceSettingsControl | undefined;
  view: SettingsSearchInput | undefined;
  readerId: string | undefined;
}): React.JSX.Element | null {
  if (control === undefined) return null;
  const workspace = shownWorkspace(control);

  if (workspace === undefined) {
    return control.listFailed ? (
      <SettingsSection>
        <ReadFailed
          title={readFailedWords("your workspaces")}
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

  return (
    <Fragment key={workspace.id}>
      <SetUpWithAgentButton workspace={workspace} />
      <SandboxSizeSection workspace={workspace} />
      <EnvironmentVariablesSection workspace={workspace} readerId={readerId} />
      <CloudSetupSections workspace={workspace} view={view} />
    </Fragment>
  );
}
