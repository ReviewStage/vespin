import { signedInAccountId } from "@repo/credentials/snapshot";
import type { McpClient } from "@repo/features/mcp-client-wire";
import {
  listedMcpClients,
  MCP_CLIENTS_WORDS,
  mcpClientDestinations,
  mcpClientName,
  mcpClientRevokeQuestion,
  mcpClientRevokeRefused,
} from "@repo/features/mcp-clients-words";
import {
  cursorInstallUrl,
  MCP_ADD_COMMAND,
  MCP_COMMAND_AGENT,
  MCP_SERVER_NAME,
  shellLine,
} from "@repo/features/mcp-connect";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  CONFIRM_LOSS,
  COPY_FIELD_PROMPT,
  COPY_FIELD_WIDTH,
  ConfirmDialog,
  CopyField,
  HarnessMark,
  MARK_PROVIDER,
  OutsideLink,
  OutsideSteps,
  ProviderMark,
  SETTINGS_ROW_STATE,
  SETTINGS_SKELETON_CONTROL,
  SettingsBlock,
  SettingsLine,
  SettingsRow,
  SettingsRowMark,
  SettingsRowStateLine,
  SettingsSection,
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
  STEP_STATE,
  Step,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TIME_LOOK,
  Time,
  useConfirmDialog,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayWords } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { actMutation } from "../act-mutations.js";
import { useConfirmAct } from "../confirm-act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { confirmFailure } from "../failure-report.js";
import { mcpClientsQuery, mcpClientsRetryMutation } from "../live-reads.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { DRAWN_AT_ONCE, useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { SECTION as SECTION_HEAD, settingsSectionHead } from "./settings-sections.js";

const SECTION = {
  CAPTION: MCP_CLIENTS_WORDS.CAPTION,
} as const;

const SERVER_NAME = MCP_SERVER_NAME;

const PAGE_LINE = {
  READ_FAILED: MCP_CLIENTS_WORDS.READ_FAILED,
  NONE: MCP_CLIENTS_WORDS.NONE,
  UNNAMED: MCP_CLIENTS_WORDS.UNNAMED,
  AGENT: "App",
  CONNECT: "Connect an app",
  SERVER: "Server URL",
  DISCONNECT: MCP_CLIENTS_WORDS.DISCONNECT,
  REVOKED: MCP_CLIENTS_WORDS.REVOKED,
} as const;

const CONNECT_AGENT = {
  CLAUDE_CODE: "claudeCode",
  CODEX: "codex",
  CURSOR: "cursor",
  VS_CODE: "vsCode",
  CLAUDE: "claude",
  CHATGPT: "chatgpt",
  OTHER: "other",
} as const;

type ConnectAgent = (typeof CONNECT_AGENT)[keyof typeof CONNECT_AGENT];

interface ConnectStep {
  readonly name: string;
  readonly mark?: React.JSX.Element;
  readonly first: string;
  readonly inAgent: string;
  readonly note?: string;
  readonly command?: (serverUrl: string) => string;
  readonly address?: true;
  readonly install?: { readonly label: string; readonly url: (serverUrl: string) => string };
}

const CONNECT_STEPS: Readonly<Record<ConnectAgent, ConnectStep>> = {
  [CONNECT_AGENT.CLAUDE_CODE]: {
    name: "Claude Code",
    mark: <HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />,
    first: "Run this in a terminal",
    inAgent: `Type /mcp in Claude Code, choose ${SERVER_NAME}, and sign in`,
    command: (serverUrl) => shellLine(MCP_ADD_COMMAND[MCP_COMMAND_AGENT.CLAUDE_CODE](serverUrl)),
  },
  [CONNECT_AGENT.CODEX]: {
    name: "Codex",
    mark: <HarnessMark provider={MODEL_PROVIDER.OPENAI} />,
    first: "Run this in a terminal",
    inAgent: "Sign in in the browser it opens",
    note: `If it doesn't open, run codex mcp login ${SERVER_NAME}.`,
    command: (serverUrl) => shellLine(MCP_ADD_COMMAND[MCP_COMMAND_AGENT.CODEX](serverUrl)),
  },
  [CONNECT_AGENT.CURSOR]: {
    name: "Cursor",
    mark: <ProviderMark provider={MARK_PROVIDER.CURSOR} />,
    first: `Add ${PRODUCT_NAME} to Cursor`,
    inAgent: `Sign in to ${SERVER_NAME} from Cursor's MCP settings`,
    install: { label: "Open in Cursor", url: cursorInstallUrl },
  },
  [CONNECT_AGENT.VS_CODE]: {
    name: "VS Code",
    mark: <ProviderMark provider={MARK_PROVIDER.VS_CODE} />,
    first: "Run this in a terminal",
    inAgent: `Start ${SERVER_NAME} from VS Code's MCP servers and sign in`,
    command: (serverUrl) => shellLine(MCP_ADD_COMMAND[MCP_COMMAND_AGENT.VS_CODE](serverUrl)),
  },
  [CONNECT_AGENT.CLAUDE]: {
    name: "Claude",
    mark: <ProviderMark provider={MARK_PROVIDER.CLAUDE} />,
    first: "Copy the server URL",
    inAgent:
      "In Claude, open Customize › Connectors, choose Add custom connector, paste it, then connect",
    note: "On a Team or Enterprise plan, an owner adds it in Organization settings › Connectors.",
    address: true,
  },
  [CONNECT_AGENT.CHATGPT]: {
    name: "ChatGPT",
    first: "Copy the server URL",
    inAgent:
      "In ChatGPT, open Plugins, choose + › Add custom MCP server, paste it under Connection, then choose Create as a plugin",
    address: true,
  },
  [CONNECT_AGENT.OTHER]: {
    name: "Other",
    first: "Copy the server URL",
    inAgent: "Add it to any agent that supports remote MCP servers",
    note: "It signs in with OAuth.",
    address: true,
  },
};

const REGISTERED_AS: ReadonlyMap<string, ConnectAgent> = new Map([
  ["visual studio code", CONNECT_AGENT.VS_CODE],
]);

function clientMark(client: McpClient): React.JSX.Element {
  const name = client.name?.trim().toLowerCase() ?? "";

  const agent =
    REGISTERED_AS.get(name) ??
    Object.values(CONNECT_AGENT).find((each) => CONNECT_STEPS[each].name.toLowerCase() === name);

  return (agent === undefined ? undefined : CONNECT_STEPS[agent].mark) ?? <GLYPH.AGENT />;
}

const CLIENT_SKELETON_ROWS = 1;

const SECTIONS_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  {
    headed: true,
    rows: [
      ...Array.from({ length: CLIENT_SKELETON_ROWS }, () => ({
        described: true,
        controls: [],
        end: [SETTINGS_SKELETON_CONTROL.MORE],
      })),
      { described: false, controls: [SETTINGS_SKELETON_CONTROL.CHOICE] },
      { described: true, controls: [] },
    ],
  },
];

function ClientLine({ client }: { client: McpClient }): React.JSX.Element {
  return (
    <>
      <ReplayMask>{mcpClientDestinations(client)}</ReplayMask>
      {client.allowedAt === null ? null : (
        <>
          {", allowed "}
          <Time at={client.allowedAt} look={TIME_LOOK.PROVENANCE} />
        </>
      )}
      {client.lastRefreshedAt === null ? null : (
        <>
          {", active "}
          <Time at={client.lastRefreshedAt} look={TIME_LOOK.AGO} />
        </>
      )}
    </>
  );
}

export function useMcpClientRevoke(
  clientId: string,
  refusedWords: string,
  onRevoked: () => void,
  revoked: boolean,
  onRefused: () => void,
) {
  const revoking = useMutation(actMutation(ACT_KIND.MCP_CLIENTS_REVOKE));
  const refused: ActionResult = { status: ACTION_RESULT_STATUS.REJECTED, reason: refusedWords };
  const refusalToast = useRefusalToast(FAILURE_SURFACE.MCP_CLIENT_REVOKE);
  const { mutateAsync: revokeAtOnce } = useMutation(actMutation(ACT_KIND.MCP_CLIENTS_REVOKE));

  const revoke = (): Promise<ActionResult> => {
    onRevoked();

    const takenBack = () => {
      onRefused();
      refusalToast(refused);
    };

    void revokeAtOnce({ clientId }).then((answer) => {
      if ("failure" in answer) takenBack();
    }, takenBack);

    return Promise.resolve(DRAWN_AT_ONCE);
  };

  const confirmAct = useConfirmAct(revoking, {
    send: revoke,
    answered: (answer): ActionResult =>
      "failure" in answer ? refused : { status: ACTION_RESULT_STATUS.ACCEPTED },
    failed: () => refused,
  });

  const confirm = useConfirmDialog(
    { subject: !revoked, surfaceOpen: true },
    confirmAct,
    confirmFailure(FAILURE_SURFACE.MCP_CLIENT_REVOKE),
  );

  return confirm;
}

function ClientRow({
  client,
  revoked,
  arrived,
  onRevoked,
  onRefused,
}: {
  client: McpClient;
  revoked: boolean;
  arrived: boolean;
  onRevoked: (client: McpClient) => void;
  onRefused: (client: McpClient) => void;
}): React.JSX.Element {
  const name = mcpClientName(client);

  const confirm = useMcpClientRevoke(
    client.clientId,
    mcpClientRevokeRefused(name),
    () => onRevoked(client),
    revoked,
    () => onRefused(client),
  );

  const named = client.name !== null;

  return (
    <>
      <MenuRow
        thing={name}
        actions={
          revoked
            ? []
            : [
                {
                  label: PAGE_LINE.DISCONNECT,
                  danger: true,
                  onSelect: confirm.ask,
                },
              ]
        }
        row={{
          leading: <SettingsRowMark>{clientMark(client)}</SettingsRowMark>,
          label: <ReplayWords masked={named}>{name}</ReplayWords>,
          description: revoked ? PAGE_LINE.REVOKED : <ClientLine client={client} />,
          landed: arrived,
        }}
      />
      <ConfirmDialog
        open
        confirm={confirm}
        question={{
          ...mcpClientRevokeQuestion(name),
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
          replayUnmasked: true,
          titleReplayMasked: named,
          bodyReplayMasked: named,
        }}
      />
    </>
  );
}

function shownClients(
  listed: readonly McpClient[],
  revoked: ReadonlyMap<string, McpClient>,
): readonly McpClient[] {
  const standing = listedMcpClients(listed).filter((client) => !revoked.has(client.clientId));

  return [...standing, ...revoked.values()].toSorted(
    (one, other) => (other.allowedAt ?? 0) - (one.allowedAt ?? 0),
  );
}

function ConnectSteps({
  step,
  serverUrl,
  waiting,
}: {
  step: ConnectStep;
  serverUrl: string;
  waiting: boolean;
}): React.JSX.Element {
  const openLink = useOpenLink();
  const installUrl = step.install?.url(serverUrl);
  const copied = step.command?.(serverUrl) ?? (step.address === true ? serverUrl : undefined);

  return (
    <SettingsBlock>
      <OutsideSteps waiting={waiting ? connectWaiting(step) : undefined}>
        <Step number={1} title={step.first} state={STEP_STATE.CURRENT}>
          {step.install === undefined || installUrl === undefined ? null : (
            <OutsideLink href={installUrl} open={openLink}>
              {step.install.label}
            </OutsideLink>
          )}
          {copied === undefined ? null : (
            <CopyField
              label={step.command === undefined ? PAGE_LINE.SERVER : `${step.name} command`}
              value={copied}
              what={step.command === undefined ? "URL" : "command"}
              copy={copyThroughShell}
              width={COPY_FIELD_WIDTH.FULL}
              prompt={step.command === undefined ? COPY_FIELD_PROMPT.NONE : COPY_FIELD_PROMPT.SHELL}
            />
          )}
        </Step>
        <Step number={2} title={step.inAgent} state={STEP_STATE.CURRENT}>
          {step.note === undefined ? null : (
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {step.note}
            </Text>
          )}
        </Step>
      </OutsideSteps>
    </SettingsBlock>
  );
}

function connectWaiting(step: ConnectStep): string {
  return step === CONNECT_STEPS[CONNECT_AGENT.OTHER]
    ? "Waiting for an agent to connect"
    : `Waiting for ${step.name} to connect`;
}

function ConnectRows({
  serverUrl,
  arrived,
}: {
  serverUrl: string;
  arrived: McpClient | undefined;
}): React.JSX.Element {
  const [agent, setAgent] = useState<ConnectAgent>(CONNECT_AGENT.CLAUDE_CODE);

  return (
    <>
      <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.MCP_CONNECT)}>
        <SettingsRow
          label={PAGE_LINE.CONNECT}
          below={() => (
            <ChoiceBar
              label={PAGE_LINE.AGENT}
              items={Object.values(CONNECT_AGENT).map((each) => ({
                value: each,
                label: CONNECT_STEPS[each].name,
                icon: CONNECT_STEPS[each].mark,
              }))}
              value={agent}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              size={CHOICE_BAR_SIZE.COMPACT}
              onChange={setAgent}
            />
          )}
        />
      </div>
      <ConnectSteps
        step={CONNECT_STEPS[agent]}
        serverUrl={serverUrl}
        waiting={arrived === undefined}
      />
      {arrived === undefined ? null : (
        <SettingsLine>
          <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN}>
            <ReplayWords masked={arrived.name !== null}>{mcpClientName(arrived)}</ReplayWords> is
            connected.
          </SettingsRowStateLine>
        </SettingsLine>
      )}
    </>
  );
}

export function McpSection(): React.JSX.Element {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const read = useQuery(mcpClientsQuery(accountId));
  const retry = useMutation(mcpClientsRetryMutation());
  const rows = read.data;
  const [revoked, setRevoked] = useState<ReadonlyMap<string, McpClient>>(new Map());
  const [known, setKnown] = useState<ReadonlySet<string> | undefined>(undefined);

  if (rows !== undefined && known === undefined) {
    setKnown(new Set(rows.clients.map((client) => client.clientId)));
  }

  if (rows === undefined && !read.isError) {
    return (
      <SettingsSectionsSkeleton
        label={loadingWords("the connected agents")}
        sections={SECTIONS_SKELETON}
      />
    );
  }

  const shown = rows === undefined ? [] : shownClients(rows.clients, revoked);

  const isNew = (client: McpClient) =>
    known !== undefined && !known.has(client.clientId) && !revoked.has(client.clientId);

  return (
    <SettingsSection {...settingsSectionHead(SECTION_HEAD.MCP_CLIENTS)} caption={SECTION.CAPTION}>
      {rows === undefined ? (
        <ReadFailed
          line={PAGE_LINE.READ_FAILED}
          surface={FAILURE_SURFACE.MCP_CLIENTS_READ}
          error={read.error}
          onRetry={() => retry.mutate()}
        />
      ) : (
        <>
          {shown.length === 0 ? (
            <SettingsLine>{PAGE_LINE.NONE}</SettingsLine>
          ) : (
            shown.map((client) => (
              <ClientRow
                key={client.clientId}
                client={client}
                revoked={revoked.has(client.clientId)}
                arrived={isNew(client)}
                onRevoked={(gone) =>
                  setRevoked((before) => new Map(before).set(gone.clientId, gone))
                }
                onRefused={(back) =>
                  setRevoked((before) => {
                    const left = new Map(before);
                    left.delete(back.clientId);

                    return left;
                  })
                }
              />
            ))
          )}
          <ConnectRows serverUrl={rows.serverUrl} arrived={shown.find(isNew)} />
        </>
      )}
    </SettingsSection>
  );
}
