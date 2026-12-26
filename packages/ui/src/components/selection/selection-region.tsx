import type { ReactNode } from "react";
import {
  type ListSelection,
  ListSelectionContext,
  PLAIN_PRESS,
  type PlainPress,
  selectionRoot,
  useListSelection,
} from "./list-selection.js";

export {
  type ListSelection,
  PLAIN_PRESS,
  type PlainPress,
  selectionRun,
} from "./list-selection.js";

export function SelectionRegion({
  id,
  selection,
  order,
  bringIn,
  plain = PLAIN_PRESS.KEEPS,
  children,
}: {
  id: string;
  selection: ListSelection;
  order?: readonly (readonly string[])[] | undefined;
  bringIn?: ((key: string, then: () => void) => boolean) | undefined;
  plain?: PlainPress | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const chooser = useListSelection(selection, order, bringIn, plain);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the region only hears the keys its rows' presses raise, which bubble to it; the presses are the controls.
    <div
      id={id}
      className="ui-selection-region contents"
      {...selectionRoot()}
      onKeyDown={(event) => {
        chooser.onKeyDown(event);
      }}
    >
      <ListSelectionContext value={chooser.selecting}>{children}</ListSelectionContext>
    </div>
  );
}
