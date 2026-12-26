import type { ReactNode } from "react";
import { EmptyState as EmptyStateBase } from "../../shadcn/empty-state.js";
import { BUTTON_VARIANT, Button, type ButtonVariant } from "../button/button.js";
import { TEXT_ELEMENT, type TextElement } from "../text/text.js";

export const EMPTY_STATE_ACTION_LOOK = {
  QUIET: "quiet",
  PRIMARY: "primary",
} as const;

export type EmptyStateActionLook =
  (typeof EMPTY_STATE_ACTION_LOOK)[keyof typeof EMPTY_STATE_ACTION_LOOK];

const ACTION_BUTTON = {
  [EMPTY_STATE_ACTION_LOOK.QUIET]: BUTTON_VARIANT.OUTLINE,
  [EMPTY_STATE_ACTION_LOOK.PRIMARY]: BUTTON_VARIANT.PRIMARY,
} as const satisfies Record<EmptyStateActionLook, ButtonVariant>;

export interface EmptyStateAction {
  readonly label: string;
  readonly look?: EmptyStateActionLook | undefined;
  readonly icon?: ReactNode;
  readonly onClick: () => void;
  readonly disabled?: boolean | undefined;
  readonly turns?: boolean | undefined;
  readonly busy?: string | undefined;
}

function WayOn({ way }: { way: EmptyStateAction | undefined }): React.JSX.Element | null {
  if (way === undefined) return null;

  return (
    <Button
      variant={ACTION_BUTTON[way.look ?? EMPTY_STATE_ACTION_LOOK.QUIET]}
      icon={way.icon}
      disabled={way.disabled}
      turns={way.turns}
      {...(way.busy === undefined ? {} : { busy: true, busyLabel: way.busy })}
      onClick={way.onClick}
    >
      {way.label}
    </Button>
  );
}

export function EmptyState({
  icon,
  title,
  titleAs = TEXT_ELEMENT.H3,
  action,
  secondary,
  beside,
  alert = false,
  framed = false,
  children,
}: {
  icon?: ReactNode;
  title?: string | undefined;
  titleAs?: TextElement | undefined;
  action?: EmptyStateAction | undefined;
  secondary?: EmptyStateAction | undefined;
  beside?: ReactNode;
  alert?: boolean | undefined;
  framed?: boolean | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const words = title === undefined ? { title: children } : { title, titleAs, text: children };

  const state = (
    <EmptyStateBase
      {...words}
      role={alert ? "alert" : undefined}
      icon={icon}
      bare={!framed}
      tall={!framed}
      className={framed ? "flex-none" : "flex-[1_0_auto]"}
      action={
        <>
          <WayOn way={action} />
          {beside}
          <WayOn way={secondary} />
        </>
      }
    />
  );

  if (framed) return state;

  return (
    <div className="ui-empty-state box-border flex min-h-0 flex-[1_1_0] flex-col overflow-x-hidden overflow-y-auto p-ui-24">
      {state}
    </div>
  );
}
