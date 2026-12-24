import type { ReactNode } from "react";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { ONE_LINE_END, OneLine } from "../one-line/one-line.js";
import { rovingItem, useRovingKeys } from "../roving-keys/roving-keys.js";

export interface ProfileMenuItem {
  id: string;
  label: string;
  icon: ReactNode;
  hint?: ReactNode;
  onSelect: () => void;
}

export interface ProfileMenuProps {
  id?: string | undefined;
  name: string;
  email?: string | undefined;
  avatar: ReactNode;
  items: readonly ProfileMenuItem[];
}

export function ProfileMenu({
  id,
  name,
  email,
  avatar,
  items,
}: ProfileMenuProps): React.JSX.Element {
  const roving = useRovingKeys<HTMLDivElement>();

  return (
    <section className="ui-pm">
      <div className="ui-pm__card">
        <header className="ui-pm__user">
          <span className="ui-pm__avatar">
            <ReplayPrivate>{avatar}</ReplayPrivate>
          </span>
          <span className="ui-pm__who">
            <span className="ui-pm__name" dir="auto">
              <ReplayPrivate>{name}</ReplayPrivate>
            </span>
            {email === undefined ? null : (
              <OneLine className="ui-pm__email" end={ONE_LINE_END.ELLIPSIS} words={email}>
                <ReplayPrivate>{email}</ReplayPrivate>
              </OneLine>
            )}
          </span>
        </header>

        <div
          {...roving}
          id={id}
          className="ui-pm__items"
          role="menu"
          aria-label="Account"
          onKeyDown={(event) => void roving.onKeyDown(event)}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="ui-pm__item"
              {...rovingItem()}
              onClick={item.onSelect}
            >
              <span className="ui-pm__icon">{item.icon}</span>
              <OneLine className="ui-pm__label" end={ONE_LINE_END.ELLIPSIS}>
                {item.label}
              </OneLine>
              {item.hint === undefined ? null : <span className="ui-pm__hint">{item.hint}</span>}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
