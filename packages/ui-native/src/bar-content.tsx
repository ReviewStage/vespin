import { Toolbar } from "@expo/ui/swift-ui";
import { Children, type ReactNode } from "react";

export function BarContent({ children }: { readonly children: ReactNode }) {
  const items = [...Children.toArray(children)].reverse();

  return <Toolbar.Content>{items}</Toolbar.Content>;
}
