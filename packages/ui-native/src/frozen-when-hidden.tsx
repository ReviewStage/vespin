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
  children,
}: {
  readonly shown: boolean;
  readonly prepared: boolean;
  readonly children: ReactNode;
}) {
  const [reached, reach] = useState(shown || prepared);
  const [holds] = useState(() => new Set<Hold>());
  const releases = useRef<(() => void)[]>([]);

  if ((shown || prepared) && !reached) reach(true);

  useLayoutEffect(() => {
    if (shown) return;
    releases.current = [...holds].map((hold) => hold());
    const lapse = setTimeout(() => letGo(releases), HELD_HIDDEN_MS);

    return () => clearTimeout(lapse);
  }, [shown, holds]);

  useEffect(() => {
    if (shown) letGo(releases);
  }, [shown]);

  useEffect(() => () => letGo(releases), []);

  return (
    <HoldsContext value={holds}>
      <Activity mode={shown ? "visible" : "hidden"}>
        <KeptViews style={styles.kept}>{reached ? children : null}</KeptViews>
      </Activity>
    </HoldsContext>
  );
}
