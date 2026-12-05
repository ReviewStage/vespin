import { Children, Fragment, isValidElement, type ReactNode } from "react";

interface NestedText {
  readonly modifiers: unknown;
  readonly markdownEnabled: unknown;
  readonly children: readonly NestedPart[];
}

type NestedPart = string | NestedText;

interface NestedTextProps {
  readonly children?: ReactNode;
  readonly modifiers?: unknown;
  readonly markdownEnabled?: unknown;
}

export function textChildrenOf(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? textChildrenOf(child.props.children)
      : [child],
  );
}

function partOf(child: ReactNode): NestedPart {
  if (!isValidElement<NestedTextProps>(child)) return String(child);
  const { modifiers, markdownEnabled } = child.props;

  return {
    modifiers: modifiers ?? null,
    markdownEnabled: markdownEnabled ?? null,
    children: partsOf(child.props.children),
  };
}

function partsOf(children: ReactNode): readonly NestedPart[] {
  return textChildrenOf(children).map(partOf);
}

export function nestedTextKey(children: ReactNode): string {
  return JSON.stringify(partsOf(children));
}
