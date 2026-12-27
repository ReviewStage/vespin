import { RETRY_LINE } from "@repo/features/agent-end-line";
import { chooseFailureNote } from "@repo/features/agent-refusal-words";
import type { ListedAgent } from "@repo/features/agent-wire";
import type { CatalogModel, ModelChoice } from "@repo/features/models-wire";
import {
  ANNOUNCE,
  BUTTON_VARIANT,
  CHIP_LOOK,
  MENU_NEIGHBORS,
  POPOVER_ALIGN,
  SplitButton,
  TEXT_TONE,
  Text,
} from "@repo/ui";
import { ArrowRightIcon } from "@repo/ui/icons";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { useId, useRef, useState } from "react";
import { HarnessMark } from "../harness-mark.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { modelLabel, providerOf } from "./agent-model.js";
import { EffortMenu } from "./effort-menu.js";
import { ModelMenu, settledChoice } from "./model-menu.js";
import { refusalOffer } from "./refusal-offer.js";
import type { AgentsControl } from "./use-agents.js";

const LIMIT_MOVE_WORDS = {
  MOVE_TO: "Move to",
  MOVE_ALL_TO: "Move all to",
  MOVING: "Moving",
  CHOOSE_MODEL: "Choose another model",
  UNREACHED: "Couldn't move. Try again.",
} as const;

type MovedAgent = Pick<ListedAgent, "id" | "model" | "effort">;

type MoveControl = Pick<
  AgentsControl,
  "models" | "modelsFailed" | "readModels" | "onChoose" | "onRetry"
>;

function unreachedWords(): string {
  return LIMIT_MOVE_WORDS.UNREACHED;
}

function elsewhereModels(
  models: readonly CatalogModel[],
  limited: MovedAgent,
): readonly CatalogModel[] {
  const provider = providerOf(limited.model);

  return models.filter((model) => model.provider !== provider);
}

async function movedAgent(
  control: MoveControl,
  agent: MovedAgent,
  choice: ModelChoice,
): Promise<string | undefined> {
  const chosen = await control.onChoose(agent.id, choice);

  if ("failure" in chosen) return chooseFailureNote(chosen.failure);

  return (await control.onRetry(agent.id, RETRY_LINE)) ? undefined : LIMIT_MOVE_WORDS.UNREACHED;
}

async function movedAgents(
  control: MoveControl,
  agents: readonly MovedAgent[],
  choice: ModelChoice,
): Promise<string | undefined> {
  const notes = await Promise.all(agents.map((agent) => movedAgent(control, agent, choice)));

  return notes.find((note) => note !== undefined);
}

export function LimitMove({
  agents,
  control,
  all = false,
}: {
  agents: readonly [MovedAgent, ...MovedAgent[]];
  control: MoveControl;
  all?: boolean;
}): React.JSX.Element | null {
  const [lead] = agents;
  const moving = useAsyncAction<string>(unreachedWords);
  const [picked, setPicked] = useState<ModelChoice | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const drawn = useDisclosure(open);
  const menuId = useId();
  const root = useRef<HTMLSpanElement>(null);
  useAnnounceShown(ANNOUNCE.ALERT, moving.refusal ?? "");

  if (control.models === undefined) return null;
  const models = elsewhereModels(control.models, lead);
  const choice = picked ?? refusalOffer(control.models, lead).choice;

  if (choice === undefined) return null;
  const named = modelLabel(choice.model, control.models);
  const provider = providerOf(choice.model);
  const close = () => setOpen(false);

  return (
    <span
      className="inline-flex flex-wrap items-center gap-x-control-gap gap-y-tight-gap"
      {...MENU_NEIGHBORS}
    >
      <span ref={root} className="relative inline-flex">
        <SplitButton
          variant={BUTTON_VARIANT.OUTLINE}
          icon={<ArrowRightIcon aria-hidden="true" />}
          busy={moving.running}
          busyLabel={LIMIT_MOVE_WORDS.MOVING}
          onClick={() => void moving.run(() => movedAgents(control, agents, choice))}
          menu={{
            label: LIMIT_MOVE_WORDS.CHOOSE_MODEL,
            "aria-haspopup": "dialog",
            "aria-expanded": open,
            "aria-controls": open ? menuId : undefined,
            onClick: () => setOpen(!open),
          }}
        >
          {all ? LIMIT_MOVE_WORDS.MOVE_ALL_TO : LIMIT_MOVE_WORDS.MOVE_TO}{" "}
          <span className="inline-flex items-center gap-icon-gap-compact align-middle">
            {provider === undefined ? null : <HarnessMark provider={provider} />}
            {named}
          </span>
        </SplitButton>
        {drawn.mounted ? (
          <ModelMenu
            leaving={drawn.leaving}
            ref={drawn.ref}
            id={menuId}
            align={POPOVER_ALIGN.START}
            models={models}
            failed={control.modelsFailed}
            onRetry={control.readModels}
            chosen={settledChoice(models, choice)}
            startsNew
            onChoose={setPicked}
            onClose={close}
            onLeave={(left) => {
              if (!(left instanceof Node && root.current?.contains(left))) close();
            }}
          />
        ) : null}
      </span>
      <EffortMenu
        models={models}
        choice={settledChoice(models, choice) ?? choice}
        look={CHIP_LOOK.OUTLINE}
        onChoose={setPicked}
      />
      {moving.refusal === undefined ? null : <Text tone={TEXT_TONE.DANGER}>{moving.refusal}</Text>}
    </span>
  );
}
