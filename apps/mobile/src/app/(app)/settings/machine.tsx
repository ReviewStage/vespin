import { signedInAccountId } from "@repo/credentials/snapshot";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import { HOST_UNINSTALL_COMMAND } from "@repo/features/host-wire";
import {
  MACHINE_STANDING_WORDS,
  MACHINES_WORDS,
  removeCommandMachineQuestion,
  removeMachineQuestion,
} from "@repo/features/machines-settings-words";
import { readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import { machinesQuery, useReadAgain } from "@repo/host/react";
import {
  ActionRow,
  ConfirmAsk,
  ListSection,
  ReadFailedSection,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ValueRow,
} from "@repo/ui-native";

import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useHostActs } from "../../../host/host-provider.js";
import { useAppState } from "../../../host/use-app-state.js";
import { MachinePermissionsSection } from "../../../machine-permissions-section.js";
import { useWrite } from "../../../use-write.js";
import { useBackWhenGone } from "../../../workspace-people.js";
import { useYourMachines, type YourMachine } from "../../../your-machines.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const FACT = {
  STATUS: "Status",
  TYPE: "Type",
} as const;

const NO_BAR_TITLE = "";

const SETTINGS_FAILED = readFailedWords("this machine's settings");

function removeQuestion(machine: YourMachine) {
  if (!machine.host) return removeCommandMachineQuestion(machine.label);
  const question = removeMachineQuestion(machine.label);

  return machine.away
    ? {
        ...question,
        body: `${question.body}\n\n${MACHINES_WORDS.REMOVED_OFFLINE}\n\n${HOST_UNINSTALL_COMMAND}`,
      }
    : question;
}

export default function MachineScreen() {
  const { machine: machineId = "" } = useLocalSearchParams<{ machine: string }>();
  const account = useAppState(selectAccount);
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  if (accountId === undefined) return null;

  return <MachinePage key={accountId} accountId={accountId} machineId={machineId} />;
}

function MachinePage({
  accountId,
  machineId,
}: {
  readonly accountId: string;
  readonly machineId: string;
}) {
  const acts = useHostActs();
  const readAgain = useReadAgain();
  const write = useWrite();
  const [asking, setAsking] = useState(false);
  const { listed, settled, machinesStanding } = useYourMachines(accountId);
  const machine = listed?.find((each) => each.id === machineId);
  const leave = useBackWhenGone(settled && machine === undefined);

  if (machine === undefined) return <Stack.Screen options={{ title: NO_BAR_TITLE }} />;

  const question = removeQuestion(machine);

  const retrySettings = () =>
    void readAgain(machinesQuery(accountId)).catch((cause: unknown) =>
      console.error("Failed to refetch machine settings.", cause),
    );

  const remove = () => {
    const { id } = machine;
    leave();

    void write(
      () =>
        machine.host ? acts[ACT_KIND.HOSTS_REMOVE]({ id }) : acts[ACT_KIND.MACHINES_REMOVE]({ id }),
      {
        refused: (answer) => ("failure" in answer ? MACHINES_WORDS.REMOVE_FAILED : undefined),
        retry: true,
      },
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: machine.label }} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          <ListSection>
            <ValueRow label={FACT.TYPE} value={DEVICE_PLATFORM_NAME[machine.platform]} />
            <ValueRow label={FACT.STATUS} value={MACHINE_STANDING_WORDS[machine.standing]} />
          </ListSection>
          {machinesStanding === HELD_STANDING.NEVER_FAILED ? (
            <ReadFailedSection words={SETTINGS_FAILED} onRetry={retrySettings} />
          ) : (
            <MachinePermissionsSection machine={machine} />
          )}
          <ListSection>
            <ActionRow
              label={MACHINES_WORDS.REMOVE_MACHINE}
              destructive
              centered
              onPress={() => setAsking(true)}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
      <ConfirmAsk
        title={question.title}
        message={question.body}
        act={question.verb}
        destructive
        presented={asking}
        onDismiss={() => setAsking(false)}
        onAct={() => {
          setAsking(false);
          remove();
        }}
      />
    </>
  );
}
