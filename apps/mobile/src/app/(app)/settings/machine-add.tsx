import { signedInAccountId } from "@repo/credentials/snapshot";
import { hostInstallCommand, hostUserCodeOf } from "@repo/features/host-wire";
import { ADD_MACHINE_WORDS } from "@repo/features/machines-settings-words";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  ActionRow,
  EmptyState,
  GLYPH,
  ListSection,
  LOADING_ROW_LOOK,
  LoadingRow,
  SCREEN_GROUND,
  Screen,
  ScriptRow,
  SettingsForm,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useKeeping } from "../../../keeping.js";
import { MachineRow } from "../../../machine-row.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { useYourMachines, type YourMachine } from "../../../your-machines.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const WORDS = {
  COPY: "Copy command",
  SHARE: "Share command",
  CODE: "Or enter its code",
  CONTINUE: "Continue",
} as const;

const CODE_TEST_ID = "machine-add-code";

export default function MachineAddScreen() {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  if (accountId === undefined) return null;

  return <MachineAdd key={accountId} accountId={accountId} />;
}

function MachineAdd({ accountId }: { readonly accountId: string }) {
  const acts = useHostActs();
  const { listed, installScriptUrl, hostsStanding } = useYourMachines(accountId);

  if (listed === undefined || installScriptUrl === undefined) {
    return (
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {hostsStanding === HELD_STANDING.NEVER_FAILED ? (
          <EmptyState
            title={readFailedWords("your machines")}
            symbol={GLYPH.FAILED}
            readFailed
            retry={() =>
              void acts[ACT_KIND.HOSTS_RETRY]().catch((cause: unknown) =>
                console.error("Failed to refetch machines.", cause),
              )
            }
          />
        ) : (
          <EmptyState title={loadingWords("your machines")} symbol={GLYPH.HOST} loading />
        )}
      </Screen>
    );
  }

  return (
    <MachineAddPage
      hosts={listed.filter((machine) => machine.host)}
      command={hostInstallCommand(installScriptUrl)}
    />
  );
}

function MachineAddPage({
  hosts,
  command,
}: {
  readonly hosts: readonly YourMachine[];
  readonly command: string;
}) {
  const router = useRouter();
  const keeping = useKeeping();
  const [known] = useState(() => new Set(hosts.map((host) => host.id)));
  const [typed, setTyped] = useState("");
  const code = hostUserCodeOf(typed);
  const joined = hosts.filter((host) => !known.has(host.id));
  const last = joined.at(-1);

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm privateContent>
        <ListSection title={ADD_MACHINE_WORDS.INSTALL}>
          <ScriptRow script={command} />
          <ActionRow
            label={WORDS.COPY}
            symbol={GLYPH.COPY}
            onPress={() => keeping.copyWords(command)}
          />
          <ActionRow
            label={WORDS.SHARE}
            symbol={GLYPH.SHARE}
            onPress={() => keeping.shareWords(command)}
          />
        </ListSection>
        <ListSection title={ADD_MACHINE_WORDS.APPROVE}>
          <WordsField
            look={WORDS_LOOK.LINE}
            placeholder={WORDS.CODE}
            label={WORDS.CODE}
            onWords={setTyped}
            verbatim
            testId={CODE_TEST_ID}
          />
          <ActionRow
            label={WORDS.CONTINUE}
            disabled={code === undefined}
            onPress={() => {
              if (code === undefined) return;
              router.push({ pathname: SETTINGS_ROUTE.MACHINE_CONNECT, params: { code } });
            }}
          />
        </ListSection>
        <ListSection
          footer={last === undefined ? undefined : `${last.label} ${ADD_MACHINE_WORDS.CONNECTED}`}
        >
          {joined.length === 0 ? (
            <LoadingRow words={ADD_MACHINE_WORDS.WAITING} look={LOADING_ROW_LOOK.SAID} />
          ) : (
            joined.map((machine) => (
              <MachineRow
                key={machine.id}
                label={machine.label}
                platform={machine.platform}
                standing={machine.standing}
                onPress={() =>
                  router.push({ pathname: SETTINGS_ROUTE.MACHINE, params: { machine: machine.id } })
                }
              />
            ))
          )}
        </ListSection>
      </SettingsForm>
    </Screen>
  );
}
