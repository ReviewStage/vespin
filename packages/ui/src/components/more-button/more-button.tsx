import { type MouseEvent, memo, type Ref, useCallback, useRef } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { type ButtonLight, type ButtonSize, IconButton } from "../button/button.js";
import { MessageActionButton, type MessageActionButtonProps } from "../message/message-actions.js";
import { Tooltip } from "../tooltip/hint.js";

export function moreLabel(thing: string): string {
  return `${thing} actions`;
}

interface MoreButtonProps {
  thing: string;
  size?: ButtonSize | undefined;
  lights?: ButtonLight | undefined;
  disabled?: boolean | undefined;
  tabbable?: boolean | undefined;
  ref?: Ref<HTMLButtonElement> | undefined;
  onClick?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  "aria-haspopup"?: "menu" | undefined;
  "aria-expanded"?: boolean | undefined;
  "aria-describedby"?: string | undefined;
}

const DrawnMoreButton = memo(function DrawnMoreButton({
  thing,
  size,
  lights,
  disabled,
  tabbable,
  ref,
  onClick,
  "aria-haspopup": hasPopup,
  "aria-expanded": expanded,
  "aria-describedby": describedBy,
}: MoreButtonProps): React.JSX.Element {
  const label = moreLabel(thing);

  return (
    <Tooltip label={label}>
      <IconButton
        ref={ref}
        icon={<GLYPH.MORE />}
        label={label}
        {...(size === undefined ? {} : { size })}
        lights={lights}
        disabled={disabled}
        tabbable={tabbable}
        onClick={onClick}
        aria-haspopup={hasPopup}
        aria-expanded={expanded}
        aria-describedby={describedBy}
      />
    </Tooltip>
  );
});

export function MoreButton({ onClick, ...shown }: MoreButtonProps): React.JSX.Element {
  const newest = useRef(onClick);
  newest.current = onClick;
  const press = useCallback((event: MouseEvent<HTMLButtonElement>) => newest.current?.(event), []);

  return <DrawnMoreButton {...shown} onClick={onClick === undefined ? undefined : press} />;
}

export function MoreMessageActionsButton({
  thing,
  ...trigger
}: { thing: string } & Omit<
  MessageActionButtonProps,
  "label" | "tip" | "children"
>): React.JSX.Element {
  return (
    <MessageActionButton label={moreLabel(thing)} {...trigger}>
      <GLYPH.MORE />
    </MessageActionButton>
  );
}
