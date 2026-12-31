import type { ACCOUNT_STATUS, AccountSnapshot } from "@repo/credentials/snapshot";
import {
  APP_SETTING_SCHEMA,
  type AppSettingField,
  appAuthors,
  coAuthorCredited,
  isCommitAuthor,
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  type SettingsRowsInput,
} from "@repo/settings";
import { CHIP_WIDTH, SettingsSection, usePhoneSettingsRows } from "@repo/ui";
import { ACTOR_KIND, type Actor, accountActor } from "../actor-model.js";
import { ActorStack } from "../actor-ref.js";
import { GitHubWakesRow } from "./github-wakes-row.js";
import { SchemaSettingRows } from "./schema-rows.js";

const APP_ON_GITHUB: Actor = { kind: ACTOR_KIND.APP, onGitHub: true };

function facesOf(member: Actor, token: string): readonly Actor[] {
  if (!isCommitAuthor(token)) return [];
  const [author, other] = appAuthors(token) ? [APP_ON_GITHUB, member] : [member, APP_ON_GITHUB];

  return coAuthorCredited(token) ? [author, other] : [author];
}

function fieldWidth(field: AppSettingField) {
  return field === APP_SETTING_SCHEMA.commitAuthor.field ? CHIP_WIDTH.WIDE_FIELD : undefined;
}

export function GitPage({
  view,
  account,
}: {
  view: SettingsRowsInput;
  account: Extract<AccountSnapshot, { status: typeof ACCOUNT_STATUS.SIGNED_IN }>;
}): React.JSX.Element {
  const member = accountActor(account);
  const phone = usePhoneSettingsRows();

  const faces = (field: AppSettingField, token: string) =>
    field === APP_SETTING_SCHEMA.commitAuthor.field ? (
      <ActorStack actors={facesOf(member, token)} counted={false} />
    ) : undefined;

  return (
    <SettingsSection>
      <SchemaSettingRows
        page={SCHEMA_SETTINGS_PAGE.GIT}
        view={view}
        widths={fieldWidth}
        faces={phone ? undefined : faces}
      />
      <GitHubWakesRow view={view} />
    </SettingsSection>
  );
}
