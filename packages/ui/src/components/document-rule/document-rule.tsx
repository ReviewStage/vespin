import { SEPARATOR_LINE, SEPARATOR_ORIENTATION } from "../separator/separator.js";

export function DocumentRule(): React.JSX.Element {
  return (
    <hr
      aria-orientation={SEPARATOR_ORIENTATION.HORIZONTAL}
      className={`document-rule -mx-ui-8 flex-none ${SEPARATOR_LINE.horizontal}`}
    />
  );
}
