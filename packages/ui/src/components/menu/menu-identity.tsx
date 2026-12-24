import type { ReactNode } from "react";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

export interface MenuIdentityProps {
  mark: ReactNode;
  name: string | undefined;
  email: string;
}

export function MenuIdentity({ mark, name, email }: MenuIdentityProps): React.JSX.Element {
  return (
    <div className="ui-menu-identity flex min-w-0 items-center gap-control-gap py-ui-2">
      <ReplayPrivate>{mark}</ReplayPrivate>
      <div className="flex min-w-0 flex-1 flex-col">
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL} truncate>
          <ReplayPrivate>{name ?? email}</ReplayPrivate>
        </Text>
        {name === undefined ? null : (
          <Text
            as={TEXT_ELEMENT.SPAN}
            variant={TEXT_VARIANT.CAPTION}
            tone={TEXT_TONE.MUTED}
            truncate
          >
            <ReplayPrivate>{email}</ReplayPrivate>
          </Text>
        )}
      </div>
    </div>
  );
}
