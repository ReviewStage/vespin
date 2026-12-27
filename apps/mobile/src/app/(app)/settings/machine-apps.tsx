import { signedInAccountId } from "@repo/credentials/snapshot";
import { allowedAppsDrawn, machineChangeRefused } from "@repo/features/machine-permissions";
import { MACHINES_WORDS } from "@repo/features/machines-settings-words";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount } from "@repo/host/app-state-reads";
import {
  ConnectionRow,
  GLYPH,
  ListSection,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { allowedAppsQuery, appIconAddress } from "../../../allowed-apps.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useMenuPictures } from "../../../menu-photos.js";
import { useWrite } from "../../../use-write.js";
import { useBackWhenGone } from "../../../workspace-people.js";
import { useYourMachines } from "../../../your-machines.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const NO_APPS: readonly string[] = [];

export default function MachineAppsScreen() {
  const { machine: machineId = "" } = useLocalSearchParams<{ machine: string }>();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  if (accountId === undefined) return null;

  return <MachineAppsPage key={accountId} accountId={accountId} machineId={machineId} />;
}

function MachineAppsPage({
  accountId,
  machineId,
}: {
  readonly accountId: string;
  readonly machineId: string;
}) {
  const acts = useHostActs();
  const { listed, settled } = useYourMachines(accountId);
  const write = useWrite();
  const client = useQueryClient();
  const appsRead = allowedAppsQuery(acts, accountId);
  const { data: machines } = useQuery(appsRead);

  const allowed =
    listed?.find((each) => each.id === machineId)?.permissions?.allowedApps ?? NO_APPS;

  useBackWhenGone(settled && allowed.length === 0);

  const apps = useMemo(
    () =>
      allowedAppsDrawn(
        allowed,
        machines?.find((each) => each.deviceId === machineId)?.looks ?? [],
      ).map(({ iconPng, ...app }) => ({
        ...app,
        icon: iconPng === undefined ? undefined : appIconAddress(iconPng),
      })),
    [allowed, machines, machineId],
  );

  const { fileOf } = useMenuPictures(useMemo(() => apps.flatMap((app) => app.icon ?? []), [apps]));

  const remove = (removeApp: string) =>
    void write(() => acts[ACT_KIND.MACHINES_CHANGE]({ id: machineId, removeApp }), {
      refused: machineChangeRefused,
      retry: true,
      done: () => void client.invalidateQueries({ queryKey: appsRead.queryKey }),
    });

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm>
        <ListSection>
          {apps.map((app) => (
            <ConnectionRow
              key={app.bundleId}
              name={app.name}
              macApp={{ icon: app.icon === undefined ? undefined : fileOf(app.icon) }}
              lines={[]}
              menu={[
                {
                  label: MACHINES_WORDS.REMOVE,
                  symbol: GLYPH.DELETE,
                  destructive: true,
                  onPress: () => remove(app.bundleId),
                },
              ]}
            />
          ))}
        </ListSection>
      </SettingsForm>
    </Screen>
  );
}
