import type { PointerEventHandler, ReactNode } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";

export const SETTINGS_ORDER_HANDLE = "[data-settings-order-handle]";

export interface SettingsOrderedRow {
  readonly key: string;
  readonly row: ReactNode;
}

export function SettingsOrderedRows({
  label,
  rows,
  onPointerDown,
  gutter = false,
}: {
  label: string;
  rows: readonly SettingsOrderedRow[];
  onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
  gutter?: boolean | undefined;
}): React.JSX.Element {
  const movable = onPointerDown !== undefined && rows.length > 1;

  return (
    <ol
      className="ui-settings-ordered-rows"
      aria-label={label}
      data-movable={movable}
      data-gutter={movable || gutter}
      onPointerDown={movable ? onPointerDown : undefined}
    >
      {rows.map(({ key, row }) => (
        <li key={key} className="ui-settings-ordered-row">
          {movable ? (
            <span className="ui-settings-ordered-grip" data-settings-order-handle="" aria-hidden>
              <GLYPH.DRAG_HANDLE />
            </span>
          ) : null}
          <div className="ui-settings-ordered-body">{row}</div>
        </li>
      ))}
    </ol>
  );
}
