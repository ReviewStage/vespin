import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { MANAGER_CHAT_INTRO, managerChatIntro } from "@repo/features/manager-greeting";
import { dayRuleText } from "@repo/features/time-format";
import {
  LabeledRule,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
  useMinute,
} from "@repo/ui";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { createContext, type ReactNode, useContext } from "react";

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
}: {
  name: string;
  face: ManagerFaceValue | undefined;
}): React.JSX.Element {
  const onEdit = useContext(ManagerInstructionsContext);

  return (
    <header className="manager-chat-intro flex flex-col items-start gap-tight-gap pt-ui-24">
      {face === undefined ? null : (
        <span className="mb-block-gap flex">
          <ManagerFace face={face} size={MANAGER_FACE_SIZE.HEADER} />
        </span>
      )}
      <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.TITLE}>
        <ReplayMask>{name}</ReplayMask>
      </Text>
      <Text tone={TEXT_TONE.MUTED}>
        <ReplayMask>{managerChatIntro(name)}</ReplayMask>
      </Text>
      {onEdit === undefined ? null : (
        <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          <TextButton onClick={onEdit}>{MANAGER_CHAT_INTRO.EDIT}</TextButton>
        </Text>
      )}
    </header>
  );
}

export function ChatDayRule({ at }: { at: number }): React.JSX.Element {
  return <LabeledRule>{dayRuleText(at, useMinute())}</LabeledRule>;
}
