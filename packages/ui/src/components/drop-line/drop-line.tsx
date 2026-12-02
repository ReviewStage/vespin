import { createPortal } from "react-dom";
import { cssCustomProperties } from "../../css.js";

export interface DropLineAt {
  readonly top: number;
  readonly left: number;
  readonly width: number;
}

export function DropLine({ at }: { at: DropLineAt }): React.JSX.Element {
  const place = cssCustomProperties({
    "--ui-drop-line-top": `${at.top}px`,
    "--ui-drop-line-left": `${at.left}px`,
    "--ui-drop-line-width": `${at.width}px`,
  });

  return createPortal(
    <div className="ui-drop-line" style={place} aria-hidden="true" />,
    document.body,
  );
}
