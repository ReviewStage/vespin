import type { ReactNode } from "react";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia } from "../../shadcn/empty.js";
import { BUTTON_VARIANT, Button, type ButtonVariant } from "../button/button.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text, type TextElement } from "../text/text.js";

const ROOM =
  "ui-empty-state flex min-h-0 flex-[1_1_0] flex-col items-center overflow-x-hidden overflow-y-auto before:flex-[2_1_0] after:flex-[3_1_0]";

const FRAME =
  "ui-empty-state box-border flex flex-none flex-col items-center rounded-ui-14 border border-dashed border-border-strong py-ui-24";

export const EMPTY_STATE_ACTION_LOOK = {
  QUIET: "quiet",
  PRIMARY: "primary",
} as const;

export type EmptyStateActionLook =
  (typeof EMPTY_STATE_ACTION_LOOK)[keyof typeof EMPTY_STATE_ACTION_LOOK];

const ACTION_BUTTON = {
  [EMPTY_STATE_ACTION_LOOK.QUIET]: BUTTON_VARIANT.QUIET,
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
  return (
    <div className={framed ? FRAME : ROOM}>
      <Empty role={alert ? "alert" : undefined}>
        {icon === undefined ? null : <EmptyMedia aria-hidden="true">{icon}</EmptyMedia>}
        <EmptyHeader>
          {title === undefined ? null : (
            <Text as={titleAs} variant={TEXT_VARIANT.LABEL}>
              {title}
            </Text>
          )}
          {children === undefined ? null : <Text tone={TEXT_TONE.MUTED}>{children}</Text>}
        </EmptyHeader>
        <EmptyContent>
          <WayOn way={action} />
          {beside}
          <WayOn way={secondary} />
        </EmptyContent>
      </Empty>
    </div>
  );
}
