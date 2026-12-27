import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  CLOUD_ENVIRONMENT_HEAD,
  CLOUD_SCRIPT_WORDS,
  SANDBOX_SIZE_WORDS,
} from "@repo/features/cloud-environment-words";
import { LIVE_READ } from "@repo/features/live-wire";
import { SANDBOX_SIZE, sandboxSizeWords, sandboxVcpusOf } from "@repo/features/sandbox-size";
import { loadingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import { sandboxSizable } from "@repo/features/workspace-sandbox-size-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot, AppWorkspaceVariable } from "@repo/host/app-state";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  BUZZ,
  ListSection,
  MenuPickRow,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ValueRow,
} from "@repo/ui-native";
import { SANDBOX_VCPU_SIZES, type SandboxVcpus } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useLiveFollow } from "../../../host/live-follow.js";
import { useHeld } from "../../../host/use-held.js";
import { useSandboxSetup } from "../../../sandbox-setup.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { useWrite, WRITE_SUBJECT } from "../../../use-write.js";
import {
  heldSectionRead,
  ReadSection,
  type SectionRead,
  useVariablesSection,
} from "../../../variables-section.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const NO_SCRIPT = "None";

const SIZE_OPTIONS = SANDBOX_VCPU_SIZES.map((vcpus) => ({
  id: String(vcpus),
  label: sandboxSizeWords(vcpus),
}));

function heldVariablesRead(
  read: SectionRead<readonly AppWorkspaceVariable[]>,
): SectionRead<{ readonly variables: readonly AppWorkspaceVariable[] }> {
  return { ...read, data: read.data === undefined ? undefined : { variables: read.data } };
}

export default function CloudEnvironmentScreen() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const { chosen } = useChosenWorkspace(workspaces);
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  if (chosen === undefined || accountId === undefined) return null;

  return <CloudEnvironmentPage key={chosen.id} workspace={chosen} accountId={accountId} />;
}

function CloudEnvironmentPage({
  workspace,
  accountId,
}: {
  readonly workspace: Workspace;
  readonly accountId: string;
}) {
  const acts = useHostActs();
  const write = useWrite();
  const workspaceId = workspace.id;
  const manages = managesWorkspace(workspace);
  const [asked, setAsked] = useState<SandboxVcpus | undefined>(undefined);
  const router = useRouter();

  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.WORKSPACE_SANDBOX_SIZE_FOLLOW]({ workspaceId: id }),
  );
  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.WORKSPACE_ENVIRONMENT_FOLLOW]({ workspaceId: id }),
  );

  const heldSize = useHeld(
    useCallback(
      (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_SANDBOX_SIZE][workspaceId],
      [workspaceId],
    ),
  );

  const heldVariables = useHeld(
    useCallback(
      (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_ENVIRONMENT][workspaceId],
      [workspaceId],
    ),
  );

  const retried = (retry: Promise<void>) =>
    void retry.catch((cause: unknown) =>
      console.error("Failed to refetch the cloud environment.", cause),
    );

  const size = heldSectionRead(heldSize, () =>
    retried(acts[ACT_KIND.WORKSPACE_SANDBOX_SIZE_RETRY]({ workspaceId })),
  );

  const environment: SectionRead<{ readonly variables: readonly AppWorkspaceVariable[] }> =
    heldVariablesRead(
      heldSectionRead(heldVariables, () =>
        retried(acts[ACT_KIND.WORKSPACE_ENVIRONMENT_RETRY]({ workspaceId })),
      ),
    );

  const adds = manages && heldVariables.standing === HELD_STANDING.LIVE;

  const setup = useSandboxSetup(workspaceId);

  const openScript = (repository?: string) =>
    router.push({
      pathname: SETTINGS_ROUTE.SCRIPT,
      params: repository === undefined ? {} : { repository },
    });

  const chooseSize = (id: string) => {
    const vcpus = sandboxVcpusOf(id);

    if (vcpus === undefined) return;
    setAsked(vcpus);
    void write(() => acts[ACT_KIND.WORKSPACE_SANDBOX_SIZE_PUT]({ workspaceId, vcpus }), {
      retry: true,
      went: BUZZ.SELECTION,
      subject: { kind: WRITE_SUBJECT.SANDBOX_SIZE, id: workspaceId },
    }).then(() => setAsked(undefined));
  };

  const deleteVariable = (name: string) =>
    void write(() => acts[ACT_KIND.WORKSPACE_ENVIRONMENT_DELETE]({ workspaceId, name }), {
      retry: true,
      went: BUZZ.SUCCESS,
    });

  const variables = useVariablesSection({
    read: environment,
    readerId: accountId,
    adds,
    manages,
    onAdd: (name) =>
      router.push({ pathname: SETTINGS_ROUTE.VARIABLE_VALUE, params: { workspaceId, name } }),
    onDelete: deleteVariable,
  });

  const shownSize =
    asked ?? (size.data === undefined ? undefined : sandboxVcpusOf(String(size.data.vcpus)));

  return (
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          {size.data !== undefined && !sandboxSizable(size.data) ? null : (
            <ReadSection
              title={CLOUD_ENVIRONMENT_HEAD.SANDBOX}
              read={size}
              reading={loadingWords("the sandbox size")}
              failed={SANDBOX_SIZE_WORDS.READ_FAILED}
              footer={() => (manages ? undefined : `${SANDBOX_SIZE_WORDS.LOCKED}.`)}
              rows={() =>
                manages ? (
                  <MenuPickRow
                    label={SANDBOX_SIZE_WORDS.SIZE}
                    options={SIZE_OPTIONS}
                    picked={String(shownSize ?? SANDBOX_SIZE.VCPUS)}
                    onPick={chooseSize}
                  />
                ) : (
                  <ValueRow
                    label={SANDBOX_SIZE_WORDS.SIZE}
                    value={sandboxSizeWords(shownSize ?? SANDBOX_SIZE.VCPUS)}
                  />
                )
              }
            />
          )}
          {variables.section}
          {setup.data === undefined ? null : (
            <ListSection footer={CLOUD_SCRIPT_WORDS.INSTALL_CAPTION}>
              {setup.data.install == null ? (
                <ValueRow label={CLOUD_ENVIRONMENT_HEAD.INSTALL} value={NO_SCRIPT} />
              ) : (
                <PushRow
                  label={CLOUD_ENVIRONMENT_HEAD.INSTALL}
                  goes={PUSH_ROW_GOES.PAGE}
                  onPress={() => openScript()}
                />
              )}
            </ListSection>
          )}
          <ReadSection
            title={CLOUD_ENVIRONMENT_HEAD.SETUP}
            read={setup}
            reading={loadingWords("the scripts")}
            failed={CLOUD_SCRIPT_WORDS.READ_FAILED}
            footer={({ setups }) =>
              setups.length === 0 ? CLOUD_SCRIPT_WORDS.SETUP_NONE : undefined
            }
            rows={({ setups }) =>
              setups.map((each) => (
                <PushRow
                  key={each.repository}
                  label={each.repository}
                  goes={PUSH_ROW_GOES.PAGE}
                  onPress={() => openScript(each.repository)}
                />
              ))
            }
          />
        </SettingsForm>
      </Screen>
      {variables.ask}
    </>
  );
}
