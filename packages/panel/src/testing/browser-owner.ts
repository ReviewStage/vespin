/**
 * browser-owner.ts -- an agent whose cloud browser a test's Browser tab is in, named as the panel names it.
 */
import { ACTOR_KIND, ACTOR_STATE } from "@repo/ui/actor-model";
import { createElement } from "react";
import { CARD_CORNER } from "../tasks/agent-tab-card.js";
import type { CloudBrowserOwner } from "../tasks/cloud-browser-pane.js";

/** An agent called `name`, at rest, whose card says nothing more, and whose tab a press opens nowhere. */
export function browserOwner(name: string): CloudBrowserOwner {
  return {
    name,
    icon: createElement("span"),
    subject: {
      name,
      tile: { kind: ACTOR_KIND.AGENT, name, provider: undefined, state: ACTOR_STATE.REST },
      read: () => ({
        corner: { kind: CARD_CORNER.NONE },
        choice: undefined,
        transcript: undefined,
      }),
    },
    models: undefined,
    onOpen: () => undefined,
  };
}
