import { type MenuRow, type PopoverAlign, type PopoverSide, SearchableMenu } from "@repo/ui";
import { useId } from "react";
import type { MenuAction } from "./action-menu.js";

export interface ActionSearch {
  readonly label: string;
  readonly placeholder: string;
  readonly noMatch: string;
  readonly actions: readonly MenuAction[];
  readonly note?: React.ReactNode;
  readonly replayUnmasked?: boolean | undefined;
}

interface ActionSearchPlace {
  readonly align: PopoverAlign;
  readonly side?: PopoverSide | undefined;
}

function actionRows(actions: readonly MenuAction[]): readonly MenuRow[] {
  return actions.map((action, at) => ({
    id: String(at),
    label: action.label,
    icon: action.icon,
    detail: action.detail,
    ...(action.detail !== undefined && { terms: [action.detail] }),
    card: action.card,
    replayMasked: action.replayMasked,
  }));
}

function checkedRows(actions: readonly MenuAction[]): ReadonlySet<string> {
  return new Set(actions.flatMap((action, at) => (action.checked === true ? [String(at)] : [])));
}

export function ActionSearchMenu({
  id,
  search,
  place,
  leaving,
  menuRef,
  onDone,
  onClose,
  onLeave,
}: {
  id?: string | undefined;
  search: ActionSearch;
  place: ActionSearchPlace;
  leaving?: boolean | undefined;
  menuRef?: ((element: HTMLElement | null) => void) | undefined;
  onDone: () => void;
  onClose: () => void;
  onLeave: (left: EventTarget | null) => void;
}): React.JSX.Element {
  const minted = useId();
  const { actions } = search;

  return (
    <SearchableMenu
      align={place.align}
      side={place.side}
      id={id ?? minted}
      ref={menuRef}
      leaving={leaving}
      label={search.label}
      placeholder={search.placeholder}
      rows={actionRows(actions)}
      value={undefined}
      checked={checkedRows(actions)}
      note={search.note}
      noMatch={search.noMatch}
      replayUnmasked={search.replayUnmasked}
      onPick={(picked) => {
        const action = actions[Number(picked)];

        if (action === undefined) return;

        if (action.stays !== true) onDone();
        action.onSelect();
      }}
      onClose={onClose}
      onLeave={onLeave}
    />
  );
}
