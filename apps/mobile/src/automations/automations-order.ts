import {
  type AutomationsOrder,
  DEFAULT_AUTOMATIONS_ORDER,
} from "@repo/features/automation-list-model";
import { VIEW_CHOICE, VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { Option } from "effect";
import { deviceKept, useDeviceKeptMovedUp, useViewChoice } from "../view-choices.js";

const ORDER_REFUSED = "Couldn't change how automations are ordered.";

const KEPT_ORDER = deviceKept(
  "automationsOrder",
  VIEW_CHOICE[VIEW_CHOICE_KEY.AUTOMATIONS_ORDER].schema,
);

export interface AutomationsOrderControl {
  readonly order: AutomationsOrder;
  readonly setOrder: (next: AutomationsOrder) => void;
}

export function useAutomationsOrder(): AutomationsOrderControl {
  const choice = useViewChoice(VIEW_CHOICE_KEY.AUTOMATIONS_ORDER, null, ORDER_REFUSED);
  useDeviceKeptMovedUp(choice, KEPT_ORDER);

  return {
    order: Option.getOrElse(choice.value, () => DEFAULT_AUTOMATIONS_ORDER),
    setOrder: choice.choose,
  };
}
