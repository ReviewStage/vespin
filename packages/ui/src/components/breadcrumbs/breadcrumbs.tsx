import {
  type ComponentProps,
  type ComponentType,
  isValidElement,
  type ReactNode,
  useState,
} from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { ReplayWords } from "../../session-replay-marks.js";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../../shadcn/breadcrumb.js";
import { useDisclosure } from "../../use-disclosure.js";
import { BUTTON_VARIANT } from "../button/button.js";
import { FoldingButton, type FoldingButtonHint } from "../folding-button/folding-button.js";
import { dropBelowStart, Menu, type MenuAction, useMenu } from "../menu/menu.js";
import {
  ClippedLine,
  ONE_LINE_ELEMENT,
  ONE_LINE_END,
  type OneLineEnd,
} from "../one-line/clipped-line.js";
import { Tooltip, wholeWordsHint } from "../tooltip/hint.js";
import { BREADCRUMB_SHOWN, type Crumb } from "./crumb.js";
import { useCrumbFold } from "./crumb-fold.js";

export const BREADCRUMBS_VARIANT = {
  CAPTION: "caption",
  TITLE: "title",
} as const;

export type BreadcrumbsVariant = (typeof BREADCRUMBS_VARIANT)[keyof typeof BREADCRUMBS_VARIANT];

export type BreadcrumbHint = ComponentType<
  ComponentProps<FoldingButtonHint> & { card?: ReactNode | undefined }
>;

const MAX_ITEMS = 4;

const FOLDED_SEPARATOR = " › ";

const SHOWN_WIDTHS = {
  [BREADCRUMB_SHOWN.ALWAYS]: { wide: true, narrow: true, narrowest: true },
  [BREADCRUMB_SHOWN.WIDE]: { wide: true, narrow: false, narrowest: false },
  [BREADCRUMB_SHOWN.WIDE_OR_NARROW]: { wide: true, narrow: true, narrowest: false },
  [BREADCRUMB_SHOWN.NARROW]: { wide: false, narrow: true, narrowest: false },
  [BREADCRUMB_SHOWN.NARROWEST]: { wide: false, narrow: false, narrowest: true },
} as const;

interface Widths {
  readonly wide: boolean;
  readonly narrow: boolean;
  readonly narrowest: boolean;
}

const LOOK = {
  [BREADCRUMBS_VARIANT.CAPTION]: {
    nav: "text-caption",
    list: "",
    item: "",
    wordsItem: "",
    separator: "flex-none items-center text-soft-foreground [&>svg]:size-breadcrumb-chevron",
    words: "",
    end: ONE_LINE_END.ELLIPSIS,
  },
  [BREADCRUMBS_VARIANT.TITLE]: {
    nav: "text-muted-foreground",
    list: "gap-breadcrumb-gap",
    item: "min-w-control flex-[0_1000_auto] gap-breadcrumb-gap",
    wordsItem: "min-w-0 flex-initial gap-breadcrumb-gap",
    separator: "flex-none items-center [&>svg]:size-breadcrumb-title-chevron",
    words: "text-toolbar-title font-toolbar-title",
    end: ONE_LINE_END.FADE,
  },
} as const;

function Chevron({ at, variant }: { at: Widths; variant: BreadcrumbsVariant }): React.JSX.Element {
  return (
    <BreadcrumbSeparator
      className={`ui-breadcrumb-separator ${LOOK[variant].separator}`}
      data-wide={at.wide}
      data-narrow={at.narrow}
      data-narrowest={at.narrowest}
    />
  );
}

function chevronBefore(crumbs: readonly Crumb[], at: number): Widths | undefined {
  const own = SHOWN_WIDTHS[crumbs[at]?.shownAt ?? BREADCRUMB_SHOWN.ALWAYS];

  const before = crumbs
    .slice(0, at)
    .flatMap((each) =>
      each.shown === false ? [] : [SHOWN_WIDTHS[each.shownAt ?? BREADCRUMB_SHOWN.ALWAYS]],
    );

  const led = {
    wide: before.some((widths) => widths.wide),
    narrow: before.some((widths) => widths.narrow),
    narrowest: before.some((widths) => widths.narrowest),
  };

  if (!(own.wide && led.wide) && !(own.narrow && led.narrow) && !(own.narrowest && led.narrowest)) {
    return undefined;
  }

  return {
    wide: !own.wide || led.wide,
    narrow: !own.narrow || led.narrow,
    narrowest: !own.narrowest || led.narrowest,
  };
}

function CrumbChevron({
  at,
  variant,
}: {
  at: Widths | undefined;
  variant: BreadcrumbsVariant;
}): React.JSX.Element | null {
  return at === undefined ? null : <Chevron at={at} variant={variant} />;
}

function CrumbFace({
  glyph,
  label,
  masked,
  end,
  hinted,
}: {
  glyph: ReactNode;
  label: string;
  masked: boolean | undefined;
  end: OneLineEnd;
  hinted: boolean;
}): React.JSX.Element {
  return (
    <>
      {glyph === undefined ? null : (
        <span className="flex flex-none [&_svg]:size-control-icon" aria-hidden="true">
          {glyph}
        </span>
      )}
      <ClippedLine
        className="ui-breadcrumb-label min-w-0 overflow-hidden whitespace-nowrap"
        as={ONE_LINE_ELEMENT.SPAN}
        end={end}
        hint={hinted ? undefined : wholeWordsHint(label)}
        words={label}
      >
        <ReplayWords masked={masked}>{label}</ReplayWords>
      </ClippedLine>
    </>
  );
}

function CrumbControl({
  crumb,
  leaf,
  variant,
  hint: Hint,
}: {
  crumb: Crumb;
  leaf: boolean;
  variant: BreadcrumbsVariant;
  hint: BreadcrumbHint;
}): React.JSX.Element {
  const { label, labelReplayMasked: masked, icon, onPress } = crumb;
  const current = (crumb.current ?? (leaf && onPress === undefined)) ? "page" : undefined;

  if (icon !== undefined) {
    return (
      <ReplayWords masked={masked}>
        <FoldingButton
          label={label}
          icon={icon}
          variant={BUTTON_VARIANT.QUIET}
          hint={Hint}
          onClick={onPress === undefined ? undefined : (event) => onPress(event.currentTarget)}
        />
      </ReplayWords>
    );
  }

  if (crumb.editing !== undefined && crumb.editing !== null) return <>{crumb.editing}</>;

  const hinted = crumb.hint !== undefined || crumb.card !== undefined;

  const face = (
    <CrumbFace
      glyph={crumb.glyph}
      label={label}
      masked={masked}
      end={crumb.end ?? LOOK[variant].end}
      hinted={hinted}
    />
  );

  const control =
    onPress === undefined ? (
      <BreadcrumbPage
        className={`flex min-w-0 items-center gap-icon-gap-regular ${LOOK[variant].words}`}
        aria-current={current}
      >
        {face}
      </BreadcrumbPage>
    ) : (
      <BreadcrumbLink
        render={<button type="button" />}
        aria-label={crumb.name}
        aria-current={current}
        aria-haspopup={crumb.popup}
        aria-expanded={crumb.popup === undefined ? undefined : crumb.expanded === true}
        onClick={(event) => onPress(event.currentTarget)}
      >
        {face}
      </BreadcrumbLink>
    );

  return hinted ? (
    <Hint label={crumb.hint} card={crumb.card}>
      {control}
    </Hint>
  ) : (
    control
  );
}

function FoldedCrumbs({
  hidden,
  menu,
  hint: Hint,
}: {
  hidden: readonly Crumb[];
  menu: ReturnType<typeof useMenu>;
  hint: BreadcrumbHint;
}): React.JSX.Element {
  const trigger = menu.trigger(dropBelowStart);
  const standing = hidden.find((crumb) => crumb.expanded === true);

  return (
    <Hint label={hidden.map((crumb) => crumb.label).join(FOLDED_SEPARATOR)}>
      <BreadcrumbLink
        {...trigger}
        render={<button type="button" />}
        aria-label={`Show ${hidden.length} more in the path`}
        aria-haspopup={standing?.popup ?? trigger["aria-haspopup"]}
        aria-expanded={trigger["aria-expanded"] || standing !== undefined}
        onClick={(event) => {
          if (standing?.onPress === undefined) trigger.onClick(event);
          else standing.onPress(event.currentTarget);
        }}
      >
        <span className="flex h-lh items-center [&_svg]:size-control-icon" aria-hidden="true">
          <GLYPH.MORE />
        </span>
      </BreadcrumbLink>
    </Hint>
  );
}

const CRUMB_MOTION = {
  ARRIVING: "arriving",
  LEAVING: "leaving",
} as const;

function CrumbItem({
  crumb,
  chevron,
  legible,
  whole,
  variant,
  children,
}: {
  crumb: Crumb;
  chevron: Widths | undefined;
  legible: boolean;
  whole: boolean;
  variant: BreadcrumbsVariant;
  children: ReactNode;
}): React.JSX.Element | null {
  const shown = crumb.shown ?? true;
  const presence = useDisclosure(shown);
  const [was, setWas] = useState(shown);
  const [arriving, setArriving] = useState(false);

  if (shown !== was) {
    setWas(shown);
    setArriving(shown);
  }

  if (!presence.mounted) return null;

  const motion = presence.leaving
    ? CRUMB_MOTION.LEAVING
    : arriving
      ? CRUMB_MOTION.ARRIVING
      : undefined;

  const words = crumb.icon === undefined && crumb.onPress === undefined;

  return (
    <BreadcrumbItem
      ref={presence.ref}
      className={words ? LOOK[variant].wordsItem : LOOK[variant].item}
      data-shown={crumb.shownAt ?? BREADCRUMB_SHOWN.ALWAYS}
      data-words={words}
      data-fixed={crumb.fixed === true ? "true" : undefined}
      data-legible={legible ? "true" : undefined}
      data-whole={whole ? "true" : undefined}
      data-motion={motion}
      inert={presence.leaving}
    >
      <CrumbChevron at={chevron} variant={variant} />
      {children}
    </BreadcrumbItem>
  );
}

export function Breadcrumbs({
  label,
  crumbs,
  end,
  variant = BREADCRUMBS_VARIANT.CAPTION,
  hint = Tooltip,
  maxItems = MAX_ITEMS,
}: {
  label: string;
  crumbs: readonly Crumb[];
  end?: ReactNode;
  variant?: BreadcrumbsVariant;
  hint?: BreadcrumbHint | undefined;
  maxItems?: number | undefined;
}): React.JSX.Element {
  const [measured, drawn, hidden] = useCrumbFold(crumbs, maxItems);
  const menu = useMenu(hidden.length > 0);

  const path = drawn.map((each) => each.crumb);
  const leaf = end === undefined ? path.findLastIndex((crumb) => crumb.shown !== false) : -1;
  const opener = menu.open?.opener;

  const hiddenRows: MenuAction[] = hidden.map((crumb, at) => ({
    key: at,
    label: crumb.label,
    replayMasked: crumb.labelReplayMasked,
    ...(isValidElement(crumb.glyph) && { icon: crumb.glyph }),
    disabled: crumb.onPress === undefined,
    onSelect: () => {
      if (opener !== undefined) crumb.onPress?.(opener);
    },
  }));

  return (
    <Breadcrumb
      ref={variant === BREADCRUMBS_VARIANT.CAPTION ? measured : undefined}
      className={`ui-breadcrumbs relative min-w-0 flex-initial overflow-clip ${LOOK[variant].nav}`}
      data-variant={variant}
      aria-label={label}
    >
      <BreadcrumbList className={LOOK[variant].list}>
        {drawn.map((each, at) => (
          <CrumbItem
            key={each.key}
            crumb={each.crumb}
            chevron={chevronBefore(path, at)}
            legible={each.legible}
            whole={each.whole}
            variant={variant}
          >
            {each.folded ? (
              <FoldedCrumbs hidden={hidden} menu={menu} hint={hint} />
            ) : (
              <CrumbControl crumb={each.crumb} leaf={at === leaf} variant={variant} hint={hint} />
            )}
          </CrumbItem>
        ))}
        {end === undefined ? null : (
          <BreadcrumbItem className={LOOK[variant].wordsItem} data-words="true">
            {drawn.length === 0 ? null : (
              <Chevron at={SHOWN_WIDTHS[BREADCRUMB_SHOWN.ALWAYS]} variant={variant} />
            )}
            <span className="flex min-w-0 text-foreground">{end}</span>
          </BreadcrumbItem>
        )}
      </BreadcrumbList>
      {menu.drawn === undefined ? null : (
        <Menu
          label="Earlier in the path"
          menu={menu.drawn}
          groups={[hiddenRows]}
          onClose={menu.close}
        />
      )}
    </Breadcrumb>
  );
}

export function BreadcrumbBar({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="@container/ui-breadcrumb-bar flex min-w-0 flex-auto items-center gap-[inherit]">
      {children}
    </div>
  );
}
