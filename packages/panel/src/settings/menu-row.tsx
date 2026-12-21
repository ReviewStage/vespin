import { searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  dropBelowStart,
  MoreButton,
  moreLabel,
  opensMenu,
  SettingsFoldRow,
  SettingsRow,
  type SettingsRowAlign,
  type SettingsRowControl,
  type SettingsRowControls,
  type SettingsRowIndent,
  type SettingsRowLead,
  useMenu,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { Array as Arr } from "effect";
import { type KeyboardEvent, type ReactNode, useRef } from "react";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import { replayMaskedError } from "./marks.js";

type MenuRowActions = readonly MenuAction[] | readonly (readonly MenuAction[])[];

interface MenuRowWords {
  label: ReactNode;
  adornment?: ReactNode;
  description?: ReactNode;
  error?: ShownError | undefined;
  below?: ReactNode;
  leading?: ReactNode;
  lead?: SettingsRowLead;
  control?: ReactNode;
  describedControl?: (control: SettingsRowControl) => ReactNode;
  landed?: boolean;
  editing?: boolean;
  controls?: SettingsRowControls;
  align?: SettingsRowAlign;
  indent?: SettingsRowIndent;
  fold?: { body: ReactNode; label: string; defaultOpen: boolean };
  end?: ReactNode;
}

type MenuRowBody =
  | { row: MenuRowWords; children?: undefined }
  | {
      row?: undefined;
      children: ReactNode;
    };

function grouped(actions: MenuRowActions): actions is readonly (readonly MenuAction[])[] {
  return actions.every((entry) => Arr.isArray(entry));
}

function groupsOf(actions: MenuRowActions): readonly (readonly MenuAction[])[] {
  const groups = grouped(actions) ? actions : [actions];

  return groups.filter((group) => group.length > 0);
}

export function MenuRow({
  thing,
  actions,
  heading,
  anchor,
  row,
  children,
}: MenuRowBody & {
  thing: string;
  actions: MenuRowActions;
  heading?: string;
  anchor?: string;
}): React.JSX.Element {
  const menu = useMenu(true);
  const door = useRef<HTMLButtonElement | null>(null);
  const groups = groupsOf(actions);
  const acting = groups.length > 0;

  const more = acting ? <MoreButton ref={door} thing={thing} {...menu.trigger()} /> : null;

  const keyMenu = (event: KeyboardEvent<HTMLElement>) => {
    if (!opensMenu(event)) return;
    event.preventDefault();
    const held = event.target instanceof HTMLElement ? event.target : event.currentTarget;
    menu.show(dropBelowStart(event.currentTarget), held);
  };

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the right-click and the menu key are further doors to the ⋯ beside it. */}
      <div
        className={
          row === undefined
            ? "settings-row menu-row flex min-h-settings-row-pair items-center justify-between gap-ui-12"
            : "menu-row"
        }
        {...(anchor ? searchAnchorProps(anchor) : undefined)}
        {...(acting ? menu.contextMenu(door) : undefined)}
        onKeyDown={acting ? keyMenu : undefined}
      >
        {row === undefined ? (
          <>
            {children}
            {more}
          </>
        ) : row.fold !== undefined ? (
          <SettingsFoldRow
            indent={row.indent}
            leading={row.leading}
            label={row.label}
            adornment={row.adornment}
            description={row.description}
            foldLabel={row.fold.label}
            defaultOpen={row.fold.defaultOpen}
            actions={() => more}
            controls={row.controls}
            control={
              row.control === undefined && row.describedControl === undefined
                ? undefined
                : (control) => (
                    <>
                      {row.control}
                      {row.describedControl?.(control)}
                    </>
                  )
            }
          >
            {row.fold.body}
          </SettingsFoldRow>
        ) : (
          <SettingsRow
            indent={row.indent}
            lead={row.lead}
            leading={row.leading}
            label={row.label}
            adornment={row.adornment}
            description={row.description}
            error={replayMaskedError(row.error)}
            landed={row.landed}
            editing={row.editing}
            controls={row.controls}
            align={row.align}
            below={row.below === undefined || row.below === null ? undefined : () => row.below}
            end={() => (
              <>
                {more}
                {row.end}
              </>
            )}
          >
            {(control) => (
              <>
                {row.control}
                {row.describedControl?.(control)}
              </>
            )}
          </SettingsRow>
        )}
      </div>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(thing)}
          menu={menu.drawn}
          groups={groups}
          replayUnmasked
          {...(heading === undefined ? undefined : { heading })}
          onClose={menu.close}
        />
      )}
    </>
  );
}
