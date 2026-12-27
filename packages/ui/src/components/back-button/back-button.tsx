import { useMemo } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import type { ShortcutKeys } from "../../shortcut-keys.js";
import {
  BUTTON_VARIANT,
  ButtonLink,
  type ButtonSize,
  IconButton,
  IconButtonLink,
} from "../button/button.js";
import { FoldingButton, type FoldingButtonHint } from "../folding-button/folding-button.js";
import { NavItem } from "../nav-item/nav-item.js";
import { Tooltip } from "../tooltip/hint.js";

export const BACK_BUTTON_LOOK = {
  HEADER: "header",
  COLUMN: "column",
  GLYPH: "glyph",
} as const;

export type BackButtonLook = (typeof BACK_BUTTON_LOOK)[keyof typeof BACK_BUTTON_LOOK];

export function BackButton({
  look = BACK_BUTTON_LOOK.HEADER,
  label,
  place,
  name,
  keys,
  keepFocus,
  tabbable,
  onBack,
}: {
  look?: BackButtonLook | undefined;
  label: string;
  place: string;
  name?: string | undefined;
  keys: ShortcutKeys | undefined;
  keepFocus?: boolean | undefined;
  tabbable?: boolean | undefined;
  onBack: () => void;
}): React.JSX.Element {
  const hint = `Back to ${place}`;

  const WayBackHint = useMemo<FoldingButtonHint>(
    () =>
      function WayBackHint({ children }) {
        return (
          <Tooltip label={hint} keys={keys}>
            {children}
          </Tooltip>
        );
      },
    [hint, keys],
  );

  if (look === BACK_BUTTON_LOOK.GLYPH) {
    return (
      <Tooltip label={hint} keys={keys}>
        <IconButton
          icon={<GLYPH.BACK />}
          label={name ?? label}
          keepFocus={keepFocus}
          tabbable={tabbable}
          onClick={onBack}
        />
      </Tooltip>
    );
  }

  if (look === BACK_BUTTON_LOOK.COLUMN) {
    return (
      <Tooltip label={hint} keys={keys}>
        <NavItem icon={<GLYPH.BACK />} keepFocus={keepFocus} onClick={onBack}>
          {label}
        </NavItem>
      </Tooltip>
    );
  }

  return (
    <FoldingButton
      label={label}
      name={name}
      icon={<GLYPH.BACK />}
      keepFocus={keepFocus}
      tabbable={tabbable}
      onClick={onBack}
      hint={WayBackHint}
    />
  );
}

export function BackLink({
  label,
  href,
  size,
}: {
  label: string;
  href: string;
  size?: ButtonSize | undefined;
}): React.JSX.Element {
  return (
    <>
      <span className="contents room-narrow:hidden">
        <ButtonLink variant={BUTTON_VARIANT.QUIET} size={size} icon={<GLYPH.BACK />} href={href}>
          {label}
        </ButtonLink>
      </span>
      <span className="hidden room-narrow:contents">
        <IconButtonLink
          variant={BUTTON_VARIANT.QUIET}
          size={size}
          icon={<GLYPH.BACK />}
          label={label}
          href={href}
        />
      </span>
    </>
  );
}
