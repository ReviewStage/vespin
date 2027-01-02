import { payingOf } from "@repo/features/agent-payer-model";
import { runtimeModelRule, runtimeModels, switchModels } from "@repo/features/agent-runtime-models";
import { AGENT_RUNTIME, type AgentPayer, type AgentUsage } from "@repo/features/agent-wire";
import { choiceAtModel } from "@repo/features/model-effort";
import { type CatalogModel, NO_EFFORT } from "@repo/features/models-wire";
import { PERMISSION_MODE_LABEL } from "@repo/settings";
import {
  CHIP_LOOK,
  Chip,
  type ChipLook,
  ChipName,
  type ChipWidth,
  POPOVER_ALIGN,
  Tooltip,
} from "@repo/ui";
import { useEffect } from "react";
import type { Actor } from "../actor-model.js";
import { HarnessMark } from "../harness-mark.js";
import { type AgentModeControl, MODE_GLYPH, modeShown } from "./agent-approvals.js";
import { choiceLabel, planFallbackMenuNote, planFallbackNote, providerOf } from "./agent-model.js";
import { payerLastLine, usePayerPlan, usePlanUsageReread } from "./agent-payer.js";
import { FallbackDot, ModelLabel } from "./model-label.js";
import { ModelMenu, settledChoice, useModelMenu } from "./model-menu.js";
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
  const menu = useModelMenu<HTMLDivElement>();
  const { setOpen } = menu;
  const provider = providerOf(model.choice.model);
  const shown = modeShown(permissions);
  const ModeGlyph = shown === undefined ? undefined : MODE_GLYPH[shown];
  const { activeModel } = model;

  const running =
    activeModel === undefined
      ? model.choice
      : (choiceAtModel(models ?? [], activeModel, model.choice) ?? {
          model: activeModel,
          effort: NO_EFFORT,
        });

  const fallback =
    activeModel === undefined
      ? undefined
      : {
          hint: planFallbackNote(
            activeModel,
            model.choice.model,
            models ?? [],
            owner === undefined,
          ),
          menu: {
            saved: model.choice,
            note: planFallbackMenuNote(activeModel, models ?? [], owner === undefined),
          },
        };

  const modelWords = choiceLabel(running, models ?? []).trim();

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

  const plan = usePayerPlan(paying.payer, paying.subscriptionId, paying.next, owner);
  usePlanUsageReread(menu.open);

  useEffect(() => {
    if (asked !== undefined && asked > 0) setOpen(true);
  }, [asked, setOpen]);

  return (
    <div className="agent-model-chip relative flex min-w-0" ref={menu.root}>
      <Tooltip label={fallback?.hint ?? label}>
        <Chip
          ref={menu.focusOnClose}
          look={look}
          width={width}
          iconOnly={narrow && (provider !== undefined || ModeGlyph !== undefined)}
          chevron
          aria-label={label}
          {...menu.trigger}
        >
          {ModeGlyph !== undefined ? (
            <ModeGlyph />
          ) : narrow && provider !== undefined ? (
            <HarnessMark provider={provider} />
          ) : null}
          {fallback === undefined ? null : <FallbackDot />}
          <ChipName>
            <ModelLabel choice={running} models={models ?? []} />
          </ChipName>
        </Chip>
      </Tooltip>
      {menu.drawn === undefined ? null : (
        <ModelMenu
          {...menu.drawn}
          align={POPOVER_ALIGN.END}
          models={offered}
          failed={modelsFailed}
          onRetry={readModels}
          chosen={settledChoice(offered, model.choice)}
          startsNew={startsNew}
          offersFast={runtimeModelRule(model.runtime, paidBy).fast}
          permissions={permissions}
          grouped={reach !== undefined}
          onChoose={model.choose}
          lastLine={payerLastLine(paying.payer, provider, owner, plan)}
          fallback={fallback?.menu}
        />
      )}
    </div>
  );
}
