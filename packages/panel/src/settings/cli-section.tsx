import { ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import { CLI_COMMAND, CLI_LINK_FOLDER } from "@repo/features/cli-release";
import { CLI_SIGN_OUT_QUESTION, CLI_WORDS } from "@repo/features/cli-words";
import type { McpClient } from "@repo/features/mcp-client-wire";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { CLI_INSTALL_OUTCOME, type CliInstallAnswer } from "@repo/host/contract";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { HOST_CAPABILITY } from "@repo/settings";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  ANNOUNCE,
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ConfirmDialog,
  ErrorLine,
  Inline,
  OutsideSteps,
  SETTINGS_ROW_STATE,
  SETTINGS_SKELETON_CONTROL,
  SettingsAttentionMark,
  SettingsBlock,
  SettingsLine,
  SettingsRow,
  SettingsRowStateLine,
  SettingsSection,
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
  Snippet,
  SnippetAddon,
  SnippetCopyButton,
  SnippetInput,
  SnippetText,
  STEP_STATE,
  Step,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { actMutation } from "../act-mutations.js";
import { copyThroughShell } from "../copy-feedback.js";
import { refusedShown } from "../failure-report.js";
import { mcpClientsQuery, useLiveRead } from "../live-reads.js";
import { selectAccount, selectCapability, useAppStateSlice } from "../use-app-state.js";
import { ReadFailed } from "./marks.js";
import { useMcpClientRevoke } from "./mcp-clients-section.js";
import { MenuRow } from "./menu-row.js";
import { SECTION as SECTION_HEAD, settingsSectionHead } from "./settings-sections.js";

const PAGE_LINE = {
  INSTALL_LABEL: CLI_WORDS.INSTALL_LABEL,
  INSTALL_HERE: "On this Mac, or with npm anywhere.",
  INSTALL_NPM: CLI_WORDS.INSTALL_NPM,
  INSTALL: "Install",
  REINSTALL: "Reinstall",
  INSTALLING: "Installing the command-line tool",
  NPM_COMMAND: "npm command",
  SIGN_IN_LABEL: CLI_WORDS.SIGN_IN_LABEL,
  SIGN_IN_WORDS: CLI_WORDS.SIGN_IN_WORDS,
  WAITING: `Waiting for the ${PRODUCT_NAME.toLowerCase()} command to sign in`,
  LOGIN_COMMAND: "Sign-in command",
  SIGNED_IN_THING: "Command-line sign-in",
  SIGN_OUT: CLI_WORDS.SIGN_OUT,
  SIGNING_OUT: CLI_WORDS.SIGNING_OUT,
  SIGN_OUT_REFUSED: CLI_WORDS.SIGN_OUT_REFUSED,
  READ_FAILED: CLI_WORDS.READ_FAILED,
  NOT_SIGNED_IN: CLI_WORDS.NOT_SIGNED_IN,
} as const;

function sectionSkeleton(installs: boolean): readonly SettingsSectionSkeletonLayout[] {
  return [
    {
      headed: true,
      rows: [
        { described: false, controls: [] },
        { described: false, controls: installs ? [SETTINGS_SKELETON_CONTROL.BUTTON] : [] },
      ],
    },
  ];
}

function notOnPathWords(version: string): string {
  return `Installed, version ${version}. Add ${CLI_LINK_FOLDER} to your PATH`;
}

function InstalledLine({ version, onPath }: { version: string; onPath: boolean }) {
  return onPath ? (
    `Installed, version ${version}`
  ) : (
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>
      {notOnPathWords(version)}
    </SettingsRowStateLine>
  );
}

interface CliInstall {
  readonly busy: boolean;
  readonly onPress: () => void;
  readonly installed:
    | Extract<CliInstallAnswer, { outcome: typeof CLI_INSTALL_OUTCOME.INSTALLED }>
    | undefined;
  readonly failed: string | undefined;
}

function useCliInstall(): CliInstall {
  const cliInstall = useMutation(actMutation(ACT_KIND.CLI_INSTALL));
  const [answer, setAnswer] = useState<CliInstallAnswer | undefined>(undefined);

  const install = {
    busy: cliInstall.isPending,
    onPress: () =>
      cliInstall.mutate(undefined, {
        onSuccess: setAnswer,
        onError: (refused) =>
          setAnswer({ outcome: CLI_INSTALL_OUTCOME.FAILED, reason: refused.message }),
      }),
  };

  return {
    ...install,
    installed: answer?.outcome === CLI_INSTALL_OUTCOME.INSTALLED ? answer : undefined,
    failed: answer?.outcome === CLI_INSTALL_OUTCOME.FAILED ? answer.reason : undefined,
  };
}

function InstallPress({ install }: { install: CliInstall }): React.JSX.Element {
  return (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      onClick={install.onPress}
      busy={install.busy}
      busyLabel={PAGE_LINE.INSTALLING}
    >
      {install.installed === undefined ? PAGE_LINE.INSTALL : PAGE_LINE.REINSTALL}
    </Button>
  );
}

function NpmInstallCommand(): React.JSX.Element {
  return (
    <Snippet code={CLI_COMMAND.NPM_INSTALL}>
      <SnippetAddon>
        <SnippetText>$</SnippetText>
      </SnippetAddon>
      <SnippetInput label={PAGE_LINE.NPM_COMMAND} />
      <SnippetAddon>
        <SnippetCopyButton what="command" copy={copyThroughShell} />
      </SnippetAddon>
    </Snippet>
  );
}

function LoginCommand(): React.JSX.Element {
  return (
    <Snippet code={CLI_COMMAND.LOGIN}>
      <SnippetAddon>
        <SnippetText>$</SnippetText>
      </SnippetAddon>
      <SnippetInput label={PAGE_LINE.LOGIN_COMMAND} />
      <SnippetAddon>
        <SnippetCopyButton what="command" copy={copyThroughShell} />
      </SnippetAddon>
    </Snippet>
  );
}

function InstallRow({ installs }: { installs: boolean }): React.JSX.Element {
  const install = useCliInstall();
  const { installed, failed } = install;

  return (
    <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.CLI_INSTALL)}>
      <SettingsRow
        label={PAGE_LINE.INSTALL_LABEL}
        adornment={
          installed === undefined || installed.onPath ? undefined : (
            <SettingsAttentionMark note={notOnPathWords(installed.version)} />
          )
        }
        error={refusedShown(failed, FAILURE_SURFACE.CLI_INSTALL)}
        {...(installs ? { children: () => <InstallPress install={install} /> } : undefined)}
        below={() => <NpmInstallCommand />}
      />
    </div>
  );
}

function SetUpSteps({ installs }: { installs: boolean }): React.JSX.Element {
  const install = useCliInstall();
  const { installed, failed } = install;

  return (
    <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.CLI_INSTALL)}>
      <SettingsBlock>
        <OutsideSteps waiting={PAGE_LINE.WAITING}>
          <Step
            number={1}
            title={PAGE_LINE.INSTALL_LABEL}
            state={installed === undefined ? STEP_STATE.CURRENT : STEP_STATE.DONE}
          >
            <NpmInstallCommand />
            {installed === undefined ? (
              <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {installs ? PAGE_LINE.INSTALL_HERE : PAGE_LINE.INSTALL_NPM}
              </Text>
            ) : (
              <InstalledLine version={installed.version} onPath={installed.onPath} />
            )}
            {installs ? (
              <Inline>
                <InstallPress install={install} />
              </Inline>
            ) : null}
            <ErrorLine
              level={ANNOUNCE.ALERT}
              error={refusedShown(failed, FAILURE_SURFACE.CLI_INSTALL)}
            />
          </Step>
          <Step number={2} title={PAGE_LINE.SIGN_IN_LABEL} state={STEP_STATE.CURRENT}>
            <LoginCommand />
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {PAGE_LINE.SIGN_IN_WORDS}
            </Text>
          </Step>
        </OutsideSteps>
      </SettingsBlock>
    </div>
  );
}

function SignedInRow({
  email,
  grant,
  onSignedOut,
  onRefused,
}: {
  email: string;
  grant: McpClient;
  onSignedOut: () => void;
  onRefused: () => void;
}): React.JSX.Element {
  const confirm = useMcpClientRevoke(
    grant.clientId,
    PAGE_LINE.SIGN_OUT_REFUSED,
    onSignedOut,
    false,
    onRefused,
  );

  return (
    <>
      <MenuRow
        thing={PAGE_LINE.SIGNED_IN_THING}
        actions={[
          {
            label: PAGE_LINE.SIGN_OUT,
            icon: <GLYPH.DISCONNECT />,
            danger: true,
            onSelect: confirm.ask,
          },
        ]}
        row={{
          label: <ReplayPrivate>{email}</ReplayPrivate>,
        }}
      />
      <ConfirmDialog
        open
        confirm={confirm}
        question={{
          ...CLI_SIGN_OUT_QUESTION,
          running: PAGE_LINE.SIGNING_OUT,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
        }}
      />
    </>
  );
}

function cliGrant(clients: readonly McpClient[]): McpClient | undefined {
  return clients.find((client) => client.clientId === FIRST_PARTY_OAUTH_CLIENT_ID.CLI);
}

export function CliSection(): React.JSX.Element {
  const installs = useAppStateSlice(selectCapability(HOST_CAPABILITY.CLI_INSTALL)) === true;

  const account = useAppStateSlice(selectAccount);
  const accountId = signedInAccountId(account);
  const { held, retry } = useLiveRead(mcpClientsQuery(accountId));
  const rows = heldValue(held);
  const [signedOutAt, setSignedOutAt] = useState<number | null | undefined>(undefined);

  if (rows === undefined && held.standing !== HELD_STANDING.NEVER_FAILED) {
    return (
      <SettingsSectionsSkeleton
        label={loadingWords("the command's sign-in")}
        sections={sectionSkeleton(installs)}
      />
    );
  }

  const listed = rows === undefined ? undefined : cliGrant(rows.clients);

  const grant =
    listed === undefined || (signedOutAt !== undefined && listed.allowedAt === signedOutAt)
      ? undefined
      : listed;

  const email = account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.email : undefined;

  return (
    <SettingsSection {...settingsSectionHead(SECTION_HEAD.CLI_SIGN_IN)}>
      {rows === undefined ? (
        <>
          <ReadFailed
            line={PAGE_LINE.READ_FAILED}
            surface={FAILURE_SURFACE.MCP_CLIENTS_READ}
            error={held}
            onRetry={retry}
          />
          <InstallRow installs={installs} />
        </>
      ) : grant === undefined || email === undefined ? (
        <>
          <SettingsLine>{PAGE_LINE.NOT_SIGNED_IN}</SettingsLine>
          <SetUpSteps installs={installs} />
        </>
      ) : (
        <>
          <SignedInRow
            email={email}
            grant={grant}
            onSignedOut={() => setSignedOutAt(grant.allowedAt)}
            onRefused={() => setSignedOutAt(undefined)}
          />
          <InstallRow installs={installs} />
        </>
      )}
    </SettingsSection>
  );
}
