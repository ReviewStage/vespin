import type { ManagerFace } from "@repo/features/manager-face";
import { ManagerFaceSheet } from "@repo/ui-native";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useState,
} from "react";
import { useRecentFaces } from "./recent-faces.js";
import { useAgentRowActs } from "./use-agent.js";

export const CHANGE_FACE = "Change face…";

export type FaceAsk = (agentId: string, face: ManagerFace, name?: string) => void;

const FaceAskContext = createContext<FaceAsk | undefined>(undefined);

type FaceSheetProps = Omit<ComponentProps<typeof ManagerFaceSheet>, "recent">;

export function FaceSheet(props: FaceSheetProps) {
  const [mounted, setMounted] = useState(props.presented);

  if (props.presented && !mounted) setMounted(true);

  if (!mounted) return null;

  return <FaceSheetBody {...props} />;
}

function FaceSheetBody({ onPick, ...sheet }: FaceSheetProps) {
  const { recent, keep } = useRecentFaces();

  return (
    <ManagerFaceSheet
      {...sheet}
      recent={recent}
      onPick={(picked) => {
        keep(picked);
        onPick(picked);
      }}
    />
  );
}

export function FaceAsking({ children }: { readonly children: ReactNode }) {
  const acts = useAgentRowActs();

  const [asked, setAsked] = useState<
    { agentId: string; face: ManagerFace; name?: string | undefined } | undefined
  >(undefined);

  const ask = useCallback<FaceAsk>((agentId, face, name) => setAsked({ agentId, face, name }), []);

  return (
    <FaceAskContext.Provider value={ask}>
      {children}
      <FaceSheet
        face={asked?.face}
        name={asked?.name}
        presented={asked !== undefined}
        onDismiss={() => setAsked(undefined)}
        onPick={(picked) => {
          if (asked !== undefined) acts.changeFace(asked.agentId, picked);
        }}
        onRename={(next) => {
          if (asked !== undefined) acts.rename(asked.agentId, next);
        }}
      />
    </FaceAskContext.Provider>
  );
}

export function useFaceAsk(): FaceAsk | undefined {
  return useContext(FaceAskContext);
}
