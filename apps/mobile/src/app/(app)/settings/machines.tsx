import { signedInAccountId } from "@repo/credentials/snapshot";
import { DEVICE_STANDING } from "@repo/features/agent-wire";
import { DEVICE_PLATFORM, type DevicePlatform } from "@repo/features/device-agent-wire";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import type { HostLine } from "@repo/features/host-live";
import { HOST_UNINSTALL_COMMAND } from "@repo/features/host-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { type ListedMachine, machineName } from "@repo/features/machine-name";
import {
  hostStanding,
  MACHINE_STANDING_WORDS,
  MACHINES_WORDS,
  nextCallInLapse,
  removeMachineQuestion,
} from "@repo/features/machines-settings-words";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import {
  ConfirmAsk,
  EmptyState,
  GLYPH,
  ListSection,
  NoteRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useLiveFollow } from "../../../host/live-follow.js";
import { PLATFORM_SYMBOL } from "../../../machine-symbol.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const READ_WORDS = {
  READING: loadingWords("your machines"),
  FAILED: readFailedWords("your machines"),
} as const;

interface RemoveAsked {
  readonly host: HostLine;
  readonly label: string;
  readonly offline: boolean;
}

function heldHosts(accountId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.HOSTS][accountId];
}

function machineOf(host: HostLine): ListedMachine {
  return { deviceId: host.id, name: host.name, machineId: host.machineId, model: host.model };
}

function platformOf(host: HostLine): DevicePlatform {
  return host.platform ?? DEVICE_PLATFORM.LINUX;
}

function machineLine(host: HostLine, now: number): string {
  return MACHINE_STANDING_WORDS[hostStanding(host, now)];
}

function removeMessage(asked: RemoveAsked | undefined): string {
  const { body } = removeMachineQuestion(asked?.label ?? "");

  return asked?.offline === true
    ? `${body}\n\n${MACHINES_WORDS.REMOVED_OFFLINE}\n\n${HOST_UNINSTALL_COMMAND}`
    : body;
}

export default function MachinesScreen() {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  if (accountId === undefined) return null;

  return <MachinesPage key={accountId} accountId={accountId} />;
}

function MachinesPage({ accountId }: { readonly accountId: string }) {
  const acts = useHostActs();
  const write = useWrite();
  const [asked, setAsked] = useState<RemoveAsked | undefined>(undefined);
  useLiveFollow(accountId, () => acts[ACT_KIND.HOSTS_FOLLOW]());

  const { data: held } = useQuery({
    ...appStateQuery,
    select: useCallback(heldHosts(accountId), [accountId]),
  });

  const hosts = held?.rows?.hosts;
  const listed = (hosts ?? []).map(machineOf);
  const [lapsed, setLapsed] = useState(0);
  const now = Math.max(useMinute(), lapsed);
  const lapse = hosts === undefined ? undefined : nextCallInLapse(hosts, now);
  useEffect(() => {
    if (lapse === undefined) return;
    const wait = setTimeout(() => setLapsed(lapse), Math.max(0, lapse - Date.now()));

    return () => clearTimeout(wait);
  }, [lapse]);
  const question = removeMachineQuestion(asked?.label ?? "");

  const body =
    hosts === undefined ? (
      held?.failed === true ? (
        <EmptyState
          title={READ_WORDS.FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={() =>
            void acts[ACT_KIND.HOSTS_RETRY]().catch((cause: unknown) =>
              console.error("Failed to refetch machines.", cause),
            )
          }
        />
      ) : (
        <EmptyState title={READ_WORDS.READING} symbol={GLYPH.HOST} loading />
      )
    ) : hosts.length === 0 ? (
      <EmptyState title={MACHINES_WORDS.NONE} symbol={GLYPH.HOST} />
    ) : (
      <SettingsForm>
        <ListSection>
          {[...hosts]
            .sort((one, other) => one.name.localeCompare(other.name))
            .map((host) => {
              const label = machineName(machineOf(host), listed, undefined);

              return (
                <NoteRow
                  key={host.id}
                  symbol={PLATFORM_SYMBOL[platformOf(host)]}
                  words={label}
                  detail={DEVICE_PLATFORM_NAME[platformOf(host)]}
                  line={machineLine(host, now)}
                  remove={{
                    label: MACHINES_WORDS.REMOVE,
                    onPress: () =>
                      setAsked({
                        host,
                        label,
                        offline:
                          host.away === true || hostStanding(host, now) === DEVICE_STANDING.OFFLINE,
                      }),
                  }}
                />
              );
            })}
        </ListSection>
      </SettingsForm>
    );

  return (
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>{body}</Screen>
      <ConfirmAsk
        title={question.title}
        message={removeMessage(asked)}
        act={question.verb}
        destructive
        presented={asked !== undefined}
        onDismiss={() => setAsked(undefined)}
        onAct={() => {
          if (asked === undefined) return;
          const { id } = asked.host;
          setAsked(undefined);
          void write(() => acts[ACT_KIND.HOSTS_REMOVE]({ id }), {
            refused: (answer) => ("failure" in answer ? MACHINES_WORDS.REMOVE_FAILED : undefined),
            retry: true,
          });
        }}
      />
    </>
  );
}
