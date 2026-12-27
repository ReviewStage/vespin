import { signedInAccountId } from "@repo/credentials/snapshot";
import { selectAccount } from "@repo/host/app-state-reads";
import { SETTING_SECTION, SETTINGS_PAGE } from "@repo/settings";
import { TOUCH_GIT_FIELDS } from "@repo/settings/settings-views";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  GitHubTokenDisconnectAsk,
  GitHubTokenSection,
} from "../../../github/github-token-section.js";
import { GitHubWakesSection } from "../../../github-wakes-section.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import {
  SCHEMA_SECTION_LOOK,
  type SchemaScreenSection,
  SchemaSettingsScreen,
} from "../../../schema-settings-screen.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const GIT_SECTIONS: readonly SchemaScreenSection[] = [
  {
    page: SETTINGS_PAGE.GIT,
    section: SETTING_SECTION.MAIN,
    title: undefined,
    fields: TOUCH_GIT_FIELDS,
    look: SCHEMA_SECTION_LOOK.ROW_EACH,
  },
];

export default function GitScreen() {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = account === undefined ? undefined : signedInAccountId(account);
  const [disconnecting, setDisconnecting] = useState(false);

  return (
    <>
      <SchemaSettingsScreen
        sections={GIT_SECTIONS}
        top={
          accountId === undefined ? null : (
            <GitHubTokenSection
              key={accountId}
              accountId={accountId}
              onDisconnect={() => setDisconnecting(true)}
            />
          )
        }
      >
        <GitHubWakesSection />
      </SchemaSettingsScreen>
      <GitHubTokenDisconnectAsk
        presented={disconnecting}
        onDismiss={() => setDisconnecting(false)}
      />
    </>
  );
}
