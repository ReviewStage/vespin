// index.tsx -- Settings' main list, as iOS's own Settings stands it, its groups untitled and each row led by the panel's glyph for its page, in the panel's sidebar order: the account at its head pushing to Account; the workspace the app works in pushing to its page, then its Cloud environment, and its Memory while the workspace has it on; Notifications pushing to its own page, Agents, Machines, Integrations, MCP, and Skills while the account has it on; Experimental; and the build, What's new, Help, Send feedback, and Email us.

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { FEEDBACK_WORDS } from "@repo/features/feedback";
import { LINK_PAGE } from "@repo/features/link-home";
import {
  PUSH_NOTIFICATIONS_STATE,
  PUSH_NOTIFICATIONS_TITLE,
  pushNotifyLabel,
} from "@repo/features/push-device-model";
import { SOCIAL_PROVIDER_LABEL } from "@repo/features/sign-in-provider";
import { WORKSPACE_ROLE_WORDS } from "@repo/features/workspace-role";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  selectAccount,
  selectStoredExperimentChoices,
  selectWorkspaces,
  workspaceExperimentChoices,
} from "@repo/host/app-state-reads";
import { CONTACT_MAILTO } from "@repo/host/contract";
import { experimentsIn } from "@repo/settings";
import {
  SETTINGS_PAGE_TITLE,
  SETTINGS_VIEW,
  settingsPageExperimentStands,
} from "@repo/settings/settings-views";
import {
  AccountRow,
  GLYPH,
  glyphSymbol,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  useColors,
  ValueRow,
  WorkspaceRow,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";
import { useMemo } from "react";
import { buildWords } from "../../../build-words.js";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import {
  NOTIFICATION_STANDING,
  useNotificationPermission,
} from "../../../notification-permission.js";
import { openInSafari } from "../../../open-link.js";
import {
  notificationsAllowed,
  useFixtureRun,
  usePushDeviceKey,
  usePushDeviceStanding,
} from "../../../push-device.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { useSurfaceOpen } from "../../../surface-open.js";
import { selectPhotos, switcherWorkspace } from "../../../workspace-switcher.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

/** What the row that writes the team a mail is called, as the panel's Help menu names it. */
const CONTACT_WORDS = { EMAIL: "Email us" } as const;

/** Opens one of our public pages, the changelog or the docs, in the app's own Safari sheet, tinted copper, so the member stays in Settings. */
function openInSheet(address: string, tint: string): void {
  openBrowserAsync(address, { controlsColor: tint }).catch((cause: unknown) =>
    console.error("The page did not open.", cause),
  );
}

/** The pages an experiment holds, whether each stands for the experiments on in the workspace the app works in: hidden while it is off, as the panel's sidebar hides them. */
interface ExperimentPages {
  readonly memory: boolean;
  readonly skills: boolean;
}

/** Which of the pages an experiment holds stand in `workspaceId`, for the account's choices and that workspace's. */
function experimentPagesIn(workspaceId: string | undefined) {
  return (state: AppStateSnapshot): ExperimentPages => {
    const on = experimentsIn(
      selectStoredExperimentChoices(state),
      workspaceExperimentChoices(state.tasks.workspaces, workspaceId),
    );

    return {
      memory: settingsPageExperimentStands(SETTINGS_VIEW.MEMORY, on),
      skills: settingsPageExperimentStands(SETTINGS_VIEW.SKILLS, on),
    };
  };
}

export default function SettingsScreen() {
  const colors = useColors();
  const router = useRouter();
  useSurfaceOpen(PRODUCT_SURFACE.SETTINGS);
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const chosenId = chosen?.id;

  const { data: pages } = useQuery({
    ...appStateQuery,
    select: useMemo(() => experimentPagesIn(chosenId), [chosenId]),
  });

  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });
  const notifications = useNotificationPermission();
  const device = usePushDeviceKey();
  const push = usePushDeviceStanding(device);
  const fixture = useFixtureRun();
  const allowed = notificationsAllowed(fixture, notifications.standing);

  // Note that Notifications is offered once the phone has a say in it: allowed, refused, or not yet asked.
  const notificationsShown =
    allowed ||
    notifications.standing === NOTIFICATION_STANDING.REFUSED ||
    notifications.standing === NOTIFICATION_STANDING.UNASKED;

  // What the row reads at its end: when the phone takes them once it may, as the Settings app's rows say an app's choice.
  const notificationsDetail = !allowed
    ? PUSH_NOTIFICATIONS_STATE.OFF
    : push.standing === undefined
      ? PUSH_NOTIFICATIONS_STATE.ON
      : pushNotifyLabel(push.standing.notify);

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={"Done"}
          onPress={() => router.back()}
        >
          {"Done"}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          {account?.status === ACCOUNT_STATUS.SIGNED_IN ? (
            <ListSection>
              <AccountRow
                name={account.name ?? account.email}
                email={account.email}
                picture={account.pictureUrl}
                detail={`Signed in with ${SOCIAL_PROVIDER_LABEL[account.provider]}`}
                onPress={() => router.push(SETTINGS_ROUTE.ACCOUNT)}
              />
            </ListSection>
          ) : null}
          {chosen === undefined ? null : (
            <ListSection>
              <WorkspaceRow
                workspace={switcherWorkspace(chosen, false, photos)}
                role={WORKSPACE_ROLE_WORDS[chosen.role]}
                onPress={() => router.push(SETTINGS_ROUTE.WORKSPACE)}
                testId="settings-workspace"
              />
              <PushRow
                symbol={GLYPH.ENVIRONMENT}
                label={SETTINGS_PAGE_TITLE[SETTINGS_VIEW.ENVIRONMENT]}
                goes={PUSH_ROW_GOES.PAGE}
                onPress={() => router.push(SETTINGS_ROUTE.CLOUD_ENVIRONMENT)}
                testId="settings-cloud-environment"
              />
              {pages?.memory === true ? (
                <PushRow
                  symbol={GLYPH.MEMORY}
                  label={SETTINGS_PAGE_TITLE[SETTINGS_VIEW.MEMORY]}
                  goes={PUSH_ROW_GOES.PAGE}
                  onPress={() => router.push(SETTINGS_ROUTE.MEMORY)}
                />
              ) : null}
            </ListSection>
          )}
          {/* Note that the account's pages stand in the panel's order, Notifications in the place of its Preferences page, which holds the desktop's notifications. */}
          <ListSection>
            {notificationsShown ? (
              <PushRow
                symbol={GLYPH.NOTIFICATIONS}
                label={PUSH_NOTIFICATIONS_TITLE}
                detail={notificationsDetail}
                goes={PUSH_ROW_GOES.PAGE}
                onPress={() => router.push(SETTINGS_ROUTE.NOTIFICATIONS)}
                testId="settings-notifications"
              />
            ) : null}
            <PushRow
              symbol={GLYPH.AGENT}
              label={SETTINGS_PAGE_TITLE[SETTINGS_VIEW.AGENTS]}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.push(SETTINGS_ROUTE.AGENTS)}
            />
            <PushRow
              symbol={GLYPH.HOST}
              label={SETTINGS_PAGE_TITLE[SETTINGS_VIEW.HOSTS]}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.push(SETTINGS_ROUTE.MACHINES)}
            />
            <PushRow
              symbol={GLYPH.PLUG}
              label={SETTINGS_PAGE_TITLE[SETTINGS_VIEW.INTEGRATIONS]}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.push(SETTINGS_ROUTE.INTEGRATIONS)}
            />
            <PushRow
              symbol={GLYPH.PRODUCT}
              label={SETTINGS_PAGE_TITLE[SETTINGS_VIEW.MCP]}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.push(SETTINGS_ROUTE.MCP)}
            />
            {chosen === undefined || pages?.skills !== true ? null : (
              <PushRow
                symbol={GLYPH.SKILL}
                label={SETTINGS_PAGE_TITLE[SETTINGS_VIEW.SKILLS]}
                goes={PUSH_ROW_GOES.PAGE}
                onPress={() => router.push(SETTINGS_ROUTE.SKILLS)}
              />
            )}
          </ListSection>
          {/* Note that Experimental stands alone, as it does at the foot of the panel's sidebar, since it holds both the workspace's experiments and the account's own. */}
          <ListSection>
            <PushRow
              symbol={GLYPH.EXPERIMENTAL}
              label={SETTINGS_PAGE_TITLE[SETTINGS_VIEW.EXPERIMENTAL]}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.push(SETTINGS_ROUTE.EXPERIMENTAL)}
              testId="settings-experimental"
            />
          </ListSection>
          <ListSection>
            <ValueRow label="Version" value={buildWords()} />
            <PushRow
              symbol={GLYPH.WHATS_NEW}
              label="What's new"
              goes={PUSH_ROW_GOES.OUT}
              onPress={() => openInSheet(LINK_PAGE.CHANGELOG, colors.TEXT)}
            />
            <PushRow
              symbol={GLYPH.HELP}
              label="Help"
              goes={PUSH_ROW_GOES.OUT}
              onPress={() => openInSheet(LINK_PAGE.DOCS, colors.TEXT)}
            />
            <PushRow
              symbol={GLYPH.FEEDBACK}
              label={FEEDBACK_WORDS.TITLE}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.push(SETTINGS_ROUTE.FEEDBACK)}
            />
            <PushRow
              symbol={GLYPH.EMAIL}
              label={CONTACT_WORDS.EMAIL}
              goes={PUSH_ROW_GOES.OUT}
              onPress={() => openInSafari(CONTACT_MAILTO)}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
