import {
  INTEGRATIONS_PAGE_WORDS,
  NO_ACCOUNT_WORDS,
} from "@repo/features/integration-settings-words";
import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { SLACK_APP_PAGE_WORDS } from "@repo/features/slack-app-page-view";
import { ACT_UNREACHED_WORDS, loadingWords } from "@repo/features/words";
import type { WorkspaceIntegrations } from "@repo/features/workspace-integrations-live";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  WORKSPACE_SERVICE_LABEL,
  WORKSPACE_SERVICE_OPENING,
  WORKSPACE_SERVICE_WORDS,
  type WorkspaceService,
  type WorkspaceServiceAccount,
  workspaceServiceAccounts,
  workspaceServiceManage,
  workspaceServiceOffered,
} from "@repo/features/workspace-services";
import { WORKSPACE_READ_FAILED } from "@repo/features/workspace-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { SETTINGS_SCOPE_HEADING } from "@repo/settings/settings-views";
import {
  ConnectionRow,
  GLYPH,
  ListSection,
  LoadingRow,
  type MemberRowAct,
  ReadFailedSection,
  useAsyncAction,
} from "@repo/ui-native";
import { useCallback } from "react";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useHeld } from "./host/use-held.js";
import { openInSafari } from "./open-link.js";
import { refusalOf, useWrite } from "./use-write.js";

export interface WorkspaceIntegrationsHeld {
  readonly integrations: WorkspaceIntegrations | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useWorkspaceIntegrations(
  workspaceId: string | undefined,
): WorkspaceIntegrationsHeld {
  const acts = useHostActs();
  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW]({ workspaceId: id }),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        workspaceId === undefined
          ? undefined
          : state[LIVE_READ.WORKSPACE_INTEGRATIONS][workspaceId],
      [workspaceId],
    ),
  );

  const retry = () => {
    if (workspaceId === undefined) return;

    void acts[ACT_KIND.WORKSPACE_INTEGRATIONS_RETRY]({ workspaceId }).catch((cause: unknown) =>
      console.error("Failed to refetch workspace connections.", cause),
    );
  };

  return {
    integrations: heldValue(held),
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    retry,
  };
}

const INSTALL_ACT = {
  [INTEGRATION_PROVIDER.SLACK]: ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL,
  [INTEGRATION_PROVIDER.SENTRY]: ACT_KIND.WORKSPACE_SENTRY_INSTALL,
  [INTEGRATION_PROVIDER.LINEAR]: ACT_KIND.WORKSPACE_LINEAR_INSTALL,
} as const satisfies Record<WorkspaceService, string>;

const READ_FAILED = {
  [INTEGRATION_PROVIDER.SLACK]: WORKSPACE_READ_FAILED.SLACK_BOT,
  [INTEGRATION_PROVIDER.SENTRY]: WORKSPACE_READ_FAILED.SENTRY,
  [INTEGRATION_PROVIDER.LINEAR]: WORKSPACE_READ_FAILED.LINEAR,
} as const satisfies Record<WorkspaceService, string>;

const TITLE = SETTINGS_SCOPE_HEADING.WORKSPACE;

export function WorkspaceServiceSection({
  workspace,
  service,
  held,
  onDisconnect,
}: {
  readonly workspace: Workspace;
  readonly service: WorkspaceService;
  readonly held: WorkspaceIntegrationsHeld;
  readonly onDisconnect: (accountId: string) => void;
}) {
  const { integrations, failed, retry } = held;
  const name = INTEGRATION_NAME[service];

  if (integrations === undefined) {
    return failed ? (
      <ReadFailedSection title={TITLE} words={READ_FAILED[service]} onRetry={retry} />
    ) : (
      <ListSection title={TITLE}>
        <LoadingRow words={loadingWords(name)} />
      </ListSection>
    );
  }

  if (!workspaceServiceOffered(service, integrations)) {
    return (
      <ListSection title={TITLE} footer={INTEGRATIONS_PAGE_WORDS.NOT_OFFERED(name)}>
        {null}
      </ListSection>
    );
  }

  const manages = managesWorkspace(workspace);
  const accounts = workspaceServiceAccounts(service, integrations);

  const slack = service === INTEGRATION_PROVIDER.SLACK;

  const menuOf = (account: WorkspaceServiceAccount): readonly MemberRowAct[] => {
    if (!manages) return [];
    const manage = workspaceServiceManage(service, account);

    return [
      ...(manage === undefined
        ? []
        : [
            {
              label: manage.label,
              symbol: GLYPH.OPEN_EXTERNALLY,
              onPress: () => openInSafari(manage.url),
            },
          ]),
      {
        label: WORKSPACE_SERVICE_WORDS.DISCONNECT,
        symbol: GLYPH.DISCONNECT,
        destructive: true,
        onPress: () => onDisconnect(account.id),
      },
    ];
  };

  if (accounts.length === 0 && !manages) {
    return (
      <ListSection
        title={TITLE}
        footer={slack ? SLACK_APP_PAGE_WORDS.ASK_TO_CONNECT : NO_ACCOUNT_WORDS}
      >
        {null}
      </ListSection>
    );
  }

  return (
    <ListSection title={TITLE}>
      {accounts.length === 0 ? (
        <ServiceConnectRow workspace={workspace} service={service} />
      ) : (
        accounts.map((account) => (
          <ConnectionRow
            key={account.id}
            name={WORKSPACE_SERVICE_LABEL[service]}
            lines={[
              ...(account.name === undefined ? [] : [{ text: account.name }]),
              ...(slack ? [{ text: SLACK_APP_PAGE_WORDS.BOT_USE }] : []),
            ]}
            menu={menuOf(account)}
          />
        ))
      )}
    </ListSection>
  );
}

function ServiceConnectRow({
  workspace,
  service,
}: {
  readonly workspace: Workspace;
  readonly service: WorkspaceService;
}) {
  const acts = useHostActs();
  const write = useWrite();
  const opening = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const slack = service === INTEGRATION_PROVIDER.SLACK;

  return (
    <ConnectionRow
      name={WORKSPACE_SERVICE_LABEL[service]}
      lines={[
        ...(slack ? [{ text: SLACK_APP_PAGE_WORDS.BOT_USE }] : []),
        ...(opening.refusal === undefined ? [] : [{ text: opening.refusal, problem: true }]),
      ]}
      act={{
        label: opening.running
          ? WORKSPACE_SERVICE_OPENING[service]
          : WORKSPACE_SERVICE_WORDS.CONNECT,
        disabled: opening.running,
        onPress: () =>
          void opening.run(() =>
            refusalOf(write, () => acts[INSTALL_ACT[service]]({ workspaceId: workspace.id })),
          ),
      }}
    />
  );
}

export function useServiceDisconnect(
  workspaceId: string,
): (service: WorkspaceService, accountId: string) => void {
  const acts = useHostActs();
  const write = useWrite();

  return (service, accountId) => {
    switch (service) {
      case INTEGRATION_PROVIDER.SLACK:
        void write(() => acts[ACT_KIND.WORKSPACE_SLACK_BOT_DISCONNECT]({ workspaceId }));

        return;
      case INTEGRATION_PROVIDER.SENTRY:
        void write(() =>
          acts[ACT_KIND.WORKSPACE_SENTRY_DISCONNECT]({ workspaceId, installationId: accountId }),
        );

        return;
      case INTEGRATION_PROVIDER.LINEAR:
        void write(() =>
          acts[ACT_KIND.WORKSPACE_LINEAR_DISCONNECT]({ workspaceId, organizationId: accountId }),
        );
    }
  };
}
