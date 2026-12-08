import {
  GROUP_HEAD,
  GROUP_HEADING,
  GROUP_LOOK,
  GROUP_ROW_LEAD,
  GroupHeader,
  LIST_HEADS_ACTS,
  LIST_HEADS_LEAD,
  List,
  ListHead,
  ListHeads,
  ListRow,
  SETTINGS_SKELETON_CONTROL,
  SettingsControlSkeleton,
  SKELETON_KIND,
  Skeleton,
  Toolbar,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { sidebarHead } from "./sidebar-fold.js";

const AUTOMATION_GROUP = "automation-group [.automation-group+&]:mt-page-section-gap";

const AUTOMATIONS_NOUN = "automations";

const COLUMN_HEADS = {
  NAME: "Name",
  MANAGER: "Manager",
  MAKER: "Created by",
  NEXT: "Next run",
} as const;

export const AUTOMATION_ROW_META =
  "automation-row-meta inline-flex items-center gap-block-gap align-top";

const SKELETON_ROWS = [
  { name: "38%", trigger: "52%" },
  { name: "46%", trigger: "40%" },
  { name: "30%", trigger: "58%" },
] as const;

const SKELETON_META = { MANAGER: "80px", OWNER: "64px", NEXT: "96px" } as const;

const SKELETON_ROW_MARK = "20px";

const SKELETON_OWNER_MARK = "16px";

const SKELETON_ACTS = { AGENT: "150px", NEW: "140px" } as const;

export function AutomationsToolbar({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="automations-toolbar flex-none">
      <Toolbar title="Automations" titleReplayUnmasked actions={children} />
    </div>
  );
}

export function AutomationsActsSkeleton(): React.JSX.Element {
  return (
    <>
      <Skeleton kind={SKELETON_KIND.CONTROL} width={SKELETON_ACTS.AGENT} />
      <Skeleton kind={SKELETON_KIND.CONTROL} width={SKELETON_ACTS.NEW} />
    </>
  );
}

const AUTOMATIONS_COUNTED = { one: "automation", many: AUTOMATIONS_NOUN } as const;

export interface AutomationGroupFold {
  readonly folded: boolean;
  readonly onToggle: () => void;
}

export function AutomationGroupList({
  name,
  nameMasked = true,
  headed,
  glyph,
  fold,
  count,
  phone = false,
  children,
}: {
  name: string;
  nameMasked?: boolean;
  headed: boolean;
  glyph?: ReactNode;
  fold?: AutomationGroupFold | undefined;
  count?: number | undefined;
  phone?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const rows = <List label={name}>{children}</List>;

  return headed ? (
    <div className={AUTOMATION_GROUP}>
      <GroupHeader
        {...sidebarHead(
          fold === undefined
            ? undefined
            : {
                folded: fold.folded,
                onToggle: fold.onToggle,
                count: count ?? 0,
                noun: AUTOMATIONS_COUNTED,
              },
          phone,
        )}
        heading={GROUP_HEADING.H2}
        look={GROUP_LOOK.ALIGNED}
        head={GROUP_HEAD.STICKS}
        rowLead={phone ? GROUP_ROW_LEAD.GLYPH : GROUP_ROW_LEAD.AVATAR}
        glyph={glyph}
        label={nameMasked ? <ReplayMask>{name}</ReplayMask> : name}
      >
        {rows}
      </GroupHeader>
    </div>
  ) : (
    <section className={AUTOMATION_GROUP} aria-label={name}>
      {rows}
    </section>
  );
}

export function AutomationRowMeta({
  lead,
  manager,
  owner,
  next,
}: {
  lead?: ReactNode;
  manager?: ReactNode;
  owner: ReactNode;
  next: ReactNode;
}): React.JSX.Element {
  return (
    <span className={AUTOMATION_ROW_META}>
      {lead}
      {manager === undefined ? null : (
        <span className="automation-row-manager inline-flex w-automation-manager flex-none items-center gap-item-gap overflow-hidden whitespace-nowrap">
          {manager}
        </span>
      )}
      {owner}
      <span className="automation-row-next inline-flex w-automation-next flex-none items-center justify-end gap-item-gap overflow-hidden">
        {next}
      </span>
    </span>
  );
}

export function AutomationListHeads({
  managers,
  more,
}: {
  managers: boolean;
  more: boolean;
}): React.JSX.Element {
  return (
    <div className="automation-list-heads">
      <ListHeads
        title={COLUMN_HEADS.NAME}
        lead={LIST_HEADS_LEAD.AVATAR}
        acts={LIST_HEADS_ACTS.SWITCH}
        more={more}
        meta={
          <AutomationRowMeta
            manager={managers ? <ListHead>{COLUMN_HEADS.MANAGER}</ListHead> : undefined}
            owner={
              <AutomationOwnerFrame mark={null} name={<ListHead>{COLUMN_HEADS.MAKER}</ListHead>} />
            }
            next={<ListHead>{COLUMN_HEADS.NEXT}</ListHead>}
          />
        }
      />
    </div>
  );
}

export function AutomationOwnerFrame({
  owner,
  mark,
  name,
}: {
  owner?: string | undefined;
  mark: ReactNode;
  name: ReactNode;
}): React.JSX.Element {
  return (
    <span
      className="automation-owner inline-flex w-automation-owner flex-none items-center gap-item-gap overflow-hidden whitespace-nowrap"
      data-owner={owner}
    >
      {mark}
      {name}
    </span>
  );
}

export function AutomationListSkeleton({ narrow }: { narrow: boolean }): React.JSX.Element {
  return (
    <AutomationGroupList name="Automations" headed={false}>
      {SKELETON_ROWS.map(({ name, trigger }) => (
        <ListRow
          key={name}
          leading={<Skeleton kind={SKELETON_KIND.CIRCLE} width={SKELETON_ROW_MARK} />}
          title={<Skeleton width={name} />}
          description={<Skeleton width={trigger} />}
          meta={
            narrow ? undefined : (
              <AutomationRowMeta
                manager={
                  <>
                    <Skeleton kind={SKELETON_KIND.CIRCLE} width={SKELETON_OWNER_MARK} />
                    <Skeleton width={SKELETON_META.MANAGER} />
                  </>
                }
                owner={
                  <AutomationOwnerFrame
                    mark={<Skeleton kind={SKELETON_KIND.CIRCLE} width={SKELETON_OWNER_MARK} />}
                    name={<Skeleton width={SKELETON_META.OWNER} />}
                  />
                }
                next={<Skeleton width={SKELETON_META.NEXT} />}
              />
            )
          }
          actions={
            narrow ? undefined : (
              <SettingsControlSkeleton control={SETTINGS_SKELETON_CONTROL.SWITCH} />
            )
          }
          chevron={narrow}
        />
      ))}
    </AutomationGroupList>
  );
}
