import { Children, type HTMLAttributes, isValidElement, type ReactNode, type Ref } from "react";
import { Card as ShadcnCard } from "../../shadcn/card.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text, type TextElement } from "../text/text.js";

export const CARD_PADDING = {
  FLUSH: "flush",
  NONE: "none",
  SNUG: "snug",
  THIN: "thin",
  COMPACT: "compact",
  REGULAR: "regular",
} as const;

export type CardPadding = (typeof CARD_PADDING)[keyof typeof CARD_PADDING];

export const CARD_LOOK = {
  SURFACE: "surface",
  RAISED: "raised",
  TINT: "tint",
  CODE: "code",
  OUTLINE: "outline",
  WELL: "well",
  TRAY: "tray",
} as const;

export type CardLook = (typeof CARD_LOOK)[keyof typeof CARD_LOOK];

export const CARD_CORNER = {
  CARD: "card",
  CONTROL: "control",
  MENU: "menu",
  DIALOG: "dialog",
} as const;

export type CardCorner = (typeof CARD_CORNER)[keyof typeof CARD_CORNER];

export const CARD_ELEMENT = {
  DIV: "div",
  ARTICLE: "article",
  FIGURE: "figure",
  LI: "li",
  SECTION: "section",
  SPAN: "span",
  FORM: "form",
} as const;

export type CardElement = (typeof CARD_ELEMENT)[keyof typeof CARD_ELEMENT];

export const CARD_SHADOW = {
  NONE: "none",
  SOFT: "soft",
  CARD: "card",
  MENU: "menu",
  DIALOG: "dialog",
  TOAST: "toast",
} as const;

export type CardShadow = (typeof CARD_SHADOW)[keyof typeof CARD_SHADOW];

export const CARD_HOVER = {
  NONE: "none",
  WASH: "wash",
  LIFT: "lift",
} as const;

export type CardHover = (typeof CARD_HOVER)[keyof typeof CARD_HOVER];

export const CARD_DROP_TARGET = "data-drop-target";

const PADDING_CLASS: Record<CardPadding, string> = {
  [CARD_PADDING.FLUSH]: "p-0",
  [CARD_PADDING.NONE]: "",
  [CARD_PADDING.SNUG]: "px-card py-card-snug",
  [CARD_PADDING.THIN]: "p-card-thin",
  [CARD_PADDING.COMPACT]: "px-card py-card-compact",
  [CARD_PADDING.REGULAR]: "p-card",
};

const LOOK_CLASS: Record<CardLook, string> = {
  [CARD_LOOK.SURFACE]: "bg-card-surface",
  [CARD_LOOK.RAISED]: "bg-background [--ui-sticky-ground:var(--ui-color-overlay)]",
  [CARD_LOOK.TINT]: "bg-muted",
  [CARD_LOOK.CODE]: "bg-card-code",
  [CARD_LOOK.OUTLINE]: "bg-transparent",
  [CARD_LOOK.WELL]: "bg-well",
  [CARD_LOOK.TRAY]: "",
};

function edgeClass(look: CardLook): string {
  return look === CARD_LOOK.WELL ? "border-transparent" : "border-card-edge";
}

const SHADOW_CLASS: Record<CardShadow, string> = {
  [CARD_SHADOW.NONE]: "",
  [CARD_SHADOW.SOFT]: "shadow-card-soft",
  [CARD_SHADOW.CARD]: "shadow-card",
  [CARD_SHADOW.MENU]: "shadow-menu",
  [CARD_SHADOW.DIALOG]: "shadow-dialog",
  [CARD_SHADOW.TOAST]: "shadow-toast",
};

const HOVER_CLASS: Record<CardHover, string> = {
  [CARD_HOVER.NONE]: "",
  [CARD_HOVER.WASH]:
    "hover:bg-[linear-gradient(var(--color-muted),var(--color-muted))] data-[lit=true]:bg-[linear-gradient(var(--color-muted),var(--color-muted))]",
  [CARD_HOVER.LIFT]: "hover:shadow-card-lift data-[lit=true]:shadow-card-lift",
};

const FIRM_EDGE_CLASS = "hover:border-card-edge-firm data-[lit=true]:border-card-edge-firm";

const INVALID_CLASS =
  "data-[invalid=true]:animate-field-shake data-[invalid=true]:border-destructive";

const DROP_TARGET_CLASS =
  "data-[drop-target=true]:border-card-drop data-[drop-target=true]:bg-[linear-gradient(var(--color-muted),var(--color-muted))]";

function cornerClass(look: CardLook, corner: CardCorner): string {
  if (corner === CARD_CORNER.MENU) return "rounded-menu";

  if (corner === CARD_CORNER.DIALOG) return "rounded-dialog";

  if (look === CARD_LOOK.RAISED) return "rounded-card-raised";

  return corner === CARD_CORNER.CONTROL ? "rounded-control" : "rounded-card";
}

function overflowClass(look: CardLook, padding: CardPadding): string {
  if (look === CARD_LOOK.RAISED) return "overflow-visible";

  if (padding !== CARD_PADDING.FLUSH) return "";

  return "overflow-clip [--ui-focus-ring-offset:var(--ui-focus-ring-inset)]";
}

function transitionClass(look: CardLook, hover: CardHover): string {
  if (hover === CARD_HOVER.LIFT) return "";

  if (look !== CARD_LOOK.WELL && hover === CARD_HOVER.NONE) return "";

  return "transition-[border-color] duration-(--ui-duration-hover) ease-plain";
}

function defaultShadow(look: CardLook): CardShadow {
  return look === CARD_LOOK.WELL ? CARD_SHADOW.NONE : CARD_SHADOW.CARD;
}

function trayClass(className: string | undefined): string {
  return `ui-card flex min-w-0 flex-col rounded-card-tray border-0 p-ui-4 ${className ?? ""}`.trimEnd();
}

const ON_TRAY_CLASS =
  "ui-card-on-tray flex min-w-0 flex-auto flex-col gap-card-part rounded-card-on-tray";

function onTrayClass(padding: CardPadding): string {
  if (padding === CARD_PADDING.FLUSH) return `${ON_TRAY_CLASS} overflow-clip`;

  if (padding === CARD_PADDING.NONE) return ON_TRAY_CLASS;

  return `${ON_TRAY_CLASS} ${padding === CARD_PADDING.THIN ? "p-card-thin" : "p-card-compact"}`;
}

function isFooter(child: ReactNode): boolean {
  return isValidElement(child) && child.type === CardFooter;
}

function OnTray({
  padding,
  children,
}: {
  padding: CardPadding;
  children: ReactNode;
}): React.JSX.Element {
  const parts = Children.toArray(children);

  return (
    <>
      <div className={onTrayClass(padding)}>{parts.filter((part) => !isFooter(part))}</div>
      {parts.filter(isFooter)}
    </>
  );
}

function frameClass(
  look: CardLook,
  corner: CardCorner,
  padding: CardPadding,
  shadow: CardShadow,
  hover: CardHover,
  dashed: boolean,
  className: string | undefined,
): string {
  return [
    "ui-card",
    LOOK_CLASS[look],
    edgeClass(look),
    cornerClass(look, corner),
    PADDING_CLASS[padding],
    overflowClass(look, padding),
    dashed ? "border-dashed" : "",
    SHADOW_CLASS[shadow],
    HOVER_CLASS[hover],
    hover === CARD_HOVER.NONE ? "" : FIRM_EDGE_CLASS,
    INVALID_CLASS,
    DROP_TARGET_CLASS,
    transitionClass(look, hover),
    className ?? "",
  ]
    .filter((part) => part !== "")
    .join(" ");
}

export function Card({
  as: Element = CARD_ELEMENT.DIV,
  look = CARD_LOOK.SURFACE,
  corner = CARD_CORNER.CARD,
  padding = CARD_PADDING.REGULAR,
  shadow: asked,
  hover = CARD_HOVER.NONE,
  lit = false,
  selected = false,
  dashed = false,
  invalid = false,
  className,
  ref,
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLElement>, "className" | "children"> & {
  as?: CardElement;
  look?: CardLook;
  corner?: CardCorner;
  padding?: CardPadding;
  shadow?: CardShadow | undefined;
  hover?: CardHover;
  lit?: boolean | undefined;
  selected?: boolean | undefined;
  dashed?: boolean | undefined;
  invalid?: boolean | undefined;
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const tray = look === CARD_LOOK.TRAY;
  const shadow = tray ? CARD_SHADOW.NONE : (asked ?? defaultShadow(look));

  return (
    <ShadcnCard
      {...rest}
      as={Element}
      ref={ref}
      className={
        tray
          ? trayClass(className)
          : frameClass(look, corner, padding, shadow, hover, dashed, className)
      }
      data-look={look}
      data-corner={corner}
      data-padding={padding}
      data-shadow={shadow === CARD_SHADOW.NONE ? undefined : shadow}
      data-hover={hover === CARD_HOVER.NONE ? undefined : hover}
      data-lit={lit ? "true" : undefined}
      data-selected={selected ? "true" : undefined}
      data-dashed={dashed ? "true" : undefined}
      data-invalid={invalid ? "true" : undefined}
      noValidate={Element === CARD_ELEMENT.FORM ? true : undefined}
    >
      {tray ? <OnTray padding={padding}>{children}</OnTray> : children}
    </ShadcnCard>
  );
}

export function MenuCardFrame({
  as,
  children,
  ...props
}: HTMLAttributes<HTMLElement> & {
  as?: CardElement | undefined;
  inert?: boolean | undefined;
  ref?: Ref<HTMLElement> | undefined;
}): React.JSX.Element {
  return (
    <Card
      {...props}
      {...(as === undefined ? {} : { as })}
      look={CARD_LOOK.RAISED}
      corner={CARD_CORNER.MENU}
      shadow={CARD_SHADOW.MENU}
      padding={CARD_PADDING.NONE}
    >
      {children}
    </Card>
  );
}

export function CardHead({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Text
      as={TEXT_ELEMENT.DIV}
      variant={TEXT_VARIANT.GROUP}
      className="ui-card-head flex min-h-control min-w-0 flex-wrap items-center justify-between gap-x-card-head-gap gap-y-card-head-block px-card-head-inline py-card-head-block"
    >
      {children}
    </Text>
  );
}

export function CardHeader({
  title,
  titleAs = TEXT_ELEMENT.H3,
  description,
  icon,
  action,
}: {
  title: ReactNode;
  titleAs?: TextElement | undefined;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
}): React.JSX.Element {
  return (
    <div className="ui-card-header flex min-w-0 items-start gap-card-part">
      {icon === undefined ? null : (
        <span className="flex min-h-card-title-line min-w-ui-20 flex-none items-center justify-center text-muted-foreground [&>svg]:size-ui-16">
          {icon}
        </span>
      )}
      <div className="grid min-w-0 flex-1 gap-ui-2 wrap-anywhere">
        <Text as={titleAs} variant={TEXT_VARIANT.LABEL} className="tracking-title">
          {title}
        </Text>
        {description === undefined ? null : (
          <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {description}
          </Text>
        )}
      </div>
      {action === undefined ? null : (
        <div className="flex h-card-title-line max-w-1/2 flex-none items-center gap-ui-4">
          {action}
        </div>
      )}
    </div>
  );
}

export function CardBody({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="ui-card-body min-w-0 wrap-anywhere">{children}</div>;
}

export function CardFooter({
  action,
  children,
}: {
  action?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <div className="ui-card-footer flex min-h-ui-40 min-w-0 flex-wrap items-center gap-ui-8 pt-ui-4 ps-card-compact pe-ui-2">
      <Text
        as={TEXT_ELEMENT.DIV}
        variant={TEXT_VARIANT.CAPTION}
        tone={TEXT_TONE.SOFT}
        className="min-w-0 flex-1"
      >
        {children}
      </Text>
      {action === undefined ? null : (
        <div className="flex flex-none items-center gap-ui-8">{action}</div>
      )}
    </div>
  );
}
