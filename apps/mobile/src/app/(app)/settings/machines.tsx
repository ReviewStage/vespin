import { signedInAccountId } from "@repo/credentials/snapshot";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import type { MachineLine } from "@repo/features/machine-live";
import { listedMachineOf, machineName } from "@repo/features/machine-name";
import {
  ADD_MACHINE_WORDS,
  MACHINE_SETTINGS_WORDS,
  MACHINES_WORDS,
} from "@repo/features/machines-settings-words";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  ActionRow,
  BUZZ,
  EmptyState,
  GLYPH,
  ListSection,
  MenuPickRow,
  ReadFailedSection,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { MachineRow } from "../../../machine-row.js";
import { PLATFORM_SYMBOL } from "../../../machine-symbol.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { useWrite, WRITE_SUBJECT } from "../../../use-write.js";
import { useYourMachines } from "../../../your-machines.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const READ_WORDS = {
  READING: loadingWords("your machines"),
  FAILED: readFailedWords("your machines"),
  SETTINGS_FAILED: readFailedWords("each machine's settings"),
} as const;

export default function MachinesScreen() {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  if (accountId === undefined) return null;

  return <MachinesPage key={accountId} accountId={accountId} />;
}

function DefaultMachineSection({
  accountId,
  machines,
}: {
  readonly accountId: string;
  readonly machines: readonly MachineLine[];
}) {
  const acts = useHostActs();
  const write = useWrite();
  const [asked, setAsked] = useState<string | undefined>(undefined);
  const chosen = machines.find((machine) => machine.isDefault);

  if (chosen === undefined) return null;
  const listed = machines.map(listedMachineOf);

  const pick = (id: string) => {
    if (id === chosen.id) return;
    setAsked(id);
    void write(() => acts[ACT_KIND.MACHINES_CHANGE]({ id, makeDefault: true }), {
      refused: (answer) =>
        "failure" in answer ? MACHINE_SETTINGS_WORDS.DEFAULT_FAILED : undefined,
      retry: true,
      went: BUZZ.SELECTION,
      subject: { kind: WRITE_SUBJECT.DEFAULT_MACHINE, id: accountId },
    }).then(() => setAsked(undefined));
  };

  return (
    <ListSection>
      <MenuPickRow
        label={MACHINE_SETTINGS_WORDS.DEFAULT}
        options={machines.map((machine) => ({
          id: machine.id,
          label: machineName(listedMachineOf(machine), listed, undefined),
          symbol: PLATFORM_SYMBOL[machine.platform ?? DEVICE_PLATFORM.DARWIN],
        }))}
        picked={asked ?? chosen.id}
        onPick={pick}
        disabled={asked !== undefined}
      />
    </ListSection>
  );
}

function MachinesPage({ accountId }: { readonly accountId: string }) {
  const acts = useHostActs();
  const router = useRouter();

  const { listed, settled, hostsStanding, machinesStanding, runsCommands } =
    useYourMachines(accountId);

  const settingsFailed = machinesStanding === HELD_STANDING.NEVER_FAILED;

  const retryHosts = () =>
    void acts[ACT_KIND.HOSTS_RETRY]().catch((cause: unknown) =>
      console.error("Failed to refetch machines.", cause),
    );

  const retrySettings = () =>
    void acts[ACT_KIND.MACHINES_RETRY]().catch((cause: unknown) =>
      console.error("Failed to refetch machine settings.", cause),
    );

  const add = () => router.push(SETTINGS_ROUTE.MACHINE_ADD);

  const body =
    listed === undefined || (listed.length === 0 && !settled) ? (
      hostsStanding === HELD_STANDING.NEVER_FAILED ? (
        <EmptyState title={READ_WORDS.FAILED} symbol={GLYPH.FAILED} readFailed retry={retryHosts} />
      ) : (
        <EmptyState title={READ_WORDS.READING} symbol={GLYPH.HOST} loading />
      )
    ) : listed.length === 0 && !settingsFailed ? (
      <EmptyState
        title={MACHINES_WORDS.NONE}
        symbol={GLYPH.HOST}
        action={{ label: ADD_MACHINE_WORDS.TITLE, onPress: add }}
      />
    ) : (
      <SettingsForm>
        {settingsFailed ? (
          <ReadFailedSection
            title={MACHINE_SETTINGS_WORDS.DEFAULT}
            words={READ_WORDS.SETTINGS_FAILED}
            onRetry={retrySettings}
          />
        ) : (
          <DefaultMachineSection accountId={accountId} machines={runsCommands} />
        )}
        <ListSection>
          {listed.map((machine) => (
            <MachineRow
              key={machine.id}
              label={machine.label}
              platform={machine.platform}
              standing={machine.standing}
              onPress={() =>
                router.push({ pathname: SETTINGS_ROUTE.MACHINE, params: { machine: machine.id } })
              }
            />
          ))}
          <ActionRow label={ADD_MACHINE_WORDS.TITLE} symbol={GLYPH.ADD} onPress={add} />
        </ListSection>
      </SettingsForm>
    );

  return <Screen ground={SCREEN_GROUND.GROUPED}>{body}</Screen>;
}
