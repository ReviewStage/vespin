import type { ReactNode } from "react";
import type { StatusTone } from "../../status-tone.js";
import { CARD_ELEMENT, CARD_PADDING, Card } from "../card/card.js";
import { SKELETON_KIND, Skeleton } from "../skeleton/skeleton.js";
import { StatusWords } from "../status-dot/status-dot.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import {
  USAGE_METERS_WIDTH,
  type UsageMeterRow,
  UsageMeters,
} from "../usage-meters/usage-meters.js";

export interface MachineCardState {
  readonly tone: StatusTone;
  readonly words: string;
}

export interface MachineCardSection {
  readonly title: string;
  readonly count: string;
}

const SKELETON_MARK_WIDTH = "var(--ui-control-icon)";

const SKELETON_NAME_WIDTH = "45%";

const SKELETON_DETAIL_WIDTH = "30%";

function MachineCardFrame({
  label,
  mark,
  name,
  state,
  detail,
  usage,
  section,
  children,
}: {
  label: string | undefined;
  mark: ReactNode;
  name: ReactNode;
  state: ReactNode;
  detail: ReactNode;
  usage: ReactNode;
  section: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card
      as={CARD_ELEMENT.LI}
      padding={CARD_PADDING.COMPACT}
      className="ui-machine-card flex min-w-0 flex-col gap-block-gap"
      aria-label={label}
    >
      <div className="flex min-w-0 flex-col gap-tight-gap">
        <div className="flex min-w-0 items-center gap-icon-gap">
          <span className="flex flex-none">{mark}</span>
          <span className="flex min-w-0 flex-1 break-words">{name}</span>
          <span className="flex flex-none text-caption text-muted-foreground">{state}</span>
        </div>
        {detail}
      </div>
      {usage}
      <div className="flex min-w-0 flex-col gap-tight-gap">
        {section}
        {children}
      </div>
    </Card>
  );
}

function MachineCardList({
  label,
  hidden,
  children,
}: {
  label: string | undefined;
  hidden: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <ul
      className="ui-machine-cards m-0 grid list-none grid-cols-machine-cards gap-block-gap p-0"
      // biome-ignore lint/a11y/noRedundantRoles: Safari's VoiceOver stops reading a list drawn without its markers as a list unless it says so, as `Stack`'s lists say.
      role="list"
      aria-label={label}
      aria-hidden={hidden ? true : undefined}
    >
      {children}
    </ul>
  );
}

function MachineCardSkeleton(): React.JSX.Element {
  return (
    <MachineCardFrame
      label={undefined}
      mark={<Skeleton kind={SKELETON_KIND.CIRCLE} width={SKELETON_MARK_WIDTH} />}
      name={<Skeleton kind={SKELETON_KIND.LINE} width={SKELETON_NAME_WIDTH} />}
      state={null}
      detail={<Skeleton kind={SKELETON_KIND.LINE} width={SKELETON_DETAIL_WIDTH} />}
      usage={null}
      section={null}
    >
      {null}
    </MachineCardFrame>
  );
}

export function MachineCardGrid({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <MachineCardList label={label} hidden={false}>
      {children}
    </MachineCardList>
  );
}

export function MachineCard({
  mark,
  name,
  state,
  detail,
  usage,
  section,
  children,
}: {
  mark: ReactNode;
  name: string;
  state: MachineCardState;
  detail: string;
  usage?: readonly UsageMeterRow[] | undefined;
  section: MachineCardSection;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <MachineCardFrame
      label={name}
      mark={mark}
      name={
        <Text as={TEXT_ELEMENT.H3} variant={TEXT_VARIANT.LABEL}>
          {name}
        </Text>
      }
      state={<StatusWords tone={state.tone}>{state.words}</StatusWords>}
      detail={
        <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {detail}
        </Text>
      }
      usage={
        usage === undefined || usage.length === 0 ? null : (
          <UsageMeters rows={usage} width={USAGE_METERS_WIDTH.FILL} />
        )
      }
      section={
        <div className="flex min-w-0 items-baseline justify-between gap-control-gap">
          <Text as={TEXT_ELEMENT.H4} variant={TEXT_VARIANT.GROUP}>
            {section.title}
          </Text>
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {section.count}
          </Text>
        </div>
      }
    >
      {children}
    </MachineCardFrame>
  );
}

export function MachineCardGridSkeleton({ count }: { count: number }): React.JSX.Element {
  return (
    <MachineCardList label={undefined} hidden>
      {Array.from({ length: count }, (_, index) => (
        <MachineCardSkeleton key={index} />
      ))}
    </MachineCardList>
  );
}
