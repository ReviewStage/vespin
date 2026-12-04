import type { ACCOUNT_STATUS, AccountSnapshot } from "@repo/credentials/snapshot";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  APP_SETTING_SCHEMA,
  type AppSettingField,
  appAuthors,
  coAuthorCredited,
  isCommitAuthor,
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
} from "@repo/settings";
import type { NotificationsControl } from "@repo/settings/settings-controls";
import { SettingsSection } from "@repo/ui";
import { ACTOR_KIND, type Actor, accountActor } from "@repo/ui/actor-model";
import { ActorStack } from "../actor-ref.js";
import { GitHubWakesRow } from "./github-wakes-row.js";
import { SchemaSettingRows } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SoundsSection } from "./sounds-section.js";

const APP_ON_GITHUB: Actor = { kind: ACTOR_KIND.APP, onGitHub: true };

function facesOf(member: Actor, token: string): readonly Actor[] {
  if (!isCommitAuthor(token)) return [];
  const [author, other] = appAuthors(token) ? [APP_ON_GITHUB, member] : [member, APP_ON_GITHUB];

  return coAuthorCredited(token) ? [author, other] : [author];
}

function AgentsSection({
  view,
  account,
}: {
  view: SettingsRowsInput;
  account: Extract<AccountSnapshot, { status: typeof ACCOUNT_STATUS.SIGNED_IN }>;
}): React.JSX.Element {
  const member = accountActor(account);

  const faces = (field: AppSettingField, token: string) =>
    field === APP_SETTING_SCHEMA.commitAuthor.field ? (
      <ActorStack actors={facesOf(member, token)} counted={false} />
    ) : undefined;

  return (
    <SettingsSection {...settingsSectionHead(SECTION.PREFERENCES_AGENTS)}>
      <SchemaSettingRows
        page={SCHEMA_SETTINGS_PAGE.PREFERENCES}
        section={SETTING_SECTION.AGENTS}
        view={view}
        faces={faces}
      />
      <GitHubWakesRow view={view} />
    </SettingsSection>
  );
}

export function PreferencesPage({
  view,
  account,
  notifications,
  workspaces,
}: {
  view: SettingsRowsInput;
  account: Extract<AccountSnapshot, { status: typeof ACCOUNT_STATUS.SIGNED_IN }>;
  notifications: NotificationsControl;
  workspaces: readonly Workspace[];
}): React.JSX.Element {
  return (
    <>
      <SettingsSection {...settingsSectionHead(SECTION.PREFERENCES_GENERAL)}>
        <SchemaSettingRows
          page={SCHEMA_SETTINGS_PAGE.PREFERENCES}
          section={SETTING_SECTION.GENERAL}
          view={view}
        />
      </SettingsSection>
      <AgentsSection view={view} account={account} />
      <SoundsSection view={view} notifications={notifications} workspaces={workspaces} />
    </>
  );
}
