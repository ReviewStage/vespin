import { ENTITY_KIND } from "@repo/features/entity-kind";
import { MODEL_PROVIDER, MODEL_PROVIDERS, type ModelProvider } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace, WorkspaceMember } from "@repo/features/workspace-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useTransportLiveRead, workspaceMembersQuery } from "@repo/host/react";
import { SETTINGS_SCOPE_HEADING, type UsageManager } from "@repo/settings/settings-views";
import {
  CHIP_WIDTH,
  GAP,
  Inline,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_SKELETON_CONTROL,
  SettingsGroup,
  SettingsRow,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
  usePhoneSettingsRows,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { memberActor } from "../actor-model.js";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { billingActivityQuery, billingTokensQuery } from "../billing.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { HarnessMark } from "../harness-mark.js";
import { useSettingsUsageLanding } from "../places/routed-exits.js";
import { ManagerMark } from "../tasks/task-standing.js";
import { useManagerChoices } from "../tasks/workspace-managers.js";
import { IncludeAgentsRow, USAGE_OF } from "./include-agents-row.js";
import { ReadFailed } from "./marks.js";
import { Picker, PickerRow } from "./picker-row.js";
import { PlanLimitsSection } from "./plan-limits-section.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { UsageActivitySection } from "./usage-activity.js";
import { UsageOverview } from "./usage-overview.js";
import {
  defaultUsageRange,
  USAGE_RANGE_LABEL,
  UsageRangePicker,
  usageToday,
} from "./usage-range.js";
import { UsageTokenBreakdown } from "./usage-token-breakdown.js";

const ALL_MEMBERS = "";

const ALL_MANAGERS = "";

const ALL_PROVIDERS = "";

const PROVIDER_LABEL = {
  [MODEL_PROVIDER.ANTHROPIC]: "Anthropic",
  [MODEL_PROVIDER.OPENAI]: "OpenAI",
  [MODEL_PROVIDER.GOOGLE]: "Google",
  [MODEL_PROVIDER.CURSOR]: "Grok Build",
} as const satisfies Record<ModelProvider, string>;

const WORDS = {
  READING: "usage",
  FORMER: "Former member",
  PERSON: "Person",
  ALL_MEMBERS: "All members",
  SEARCH_MEMBERS: "Search members",
  NO_MEMBERS_MATCH: "No members match",
  MANAGER: "Manager",
  ALL_MANAGERS: "All managers",
  SEARCH_MANAGERS: "Search managers",
  NO_MANAGERS_MATCH: "No managers match",
  UNTITLED_MANAGER: "Untitled manager",
  PROVIDER: "Provider",
  ALL_PROVIDERS: "All providers",
  SEARCH_PROVIDERS: "Search providers",
  NO_PROVIDERS_MATCH: "No providers match",
  MEMBERS_READ_FAILED: "Couldn't load members, so usage by member is left out.",
  TOKENS_READ_FAILED: "Couldn't load tokens.",
} as const;

const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

function UsageMemberPicker({
  members,
  member,
  onMember,
}: {
  members: readonly WorkspaceMember[];
  member: string | undefined;
  onMember: (member: string | undefined) => void;
}): React.JSX.Element {
  const Drawn = usePhoneSettingsRows() ? PickerRow : Picker;
  const sorted = [...members].toSorted((one, other) => one.name.localeCompare(other.name));
  const selected = member === undefined ? undefined : sorted.find((each) => each.userId === member);

  return (
    <Drawn
      label={WORDS.PERSON}
      value={selected?.userId ?? ALL_MEMBERS}
      valueLabel={selected?.name ?? WORDS.ALL_MEMBERS}
      valueReplayMasked={selected !== undefined}
      valueIcon={
        selected === undefined ? (
          <EntityGlyph kind={ENTITY_KIND.PERSON} />
        ) : (
          <ActorMark actor={memberActor(selected, undefined)} size={ACTOR_SIZE.INLINE} />
        )
      }
      width={CHIP_WIDTH.AUTO}
      align={POPOVER_ALIGN.END}
      menuWidth={POPOVER_WIDTH.REGULAR}
      placeholder={WORDS.SEARCH_MEMBERS}
      noMatch={WORDS.NO_MEMBERS_MATCH}
      replayUnmasked
      rows={[
        {
          id: ALL_MEMBERS,
          label: WORDS.ALL_MEMBERS,
          icon: <EntityGlyph kind={ENTITY_KIND.PERSON} />,
        },
        ...sorted.map((each) => ({
          id: each.userId,
          label: each.name,
          icon: <ActorMark actor={memberActor(each, undefined)} size={ACTOR_SIZE.INLINE} />,
          replayMasked: true,
        })),
      ]}
      onPick={(id) => onMember(id === ALL_MEMBERS ? undefined : id)}
    />
  );
}

function managerNameOf({ title }: UsageManager): string {
  return title ?? WORDS.UNTITLED_MANAGER;
}

function UsageManagerPicker({
  workspaceId,
  managers,
  manager,
  onManager,
}: {
  workspaceId: string;
  managers: readonly UsageManager[];
  manager: UsageManager | undefined;
  onManager: (manager: UsageManager | undefined) => void;
}): React.JSX.Element {
  const Drawn = usePhoneSettingsRows() ? PickerRow : Picker;

  const listed = useManagerChoices(workspaceId);
  const faces = new Map(listed.map((each) => [each.id, each.face]));

  const offered =
    manager === undefined || managers.some((each) => each.agentId === manager.agentId)
      ? managers
      : [manager, ...managers];

  const sorted = offered.toSorted((one, other) =>
    managerNameOf(one).localeCompare(managerNameOf(other)),
  );

  return (
    <Drawn
      label={WORDS.MANAGER}
      value={manager?.agentId ?? ALL_MANAGERS}
      valueLabel={manager === undefined ? WORDS.ALL_MANAGERS : managerNameOf(manager)}
      valueReplayMasked={manager !== undefined}
      valueIcon={
        manager === undefined ? (
          <GLYPH.MANAGER />
        ) : (
          <ManagerMark face={faces.get(manager.agentId)} />
        )
      }
      width={CHIP_WIDTH.AUTO}
      align={POPOVER_ALIGN.END}
      menuWidth={POPOVER_WIDTH.REGULAR}
      placeholder={WORDS.SEARCH_MANAGERS}
      noMatch={WORDS.NO_MANAGERS_MATCH}
      replayUnmasked
      rows={[
        { id: ALL_MANAGERS, label: WORDS.ALL_MANAGERS, icon: <GLYPH.MANAGER /> },
        ...sorted.map((each) => ({
          id: each.agentId,
          label: managerNameOf(each),
          icon: <ManagerMark face={faces.get(each.agentId)} />,
          replayMasked: true,
        })),
      ]}
      onPick={(id) => onManager(sorted.find((each) => each.agentId === id))}
    />
  );
}

function UsageProviderPicker({
  provider,
  onProvider,
}: {
  provider: ModelProvider | undefined;
  onProvider: (provider: ModelProvider | undefined) => void;
}): React.JSX.Element {
  const Drawn = usePhoneSettingsRows() ? PickerRow : Picker;

  return (
    <Drawn
      label={WORDS.PROVIDER}
      value={provider ?? ALL_PROVIDERS}
      valueLabel={provider === undefined ? WORDS.ALL_PROVIDERS : PROVIDER_LABEL[provider]}
      valueIcon={provider === undefined ? undefined : <HarnessMark provider={provider} />}
      width={CHIP_WIDTH.AUTO}
      align={POPOVER_ALIGN.END}
      menuWidth={POPOVER_WIDTH.REGULAR}
      placeholder={WORDS.SEARCH_PROVIDERS}
      noMatch={WORDS.NO_PROVIDERS_MATCH}
      replayUnmasked
      rows={[
        {
          id: ALL_PROVIDERS,
          label: WORDS.ALL_PROVIDERS,
        },
        ...MODEL_PROVIDERS.map((each) => ({
          id: each,
          label: PROVIDER_LABEL[each],
          icon: <HarnessMark provider={each} />,
        })),
      ]}
      onPick={(id) =>
        onProvider(id === ALL_PROVIDERS ? undefined : MODEL_PROVIDERS.find((each) => each === id))
      }
    />
  );
}

function TokenSections({
  workspaceId,
  workspaceStep,
  manages,
  members,
  nameOf,
  linkedManager,
}: {
  workspaceId: string;
  workspaceStep: string;
  manages: boolean;
  members: readonly WorkspaceMember[] | undefined;
  nameOf: ((userId: string) => string) | undefined;
  linkedManager: UsageManager | undefined;
}): React.JSX.Element {
  const phone = usePhoneSettingsRows();
  const [today] = useState(usageToday);
  const [range, setRange] = useState(() => defaultUsageRange(today));
  const [member, setMember] = useState<string | undefined>(undefined);
  const [manager, setManager] = useState(linkedManager);
  const [provider, setProvider] = useState<ModelProvider | undefined>(undefined);
  const [includeAgents, setIncludeAgents] = useState(true);

  const selected =
    manages && member !== undefined ? members?.find((each) => each.userId === member) : undefined;

  const activeMember = selected?.userId;
  const providerName = provider === undefined ? undefined : PROVIDER_LABEL[provider];
  const managerId = manager?.agentId;
  const managerName = manager === undefined ? undefined : managerNameOf(manager);

  const agentsCounted = manager === undefined || includeAgents;

  const tokens = useQuery(
    billingTokensQuery(
      workspaceId,
      range,
      manages,
      activeMember,
      provider,
      managerId,
      agentsCounted,
    ),
  );

  const everyManager = useQuery(
    billingTokensQuery(workspaceId, range, manages, activeMember, provider),
  );

  const managers = (everyManager.data?.managers ?? []).filter((each) => each.privateWork !== true);

  const resetFilters = () => {
    setMember(undefined);
    setManager(undefined);
    setProvider(undefined);
  };

  const filter = (
    <>
      {manages && members !== undefined && members.length > 0 ? (
        <UsageMemberPicker members={members} member={activeMember} onMember={setMember} />
      ) : null}
      {manager !== undefined || managers.length > 0 ? (
        <UsageManagerPicker
          workspaceId={workspaceId}
          managers={managers}
          manager={manager}
          onManager={setManager}
        />
      ) : null}
      <UsageProviderPicker provider={provider} onProvider={setProvider} />
    </>
  );

  const dates = <UsageRangePicker range={range} today={today} onRange={setRange} />;

  const filterRows = phone ? (
    <SettingsSection>
      {filter}
      <SettingsRow label={USAGE_RANGE_LABEL} controls={SETTINGS_ROW_CONTROLS.BESIDE}>
        {() => dates}
      </SettingsRow>
    </SettingsSection>
  ) : (
    <Inline gap={GAP.CONTROL}>
      {filter}
      {dates}
    </Inline>
  );

  const filters = (
    <>
      {filterRows}
      {manager === undefined ? null : (
        <SettingsSection>
          <IncludeAgentsRow
            of={USAGE_OF.MANAGER}
            included={includeAgents}
            onChange={setIncludeAgents}
          />
        </SettingsSection>
      )}
    </>
  );

  const activity = agentsCounted ? (
    <UsageActivitySection
      workspaceId={workspaceId}
      manages={manages}
      member={activeMember}
      memberName={selected?.name}
      manager={managerId}
      managerName={managerName}
    />
  ) : null;

  if (tokens.data === undefined && tokens.isError) {
    return (
      <>
        {filters}
        <SettingsSection {...settingsSectionHead(SECTION.USAGE_OVERVIEW)}>
          <ReadFailed
            line={WORDS.TOKENS_READ_FAILED}
            surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
            error={tokens.error}
            onRetry={() => void tokens.refetch()}
          />
        </SettingsSection>
        {activity}
      </>
    );
  }

  return (
    <>
      {filters}
      <UsageOverview
        workspaceId={workspaceId}
        range={range}
        answer={tokens.data}
        manages={manages}
        member={activeMember}
        memberName={selected?.name}
        provider={provider}
        providerName={providerName}
        manager={managerId}
        managerName={managerName}
        includeAgents={agentsCounted}
        onResetFilters={resetFilters}
      />
      <UsageTokenBreakdown
        workspaceId={workspaceId}
        workspaceStep={workspaceStep}
        range={range}
        manages={manages}
        member={activeMember}
        memberName={selected?.name}
        provider={provider}
        providerName={providerName}
        manager={managerId}
        managerName={managerName}
        includeAgents={includeAgents}
        onIncludeAgents={setIncludeAgents}
        answer={tokens.data}
        nameOf={nameOf}
        onResetFilters={resetFilters}
      />
      {activity}
    </>
  );
}

function UsageSections({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const manages = managesWorkspace(workspace);
  const landing = useSettingsUsageLanding(workspace.id);

  const { held: members, retry } = useTransportLiveRead(
    workspaceMembersQuery(manages ? workspace.id : undefined),
  );

  const rows = heldValue(members);
  const failed = manages && rows === undefined && members.standing === HELD_STANDING.NEVER_FAILED;

  if (manages && rows === undefined && !failed) {
    return <SettingsRowsSkeleton label={loadingWords(WORDS.READING)} rows={[ROW_SKELETON]} />;
  }

  const byId = new Map((rows?.members ?? []).map((each) => [each.userId, each.name]));

  const nameOf =
    manages && !failed ? (userId: string) => byId.get(userId) ?? WORDS.FORMER : undefined;

  return (
    <>
      {failed ? (
        <SettingsSection>
          <ReadFailed
            line={WORDS.MEMBERS_READ_FAILED}
            surface={FAILURE_SURFACE.WORKSPACE_MEMBERS_READ}
            error={members}
            onRetry={retry}
          />
        </SettingsSection>
      ) : null}
      <TokenSections
        key={landing?.ask}
        linkedManager={landing?.manager}
        workspaceId={workspace.id}
        workspaceStep={workspace.slug ?? workspace.id}
        manages={manages}
        members={manages && !failed ? rows?.members : undefined}
        nameOf={nameOf}
      />
    </>
  );
}

export function useUsagePreload(workspace: Workspace | undefined): (() => void) | undefined {
  const client = useQueryClient();

  if (workspace === undefined) return undefined;
  const manages = managesWorkspace(workspace);

  return () => {
    const range = defaultUsageRange(usageToday());
    void client.prefetchQuery(billingTokensQuery(workspace.id, range, manages));
    void client.prefetchQuery(billingActivityQuery(workspace.id, undefined, manages));
  };
}

export function UsagePage({ workspace }: { workspace: Workspace }): React.JSX.Element {
  return (
    <>
      <SettingsGroup title={SETTINGS_SCOPE_HEADING.YOU}>
        <PlanLimitsSection />
      </SettingsGroup>
      <SettingsGroup title={SETTINGS_SCOPE_HEADING.WORKSPACE}>
        <UsageSections key={workspace.id} workspace={workspace} />
      </SettingsGroup>
    </>
  );
}
