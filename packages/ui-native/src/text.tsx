import { Text as SwiftUIText } from "@expo/ui/swift-ui";
import { type ComponentProps, createElement, isValidElement, type ReactNode } from "react";
import { nestedTextKey, textChildrenOf } from "./nested-text-model.js";

type TextProps = ComponentProps<typeof SwiftUIText>;

function swiftUIChild(child: ReactNode, at: number): ReactNode {
  if (!isValidElement<TextProps>(child) || child.type !== Text) return child;

  return createElement(
    SwiftUIText,
    { ...child.props, key: at },
    swiftUIChildren(child.props.children),
  );
}

function swiftUIChildren(children: ReactNode): ReactNode[] {
  return textChildrenOf(children).map(swiftUIChild);
}

export function Text(props: TextProps) {
  const children = swiftUIChildren(props.children);

  if (!children.some(isValidElement)) return <SwiftUIText {...props} />;

  return (
    <SwiftUIText key={nestedTextKey(children)} {...props}>
      {children}
    </SwiftUIText>
  );
}
