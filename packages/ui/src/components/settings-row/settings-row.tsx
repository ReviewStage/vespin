import { type MouseEvent, type ReactNode, useContext, useId } from "react";
import { cn } from "../../cn.js";
import { AlertIcon, CheckIcon, InfoIcon } from "../../icons/lucide-glyphs.js";
import type { ShownError } from "../../reported-failure.js";
import { said } from "../../said.js";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "../../shadcn/item.js";
import { ANNOUNCE } from "../announcer/announcer.js";
import { pressOnBareGround } from "../disclosure/disclosure.js";
import { ErrorLine } from "../error-line/error-line.js";
import { LANDED, landedMark } from "../landed/landed.js";
import { GAP, type Gap, Inline } from "../layout/layout.js";
import { PROGRESS_SIZE, Progress, type ProgressTone } from "../progress/progress.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";
import { SettingsRowFoldPress } from "./settings-row-press.js";
import { usePhoneSettingsRows } from "./settings-rows-look.js";

export const SETTINGS_ROW_DENSITY = {
  CARD: "card",
  COMPACT: "compact",
  LIST: "list",
} as const;

export type SettingsRowDensity = (typeof SETTINGS_ROW_DENSITY)[keyof typeof SETTINGS_ROW_DENSITY];

export const SETTINGS_ROW_INDENT = {
  NONE: "none",
  MARK: "mark",
  MARK_TWICE: "mark-twice",
} as const;

export type SettingsRowIndent = (typeof SETTINGS_ROW_INDENT)[keyof typeof SETTINGS_ROW_INDENT];

export const SETTINGS_ROW_LEAD = {
  MARK: "mark",
  FACE: "face",
} as const;

export type SettingsRowLead = (typeof SETTINGS_ROW_LEAD)[keyof typeof SETTINGS_ROW_LEAD];

const FACE_LEAD = "w-avatar-card justify-center";

export const SETTINGS_ROW_CONTROLS = {
  DROP: "drop",
  BESIDE: "beside",
  BESIDE_UNTIL_NARROW: "beside-until-narrow",
} as const;

export type SettingsRowControls =
  (typeof SETTINGS_ROW_CONTROLS)[keyof typeof SETTINGS_ROW_CONTROLS];

export const SETTINGS_ROW_ALIGN = {
  CENTER: "center",
  FIRST_LINE: "first-line",
} as const;

export type SettingsRowAlign = (typeof SETTINGS_ROW_ALIGN)[keyof typeof SETTINGS_ROW_ALIGN];

export const SETTINGS_ROW_REACH = {
  NONE: "none",
  VALUE: "value",
  MENU: "menu",
} as const;

export type SettingsRowReach = (typeof SETTINGS_ROW_REACH)[keyof typeof SETTINGS_ROW_REACH];

export interface SettingsRowControl {
  readonly labelId: string;
  readonly controlId: string;
  readonly "aria-describedby": string | undefined;
  readonly "aria-invalid": true | undefined;
}

const LINE_CLASS = {
  WRAPPING: "ui-settings-row-line ui-settings-row-main flex flex-wrap items-center",
  PLAIN: "ui-settings-row-line ui-settings-row-main flex items-center",
} as const;

const MAIN_CLASS = {
  WRAPPING: "ui-settings-row-main flex min-w-0 flex-1 flex-wrap items-center",
  PLAIN: "ui-settings-row-main flex min-w-0 flex-1 items-center",
} as const;

const HEAD_CLASS = {
  [SETTINGS_ROW_DENSITY.CARD]: "box-border min-h-settings-row-head",
  [SETTINGS_ROW_DENSITY.COMPACT]: "box-border min-h-settings-row-compact-head",
  [SETTINGS_ROW_DENSITY.LIST]: "box-border min-h-settings-row-list-head",
} as const satisfies Record<SettingsRowDensity, string>;

const LABEL_CLASS = {
  [SETTINGS_ROW_DENSITY.CARD]:
    "ui-settings-row-label font-sans text-label font-label text-foreground",
  [SETTINGS_ROW_DENSITY.COMPACT]:
    "ui-settings-row-label font-sans text-label font-label text-foreground",
  [SETTINGS_ROW_DENSITY.LIST]:
    "ui-settings-row-label font-sans text-label font-text text-foreground",
} as const satisfies Record<SettingsRowDensity, string>;

function RowLabel({
  id,
  control,
  density,
  children,
}: {
  id: string;
  control: string | undefined;
  density: SettingsRowDensity;
  children: ReactNode;
}): React.JSX.Element {
  if (control === undefined) {
    return (
      <span className={LABEL_CLASS[density]} id={id}>
        {children}
      </span>
    );
  }

  return (
    <label className={LABEL_CLASS[density]} id={id} htmlFor={control}>
      {children}
    </label>
  );
}

function foldPress(event: MouseEvent<HTMLElement>, toggle: () => void): void {
  if (!pressOnBareGround(event)) return;

  const below =
    event.target instanceof Element ? event.target.closest(".ui-settings-row-below") : null;

  if (below !== null && event.currentTarget.contains(below)) return;

  if (window.getSelection()?.isCollapsed === false) return;

  toggle();
}

export function SettingsRow({
  label,
  description,
  error,
  leading,
  adornment,
  density: ownDensity,
  indent = SETTINGS_ROW_INDENT.NONE,
  lead = SETTINGS_ROW_LEAD.MARK,
  labelsControl = false,
  controls = SETTINGS_ROW_CONTROLS.DROP,
  align = SETTINGS_ROW_ALIGN.CENTER,
  reach = SETTINGS_ROW_REACH.NONE,
  landed = false,
  editing = false,
  headsGutter = false,
  children,
  end,
  below,
  press,
}: {
  label: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  adornment?: ReactNode;
  error?: ShownError | undefined;
  density?: SettingsRowDensity | undefined;
  indent?: SettingsRowIndent | undefined;
  lead?: SettingsRowLead | undefined;
  labelsControl?: boolean | undefined;
  controls?: SettingsRowControls | undefined;
  align?: SettingsRowAlign | undefined;
  reach?: SettingsRowReach | undefined;
  landed?: boolean | undefined;
  editing?: boolean | undefined;
  headsGutter?: boolean | undefined;
  children?: ((control: SettingsRowControl) => ReactNode) | undefined;
  end?: ((control: SettingsRowControl) => ReactNode) | undefined;
  below?: ((control: SettingsRowControl) => ReactNode) | undefined;
  press?: ((control: SettingsRowControl) => ReactNode) | undefined;
}): React.JSX.Element {
  const id = useId();
  const phone = usePhoneSettingsRows();
  const density = ownDensity ?? (phone ? SETTINGS_ROW_DENSITY.LIST : SETTINGS_ROW_DENSITY.CARD);
  const reaching = phone ? reach : SETTINGS_ROW_REACH.NONE;
  const fold = useContext(SettingsRowFoldPress);
  const labelId = `${id}label`;
  const descriptionId = `${id}description`;
  const errorId = `${id}error`;
  const controlId = `${id}control`;
  const failed = error !== undefined && said(error.words);
  const described = said(description);
  const led = said(leading);

  const describedBy = [described ? descriptionId : undefined, failed ? errorId : undefined]
    .filter((part) => part !== undefined)
    .join(" ");

  const control: SettingsRowControl = {
    labelId,
    controlId,
    "aria-describedby": describedBy === "" ? undefined : describedBy,
    "aria-invalid": failed ? true : undefined,
  };

  const name = (
    <RowLabel id={labelId} control={labelsControl ? controlId : undefined} density={density}>
      {label}
    </RowLabel>
  );

  const wraps = density === SETTINGS_ROW_DENSITY.COMPACT;
  const top = align === SETTINGS_ROW_ALIGN.FIRST_LINE ? "items-start" : undefined;

  const head = children === undefined && end === undefined ? undefined : HEAD_CLASS[density];

  const words = (
    <>
      <div className={cn("ui-settings-row-subject flex min-w-0 items-center gap-ui-12", top)}>
        {led ? (
          <ItemMedia className={lead === SETTINGS_ROW_LEAD.FACE ? FACE_LEAD : undefined}>
            {leading}
          </ItemMedia>
        ) : null}
        <ItemContent>
          {said(adornment) ? (
            <ItemTitle>
              {name}
              {adornment}
            </ItemTitle>
          ) : (
            name
          )}
          {described ? <ItemDescription id={descriptionId}>{description}</ItemDescription> : null}
        </ItemContent>
      </div>
      <ItemActions className={top}>{children?.(control)}</ItemActions>
    </>
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a fold's head row folds from a press on its bare ground for the pointer alone; the fold's glyph is the keyboard's.
    // biome-ignore lint/a11y/useKeyWithClickEvents: a key on a control inside reaches it as a click, which the row leaves to the control.
    <div
      className="ui-settings-row @container/ui-settings-row min-w-0 data-[indent=mark]:ms-settings-row-indent data-[indent=mark-twice]:ms-settings-row-indent-twice data-[editing=true]:rounded-control data-[editing=true]:ring-1 data-[editing=true]:ring-accent-fill data-[editing=true]:ring-inset"
      data-folds={fold === undefined ? undefined : true}
      onClick={fold === undefined ? undefined : (event) => foldPress(event, fold)}
      data-invalid={failed}
      data-editing={editing || undefined}
      data-density={density}
      data-indent={indent}
      data-labels-control={labelsControl}
      data-controls={controls}
      data-align={align}
      data-reach={reaching}
      data-led={led}
      data-heads-gutter={headsGutter || undefined}
      data-pressed-whole={press === undefined ? undefined : "true"}
      {...landedMark(landed, LANDED.WITHIN)}
    >
      {press?.(control)}
      <SettingsRowFoldPress value={undefined}>
        <Item size={density} className={indent === SETTINGS_ROW_INDENT.NONE ? undefined : "ps-0"}>
          {end === undefined ? (
            <div className={cn(wraps ? LINE_CLASS.WRAPPING : LINE_CLASS.PLAIN, head, top)}>
              {words}
            </div>
          ) : (
            <div className={cn("ui-settings-row-line flex items-center", head, top)}>
              <div className={cn(wraps ? MAIN_CLASS.WRAPPING : MAIN_CLASS.PLAIN, top)}>{words}</div>
              <div
                className={cn(
                  "ui-settings-row-end flex-none items-center gap-control-gap empty:hidden",
                  reaching === SETTINGS_ROW_REACH.MENU && "[&>.ui-button]:static",
                  top,
                )}
              >
                {end(control)}
              </div>
            </div>
          )}
          {below === undefined ? null : (
            <div
              className={
                led
                  ? "ui-settings-row-below min-w-0 ps-settings-row-words-inset"
                  : "ui-settings-row-below min-w-0"
              }
              data-led={led}
            >
              {below(control)}
            </div>
          )}
          <ErrorLine id={errorId} level={ANNOUNCE.ALERT} error={failed ? error : undefined} />
        </Item>
      </SettingsRowFoldPress>
    </div>
  );
}

export function SettingsRowMark({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <span className="ui-settings-row-mark grid size-settings-row-mark flex-none place-items-center">
      {children}
    </span>
  );
}

export function SettingsRowMeter({
  value,
  tone,
}: {
  value: number;
  tone?: ProgressTone | undefined;
}): React.JSX.Element {
  return (
    <span className="ui-settings-row-meter mt-ui-8 block">
      <Progress value={value} tone={tone} size={PROGRESS_SIZE.THIN} />
    </span>
  );
}

export function SettingsRowAction({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className="ui-settings-row-action mt-ui-8 flex">{children}</span>;
}

export const SETTINGS_ROW_STATE = {
  CONNECTED: "connected",
  ATTENTION: "attention",
  PLAIN: "plain",
} as const;

export type SettingsRowState = (typeof SETTINGS_ROW_STATE)[keyof typeof SETTINGS_ROW_STATE];

const STATE_CLASS = {
  [SETTINGS_ROW_STATE.CONNECTED]: "",
  [SETTINGS_ROW_STATE.ATTENTION]: "text-attention",
  [SETTINGS_ROW_STATE.PLAIN]: "",
} as const satisfies Record<SettingsRowState, string>;

export function SettingsRowStateLine({
  state = SETTINGS_ROW_STATE.PLAIN,
  block = false,
  wrap = false,
  role,
  children,
}: {
  state?: SettingsRowState;
  block?: boolean;
  wrap?: boolean;
  role?: "alert" | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        "ui-settings-row-state items-center gap-ui-6",
        block ? "flex w-fit max-w-full" : "inline-flex",
        wrap && "flex-wrap gap-x-0 whitespace-pre",
        STATE_CLASS[state],
      )}
      data-state={state}
      data-block={block ? "" : undefined}
      data-wrap={wrap ? "" : undefined}
      role={role}
    >
      {children}
    </span>
  );
}

export function SettingsRowValue({ children }: { children: ReactNode }): React.JSX.Element {
  const phone = usePhoneSettingsRows();

  return (
    <span
      className={cn(
        "ui-settings-row-value min-w-ui-64 flex-none text-muted-foreground",
        phone ? "text-label" : "text-body",
      )}
    >
      {children}
    </span>
  );
}

export function SettingsRowActSlot(): React.JSX.Element {
  return <span className="ui-settings-row-act-slot w-control flex-none" aria-hidden="true" />;
}

export function SettingsRowControlHold(): React.JSX.Element {
  return (
    <span className="ui-settings-row-control-hold h-control w-0 flex-none" aria-hidden="true" />
  );
}

export function SettingsFacts({
  gap = GAP.CONTROL,
  children,
}: {
  gap?: Gap;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.INHERIT} tone={TEXT_TONE.MUTED}>
      <Inline gap={gap}>{children}</Inline>
    </Text>
  );
}

export function SettingsConnectedMark({ note }: { note: string }): React.JSX.Element {
  return (
    <span className="ui-settings-connected-mark inline-flex flex-none text-complete">
      <CheckIcon />
      <VisuallyHidden>({note})</VisuallyHidden>
    </span>
  );
}

export function SettingsAttentionMark({ note }: { note: string }): React.JSX.Element {
  return (
    <Tooltip label={note}>
      <span className="ui-settings-attention-mark inline-flex flex-none text-attention">
        <AlertIcon />
        <VisuallyHidden>({note})</VisuallyHidden>
      </span>
    </Tooltip>
  );
}

export function SettingsInfoMark({ note }: { note: string }): React.JSX.Element {
  return (
    <Tooltip label={note}>
      <span className="ui-settings-info-mark inline-flex flex-none text-muted-foreground">
        <InfoIcon />
        <VisuallyHidden>({note})</VisuallyHidden>
      </span>
    </Tooltip>
  );
}
