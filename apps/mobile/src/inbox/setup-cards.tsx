import type { CustomMcpSetupProposal } from "@repo/features/custom-mcp-wire";
import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import type { InboxItem } from "@repo/features/inbox-wire";
import { INBOX_REPLY, SETUP_CARD } from "@repo/features/inbox-wire";
import {
  INTEGRATION_NAME,
  INTEGRATION_STATUS,
  type IntegrationAccount,
  type IntegrationProvider,
  integrationAccountLabel,
} from "@repo/features/integration-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import {
  customMcpSetupCard,
  customMcpSetupOf,
  SETUP_ACT,
  SETUP_CARD_WORDS,
  SETUP_PRESS,
  SETUP_STANDING,
  type SetupAsked,
  type SetupCardView,
  setupActPrimary,
  setupAskCard,
  setupItemAsked,
  setupManagerFace,
  setupManagerId,
  setupPressedCard,
  setupResultCard,
} from "@repo/features/setup-card-model";
import { PROPOSAL_SETUP_KEY } from "@repo/features/setup-proposal-wire";
import { SETUP_RESULT, type SetupResult } from "@repo/features/tool-call-model";
import { ACT_KIND } from "@repo/host/acts";
import { APP_SETTING_SCHEMA, isPermissionMode } from "@repo/settings";
import {
  isPreferenceSettingKey,
  settingActLabel,
  settingPlaceOf,
  settingValueLabel,
} from "@repo/settings/setting-tiers";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  GLYPH,
  PERMISSION_MODE_GLYPH,
  SetupCard,
  type SetupCardAct,
  type SetupCardMark,
} from "@repo/ui-native";
import { actionRefused } from "@repo/wire";
import { useRouter } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useCustomMcpServers, useCustomMcpWrites } from "../integrations/use-custom-mcp-servers.js";
import {
  type IntegrationStatuses,
  useIntegrationStatuses,
} from "../integrations/use-integration-statuses.js";
import { connectWrite } from "../integrations/use-integrations-page.js";
import { openInSafari } from "../open-link.js";
import { heldNote } from "../refusal-place.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { phonePage } from "../settings-pages.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useWrite } from "../use-write.js";
import { proposalEditRoute, proposedCustomMcpRoute } from "./proposal-edit-route.js";
import type { InboxThreadHeld } from "./use-inbox.js";
import { useInboxThread } from "./use-inbox.js";
import { useSetupSettings } from "./use-setup-settings.js";
import { type ThreadAnswer, useThreadAnswer } from "./use-thread-answer.js";

const SETUP_WORDS = { valueLabel: settingValueLabel, actLabel: settingActLabel };

const MUTED: ReadonlySet<SetupCardView["standing"]> = new Set([
  SETUP_STANDING.DECLINED,
  SETUP_STANDING.CLOSED,
]);

const ACCOUNT_PART = " · ";

function newestConnected(
  statuses: IntegrationStatuses,
  provider: IntegrationProvider | undefined,
): IntegrationAccount | undefined {
  return provider === undefined
    ? undefined
    : statuses
        .accountsOf(provider)
        .findLast((account) => account.status === INTEGRATION_STATUS.CONNECTED);
}

function markOf(
  view: SetupCardView,
  mac: boolean,
  managerFace: ManagerFace | undefined,
): SetupCardMark {
  if (view.provider !== undefined) return { provider: view.provider };

  if (view.key === PROPOSAL_SETUP_KEY.AUTOMATION) return { glyph: GLYPH.AUTOMATION };

  if (view.key === PROPOSAL_SETUP_KEY.MANAGER) {
    const face = setupManagerFace(view, managerFace);

    return face === undefined ? { glyph: GLYPH.MANAGER } : { face };
  }

  if (view.key === APP_SETTING_SCHEMA.workingStyle.field) return { glyph: GLYPH.MANAGER };

  if (mac) return { glyph: GLYPH.MAC };

  if (view.key === APP_SETTING_SCHEMA.agentPermissionMode.field && isPermissionMode(view.to)) {
    return { glyph: PERMISSION_MODE_GLYPH[view.to] };
  }

  if (view.key === SETTINGS_SEARCH_ROW.MACHINE_COMMANDS) return { glyph: GLYPH.TERMINAL };

  if (view.key === SETTINGS_SEARCH_ROW.AGENT_MODEL) return { glyph: GLYPH.MODELS };
  const page = settingPlaceOf(view.key)?.link.page;

  return { glyph: (page && phonePage(page)?.symbol) ?? GLYPH.SETTINGS };
}

function useSetupDoors(provider: IntegrationProvider | undefined) {
  const acts = useHostActs();
  const write = useWrite();
  const router = useRouter();
  const statuses = useIntegrationStatuses(provider !== undefined);

  const settingsOf = useSetupSettings();

  const account = newestConnected(statuses, provider);

  const connect = (connecting: IntegrationProvider) =>
    void connectWrite(
      { acts, write, statuses },
      {
        provider: connecting,
        connection: connecting,
        name: INTEGRATION_NAME[connecting],
        anew: false,
      },
    );

  const undo = (result: SetupResult) => {
    const { key } = result;

    if (result.kind !== SETUP_RESULT.DONE || !isPreferenceSettingKey(key)) return undefined;

    return () =>
      void write(() => acts[ACT_KIND.SETTING_UPDATE]({ field: key, value: result.change.from }), {
        refused: actionRefused,
      });
  };

  return {
    account: account === undefined ? undefined : integrationAccountLabel(account),
    settingsOf,
    connect,
    undo,
    openDownload: () => openInSafari(DESKTOP_DOWNLOAD_URL),
    openMachines: () => router.push(SETTINGS_ROUTE.MACHINES),
  };
}

function DrawnSetupCard({
  view,
  mark,
  onAct,
  onEdit,
  onSettings,
  onDismiss,
  note,
  pending,
}: {
  readonly view: SetupCardView;
  readonly mark: SetupCardMark;
  readonly onAct: (() => void) | undefined;
  readonly onEdit?: (() => void) | undefined;
  readonly onSettings: (() => void) | undefined;
  readonly onDismiss: (() => void) | undefined;
  readonly note?: string | undefined;
  readonly pending?: boolean | undefined;
}) {
  const act: SetupCardAct | undefined =
    view.actLabel === undefined || onAct === undefined
      ? undefined
      : {
          label: view.actLabel,
          primary: setupActPrimary(view),
          quiet: view.quiet,
          disabled: pending === true,
          onPress: onAct,
        };

  const edit: SetupCardAct | undefined =
    act === undefined || onEdit === undefined
      ? undefined
      : { label: SETUP_CARD_WORDS.EDIT, quiet: true, disabled: pending === true, onPress: onEdit };

  return (
    <SetupCard
      mark={mark}
      title={
        view.account === undefined ? view.title : `${view.title}${ACCOUNT_PART}${view.account}`
      }
      lines={view.detail === undefined ? [] : [{ text: view.detail }]}
      settled={MUTED.has(view.standing)}
      act={act}
      edit={edit}
      onSettings={view.gear ? onSettings : undefined}
      onDismiss={view.dismissable ? onDismiss : undefined}
      note={note}
    />
  );
}

function answeringOf(asked: SetupAsked, answer: ThreadAnswer): boolean {
  return (
    asked.reply === undefined && asked.messageId !== undefined && answer.answering(asked.messageId)
  );
}

interface SetupAskCardProps {
  readonly item: InboxItem;
  readonly answer: ThreadAnswer | undefined;
}

export function SetupAskCard({ item, answer }: SetupAskCardProps): ReactNode {
  const asked = setupItemAsked(item);
  const proposal = asked === undefined ? undefined : customMcpSetupOf(asked.ask);

  return asked === undefined || proposal === undefined ? (
    <PlainSetupAskCard item={item} answer={answer} />
  ) : (
    <CustomMcpAskCard item={item} answer={answer} asked={asked} proposal={proposal} />
  );
}

function useCustomMcpSignIn(name: string, workspaceId: string | undefined) {
  const writes = useCustomMcpWrites(workspaceId);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [held] = useState(() => heldNote(setRefusal));
  useEffect(() => {
    held.hold();

    return held.letGo;
  }, [held]);

  return {
    busy,
    refusal,
    signIn: () => {
      setBusy(true);
      setRefusal(undefined);
      void writes.signIn(name, held.inPlace).finally(() => setBusy(false));
    },
  };
}

function CustomMcpAskCard({
  item,
  answer,
  asked,
  proposal,
}: SetupAskCardProps & {
  readonly asked: SetupAsked;
  readonly proposal: CustomMcpSetupProposal;
}) {
  const router = useRouter();
  const settingsOf = useSetupSettings();
  const own = answer?.readers === true ? answer : undefined;
  const workspaceId = own?.workspaceId;
  const servers = useCustomMcpServers(workspaceId).data?.servers;
  const { busy, refusal, signIn } = useCustomMcpSignIn(proposal.name, workspaceId);
  const pending = own !== undefined && answeringOf(asked, own);

  const view = customMcpSetupCard(
    asked,
    proposal,
    servers,
    pending ? { kind: SETUP_PRESS.PENDING } : undefined,
  );

  const signsIn = view.act === SETUP_ACT.SIGN_IN;

  const onSettings = settingsOf({
    key: asked.ask.key,
    destination: {
      page: SETTINGS_VIEW.CONNECTED_ACCOUNTS,
      anchor: SETTINGS_SEARCH_ROW.CUSTOM_MCP_SERVERS,
      ...(answer === undefined ? undefined : { workspaceId: answer.workspaceId }),
    },
  });

  if (own === undefined) {
    return (
      <DrawnSetupCard
        view={view}
        mark={{ glyph: GLYPH.MCP_SERVER }}
        onAct={undefined}
        onSettings={onSettings}
        onDismiss={undefined}
      />
    );
  }

  return (
    <DrawnSetupCard
      view={view}
      mark={{ glyph: GLYPH.MCP_SERVER }}
      onAct={signsIn ? signIn : () => router.push(proposedCustomMcpRoute(item.id))}
      onSettings={onSettings}
      onDismiss={
        pending
          ? undefined
          : () => void own.sendAnswer({ ...EMPTY_INBOX_DRAFT, press: INBOX_REPLY.DECLINED })
      }
      note={own.note ?? (signsIn ? refusal : undefined)}
      pending={pending || busy}
    />
  );
}

function PlainSetupAskCard({ item, answer }: SetupAskCardProps): ReactNode {
  const asked = setupItemAsked(item);
  const provider = asked === undefined ? undefined : setupAskCard(asked.ask, asked.reply).provider;
  const doors = useSetupDoors(provider);
  const router = useRouter();
  const manager = useAgentRow(asked === undefined ? undefined : setupManagerId(asked.ask));

  if (asked === undefined) return null;

  const pending = answer !== undefined && answeringOf(asked, answer);

  const view = setupPressedCard(asked, pending ? { kind: SETUP_PRESS.PENDING } : undefined, {
    ...SETUP_WORDS,
    account: doors.account,
  });

  const mac = asked.ask.card === SETUP_CARD.MAC;
  const settings = mac ? doors.openMachines : doors.settingsOf(asked.ask);
  const connecting = view.provider;

  const reply = (press: typeof INBOX_REPLY.APPROVED | typeof INBOX_REPLY.DECLINED) =>
    answer === undefined
      ? undefined
      : () => void answer.sendAnswer({ ...EMPTY_INBOX_DRAFT, press });

  const onAct = (() => {
    switch (view.act) {
      case SETUP_ACT.CONNECT:
        return connecting === undefined ? undefined : () => doors.connect(connecting);
      case SETUP_ACT.DOWNLOAD:
        return doors.openDownload;
      case SETUP_ACT.CHANGE:
      case SETUP_ACT.INSTALL:
      case SETUP_ACT.REMOVE:
      case SETUP_ACT.REVOKE:
      case SETUP_ACT.DISCONNECT:
      case SETUP_ACT.INVITE:
      case SETUP_ACT.CANCEL:
      case SETUP_ACT.CREATE:
        return reply(INBOX_REPLY.APPROVED);
      case SETUP_ACT.OPEN_SETTINGS:
        return settings;
      case SETUP_ACT.UNDO:
      case SETUP_ACT.SET_UP:
      case SETUP_ACT.SIGN_IN:
      case undefined:
        return undefined;
    }
  })();

  const editRoute =
    view.proposal === undefined || answer === undefined
      ? undefined
      : proposalEditRoute(view.proposal.kind, item.id);

  return (
    <DrawnSetupCard
      view={view}
      mark={markOf(view, mac, manager?.face)}
      onAct={onAct}
      onEdit={editRoute === undefined ? undefined : () => router.push(editRoute)}
      onSettings={settings}
      onDismiss={pending ? undefined : reply(INBOX_REPLY.DECLINED)}
      note={answer?.note}
      pending={pending}
    />
  );
}

function AnsweredSetupCard({
  listed,
  readerId,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
}) {
  const answer = useThreadAnswer({ ...listed, glance: true }, readerId);

  return <SetupAskCard item={listed.item} answer={answer} />;
}

export function SetupItemCard({
  itemId,
  item,
}: {
  readonly itemId: string;
  readonly item: InboxItem;
}) {
  const { listed, readerId } = useInboxThread(itemId);

  return listed === undefined ? (
    <SetupAskCard item={item} answer={undefined} />
  ) : (
    <AnsweredSetupCard listed={listed} readerId={readerId} />
  );
}

function SetupResultCard({ result }: { readonly result: SetupResult }) {
  const doors = useSetupDoors(undefined);
  const view = setupResultCard(result, SETUP_WORDS);

  return (
    <DrawnSetupCard
      view={view}
      mark={markOf(view, false, undefined)}
      onAct={doors.undo(result)}
      onSettings={doors.settingsOf(result)}
      onDismiss={undefined}
    />
  );
}

export function drawSetupResult(result: SetupResult): ReactNode {
  return <SetupResultCard result={result} />;
}
