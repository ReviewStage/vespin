import { SEPARATOR_LINE, SEPARATOR_ORIENTATION } from "../separator/separator.js";

export function DocumentRule({
  decorative = true,
}: {
  decorative?: boolean | undefined;
}): React.JSX.Element {
  return (
    <hr
      role={decorative ? "none" : "separator"}
      aria-orientation={decorative ? undefined : SEPARATOR_ORIENTATION.HORIZONTAL}
      className={`document-rule -mx-ui-8 flex-none ${SEPARATOR_LINE.horizontal}`}
    />
  );
}
