import { createContext, type ReactNode, use, useId } from "react";
import { said } from "../../said.js";
import { CARD_CORNER, CARD_PADDING, Card } from "../card/card.js";
import { SettingsRow, SettingsRowValue } from "../settings-row/settings-row.js";
import { SKELETON_KIND, Skeleton, SkeletonRegion } from "../skeleton/skeleton.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

export function SettingsLine({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="ui-settings-line m-0 box-border flex min-h-settings-row min-w-0 items-center gap-control-gap px-settings-row-inline py-settings-row-block font-sans text-caption font-caption text-muted-foreground wrap-anywhere">
      {children}
    </div>
  );
}

export function SettingsBlock({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="ui-settings-block m-0 box-border min-w-0 px-settings-row-inline py-settings-row-block">
      {children}
    </div>
  );
}

export const SETTINGS_SKELETON_CONTROL = {
  BUTTON: "button",
  MORE: "more",
  SELECT: "select",
  SWITCH: "switch",
  CHOICE: "choice",
  FIELD: "field",
  VALUE: "value",
} as const;

export type SettingsSkeletonControl =
  (typeof SETTINGS_SKELETON_CONTROL)[keyof typeof SETTINGS_SKELETON_CONTROL];

export const SETTINGS_ROW_MARK_WIDTH = "var(--ui-settings-row-mark-size)";

export interface SettingsRowSkeletonLayout {
  readonly described: boolean;
  readonly controls: readonly SettingsSkeletonControl[];
  readonly end?: readonly SettingsSkeletonControl[] | undefined;
  readonly mark?: string | undefined;
}

export interface SettingsSectionSkeletonLayout {
  readonly headed: boolean;
  readonly rows: readonly SettingsRowSkeletonLayout[];
}

const SKELETON_ROW_WIDTHS = [
  { label: "34%", description: "62%" },
  { label: "26%", description: "48%" },
  { label: "40%", description: "70%" },
  { label: "30%", description: "56%" },
] as const;

const SKELETON_CONTROL_BLOCK = {
  [SETTINGS_SKELETON_CONTROL.BUTTON]: "calc(3 * var(--ui-control-height))",
  [SETTINGS_SKELETON_CONTROL.MORE]: "var(--ui-control-height)",
  [SETTINGS_SKELETON_CONTROL.SELECT]: "var(--ui-select-field-width)",
  [SETTINGS_SKELETON_CONTROL.SWITCH]: "calc(var(--ui-control-height) + var(--ui-space-4))",
  [SETTINGS_SKELETON_CONTROL.CHOICE]: "calc(7.5 * var(--ui-control-height))",
  [SETTINGS_SKELETON_CONTROL.FIELD]: "100%",
  [SETTINGS_SKELETON_CONTROL.VALUE]: "100%",
} as const satisfies Record<SettingsSkeletonControl, string>;

const SKELETON_HEADING_WIDTHS = ["18%", "24%", "14%"] as const;

export function SettingsControlSkeleton({
  control,
}: {
  control: SettingsSkeletonControl;
}): React.JSX.Element {
  const width = SKELETON_CONTROL_BLOCK[control];

  if (control === SETTINGS_SKELETON_CONTROL.VALUE) {
    return (
      <SettingsRowValue>
        <Skeleton width={width} />
      </SettingsRowValue>
    );
  }

  return <Skeleton kind={SKELETON_KIND.CONTROL} width={width} />;
}

function RowSkeleton({
  at,
  layout,
}: {
  at: number;
  layout: SettingsRowSkeletonLayout;
}): React.JSX.Element {
  const widths = SKELETON_ROW_WIDTHS[at % SKELETON_ROW_WIDTHS.length] ?? SKELETON_ROW_WIDTHS[0];

  return (
    <SettingsRow
      label={<Skeleton width={widths.label} />}
      description={layout.described ? <Skeleton width={widths.description} /> : undefined}
      leading={
        layout.mark === undefined ? undefined : (
          <Skeleton kind={SKELETON_KIND.CIRCLE} width={layout.mark} />
        )
      }
      end={
        layout.end === undefined || layout.end.length === 0
          ? undefined
          : () =>
              layout.end?.map((control, place) => (
                <SettingsControlSkeleton key={place} control={control} />
              ))
      }
    >
      {() =>
        layout.controls.map((control, place) => (
          <SettingsControlSkeleton key={place} control={control} />
        ))
      }
    </SettingsRow>
  );
}

function RowsSkeleton({ rows }: { rows: readonly SettingsRowSkeletonLayout[] }): React.JSX.Element {
  return (
    <div className="ui-settings-skeleton-rows">
      {rows.map((layout, at) => (
        <RowSkeleton key={at} at={at} layout={layout} />
      ))}
    </div>
  );
}

export function SettingsRowsSkeleton({
  label,
  rows,
}: {
  label?: string | undefined;
  rows: readonly SettingsRowSkeletonLayout[];
}): React.JSX.Element {
  if (label === undefined) return <RowsSkeleton rows={rows} />;

  return (
    <SkeletonRegion label={label}>
      <RowsSkeleton rows={rows} />
    </SkeletonRegion>
  );
}

function SectionSkeleton({
  at,
  layout,
}: {
  at: number;
  layout: SettingsSectionSkeletonLayout;
}): React.JSX.Element {
  const head = layout.headed ? (
    <Text variant={TEXT_VARIANT.SECTION} as={TEXT_ELEMENT.DIV}>
      <Skeleton width={SKELETON_HEADING_WIDTHS[at % SKELETON_HEADING_WIDTHS.length]} />
    </Text>
  ) : undefined;

  return (
    <SectionFrame head={head}>
      <RowsSkeleton rows={layout.rows} />
    </SectionFrame>
  );
}

export function SettingsSectionsSkeleton({
  label,
  sections,
}: {
  label: string;
  sections: readonly SettingsSectionSkeletonLayout[];
}): React.JSX.Element {
  return (
    <SkeletonRegion label={label}>
      <div className="ui-settings-skeleton">
        {sections.map((layout, at) => (
          <SectionSkeleton key={at} at={at} layout={layout} />
        ))}
      </div>
    </SkeletonRegion>
  );
}

export const SETTINGS_SECTION_FRAME = {
  CARD: "card",
  NONE: "none",
  ROWS: "rows",
} as const;

export type SettingsSectionFrame =
  (typeof SETTINGS_SECTION_FRAME)[keyof typeof SETTINGS_SECTION_FRAME];

export function SettingsEmpty({
  frame = SETTINGS_SECTION_FRAME.CARD,
  children,
}: {
  frame?: SettingsSectionFrame;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Text
      variant={TEXT_VARIANT.CAPTION}
      tone={TEXT_TONE.MUTED}
      as={TEXT_ELEMENT.P}
      className={
        frame === SETTINGS_SECTION_FRAME.ROWS
          ? "ui-settings-empty m-0 min-w-0 wrap-anywhere"
          : "ui-settings-empty m-0 min-w-0 px-ui-2 wrap-anywhere"
      }
    >
      {children}
    </Text>
  );
}

function SectionFrame({
  head,
  labelledBy,
  describedBy,
  anchor,
  frame = SETTINGS_SECTION_FRAME.CARD,
  empty,
  children,
}: {
  head: ReactNode;
  labelledBy?: string | undefined;
  describedBy?: string | undefined;
  anchor?: Readonly<Record<string, string>> | undefined;
  frame?: SettingsSectionFrame;
  empty?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const rows = frame === SETTINGS_SECTION_FRAME.ROWS;
  const bare = said(empty);

  return (
    <section
      className={
        rows
          ? "ui-settings-section flex min-w-0 flex-col gap-tight-gap"
          : "ui-settings-section flex min-w-0 flex-col gap-ui-8"
      }
      data-frame={frame}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      {...anchor}
    >
      {head === undefined ? null : (
        <div className={rows ? "ui-settings-section-head" : "ui-settings-section-head px-ui-2"}>
          {head}
        </div>
      )}
      {bare ? <SettingsEmpty frame={frame}>{empty}</SettingsEmpty> : null}
      {rows ? (
        <div
          className={
            bare
              ? "ui-settings-section-rows hidden"
              : "ui-settings-section-rows flex min-w-0 flex-col gap-tight-gap"
          }
        >
          {children}
        </div>
      ) : frame === SETTINGS_SECTION_FRAME.CARD ? (
        <Card
          corner={CARD_CORNER.CONTROL}
          padding={CARD_PADDING.NONE}
          className={
            bare
              ? "ui-settings-section-card hidden"
              : "ui-settings-section-card flex min-w-0 flex-col"
          }
        >
          {children}
        </Card>
      ) : (
        children
      )}
    </section>
  );
}

const GroupedContext = createContext(false);

export function SettingsGroup({
  title,
  anchor,
  children,
}: {
  title: ReactNode;
  anchor?: Readonly<Record<string, string>> | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const headingId = useId();

  return (
    <section
      className="ui-settings-group flex min-w-0 flex-col gap-ui-16"
      aria-labelledby={headingId}
      {...anchor}
    >
      <Text
        variant={TEXT_VARIANT.DIALOG}
        as={TEXT_ELEMENT.H2}
        id={headingId}
        className="ui-settings-group-head px-ui-2"
      >
        {title}
      </Text>
      <div className="flex min-w-0 flex-col gap-page-section-gap">
        <GroupedContext value={true}>{children}</GroupedContext>
      </div>
    </section>
  );
}

function SectionHead({
  action,
  children,
}: {
  action: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  if (action === undefined || action === null || action === false) return <>{children}</>;

  return (
    <div className="flex min-w-0 items-center justify-between gap-ui-8">
      {children}
      {action}
    </div>
  );
}

export function SettingsSection({
  title,
  caption,
  action,
  anchor,
  frame = SETTINGS_SECTION_FRAME.CARD,
  empty,
  children,
}: {
  title?: ReactNode;
  caption?: ReactNode;
  action?: ReactNode;
  anchor?: Readonly<Record<string, string>> | undefined;
  frame?: SettingsSectionFrame;
  empty?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element {
  const headingId = useId();
  const grouped = use(GroupedContext);
  const captionId = useId();
  const headed = said(title);
  const captioned = headed && caption !== undefined && caption !== null && caption !== false;

  const heading = (
    <SectionHead action={action}>
      <Text
        variant={frame === SETTINGS_SECTION_FRAME.ROWS ? TEXT_VARIANT.GROUP : TEXT_VARIANT.SECTION}
        tone={TEXT_TONE.MUTED}
        as={grouped ? TEXT_ELEMENT.H3 : TEXT_ELEMENT.H2}
        id={headingId}
      >
        {title}
      </Text>
    </SectionHead>
  );

  return (
    <SectionFrame
      head={
        !headed ? undefined : captioned ? (
          <div className="flex min-w-0 flex-col gap-tight-gap">
            {heading}
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} id={captionId}>
              {caption}
            </Text>
          </div>
        ) : (
          heading
        )
      }
      labelledBy={headed ? headingId : undefined}
      describedBy={captioned ? captionId : undefined}
      anchor={anchor}
      frame={frame}
      empty={empty}
    >
      {children}
    </SectionFrame>
  );
}
