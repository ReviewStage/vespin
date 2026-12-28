import { createContext, type ReactNode, use, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { said } from "../../said.js";
import { KEPT_SCROLL, usePlaceKept } from "../../scroll-kept.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { type PageScroll, PageScrollContext } from "../page-frame/page-scroll.js";
import { useHeadingAway } from "../page-header/heading-away.js";
import { PAGE_HEADER_END, PAGE_HEADER_LOOK, PageHeader } from "../page-header/page-header.js";
import {
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
} from "../settings-section/settings-section.js";
import { Skeleton } from "../skeleton/skeleton.js";
import { TEXT_TONE, Text } from "../text/text.js";
import { TOOLBAR_INSET, TOOLBAR_LOOK, Toolbar, type ToolbarLook } from "../toolbar/toolbar.js";

const SKELETON_TITLE_WIDTH = "calc(5 * var(--ui-control-height))";

export const SETTINGS_PAGE_WIDTH = {
  MEASURE: "measure",
  WIDE: "wide",
} as const;

export type SettingsPageWidth = (typeof SETTINGS_PAGE_WIDTH)[keyof typeof SETTINGS_PAGE_WIDTH];

const SettingsPageActionSlot = createContext<HTMLElement | null>(null);

export function SettingsPageAction({ children }: { children: ReactNode }): React.ReactNode {
  const slot = use(SettingsPageActionSlot);

  return slot === null ? null : createPortal(children, slot);
}

export function SettingsPageColumn({
  title,
  mark,
  titleReplayMasked,
  titleId,
  description,
  actions,
  width = SETTINGS_PAGE_WIDTH.MEASURE,
  titled = false,
  titledWhenNarrow = false,
  look = SETTINGS_PAGE_LOOK.PAGE,
  scroller,
  head,
  children,
}: {
  title: ReactNode;
  mark?: ReactNode;
  titleReplayMasked?: boolean | undefined;
  titleId?: string | undefined;
  description?: ReactNode;
  actions?: ReactNode;
  width?: SettingsPageWidth | undefined;
  titled?: boolean | undefined;
  titledWhenNarrow?: boolean | undefined;
  look?: SettingsPageLook | undefined;
  scroller?: React.RefObject<HTMLDivElement | null> | undefined;
  head?: React.Ref<HTMLDivElement> | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const own = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const page = scroller ?? own;
  const sections = useRef<HTMLDivElement>(null);
  const [scroll] = useState((): PageScroll => ({ scroller: page, shiftedBy: sections }));

  return (
    <div
      ref={page}
      data-width={width}
      data-look={look}
      className="ui-settings-page @container/ui-settings-page box-border min-h-0 min-w-0 grow basis-0 overflow-x-clip overflow-y-auto overscroll-contain scroll-py-page-inset [scrollbar-gutter:stable]"
    >
      <div
        className={
          titled
            ? "ui-settings-page-column mx-auto pt-title-under-bar"
            : titledWhenNarrow
              ? "ui-settings-page-column mx-auto room-narrow:pt-title-under-bar"
              : "ui-settings-page-column mx-auto"
        }
      >
        {titled ? (
          <>
            {said(description) ? (
              <div className="ui-settings-page-head mb-ui-24 flex items-center gap-ui-12">
                {said(mark) ? <div className="flex flex-none">{mark}</div> : null}
                <Text tone={TEXT_TONE.MUTED}>{description}</Text>
              </div>
            ) : null}
            <div
              ref={setSlot}
              className="ui-settings-page-actions mb-ui-24 flex flex-wrap items-center gap-control-gap empty:hidden"
            />
          </>
        ) : (
          <div
            ref={head}
            className={
              titledWhenNarrow
                ? "ui-settings-page-head mb-ui-24 room-narrow:hidden"
                : "ui-settings-page-head mb-ui-24"
            }
          >
            <PageHeader
              mark={mark}
              title={<ReplayWords masked={titleReplayMasked}>{title}</ReplayWords>}
              titleId={titleId}
              description={description}
              actions={actions}
              actionsSlot={setSlot}
              end={PAGE_HEADER_END.WORDS}
              look={
                look === SETTINGS_PAGE_LOOK.DIALOG ? PAGE_HEADER_LOOK.DIALOG : PAGE_HEADER_LOOK.PAGE
              }
            />
          </div>
        )}
        <div
          ref={sections}
          className="ui-settings-page-sections flex min-w-0 flex-col gap-page-section-gap"
        >
          <PageScrollContext value={scroll}>
            <SettingsPageActionSlot value={slot}>{children}</SettingsPageActionSlot>
          </PageScrollContext>
        </div>
      </div>
    </div>
  );
}

export const SETTINGS_PAGE_LOOK = {
  PAGE: "page",
  DIALOG: "dialog",
} as const;

export type SettingsPageLook = (typeof SETTINGS_PAGE_LOOK)[keyof typeof SETTINGS_PAGE_LOOK];

export function SettingsPage({
  title,
  mark,
  titleReplayMasked,
  description,
  actions,
  lead,
  look = TOOLBAR_LOOK.WINDOW,
  width = SETTINGS_PAGE_WIDTH.MEASURE,
  subject,
  children,
}: {
  title: ReactNode;
  mark?: ReactNode;
  titleReplayMasked?: boolean | undefined;
  description?: ReactNode;
  actions?: ReactNode;
  lead?: ReactNode;
  look?: ToolbarLook | undefined;
  width?: SettingsPageWidth | undefined;
  subject?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const page = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const named = useHeadingAway(page, head);
  const phone = look === TOOLBAR_LOOK.PHONE;
  usePlaceKept(page, KEPT_SCROLL.SETTINGS, subject);

  return (
    <div className="ui-settings-page-frame flex h-full min-h-0 min-w-0 grow basis-0 flex-col">
      <Toolbar
        lead={lead}
        {...(phone
          ? {
              look,
              place: "settings-page",
              start: TOOLBAR_INSET.COLUMN,
              end: TOOLBAR_INSET.COLUMN,
              title,
              titleReplayMasked,
              actions,
            }
          : { pickUp: { name: named.name, shown: named.away } })}
      />
      <SettingsPageColumn
        mark={mark}
        title={title}
        titleReplayMasked={titleReplayMasked}
        description={description}
        actions={actions}
        width={width}
        titled={phone}
        scroller={page}
        head={head}
      >
        {children}
      </SettingsPageColumn>
    </div>
  );
}

export function SettingsPageSkeleton({
  label,
  lead,
  look,
  sections,
}: {
  label: string;
  lead?: ReactNode;
  look?: ToolbarLook | undefined;
  sections: readonly SettingsSectionSkeletonLayout[];
}): React.JSX.Element {
  return (
    <SettingsPage title={<Skeleton width={SKELETON_TITLE_WIDTH} />} lead={lead} look={look}>
      <SettingsSectionsSkeleton label={label} sections={sections} />
    </SettingsPage>
  );
}
