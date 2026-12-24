import type { ACTOR_KIND, Actor } from "@repo/ui/actor-model";
import { type ComponentType, createContext, useContext } from "react";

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
