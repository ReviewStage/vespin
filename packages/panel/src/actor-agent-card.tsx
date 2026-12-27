import { type ComponentType, createContext, useContext } from "react";
import type { ACTOR_KIND, Actor } from "./actor-model.js";

interface ActorAgentCardProps {
  readonly actor: Extract<Actor, { readonly kind: typeof ACTOR_KIND.AGENT }>;
  readonly agentId: string;
}

const ActorAgentCardContext = createContext<ComponentType<ActorAgentCardProps> | undefined>(
  undefined,
);

export const ActorAgentCardProvider = ActorAgentCardContext.Provider;

export function ActorAgentCard(props: ActorAgentCardProps): React.JSX.Element {
  const Card = useContext(ActorAgentCardContext);

  if (Card === undefined) {
    throw new Error("An agent's hover card is drawn outside ActorAgentCardProvider.");
  }

  return <Card {...props} />;
}
