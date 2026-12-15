import { signedInAccountId } from "@repo/credentials/snapshot";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace, WorkspaceMember } from "@repo/features/workspace-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  CHIP_WIDTH,
  GAP,
  HarnessMark,
  Inline,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@repo/ui";
import { memberActor } from "@repo/ui/actor-model";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { billingActivityQuery, billingTokensQuery } from "../billing.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useHeld, workspaceMembersQuery, workspaceMembersRetryMutation } from "../live-reads.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { ReadFailed } from "./marks.js";
import { Picker } from "./picker-row.js";
import { SAVINGS_SCOPE, type SavingsScope } from "./plan-savings-model.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { UsageActivitySection } from "./usage-activity.js";
import { UsageOverview } from "./usage-overview.js";
import { UsagePlanSavings } from "./usage-plan-savings.js";
import { defaultUsageRange, UsageRangePicker, usageToday } from "./usage-range.js";
import { UsageTokenBreakdown } from "./usage-token-breakdown.js";

const ALL_MEMBERS = "";

const ALL_PROVIDERS = "";

const PROVIDER_ORDER: readonly ModelProvider[] = [
  MODEL_PROVIDER.ANTHROPIC,
  MODEL_PROVIDER.OPENAI,
  MODEL_PROVIDER.GOOGLE,
  MODEL_PROVIDER.CURSOR,
];

const PROVIDER_LABEL = {
  [MODEL_PROVIDER.ANTHROPIC]: "Anthropic",
  [MODEL_PROVIDER.OPENAI]: "OpenAI",
  [MODEL_PROVIDER.GOOGLE]: "Google",
  [MODEL_PROVIDER.CURSOR]: "Cursor",
} as const satisfies Record<ModelProvider, string>;

const WORDS = {
  READING: "usage",
  FORMER: "Former member",
  PERSON: "Person",
  ALL_MEMBERS: "All members",
  SEARCH_MEMBERS: "Search members",
  NO_MEMBERS_MATCH: "No members match",
  PROVIDER: "Provider",
  ALL_PROVIDERS: "All providers",
  SEARCH_PROVIDERS: "Search providers",
  NO_PROVIDERS_MATCH: "No providers match",
  MEMBERS_READ_FAILED: "Members could not be read, so usage by member is left out.",
  TOKENS_READ_FAILED: "Tokens could not be read.",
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
  const sorted = [...members].toSorted((one, other) => one.name.localeCompare(other.name));
  const selected = member === undefined ? undefined : sorted.find((each) => each.userId === member);

  return (
    <Picker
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

function UsageProviderPicker({
  provider,
  onProvider,
}: {
  provider: ModelProvider | undefined;
  onProvider: (provider: ModelProvider | undefined) => void;
}): React.JSX.Element {
  return (
    <Picker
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
        ...PROVIDER_ORDER.map((each) => ({
          id: each,
          label: PROVIDER_LABEL[each],
          icon: <HarnessMark provider={each} />,
        })),
      ]}
      onPick={(id) =>
        onProvider(id === ALL_PROVIDERS ? undefined : PROVIDER_ORDER.find((each) => each === id))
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
}: {
  workspaceId: string;
  workspaceStep: string;
  manages: boolean;
  members: readonly WorkspaceMember[] | undefined;
  nameOf: ((userId: string) => string) | undefined;
}): React.JSX.Element {
  const [today] = useState(usageToday);
  const [range, setRange] = useState(() => defaultUsageRange(today));
  const [member, setMember] = useState<string | undefined>(undefined);
  const [provider, setProvider] = useState<ModelProvider | undefined>(undefined);

  const selected =
    manages && member !== undefined ? members?.find((each) => each.userId === member) : undefined;

  const activeMember = selected?.userId;
  const providerName = provider === undefined ? undefined : PROVIDER_LABEL[provider];
  const tokens = useQuery(billingTokensQuery(workspaceId, range, manages, activeMember, provider));
  const readerId = signedInAccountId(useAppStateSlice(selectAccount));

  const savingsScope: SavingsScope = !manages
    ? { kind: SAVINGS_SCOPE.OWN }
    : selected === undefined
      ? { kind: SAVINGS_SCOPE.WORKSPACE }
      : selected.userId === readerId
        ? { kind: SAVINGS_SCOPE.OWN }
        : { kind: SAVINGS_SCOPE.MEMBER, name: selected.name };

  const resetFilters = () => {
    setMember(undefined);
    setProvider(undefined);
  };

  const filter = (
    <>
      {manages && members !== undefined && members.length > 0 ? (
        <UsageMemberPicker members={members} member={activeMember} onMember={setMember} />
      ) : null}
      <UsageProviderPicker provider={provider} onProvider={setProvider} />
    </>
  );

  if (tokens.data === undefined && tokens.isError) {
    return (
      <>
        <SettingsSection
          {...settingsSectionHead(SECTION.USAGE_OVERVIEW)}
          action={
            <Inline gap={GAP.CONTROL}>
              {filter}
              <UsageRangePicker range={range} today={today} onRange={setRange} />
            </Inline>
          }
        >
          <ReadFailed
            line={WORDS.TOKENS_READ_FAILED}
            surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
            error={tokens.error}
            onRetry={() => void tokens.refetch()}
          />
        </SettingsSection>
        <UsageActivitySection
          workspaceId={workspaceId}
          manages={manages}
          member={activeMember}
          memberName={selected?.name}
        />
      </>
    );
  }

  return (
    <>
      <UsageOverview
        workspaceId={workspaceId}
        range={range}
        today={today}
        answer={tokens.data}
        manages={manages}
        member={activeMember}
        memberName={selected?.name}
        provider={provider}
        providerName={providerName}
        filter={filter}
        onRange={setRange}
        onResetFilters={resetFilters}
      />
      <UsagePlanSavings
        answer={tokens.isPlaceholderData ? undefined : tokens.data}
        member={activeMember}
        scope={savingsScope}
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
        answer={tokens.data}
        nameOf={nameOf}
        onResetFilters={resetFilters}
      />
      <UsageActivitySection
        workspaceId={workspaceId}
        manages={manages}
        member={activeMember}
        memberName={selected?.name}
      />
    </>
  );
}

function UsageSections({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const manages = managesWorkspace(workspace);
  const members = useHeld(workspaceMembersQuery(manages ? workspace.id : undefined));
  const { mutate: readMembersAgain } = useMutation(workspaceMembersRetryMutation());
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
            onRetry={() => readMembersAgain({ workspaceId: workspace.id })}
          />
        </SettingsSection>
      ) : null}
      <TokenSections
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
  return <UsageSections key={workspace.id} workspace={workspace} />;
}
