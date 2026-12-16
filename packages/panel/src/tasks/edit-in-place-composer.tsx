import { REWIND_WORDS } from "@repo/features/agent-rewind-model";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import { CHAT_EDIT_WORDS } from "@repo/features/manager-chat-view";
import { BUTTON_VARIANT, Button } from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { AgentComposer, type ComposerAnswer, type ComposerWords } from "./agent-composer.js";
import type { SkillSource } from "./skill-picker.js";
import type { AgentComposerControl } from "./use-agent-composer.js";

const EDIT_WORDING: ComposerWords = {
  placeholder: REWIND_WORDS.EDIT,
  label: REWIND_WORDS.EDIT,
  send: CHAT_EDIT_WORDS.SAVE,
  inWords: true,
};

const noop = () => undefined;

export function EditInPlaceComposer({
  agentId,
  composer,
  keywords,
  skills,
  takesFiles,
  sendable = true,
  tools,
  answer,
  onCancel,
}: {
  agentId: string;
  composer: AgentComposerControl;
  keywords: readonly string[] | undefined;
  skills: SkillSource | undefined;
  takesFiles: boolean;
  sendable?: boolean;
  tools?: ((narrow: boolean) => ReactNode) | undefined;
  answer?: ComposerAnswer | undefined;
  onCancel: () => void;
}): React.JSX.Element {
  return (
    <AgentComposer
      agentId={agentId}
      status={AGENT_STATUS.COMPLETED}
      composer={composer}
      model={undefined}
      models={undefined}
      modelsFailed={false}
      readModels={noop}
      usage={undefined}
      servers={undefined}
      onStop={() => Promise.resolve(false)}
      followsUp
      keywords={keywords}
      skills={skills}
      takesFiles={takesFiles}
      uploadsMedia={answer === undefined}
      sendable={sendable}
      inPlace
      wording={EDIT_WORDING}
      tools={tools}
      answer={answer}
      onLeave={onCancel}
      beforeSend={() => (
        <Button variant={BUTTON_VARIANT.QUIET} onClick={onCancel}>
          <ReplayUnmask>{CHAT_EDIT_WORDS.CANCEL}</ReplayUnmask>
        </Button>
      )}
    />
  );
}
