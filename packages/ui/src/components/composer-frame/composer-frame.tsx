import { createElement, type HTMLAttributes, type ReactNode, type Ref } from "react";
import {
  CARD_CORNER,
  CARD_DROP_TARGET,
  CARD_ELEMENT,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
} from "../card/card.js";

export const COMPOSER_LOOK = {
  CARD: "card",
  FIELD: "field",
  INPUT: "input",
  BARE: "bare",
} as const;

export type ComposerLook = (typeof COMPOSER_LOOK)[keyof typeof COMPOSER_LOOK];

export const COMPOSER_ELEMENT = {
  FORM: "form",
  DIV: "div",
} as const;

export type ComposerElement = (typeof COMPOSER_ELEMENT)[keyof typeof COMPOSER_ELEMENT];

const LOOK_CLASS: Record<Exclude<ComposerLook, typeof COMPOSER_LOOK.CARD>, string> = {
  [COMPOSER_LOOK.FIELD]: "rounded-control border border-border bg-ground",
  [COMPOSER_LOOK.INPUT]:
    "rounded-control border border-border-strong bg-field transition-[background-color] duration-(--ui-duration-hover) ease-motion-exit focus-within:bg-field-focus",
  [COMPOSER_LOOK.BARE]: "rounded-dialog border-0 bg-transparent",
};

const DROPPING = "data-[dropping=true]:border-border-selected";

const INVALID = "data-[invalid=true]:animate-field-shake data-[invalid=true]:border-destructive";

export function ComposerFrame({
  as: Element = COMPOSER_ELEMENT.DIV,
  look = COMPOSER_LOOK.CARD,
  dropping = false,
  invalid = false,
  className,
  ref,
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLElement>, "className" | "children"> & {
  as?: ComposerElement;
  look?: ComposerLook | undefined;
  dropping?: boolean | undefined;
  invalid?: boolean | undefined;
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const owner = ["ui-composer-frame group/composer", className ?? ""]
    .filter((part) => part !== "")
    .join(" ");

  if (look === COMPOSER_LOOK.CARD) {
    return (
      <Card
        {...rest}
        as={Element === COMPOSER_ELEMENT.FORM ? CARD_ELEMENT.FORM : CARD_ELEMENT.DIV}
        look={CARD_LOOK.SURFACE}
        corner={CARD_CORNER.CARD}
        padding={CARD_PADDING.NONE}
        shadow={CARD_SHADOW.CARD}
        invalid={invalid}
        className={owner}
        ref={ref}
        {...{ [CARD_DROP_TARGET]: dropping ? "true" : undefined }}
      >
        {children}
      </Card>
    );
  }

  return createElement(
    Element,
    {
      ...rest,
      ref,
      className: [LOOK_CLASS[look], DROPPING, INVALID, owner].join(" "),
      noValidate: Element === COMPOSER_ELEMENT.FORM ? true : undefined,
      "data-look": look,
      "data-dropping": dropping ? "true" : undefined,
      "data-invalid": invalid ? "true" : undefined,
    },
    children,
  );
}
