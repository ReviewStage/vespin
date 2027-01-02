import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import {
  CHIEF_OF_STAFF_CHAT_INTRO,
  MANAGER_CHAT_INTRO,
  managerChatIntro,
} from "@repo/features/manager-greeting";
import { dayRuleText } from "@repo/features/time-format";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  LabeledRule,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { createContext, type ReactNode, useContext } from "react";
import { MANAGER_FACE_SIZE, ManagerFace } from "../manager-face/manager-face.js";

const ManagerInstructionsContext = createContext<(() => void) | undefined>(undefined);

export function ManagerInstructionsProvider({
  value,
  children,
}: {
  value: (() => void) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <ManagerInstructionsContext.Provider value={value}>
      {children}
    </ManagerInstructionsContext.Provider>
  );
}

export function ManagerChatIntro({
  name,
  face,
  chief = false,
  setup,
  hiring = false,
}: {
  name: string;
  face: ManagerFaceValue | undefined;
  chief?: boolean;
  setup?: ReactNode;
  hiring?: boolean;
}): React.JSX.Element {
  const onEdit = useContext(ManagerInstructionsContext);

  if (hiring) return <header className="manager-chat-intro pt-ui-24">{setup}</header>;

  return (
    <header className="manager-chat-intro flex flex-col items-start gap-tight-gap pt-ui-24">
      {face === undefined ? null : (
        <span className="mb-block-gap flex">
          <ManagerFace face={face} size={MANAGER_FACE_SIZE.HEADER} />
        </span>
      )}
      <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.TITLE}>
        <ReplayPrivate>{name}</ReplayPrivate>
      </Text>
      <Text tone={TEXT_TONE.MUTED}>
        {chief ? (
          CHIEF_OF_STAFF_CHAT_INTRO
        ) : (
          <ReplayPrivate>{managerChatIntro(name)}</ReplayPrivate>
        )}
      </Text>
      {setup === undefined ? null : <div className="mt-block-gap w-full">{setup}</div>}
      {onEdit === undefined || setup !== undefined ? null : (
        <span className="mt-item-gap flex">
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            size={BUTTON_SIZE.COMPACT}
            icon={<GLYPH.RENAME />}
            onClick={onEdit}
          >
            {MANAGER_CHAT_INTRO.EDIT}
          </Button>
        </span>
      )}
    </header>
  );
}

export function ChatDayRule({ at }: { at: number }): React.JSX.Element {
  return <LabeledRule>{dayRuleText(at, useMinute())}</LabeledRule>;
}
