import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { ForwardIcon } from "../../icons/lucide-glyphs.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { BackButton, NO_BACK_KEY } from "../back-button/back-button.js";
import { IconButton } from "../button/button.js";
import { DIALOG_SIZE, Dialog, type DialogHandle } from "../dialog/dialog.js";
import { GAP, LAYOUT_ELEMENT, Stack } from "../layout/layout.js";
import { NAV_CURRENT, NavItem } from "../nav-item/nav-item.js";
import { useRovingKeys } from "../roving-keys/roving-keys.js";
import { ScrollArea } from "../scroll-area/scroll-area.js";
import { SETTINGS_PAGE_LOOK, SettingsPageColumn } from "../settings-page/settings-page.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { TOOLBAR_INSET, TOOLBAR_LOOK, Toolbar } from "../toolbar/toolbar.js";

export interface SettingsDialogSection<Id extends string> {
  readonly id: Id;
  readonly title: string;
  readonly icon: ReactNode;
}

export interface SettingsDialogProps<Id extends string> {
  open: boolean;
  title: string;
  titleReplayMasked?: boolean | undefined;
  sections: readonly SettingsDialogSection<Id>[];
  current: Id;
  onChoose: (id: Id) => void;
  closeLabel?: string | undefined;
  onDismiss: () => void;
  onExited?: (() => void) | undefined;
  children: ReactNode;
}

const CLOSE = "Close";

const PLACE = "settings-dialog";

const ROOM = "group/settings-dialog flex min-h-0 min-w-0 flex-1 flex-col";

const GRID =
  "ui-settings-dialog grid min-h-0 min-w-0 flex-1 grid-cols-dialog-sections room-narrow:grid-cols-1";

const LIST =
  "ui-settings-dialog-list flex min-h-0 min-w-0 flex-col gap-tight-gap border-e border-border bg-sidebar px-column-inset pt-dialog-inset pb-column-inset room-narrow:border-e-0 room-narrow:bg-transparent room-narrow:pt-title-under-bar room-narrow:group-data-[listed=false]/settings-dialog:hidden";

const LIST_ROOM = "-m-ring-reach flex min-h-0 flex-1 flex-col";

const PAGE =
  "ui-settings-dialog-page flex min-h-0 min-w-0 flex-col room-narrow:group-data-[listed=true]/settings-dialog:hidden";

const LABEL = "flex min-w-0 items-center px-row-inset room-narrow:hidden";

const LIST_BAR = "hidden room-narrow:group-data-[listed=true]/settings-dialog:block";

const PAGE_BAR = "hidden room-narrow:group-data-[listed=false]/settings-dialog:block";

const PHONE_ONLY = "hidden room-narrow:flex";

function useHandedFocus(
  listed: boolean,
  list: React.RefObject<HTMLElement | null>,
  bar: React.RefObject<HTMLElement | null>,
): void {
  const last = useRef(listed);

  useLayoutEffect(() => {
    if (last.current === listed) return;
    last.current = listed;
    const held = document.activeElement;

    if (held instanceof HTMLElement && held.getClientRects().length > 0) return;

    const to = listed
      ? list.current?.querySelector<HTMLElement>("[aria-current]")
      : bar.current?.querySelector<HTMLElement>("button");

    to?.focus();
  }, [listed, list, bar]);
}

export function SettingsDialog<Id extends string>({
  open,
  title,
  titleReplayMasked = false,
  sections,
  current,
  onChoose,
  closeLabel = CLOSE,
  onDismiss,
  onExited,
  children,
}: SettingsDialogProps<Id>): React.JSX.Element {
  const dialog = useRef<DialogHandle>(null);
  const list = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const pageTitleId = useId();
  const [listed, setListed] = useState(true);
  const roving = useRovingKeys<HTMLDivElement>();
  useHandedFocus(listed, list, bar);
  const shown = sections.find((section) => section.id === current);

  const close = (
    <IconButton
      icon={<GLYPH.CLOSE />}
      label={closeLabel}
      onClick={() => dialog.current?.dismiss()}
    />
  );

  return (
    <Dialog
      ref={dialog}
      open={open}
      size={DIALOG_SIZE.SECTIONS}
      labelledBy={titleId}
      replayUnmasked
      onDismiss={onDismiss}
      onExited={onExited}
    >
      <div className={ROOM} data-listed={listed}>
        <div className={LIST_BAR}>
          <Toolbar
            look={TOOLBAR_LOOK.PHONE}
            place={PLACE}
            start={TOOLBAR_INSET.COLUMN}
            end={TOOLBAR_INSET.COLUMN}
            title={<ReplayWords masked={titleReplayMasked}>{title}</ReplayWords>}
            titleReplayUnmasked={!titleReplayMasked}
            actions={close}
          />
        </div>
        <div ref={bar} className={PAGE_BAR}>
          <Toolbar
            look={TOOLBAR_LOOK.PHONE}
            place={PLACE}
            start={TOOLBAR_INSET.COLUMN}
            end={TOOLBAR_INSET.COLUMN}
            lead={
              <ReplayWords masked={titleReplayMasked}>
                <BackButton
                  label={title}
                  place={title}
                  command={NO_BACK_KEY}
                  onBack={() => setListed(true)}
                />
              </ReplayWords>
            }
            title={shown?.title ?? ""}
            titleReplayUnmasked
            actions={close}
          />
        </div>
        <div className={GRID}>
          <div ref={list} className={LIST}>
            <div className={LABEL}>
              <Text
                variant={TEXT_VARIANT.GROUP}
                as={TEXT_ELEMENT.H2}
                id={titleId}
                truncate
                className="flex-1"
              >
                <ReplayWords masked={titleReplayMasked}>{title}</ReplayWords>
              </Text>
            </div>
            <div className={LIST_ROOM}>
              <ScrollArea>
                <div {...roving} className="p-ring-reach">
                  <Stack as={LAYOUT_ELEMENT.UL} gap={GAP.ROW} aria-labelledby={titleId}>
                    {sections.map((section) => (
                      <li key={section.id}>
                        <NavItem
                          icon={section.icon}
                          current={section.id === current ? NAV_CURRENT.PAGE : undefined}
                          roving
                          mark={
                            <span className={PHONE_ONLY}>
                              <ForwardIcon />
                            </span>
                          }
                          onClick={() => {
                            onChoose(section.id);
                            setListed(false);
                          }}
                        >
                          {section.title}
                        </NavItem>
                      </li>
                    ))}
                  </Stack>
                </div>
              </ScrollArea>
            </div>
          </div>
          <section className={PAGE} aria-labelledby={pageTitleId}>
            <SettingsPageColumn
              title={shown?.title ?? ""}
              titleId={pageTitleId}
              actions={close}
              titledWhenNarrow
              look={SETTINGS_PAGE_LOOK.DIALOG}
            >
              {children}
            </SettingsPageColumn>
          </section>
        </div>
      </div>
    </Dialog>
  );
}
