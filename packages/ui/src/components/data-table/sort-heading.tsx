import type { ReactNode } from "react";
import type { SortDirection } from "../../sort-direction.js";
import { SORT_DIRECTION } from "../../sort-direction.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

const SORT_BUTTON =
  "m-0 inline-flex items-baseline border-0 bg-transparent p-0 text-inherit [font:inherit] cursor-press outline-offset-2";

export function SortHeading({
  direction,
  onPress,
  children,
}: {
  direction: SortDirection | undefined;
  onPress: ((event: React.MouseEvent<HTMLButtonElement>) => void) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <button type="button" className={SORT_BUTTON} onClick={onPress}>
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.LABEL}
        tone={direction === undefined ? TEXT_TONE.MUTED : TEXT_TONE.DEFAULT}
      >
        {children}
        {direction ? (
          <span aria-hidden="true">{direction === SORT_DIRECTION.ASCENDING ? " ▲" : " ▼"}</span>
        ) : null}
      </Text>
    </button>
  );
}
