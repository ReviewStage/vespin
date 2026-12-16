import { githubAccountPage } from "@repo/features/github-login";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { ACTOR_KIND, type Actor, SOMEONE_REASON } from "@repo/ui/actor-model";
import { createContext, useContext, useEffect } from "react";
import { appPlatform } from "./app-platform.js";
import { useMemberDirectory } from "./member-directory.js";
import { useOpenPlace } from "./tasks/use-open-link.js";

type OpenPerson = (userId: string, name?: string, workspaceId?: string) => void;

const OpenPersonContext = createContext<OpenPerson | undefined>(undefined);

export const OpenPersonProvider = OpenPersonContext.Provider;

export function useOpenPerson(): OpenPerson | undefined {
  return useContext(OpenPersonContext);
}

type PreloadPerson = (userId: string, workspaceId?: string) => void;

const PreloadPersonContext = createContext<PreloadPerson | undefined>(undefined);

export const PreloadPersonProvider = PreloadPersonContext.Provider;

export function usePreloadedPerson(userId: string): void {
  const preload = useContext(PreloadPersonContext);
  const { workspaceId } = useMemberDirectory();
  useEffect(() => preload?.(userId, workspaceId), [preload, userId, workspaceId]);
}

export function useActorDoor(actor: Actor): (() => void) | undefined {
  const openPerson = useContext(OpenPersonContext);
  const openPlace = useOpenPlace();
  const { workspaceId } = useMemberDirectory();

  switch (actor.kind) {
    case ACTOR_KIND.PERSON: {
      const { userId } = actor;

      return openPerson === undefined
        ? undefined
        : () => openPerson(userId, undefined, workspaceId);
    }

    case ACTOR_KIND.SOMEONE: {
      const { userId, name } = actor;

      if (openPerson === undefined || actor.reason !== SOMEONE_REASON.FORMER) return undefined;

      return userId === undefined ? undefined : () => openPerson(userId, name, workspaceId);
    }

    case ACTOR_KIND.AGENT: {
      const { agentId, taskId } = actor;

      if (openPlace === undefined || agentId === undefined) return undefined;

      return () =>
        openPlace({
          kind: LINK_DESTINATION.AGENT,
          ...(taskId === undefined ? undefined : { taskId: taskId }),
          agentId,
        });
    }

    case ACTOR_KIND.GITHUB: {
      const url = githubAccountPage(actor.login, actor.bot);

      return openPerson === undefined ? undefined : () => appPlatform().openGitHub(url);
    }

    default:
      return undefined;
  }
}
