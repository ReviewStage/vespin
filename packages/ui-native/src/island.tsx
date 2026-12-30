import { Group } from "@expo/ui/swift-ui";
import { tint } from "@expo/ui/swift-ui/modifiers";
import { useRecyclerViewContext } from "@shopify/flash-list/dist/recyclerview/RecyclerViewContextProvider";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useState,
} from "react";
import { InlineHost } from "./inline-host.js";
import { useColors } from "./tokens/colors.js";

const OWN_HEIGHT = { vertical: true } as const;

const ListOpening = createContext(false);

export const ListOpeningProvider = ListOpening.Provider;

export function Island({ children }: { readonly children: ReactNode }) {
  const colors = useColors();
  const id = useId();
  const list = useRecyclerViewContext();
  const opening = useContext(ListOpening);
  const [laidOut, setLaidOut] = useState(false);
  const pending = opening && !laidOut;

  useLayoutEffect(() => {
    if (!pending || list === undefined) return undefined;
    list.markChildLayoutAsPending(id);

    return () => list.unmarkChildLayoutAsPending(id);
  }, [pending, list, id]);

  const onLayoutContent = useCallback(() => setLaidOut(true), []);

  return (
    <InlineHost matchContents={OWN_HEIGHT} onLayoutContent={onLayoutContent}>
      <Group modifiers={[tint(colors.TEXT)]}>{children}</Group>
    </InlineHost>
  );
}
