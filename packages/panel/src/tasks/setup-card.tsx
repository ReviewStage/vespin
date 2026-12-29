import { AGENT_PART, type AgentPart } from "@repo/features/agent-parts";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import {
  INBOX_REPLY,
  type InboxItem,
  type InboxReplyKind,
  inboxWaitsOn,
  type SetupDestination,
} from "@repo/features/inbox-wire";
import { SKILL_SETUP_KEY } from "@repo/features/installed-skill-wire";
import {
  INTEGRATION_REFUSED,
  INTEGRATION_ROW_WORDS,
} from "@repo/features/integration-settings-words";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  integrationProviderFromWire,
} from "@repo/features/integration-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import {
  SETUP_ACT,
  SETUP_CARD_WORDS,
  SETUP_NAMED,
  SETUP_PRESS,
  SETUP_STANDING,
  type SetupAsked,
  type SetupCardView,
  type SetupNamed,
  type SetupPress,
  setupActPrimary,
  setupManagerFace,
  setupManagerId,
  setupManagerLock,
  setupPressedCard,
  setupResultCard,
} from "@repo/features/setup-card-model";
import { PROPOSAL_SETUP_KEY } from "@repo/features/setup-proposal-wire";
import { SETUP_RESULT, setupResultOf } from "@repo/features/tool-call-model";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import {
  APP_SETTING_SCHEMA,
  isPermissionMode,
  type SettingsRowsInput,
  settingFieldForId,
  settingIdVisible,
} from "@repo/settings";
import {
  isPreferenceSettingKey,
  settingActLabel,
  settingValueLabel,
  setupPlaceOf,
} from "@repo/settings/setting-tiers";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { SETTINGS_VIEW, type SettingsView, settingsViewNamed } from "@repo/settings/settings-views";
import { pressesSetup, setupRoleOf } from "@repo/settings/setup-reach";
import { appSettingsView } from "@repo/settings/wire";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonVariant,
  INLINE_REF_LOOK,
  INLINE_REF_NAME,
  InlineRef,
  ProviderMark,
  QuietWords,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Fragment, type ReactNode, useState } from "react";
import { type SettingWrite, settingMutation } from "../act-mutations.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { GRANT_OUTCOME, type GrantOutcome, useIntegrationGrant } from "../integration-grant.js";
import { type IntegrationStatuses, useIntegrationStatuses } from "../integration-statuses.js";
import { installedSkillsQuery } from "../live-reads.js";
import { MacDownloadLink } from "../mac-download-link.js";
import { useOpenSettings } from "../open-settings.js";
import { useProposalEdit } from "../proposal-edit.js";
import { settingsPageOf } from "../settings/pages.js";
import { settingsRowsInput } from "../settings/settings-rows.js";
import { landOnSettingsRow } from "../settings-search.js";
import { SetupCard } from "../setup-card.js";
import {
  memoizedSelect,
  selectAccount,
  selectRun,
  selectWorkspaces,
  useAppStateSlice,
} from "../use-app-state.js";
import { MODE_GLYPH } from "./agent-approvals.js";
import type { InboxNote } from "./inbox-model.js";
import { linkChip } from "./mention-chip.js";
import { useOpenSkillFile } from "./open-skill-file.js";
import { PrivateName } from "./private-name.js";
import {
  type InstalledSkillChip,
  installedSkillChips,
  type SkillInstallCard,
  skillInstallCard,
} from "./skill-install-card.js";
import { SkillRef } from "./skill-ref.js";
import { ManagerGlyph } from "./tab-look.js";
import { useMentionDoors } from "./task-mentions.js";
import { useAgentFace } from "./use-known-names.js";
import type { TaskInboxControl } from "./use-task-inbox.js";

const SETUP_WORDS = { valueLabel: settingValueLabel, actLabel: settingActLabel } as const;

const SETTLED: ReadonlySet<string> = new Set([
  SETUP_STANDING.CONNECTED,
  SETUP_STANDING.APPLIED,
  SETUP_STANDING.DONE,
]);

const SETUP_KEY_PAGE: ReadonlyMap<string, SettingsView> = new Map([
  [SKILL_SETUP_KEY.INSTALL_PERSONAL, SETTINGS_VIEW.SKILLS],
  [SKILL_SETUP_KEY.INSTALL_WORKSPACE, SETTINGS_VIEW.SKILLS],
  [SKILL_SETUP_KEY.REMOVE, SETTINGS_VIEW.SKILLS],
  [WORKSPACE_SETUP_KEY.MEMBER_REMOVE, SETTINGS_VIEW.WORKSPACE],
  [WORKSPACE_SETUP_KEY.MEMBER_ROLE, SETTINGS_VIEW.WORKSPACE],
  [WORKSPACE_SETUP_KEY.INVITE, SETTINGS_VIEW.WORKSPACE],
  [WORKSPACE_SETUP_KEY.INVITATION_CANCEL, SETTINGS_VIEW.WORKSPACE],
  [WORKSPACE_SETUP_KEY.INTEGRATION_DISCONNECT, SETTINGS_VIEW.CONNECTED_ACCOUNTS],
  [WORKSPACE_SETUP_KEY.SENTRY_DISCONNECT, SETTINGS_VIEW.CONNECTED_ACCOUNTS],
  [WORKSPACE_SETUP_KEY.VARIABLE_DELETE, SETTINGS_VIEW.ENVIRONMENT],
  [WORKSPACE_SETUP_KEY.MCP_SERVER_DELETE, SETTINGS_VIEW.CONNECTED_ACCOUNTS],
  [WORKSPACE_SETUP_KEY.MCP_CLIENT_REVOKE, SETTINGS_VIEW.MCP],
  [WORKSPACE_SETUP_KEY.REPOSITORY_PIN, SETTINGS_VIEW.CONNECTED_ACCOUNTS],
  [WORKSPACE_SETUP_KEY.APP_REPOSITORY, SETTINGS_VIEW.CONNECTED_ACCOUNTS],
  [WORKSPACE_SETUP_KEY.TOKEN_REPOSITORY, SETTINGS_VIEW.CONNECTED_ACCOUNTS],
  [WORKSPACE_SETUP_KEY.SLACK_CHANNEL, SETTINGS_VIEW.CONNECTED_ACCOUNTS],
]);

const SETUP_KEY_APP: ReadonlyMap<string, IntegrationProvider> = new Map([
  [WORKSPACE_SETUP_KEY.SENTRY_DISCONNECT, INTEGRATION_PROVIDER.SENTRY],
  [WORKSPACE_SETUP_KEY.REPOSITORY_PIN, INTEGRATION_PROVIDER.GITHUB],
  [WORKSPACE_SETUP_KEY.APP_REPOSITORY, INTEGRATION_PROVIDER.GITHUB],
  [WORKSPACE_SETUP_KEY.TOKEN_REPOSITORY, INTEGRATION_PROVIDER.GITHUB],
]);

interface SetupDestined {
  readonly key: string;
  readonly destination?: SetupDestination | undefined;
}

interface SetupDoors {
  readonly onAct?: (() => void) | undefined;
  readonly onEdit?: (() => void) | undefined;
  readonly onDismiss?: (() => void) | undefined;
  readonly busy: boolean;
}

function connectedAccount(
  statuses: IntegrationStatuses,
  provider: IntegrationProvider | undefined,
): string | undefined {
  if (provider === undefined) return undefined;

  return statuses
    .accountsOf(provider)
    .find((account) => account.status === INTEGRATION_STATUS.CONNECTED)?.label;
}

const selectSettingsVisibility = memoizedSelect(
  (state) => [state.settings, selectAccount(state), selectRun(state).capabilities],
  (settings, account, capabilities) =>
    settingsRowsInput({
      settings: settings === undefined ? undefined : appSettingsView(settings),
      account,
      capabilities,
    }),
);

function rowDrawn(anchor: string | undefined, view: SettingsRowsInput | undefined): boolean {
  if (anchor === undefined) return false;

  if (settingFieldForId(anchor) === undefined) return true;

  return view !== undefined && settingIdVisible(anchor, view);
}

function setupPageOf(asked: SetupDestined): SettingsView | undefined {
  return (
    setupPlaceOf(asked)?.link.page ?? settingsViewNamed(asked.key) ?? SETUP_KEY_PAGE.get(asked.key)
  );
}

function useGear(asked: SetupDestined): (() => void) | undefined {
  const openSettings = useOpenSettings();
  const view = useAppStateSlice(selectSettingsVisibility);
  const workspaces = useAppStateSlice(selectWorkspaces);
  const place = setupPlaceOf(asked);
  const page = setupPageOf(asked);
  const workspaceId = place?.link.workspaceId;

  if (workspaceId !== undefined && !workspaces?.some((each) => each.id === workspaceId)) {
    return undefined;
  }

  if (place !== undefined) {
    const { anchor } = place;
    const drawn = rowDrawn(anchor, view);

    return () => {
      openSettings(place.link);

      if (drawn && anchor !== undefined) landOnSettingsRow(anchor);
    };
  }

  if (page === undefined) return undefined;
  const sub = SETUP_KEY_APP.get(asked.key);

  return () => openSettings({ page, ...(sub === undefined ? undefined : { sub }) });
}

function leadingOf(
  card: SetupCardView,
  destination: SetupDestination | undefined,
  managerFace: ManagerFace | undefined,
): ReactNode {
  if (card.provider !== undefined) return <ProviderMark provider={card.provider} />;

  if (card.standing === SETUP_STANDING.CANT) return <GLYPH.FAILED />;

  if (card.act === SETUP_ACT.DOWNLOAD) return <GLYPH.DESKTOP />;

  if (card.key === PROPOSAL_SETUP_KEY.AUTOMATION)
    return <EntityGlyph kind={ENTITY_KIND.AUTOMATION} />;

  if (card.key === PROPOSAL_SETUP_KEY.MANAGER) {
    const face = setupManagerFace(card, managerFace);

    return face === undefined ? <GLYPH.MANAGER /> : <ManagerGlyph face={face} status={undefined} />;
  }

  if (card.key === APP_SETTING_SCHEMA.workingStyle.field) return <GLYPH.MANAGER />;

  if (card.key === APP_SETTING_SCHEMA.agentPermissionMode.field && isPermissionMode(card.to)) {
    const ModeGlyph = MODE_GLYPH[card.to];

    return <ModeGlyph />;
  }

  if (card.key === SETTINGS_SEARCH_ROW.MACHINE_COMMANDS) return <GLYPH.TERMINAL />;

  if (card.key === SETTINGS_SEARCH_ROW.AGENT_MODEL) return <GLYPH.MODEL />;

  const page = setupPageOf({ key: card.key, destination });

  return page === undefined ? <GLYPH.SETTINGS /> : settingsPageOf(page).icon;
}

function actVariant(card: SetupCardView): ButtonVariant {
  if (setupActPrimary(card)) return BUTTON_VARIANT.INK;

  return card.quiet ? BUTTON_VARIANT.QUIET : BUTTON_VARIANT.OUTLINE;
}

function ActButton({ card, doors }: { card: SetupCardView; doors: SetupDoors }): ReactNode {
  if (card.actLabel === undefined) return null;

  if (card.act === SETUP_ACT.DOWNLOAD)
    return <MacDownloadLink size={BUTTON_SIZE.COMPACT} variant={actVariant(card)} />;

  if (doors.onAct === undefined) return null;

  return (
    <>
      <Button
        size={BUTTON_SIZE.COMPACT}
        variant={actVariant(card)}
        {...(doors.busy ? { busy: true, busyLabel: card.actLabel } : undefined)}
        disabled={doors.busy}
        onClick={doors.onAct}
      >
        {card.actLabel}
      </Button>
      {doors.onEdit === undefined ? null : (
        <Button
          size={BUTTON_SIZE.COMPACT}
          variant={BUTTON_VARIANT.QUIET}
          disabled={doors.busy}
          onClick={doors.onEdit}
        >
          {SETUP_CARD_WORDS.EDIT}
        </Button>
      )}
    </>
  );
}

const WAITING_WORDS = {
  [WORKSPACE_ROLE.ADMIN]: "Waiting on a workspace admin",
  [WORKSPACE_ROLE.OWNER]: "Waiting on the workspace owner",
  FOR: "For",
} as const;

function WaitingWords({ item, asked }: { item: InboxItem; asked: SetupAsked }): ReactNode {
  const role = setupRoleOf(asked.ask);

  if (role !== undefined) return <QuietWords>{WAITING_WORDS[role]}</QuietWords>;
  const name = inboxWaitsOn(item)?.name;

  return name === undefined ? null : (
    <QuietWords>
      {WAITING_WORDS.FOR} <ReplayPrivate>{name}</ReplayPrivate>
    </QuietWords>
  );
}

function PersonChip({ named }: { named: SetupNamed }): ReactNode {
  const doors = useMentionDoors();

  const target = encodeMention(
    { kind: MENTION_KIND.PERSON, userId: named.id },
    { workspace: doors.place.workspace, repository: null },
  );

  return linkChip(target, `@${named.name}`, doors) ?? named.name;
}

function NamedChip({ named }: { named: SetupNamed }): ReactNode {
  switch (named.kind) {
    case SETUP_NAMED.PERSON:
      return <PersonChip named={named} />;
    case SETUP_NAMED.REPOSITORY:
      return (
        <InlineRef
          look={INLINE_REF_LOOK.PILL}
          glyph={<EntityGlyph kind={ENTITY_KIND.REPOSITORY} />}
          label={named.name}
          name={INLINE_REF_NAME.WHOLE}
          onPress={undefined}
        />
      );
    case SETUP_NAMED.SLACK_CHANNEL:
      return (
        <InlineRef
          look={INLINE_REF_LOOK.PILL}
          glyph={<ProviderMark provider={INTEGRATION_PROVIDER.SLACK} />}
          label={named.name}
          name={INLINE_REF_NAME.WHOLE}
          onPress={undefined}
        />
      );
  }
}

function TitleWords({ card }: { card: SetupCardView }): ReactNode {
  const { named, title } = card;
  const at = named === undefined ? -1 : title.indexOf(named.name);

  if (named === undefined || at === -1) return <ReplayPrivate>{title}</ReplayPrivate>;

  return (
    <>
      <ReplayPrivate>{title.slice(0, at)}</ReplayPrivate>
      <NamedChip named={named} />
      <ReplayPrivate>{title.slice(at + named.name.length)}</ReplayPrivate>
    </>
  );
}

function InstallTitle({ lead, install }: { lead: string; install: SkillInstallCard }): ReactNode {
  const doors = useMentionDoors();

  return (
    <>
      {lead}{" "}
      {linkChip(install.href, install.repository, doors) ?? (
        <ReplayPrivate>{install.repository}</ReplayPrivate>
      )}
    </>
  );
}

function InstalledChip({
  chip,
  workspaceId,
}: {
  chip: InstalledSkillChip;
  workspaceId: string;
}): ReactNode {
  const openSkillFile = useOpenSkillFile();
  const { installed } = chip;

  if (installed === undefined) return <ReplayPrivate>{chip.name}</ReplayPrivate>;

  return (
    <SkillRef
      name={chip.name}
      skill={chip.skill}
      onOpen={
        openSkillFile === undefined
          ? undefined
          : () => openSkillFile({ workspaceId, skillId: installed.id, name: installed.name })
      }
    />
  );
}

interface InstalledSkills {
  readonly install: SkillInstallCard;
  readonly workspaceId: string;
}

function InstalledNames({ installed }: { installed: InstalledSkills }): ReactNode {
  const { install, workspaceId } = installed;
  const listed = useQuery(installedSkillsQuery(workspaceId)).data;
  const chips = installedSkillChips(install, listed);

  if (!chips.some((chip) => chip.installed !== undefined))
    return <ReplayPrivate>{install.skills.join(", ")}</ReplayPrivate>;

  return chips.map((chip, at) => (
    <Fragment key={chip.name}>
      {at === 0 ? null : " "}
      <InstalledChip chip={chip} workspaceId={workspaceId} />
    </Fragment>
  ));
}

function installedOf(
  card: SetupCardView,
  install: SkillInstallCard | undefined,
  workspaceId: string | undefined,
): InstalledSkills | undefined {
  if (card.standing !== SETUP_STANDING.APPLIED || install === undefined) return undefined;

  return workspaceId === undefined ? undefined : { install, workspaceId };
}

function SetupCardDrawn({
  card,
  destination,
  doors,
  install: asked,
  workspaceId,
  managerFace,
  waiting,
}: {
  card: SetupCardView;
  destination?: SetupDestination | undefined;
  managerFace?: ManagerFace | undefined;
  waiting?: ReactNode;
  doors: SetupDoors;
  install?: SkillInstallCard | undefined;
  workspaceId?: string | undefined;
}): ReactNode {
  const onSettings = useGear({ key: card.key, destination });
  const install = card.act === SETUP_ACT.INSTALL ? asked : undefined;
  const installed = installedOf(card, asked, workspaceId);
  const lock = setupManagerLock(card);

  return (
    <div className="min-w-0 pt-tight-gap" data-setup-card={card.standing}>
      <SetupCard
        label={SETUP_CARD_WORDS.LABEL}
        leading={leadingOf(card, destination, managerFace)}
        title={
          install !== undefined ? (
            <InstallTitle lead={install.lead} install={install} />
          ) : installed !== undefined ? (
            <InstallTitle lead={installed.install.installedLead} install={installed.install} />
          ) : lock !== undefined ? (
            <PrivateName lock={lock}>
              <ReplayPrivate>{card.title}</ReplayPrivate>
            </PrivateName>
          ) : card.account === undefined ? (
            <TitleWords card={card} />
          ) : (
            <>
              <TitleWords card={card} /> · <ReplayPrivate>{card.account}</ReplayPrivate>
            </>
          )
        }
        description={
          install !== undefined ? (
            <ReplayPrivate>{install.detail}</ReplayPrivate>
          ) : installed !== undefined ? (
            <InstalledNames installed={installed} />
          ) : (
            <ReplayPrivate>{card.detail}</ReplayPrivate>
          )
        }
        descriptionWraps={install !== undefined || installed !== undefined}
        muted={card.standing === SETUP_STANDING.DECLINED || card.standing === SETUP_STANDING.CLOSED}
        done={SETTLED.has(card.standing)}
        actions={waiting ?? <ActButton card={card} doors={doors} />}
        onSettings={card.gear ? onSettings : undefined}
        onDismiss={card.dismissable ? doors.onDismiss : undefined}
      />
    </div>
  );
}

type SetupConnect = {
  readonly connect: (() => void) | undefined;
  readonly busy: boolean;
  readonly rejection: string | undefined;
};

function rejectionOf(provider: IntegrationProvider, outcome: GrantOutcome): string | undefined {
  switch (outcome) {
    case GRANT_OUTCOME.BEGUN:
      return undefined;
    case GRANT_OUTCOME.NOT_OPENED:
      return INTEGRATION_ROW_WORDS.NOT_OPENED;
    case GRANT_OUTCOME.REFUSED:
      return INTEGRATION_REFUSED.CONNECT(INTEGRATION_NAME[provider]);
  }
}

function useConnect(
  statuses: IntegrationStatuses,
  provider: IntegrationProvider | undefined,
): SetupConnect {
  const grant = useIntegrationGrant(statuses);
  const [busy, setBusy] = useState(false);
  const [rejection, setRejection] = useState<string | undefined>(undefined);

  if (provider === undefined) return { connect: undefined, busy: false, rejection: undefined };

  return {
    busy,
    rejection,
    connect: () => {
      setBusy(true);
      setRejection(undefined);
      void grant
        .begin(provider)
        .then((outcome) => setRejection(rejectionOf(provider, outcome)))
        .finally(() => setBusy(false));
    },
  };
}

interface SetupPressed {
  readonly before: InboxNote | undefined;
  readonly taken?: boolean | undefined;
}

function pressOf(
  pressed: SetupPressed | undefined,
  noted: InboxNote | undefined,
): SetupPress | undefined {
  if (pressed === undefined || pressed.taken === true) return undefined;

  if (noted !== undefined && noted !== pressed.before) {
    return { kind: SETUP_PRESS.FAILED, why: noted.words };
  }

  return pressed.taken === false ? { kind: SETUP_PRESS.FAILED } : { kind: SETUP_PRESS.PENDING };
}

export function SetupAskCard({
  item,
  found,
  inbox,
  readerId,
  workspaceId,
}: {
  item: InboxItem;
  found: SetupAsked | undefined;
  inbox: TaskInboxControl | undefined;
  readerId: string | undefined;
  workspaceId: string | undefined;
}): ReactNode {
  const statuses = useIntegrationStatuses();
  const editProposal = useProposalEdit();
  const openSettings = useGear({ key: found?.ask.key ?? "", destination: found?.ask.destination });
  const [pressed, setPressed] = useState<SetupPressed | undefined>(undefined);
  const noted = inbox?.notes.get(item.id);
  const press = pressOf(pressed, noted);

  const card =
    found === undefined
      ? undefined
      : setupPressedCard(found, press, {
          ...SETUP_WORDS,
          account: connectedAccount(statuses, integrationProviderFromWire(found.ask.key)),
        });

  const connecting = useConnect(statuses, card?.provider);
  const managerFace = useAgentFace(found === undefined ? undefined : setupManagerId(found.ask));
  const workspaces = useAppStateSlice(selectWorkspaces);

  if (card === undefined || found === undefined) return null;

  const role = workspaces?.find((each) => each.id === workspaceId)?.role;
  const presses = pressesSetup(item, found.ask, { userId: readerId, role });

  const answers =
    inbox !== undefined && presses && (pressed === undefined || press?.kind === SETUP_PRESS.FAILED);

  const answer = (reply: InboxReplyKind) => {
    if (inbox === undefined) return;
    setPressed({ before: noted });
    inbox.onMessage(item, { ...EMPTY_INBOX_DRAFT, press: reply }, (taken) =>
      setPressed((standing) => standing && { ...standing, taken }),
    );
  };

  const actOf = (): (() => void) | undefined => {
    switch (card.act) {
      case SETUP_ACT.CONNECT:
        return connecting.connect;
      case SETUP_ACT.CHANGE:
      case SETUP_ACT.INSTALL:
      case SETUP_ACT.REMOVE:
      case SETUP_ACT.REVOKE:
      case SETUP_ACT.DISCONNECT:
      case SETUP_ACT.INVITE:
      case SETUP_ACT.CANCEL:
      case SETUP_ACT.CREATE:
        return answers ? () => answer(INBOX_REPLY.APPROVED) : undefined;
      case SETUP_ACT.OPEN_SETTINGS:
        return openSettings;
      case SETUP_ACT.DOWNLOAD:
      case SETUP_ACT.UNDO:
      case undefined:
        return undefined;
    }
  };

  const editOf = (): (() => void) | undefined => {
    const { subject } = found.ask;
    const { proposal } = card;

    if (!answers || editProposal === undefined || subject === undefined || proposal === undefined) {
      return undefined;
    }

    return () => editProposal(subject, proposal);
  };

  const onAct = actOf();

  const waits =
    !presses &&
    card.standing === SETUP_STANDING.OPEN &&
    card.act !== SETUP_ACT.DOWNLOAD &&
    onAct === undefined;

  return (
    <SetupCardDrawn
      card={connecting.rejection === undefined ? card : { ...card, detail: connecting.rejection }}
      destination={found.ask.destination}
      managerFace={managerFace}
      waiting={waits ? <WaitingWords item={item} asked={found} /> : undefined}
      workspaceId={workspaceId}
      install={skillInstallCard(
        found.ask,
        press?.kind === SETUP_PRESS.FAILED ? card.detail : undefined,
      )}
      doors={{
        onAct,
        onEdit: editOf(),
        onDismiss: answers ? () => answer(INBOX_REPLY.DECLINED) : undefined,
        busy: connecting.busy || press?.kind === SETUP_PRESS.PENDING,
      }}
    />
  );
}

function SetupResultCard({ part }: { part: AgentPart }): ReactNode {
  const result = part.kind === AGENT_PART.TOOL ? setupResultOf(part.output) : undefined;
  const undo = useMutation(settingMutation());
  const [undone, setUndone] = useState(false);

  if (result === undefined) return null;
  const card = setupResultCard(result, SETUP_WORDS);
  const from = result.kind === SETUP_RESULT.DONE ? result.change.from : undefined;
  const field = isPreferenceSettingKey(result.key) ? result.key : undefined;
  const undoes = !undone && from !== undefined && field !== undefined;

  return (
    <SetupCardDrawn
      card={undone ? { ...card, act: undefined } : card}
      doors={{
        onAct: undoes
          ? () => {
              setUndone(true);
              // SAFETY: the settings tool's Done names a preference field and the value it held before, which the schema stored for that field.
              undo.mutate({ field, value: from } as SettingWrite);
            }
          : undefined,
        busy: undo.isPending,
      }}
    />
  );
}

export function SetupResultCards({ parts }: { parts: readonly AgentPart[] }): ReactNode {
  return parts.map((part, at) => <SetupResultCard key={at} part={part} />);
}
