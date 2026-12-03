import type { ReactNode } from "react";
import { TEXT_ELEMENT, TEXT_FONT, TEXT_TONE, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import { TextLink, type TextLinkCurrent } from "../text-link/text-link.js";

export type SiteFootLink = {
  readonly label: string;
  readonly href: string;
  readonly current?: TextLinkCurrent | undefined;
};

export function SiteFootLinks({
  facts,
  links,
  notice,
}: {
  facts: readonly string[];
  links: readonly SiteFootLink[];
  notice: ReactNode;
}): React.JSX.Element {
  return (
    <Text
      as={TEXT_ELEMENT.DIV}
      variant={TEXT_VARIANT.CAPTION}
      tone={TEXT_TONE.MUTED}
      font={TEXT_FONT.MONO}
    >
      <div className="ui-landing-foot-row">
        <p className="ui-landing-foot-facts">
          {facts.map((fact) => (
            <span key={fact} className="ui-landing-foot-item">
              {fact}
            </span>
          ))}
        </p>
        <ul className="ui-landing-foot-list">
          {links.map((link) => (
            <li key={link.href} className="ui-landing-foot-item">
              <TextLink href={link.href} current={link.current}>
                {link.label}
              </TextLink>
            </li>
          ))}
        </ul>
      </div>
      <p className="ui-landing-foot-notice">{notice}</p>
    </Text>
  );
}
