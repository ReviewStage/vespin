import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { readFailedWords, readingWords } from "@repo/features/words";
import { SettingsRowsSkeleton, SettingsSection } from "@repo/ui";
import { Fragment } from "react";
import type { SettingsSearchInput } from "../settings-search.js";
import { CloudSetupSections } from "./cloud-setup-sections.js";
import {
  EnvironmentVariablesSection,
  VARIABLE_ROW_SKELETON,
} from "./environment-variables-section.js";
import { ReadFailed } from "./marks.js";
import { SandboxSizeSection } from "./sandbox-size-section.js";
import { shownWorkspace } from "./settings-rows.js";
import type { WorkspaceSettingsControl } from "./workspace-page.js";

/**
 * cloud-environment-page.tsx -- Settings › Cloud environment: what the workspace's cloud agents start with, their sandbox's size, its variables and then its scripts, on one page since all exist only for those agents.
 *
 * Sandbox comes first, then Variables, Add variables on its heading, then
 * Install software and Setup scripts, each section reading and
 * saving its own as it did on a page of its own.
 */

/** Settings › Cloud environment over the workspace the sidebar lists, or why there is none to show; signed in, as Settings draws it. */
export function CloudEnvironmentPage({
  control,
  view,
  readerId,
}: {
  /** The account's workspaces, drawn while it is signed in. */
  control: WorkspaceSettingsControl | undefined;
  /** What the pages offer, absent until the settings have arrived. */
  view: SettingsSearchInput | undefined;
  /** The signed-in account, whose own changes to a variable read as You. */
  readerId: string | undefined;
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
        label={readingWords("the cloud environment")}
        rows={[VARIABLE_ROW_SKELETON]}
      />
    );
  }

  // Keyed to the workspace, so another one listed reads its own size, variables, and scripts and asks nothing left over.
  return (
    <Fragment key={workspace.id}>
      <SandboxSizeSection workspace={workspace} />
      <EnvironmentVariablesSection workspace={workspace} readerId={readerId} />
      <CloudSetupSections workspace={workspace} view={view} />
    </Fragment>
  );
}
