import { payingOf } from "@repo/features/agent-payer-model";
import { runtimeModelRule, runtimeModels, switchModels } from "@repo/features/agent-runtime-models";
import { AGENT_RUNTIME, type AgentPayer, type AgentUsage } from "@repo/features/agent-wire";
import type { CatalogModel } from "@repo/features/models-wire";
import { PERMISSION_MODE_LABEL } from "@repo/settings";
import {
  CHIP_LOOK,
  Chip,
  type ChipLook,
  ChipName,
  type ChipWidth,
  MENU_NEIGHBORS,
  POPOVER_ALIGN,
  Tooltip,
} from "@repo/ui";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { useEffect, useId, useRef, useState } from "react";
import type { Actor } from "../actor-model.js";
import { HarnessMark } from "../harness-mark.js";
import { type AgentModeControl, MODE_GLYPH, modeShown } from "./agent-approvals.js";
import { choiceLabel, providerOf, withoutEffort } from "./agent-model.js";
import { payerLastLine, usePayerPlan, usePlanUsageReread } from "./agent-payer.js";
import { EffortMenu } from "./effort-menu.js";
import { ModelLabel } from "./model-label.js";
import { ModelMenu, settledChoice } from "./model-menu.js";
import type { AgentModelControl } from "./use-agent-model.js";

export function AgentModelChip({
  model,
  models,
  modelsFailed,
  readModels,
  usage,
  payer,
  payerSubscriptionId,
  owner,
  look = CHIP_LOOK.TOOLBAR,
  width,
  narrow = false,
  startsNew = false,
  permissions,
  asked,
}: {
  model: AgentModelControl;
  models: readonly CatalogModel[] | undefined;
  modelsFailed: boolean;
  readModels: () => void;
  usage: AgentUsage | undefined;
  payer?: AgentPayer | undefined;
  payerSubscriptionId?: string | undefined;
  owner?: Actor | undefined;
  look?: ChipLook;
  width?: ChipWidth | undefined;
  narrow?: boolean;
  startsNew?: boolean;
  permissions?: AgentModeControl | undefined;
  asked?: number | undefined;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const drawn = useDisclosure(open);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const provider = providerOf(model.choice.model);
  const shown = modeShown(permissions);
  const ModeGlyph = shown === undefined ? undefined : MODE_GLYPH[shown];
  const named = withoutEffort(model.choice);
  const modelWords = choiceLabel(named, models ?? []).trim();

  const label =
    shown === undefined ? modelWords : `${modelWords} · ${PERMISSION_MODE_LABEL[shown]}`;

  const paidBy = payer ?? usage?.payer;

  const paying = payingOf({
    recorded: paidBy,
    subscriptionId: payerSubscriptionId,
    runtime: model.runtime,
    provider,
  });

  const reach =
    model.runtime === undefined || model.runtime === AGENT_RUNTIME.RETIRED
      ? undefined
      : model.switchReach;

  const offered =
    models === undefined
      ? undefined
      : reach !== undefined
        ? switchModels(models, model.runtime, reach, paidBy)
        : runtimeModels(models, model.runtime, paidBy);

  const settled = settledChoice(offered, model.choice);
  const plan = usePayerPlan(paying.payer, paying.subscriptionId, paying.next, owner);
  usePlanUsageReread(open);

  useEffect(() => {
    if (asked !== undefined && asked > 0) setOpen(true);
  }, [asked]);

  return (
    <div className="agent-model-chip flex min-w-0 items-center gap-tight-gap" {...MENU_NEIGHBORS}>
      <div className="relative flex min-w-0" ref={root}>
        <Tooltip label={label}>
          <Chip
            ref={trigger}
            look={look}
            width={width}
            iconOnly={narrow && (provider !== undefined || ModeGlyph !== undefined)}
            chevron
            aria-label={label}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            onClick={() => setOpen(!open)}
          >
            {ModeGlyph !== undefined ? (
              <ModeGlyph />
            ) : narrow && provider !== undefined ? (
              <HarnessMark provider={provider} />
            ) : null}
            <ChipName>
              <ModelLabel choice={named} models={models ?? []} />
            </ChipName>
          </Chip>
        </Tooltip>
        {drawn.mounted ? (
          <ModelMenu
            leaving={drawn.leaving}
            ref={drawn.ref}
            id={menuId}
            align={POPOVER_ALIGN.END}
            models={offered}
            failed={modelsFailed}
            onRetry={readModels}
            chosen={settled}
            startsNew={startsNew}
            offersFast={runtimeModelRule(model.runtime, paidBy).fast}
            permissions={permissions}
            grouped={reach !== undefined}
            onChoose={model.choose}
            lastLine={payerLastLine(paying.payer, provider, usage, owner, plan)}
            onClose={close}
            onLeave={(left) => {
              if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
            }}
          />
        ) : null}
      </div>
      <EffortMenu
        models={offered}
        choice={settled ?? model.choice}
        look={look}
        narrow={narrow}
        onChoose={model.choose}
      />
    </div>
  );
}
