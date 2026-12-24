import { LANDING_TONE, type LandingTone } from "@repo/features/landing-outcome";
import React from "react";
import { McpIcon } from "../../face/glyphs.js";
import { CheckIcon, CloseIcon } from "../../icons/lucide-glyphs.js";
import { ProductMark } from "../../marks/product-mark.js";
import { type MarkProvider, PROVIDER_MARK_SIZE, ProviderMark } from "../../marks/provider-mark.js";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar } from "../avatar/avatar.js";

void React;

const BADGE_TONE_CLASS = {
  [LANDING_TONE.COMPLETE]: "bg-complete text-surface",
  [LANDING_TONE.DANGER]: "bg-auth-badge-danger text-auth-badge-on-danger",
} as const satisfies Record<LandingTone, string>;

const BADGE_GLYPH = {
  [LANDING_TONE.COMPLETE]: CheckIcon,
  [LANDING_TONE.DANGER]: CloseIcon,
} as const satisfies Record<LandingTone, () => React.JSX.Element>;

type AuthMarkParty =
  | {
      provider?: MarkProvider | undefined;
      mcpClient?: undefined;
    }
  | {
      provider?: undefined;
      mcpClient: true;
    };

function partyArt({ provider }: { provider?: MarkProvider | undefined }): React.JSX.Element {
  if (provider === undefined) return <McpIcon />;

  return <ProviderMark provider={provider} size={PROVIDER_MARK_SIZE.SLOT} />;
}

function AuthBadge({ tone }: { tone: LandingTone | undefined }): React.JSX.Element | null {
  if (tone === undefined) return null;
  const Glyph = BADGE_GLYPH[tone];

  return (
    <span
      className={`ui-auth-badge absolute -right-ui-2 -bottom-ui-2 grid place-items-center size-ui-20 rounded-ui-full shadow-auth-badge ${BADGE_TONE_CLASS[tone]}`}
      data-tone={tone}
    >
      <Glyph />
    </span>
  );
}

export function AuthMark({
  tone,
  ...party
}: AuthMarkParty & {
  tone?: LandingTone | undefined;
}): React.JSX.Element {
  if (party.provider === undefined && party.mcpClient === undefined) {
    return (
      <span className="ui-auth-own relative inline-flex size-auth-mark">
        <ProductMark fill />
        <AuthBadge tone={tone} />
      </span>
    );
  }

  return (
    <span className="ui-auth-ring relative inline-grid place-items-center size-auth-ring box-border border border-border rounded-ui-full bg-surface text-foreground">
      {partyArt(party)}
      <AuthBadge tone={tone} />
    </span>
  );
}

export function AuthWorkspaceMark({
  name,
  src,
  tone,
}: {
  name: string;
  src?: string | undefined;
  tone?: LandingTone | undefined;
}): React.JSX.Element {
  return (
    <span className="ui-auth-workspace relative inline-grid">
      <Avatar
        name={name}
        src={src}
        size={AVATAR_SIZE.PAGE}
        outline={AVATAR_OUTLINE.SQUARE}
        decorative
      />
      <AuthBadge tone={tone} />
    </span>
  );
}
