import {
  Activity,
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { NativeComponentRegistry, StyleSheet, type ViewProps } from "react-native";

const KEPT_DISPLAY = "contents";

const HELD_HIDDEN_MS = 5 * 60_000;

const WARMED_MS = 2_000;

type ViewConfig = ReturnType<Parameters<typeof NativeComponentRegistry.get>[1]>;

type Hold = () => () => void;

// SAFETY: React Native nests a style's attributes under `style`, which its generated type also reads against the one-attribute index signature.
const KEPT_VIEW_CONFIG = {
  uiViewClassName: "RCTView",
  validAttributes: { style: { display: { process: () => KEPT_DISPLAY } } },
} as ViewConfig;

const KeptViews = NativeComponentRegistry.get<ViewProps>(
  "FrozenWhenHiddenViews",
  () => KEPT_VIEW_CONFIG,
);

const styles = StyleSheet.create({
  kept: { display: KEPT_DISPLAY },
});

const HoldsContext = createContext<Set<Hold> | undefined>(undefined);

function letGo(releases: RefObject<(() => void)[]>): void {
  const held = releases.current;
  releases.current = [];

  for (const release of held) release();
}

export function useHeldWhileHidden<Subject>(
  subject: Subject | undefined,
  hold: (subject: Subject) => () => void,
): void {
  const holds = use(HoldsContext);

  useEffect(() => {
    if (holds === undefined || subject === undefined) return;
    const held: Hold = () => hold(subject);
    holds.add(held);

    return () => {
      holds.delete(held);
    };
  }, [holds, subject, hold]);
}

export function FrozenWhenHidden({
  shown,
  prepared,
  onPrepared,
  onStage,
  children,
}: {
  readonly shown: boolean;
  readonly prepared: boolean;
  readonly onPrepared: () => void;
  readonly onStage?: (stage: string) => void;
  readonly children: ReactNode;
}) {
  const [reached, reach] = useState(shown || prepared);
  const [warming, warm] = useState(prepared && !shown);
  const [holds] = useState(() => new Set<Hold>());
  const releases = useRef<(() => void)[]>([]);
  const visible = shown || warming;

  useEffect(() => {
    onStage?.(reached ? "reached" : "unreached");
  }, [reached, onStage]);

  useEffect(() => {
    onStage?.(warming ? "warming" : "notWarming");
  }, [warming, onStage]);

  useLayoutEffect(() => {
    onStage?.(visible ? "visible" : "frozen");
  }, [visible, onStage]);

  if ((shown || prepared) && !reached) {
    reach(true);

    if (!shown) warm(true);
  }

  useEffect(() => {
    if (!warming) return undefined;
    const idle = requestIdleCallback(() => warm(false), { timeout: WARMED_MS });

    return () => cancelIdleCallback(idle);
  }, [warming]);

  useEffect(() => {
    if (prepared && !warming) onPrepared();
  }, [prepared, warming, onPrepared]);

  useLayoutEffect(() => {
    if (visible) return;
    releases.current = [...holds].map((hold) => hold());
    const lapse = setTimeout(() => letGo(releases), HELD_HIDDEN_MS);

    return () => clearTimeout(lapse);
  }, [visible, holds]);

  useEffect(() => {
    if (visible) letGo(releases);
  }, [visible]);

  useEffect(() => () => letGo(releases), []);

  return (
    <HoldsContext value={holds}>
      <Activity mode={visible ? "visible" : "hidden"}>
        <KeptViews style={styles.kept}>{reached ? children : null}</KeptViews>
      </Activity>
    </HoldsContext>
  );
}
