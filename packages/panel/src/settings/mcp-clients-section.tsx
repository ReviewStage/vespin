import { signedInAccountId } from "@repo/credentials/snapshot";
import type { McpClient } from "@repo/features/mcp-client-wire";
import {
  listedMcpClients,
  MCP_CLIENTS_WORDS,
  mcpClientName,
  mcpClientRevokeQuestion,
  mcpClientRevokeRefused,
} from "@repo/features/mcp-clients-words";
import {
  CONNECT_STEP,
  grantedSince,
  type McpGrants,
  mcpGrantsOf,
} from "@repo/features/mcp-connect-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { CONNECT_AGENT, CONNECT_APP_NAME, type ConnectAgent } from "@repo/features/write-via";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { mcpClientsQuery, useTransportLiveRead } from "@repo/host/react";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  ALIGN,
  Badge,
  BUTTON_VARIANT,
  Button,
  ButtonLink,
  CONFIRM_LOSS,
  COPY_FIELD_PROMPT,
  COPY_FIELD_WIDTH,
  ConfirmDialog,
  CopyField,
  GAP,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_SKELETON_CONTROL,
  SettingsLine,
  SettingsRow,
  SettingsRowMark,
  SettingsSection,
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useConfirmDialog,
  useMenu,
} from "@repo/ui";
import { GLYPH, PlusIcon } from "@repo/ui/icons";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { appMark } from "../app-marks.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { ActionMenu } from "../desktop/action-menu.js";
import { confirmFailure } from "../failure-report.js";
import { linkPressOf, useOpenLink } from "../tasks/use-open-link.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { SECTION as SECTION_HEAD, settingsSectionHead } from "./settings-sections.js";

const PAGE_LINE = {
  READ_FAILED: MCP_CLIENTS_WORDS.READ_FAILED,
  NONE: MCP_CLIENTS_WORDS.NONE,
  UNNAMED: MCP_CLIENTS_WORDS.UNNAMED,
  CONNECTED: "Connected apps",
  CONNECT: "Connect",
  CONNECT_APP: MCP_CLIENTS_WORDS.CONNECT_APP,
  CANCEL: "Cancel",
  SERVER: MCP_CLIENTS_WORDS.SERVER,
  DISCONNECT: MCP_CLIENTS_WORDS.DISCONNECT,
  DISCONNECTED: MCP_CLIENTS_WORDS.DISCONNECTED,
} as const;

const SECTIONS_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  {
    headed: true,
    rows: [
      { described: false, controls: [SETTINGS_SKELETON_CONTROL.BUTTON] },
      { described: false, controls: [], end: [SETTINGS_SKELETON_CONTROL.MORE] },
    ],
  },
];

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

    return Promise.resolve(ANSWER_ACCEPTED);
  };

  const confirmAct = useConfirmAct(revoking, {
    send: revoke,
    answered: (answer): ActionResult =>
      "failure" in answer ? refused : { status: ACTION_RESULT_STATUS.ACCEPTED },
    failed: () => refused,
  });

  const confirm = useConfirmDialog(confirmAct, confirmFailure(FAILURE_SURFACE.MCP_CLIENT_REVOKE), {
    subject: !revoked,
  });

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
                  icon: <GLYPH.DISCONNECT />,
                  danger: true,
                  onSelect: confirm.ask,
                },
              ]
        }
        row={{
          leading: <SettingsRowMark>{appMark(client.name)}</SettingsRowMark>,
          label: <ReplayWords masked={named}>{name}</ReplayWords>,
          adornment: revoked ? <Badge>{PAGE_LINE.DISCONNECTED}</Badge> : undefined,
          landed: arrived,
        }}
      />
      <ConfirmDialog
        open
        confirm={confirm}
        question={{
          ...mcpClientRevokeQuestion(name),
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
          titleReplayMasked: named,
          bodyReplayMasked: named,
        }}
      />
    </>
  );
}

function shownClients(listed: readonly McpClient[], revoked: ReadonlyMap<string, McpClient>) {
  const disconnected = new Map(revoked);
  const connected: McpClient[] = [];

  for (const client of listedMcpClients(listed)) {
    if (revoked.get(client.clientId)?.allowedAt === client.allowedAt) continue;

    disconnected.delete(client.clientId);
    connected.push(client);
  }

  const shown = [...connected, ...disconnected.values()].toSorted(
    (one, other) => (other.allowedAt ?? 0) - (one.allowedAt ?? 0),
  );

  return { shown, disconnected };
}

function ConnectBody({
  agent,
  serverUrl,
}: {
  agent: ConnectAgent;
  serverUrl: string;
}): React.JSX.Element {
  const openLink = useOpenLink();
  const step = CONNECT_STEP[agent];

  return (
    <Stack gap={GAP.CONTROL} align={ALIGN.START}>
      {"install" in step ? (
        <ButtonLink
          variant={BUTTON_VARIANT.OUTLINE}
          href={step.install.url(serverUrl)}
          onClick={linkPressOf(openLink, step.install.url(serverUrl))}
        >
          {step.install.label}
        </ButtonLink>
      ) : "command" in step ? (
        <CopyField
          label={`${CONNECT_APP_NAME[agent]} command`}
          value={step.command(serverUrl)}
          what="command"
          copy={copyThroughShell}
          width={COPY_FIELD_WIDTH.FULL}
          prompt={COPY_FIELD_PROMPT.SHELL}
        />
      ) : (
        <CopyField
          label={PAGE_LINE.SERVER}
          value={serverUrl}
          what="URL"
          copy={copyThroughShell}
          width={COPY_FIELD_WIDTH.FULL}
        />
      )}
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {step.next}
      </Text>
    </Stack>
  );
}

interface Connecting {
  readonly agent: ConnectAgent;
  readonly listed: McpGrants;
}

function ConnectRows({
  serverUrl,
  clients,
}: {
  serverUrl: string;
  clients: readonly McpClient[];
}): React.JSX.Element {
  const menu = useMenu(true);
  const press = useRef<HTMLButtonElement | null>(null);
  const [connecting, setConnecting] = useState<Connecting | undefined>(undefined);

  if (connecting !== undefined && grantedSince(connecting.listed, clients)) {
    setConnecting(undefined);
  }

  const agent = connecting?.agent;

  const connect = (picked: ConnectAgent) =>
    setConnecting({ agent: picked, listed: mcpGrantsOf(clients) });

  const cancel = () => {
    setConnecting(undefined);
    press.current?.focus();
  };

  return (
    <>
      <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.MCP_CONNECT)}>
        <SettingsRow label={PAGE_LINE.CONNECTED} controls={SETTINGS_ROW_CONTROLS.BESIDE}>
          {() => (
            <Button
              ref={press}
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<PlusIcon />}
              label={PAGE_LINE.CONNECT_APP}
              {...menu.trigger()}
            >
              {PAGE_LINE.CONNECT}
            </Button>
          )}
        </SettingsRow>
      </div>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={PAGE_LINE.CONNECT_APP}
          menu={menu.drawn}
          groups={[
            Object.values(CONNECT_AGENT).map((each) => ({
              label: CONNECT_APP_NAME[each],
              icon: appMark(CONNECT_APP_NAME[each]),
              onSelect: () => connect(each),
            })),
          ]}
          onClose={menu.close}
        />
      )}
      {agent === undefined ? null : (
        <SettingsRow
          leading={<SettingsRowMark>{appMark(CONNECT_APP_NAME[agent])}</SettingsRowMark>}
          label={CONNECT_APP_NAME[agent]}
          controls={SETTINGS_ROW_CONTROLS.BESIDE}
          below={() => <ConnectBody agent={agent} serverUrl={serverUrl} />}
        >
          {() => (
            <Button variant={BUTTON_VARIANT.QUIET} onClick={cancel}>
              {PAGE_LINE.CANCEL}
            </Button>
          )}
        </SettingsRow>
      )}
    </>
  );
}

export function McpSection(): React.JSX.Element {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const { held, retry } = useTransportLiveRead(mcpClientsQuery(accountId));
  const rows = heldValue(held);
  const [revoked, setRevoked] = useState<ReadonlyMap<string, McpClient>>(new Map());
  const [known, setKnown] = useState<McpGrants | undefined>(undefined);

  if (rows !== undefined && known === undefined) {
    setKnown(mcpGrantsOf(rows.clients));
  }

  if (rows === undefined && held.standing !== HELD_STANDING.NEVER_FAILED) {
    return (
      <SettingsSectionsSkeleton
        label={loadingWords("the connected agents")}
        sections={SECTIONS_SKELETON}
      />
    );
  }

  const { shown, disconnected } = shownClients(rows?.clients ?? [], revoked);

  if (disconnected.size !== revoked.size) setRevoked(disconnected);

  const isNew = (client: McpClient) =>
    known !== undefined &&
    known.get(client.clientId) !== client.allowedAt &&
    !disconnected.has(client.clientId);

  return (
    <SettingsSection {...settingsSectionHead(SECTION_HEAD.MCP_CLIENTS)}>
      {rows === undefined ? (
        <ReadFailed
          line={PAGE_LINE.READ_FAILED}
          surface={FAILURE_SURFACE.MCP_CLIENTS_READ}
          error={held}
          onRetry={retry}
        />
      ) : (
        <>
          <ConnectRows serverUrl={rows.serverUrl} clients={shown} />
          {shown.length === 0 ? (
            <SettingsLine>{PAGE_LINE.NONE}</SettingsLine>
          ) : (
            shown.map((client) => (
              <ClientRow
                key={client.clientId}
                client={client}
                revoked={disconnected.has(client.clientId)}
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
        </>
      )}
    </SettingsSection>
  );
}
