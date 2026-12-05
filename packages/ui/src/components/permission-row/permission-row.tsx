import type { ReactNode } from "react";
import { CheckIcon, ExternalIcon } from "../../icons/lucide-glyphs.js";
import type { ShownError } from "../../reported-failure.js";
import { rejectionWords, useAsyncAction } from "../../use-async-action.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { SettingsRow } from "../settings-row/settings-row.js";
import { TextButton } from "../text-button/text-button.js";

export const PERMISSION_STANDING = {
  ALLOWED: "allowed",
  ASK: "ask",
  UNKNOWN: "unknown",
} as const;

export type PermissionStanding = (typeof PERMISSION_STANDING)[keyof typeof PERMISSION_STANDING];

const PERMISSION_GRANTED_WORDS = "Granted";

const PERMISSION_GRANT_WORDS = "Grant…";

export function PermissionMark({
  glyph,
  symbol,
}: {
  glyph: ReactNode;
  symbol?: string | undefined;
}): React.JSX.Element {
  return (
    <span
      className="ui-permission-mark inline-flex flex-none items-center justify-center"
      aria-hidden="true"
    >
      {symbol === undefined ? glyph : <img src={symbol} alt="" draggable={false} />}
    </span>
  );
}

function GrantedMark(): React.JSX.Element {
  return (
    <span className="ui-permission-granted inline-flex items-center font-sans text-label font-label text-complete">
      <CheckIcon />
      {PERMISSION_GRANTED_WORDS}
    </span>
  );
}

function GrantButton({
  label,
  onGrant,
}: {
  label: string;
  onGrant: () => Promise<void> | void;
}): React.JSX.Element {
  const asking = useAsyncAction(rejectionWords);

  return (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      busy={asking.running}
      busyLabel={`Asking macOS for ${label}`}
      onClick={() => void asking.run(async () => await onGrant())}
    >
      {PERMISSION_GRANT_WORDS}
    </Button>
  );
}

function PermissionPress({
  label,
  standing,
  onGrant,
}: {
  label: string;
  standing: PermissionStanding;
  onGrant: (() => Promise<void> | void) | undefined;
}): React.JSX.Element | null {
  if (standing === PERMISSION_STANDING.ALLOWED) return <GrantedMark />;

  if (standing === PERMISSION_STANDING.UNKNOWN || onGrant === undefined) return null;

  return <GrantButton label={label} onGrant={onGrant} />;
}

export function PermissionRow({
  mark,
  label,
  purpose,
  standing,
  error,
  onGrant,
  onOpenSettings,
}: {
  mark: ReactNode;
  label: string;
  purpose: string;
  standing: PermissionStanding;
  error?: ShownError | undefined;
  onGrant?: (() => Promise<void> | void) | undefined;
  onOpenSettings?: (() => void) | undefined;
}): React.JSX.Element {
  const title =
    onOpenSettings === undefined ? (
      label
    ) : (
      <TextButton onClick={() => onOpenSettings()} aria-label={`Open ${label} in System Settings`}>
        {label}
        <ExternalIcon />
      </TextButton>
    );

  return (
    <SettingsRow leading={mark} label={title} description={purpose} error={error}>
      {() => <PermissionPress label={label} standing={standing} onGrant={onGrant} />}
    </SettingsRow>
  );
}
