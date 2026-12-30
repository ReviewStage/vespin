import { type ComponentType, createContext, type ReactNode, useContext } from "react";
import { type ScaledSize, useWindowDimensions } from "react-native";

const WindowDimensionsContext = createContext<ScaledSize | undefined>(undefined);

export function WindowDimensionsProvider({ children }: { readonly children: ReactNode }) {
  return (
    <WindowDimensionsContext value={useWindowDimensions()}>{children}</WindowDimensionsContext>
  );
}

export function withWindowDimensions<Props extends object>(
  Drawn: ComponentType<Props & { readonly window: ScaledSize }>,
): ComponentType<Props> {
  return function InWindow(props: Props) {
    const window = useContext(WindowDimensionsContext);

    if (window === undefined) {
      return (
        <WindowDimensionsProvider>
          <InWindow {...props} />
        </WindowDimensionsProvider>
      );
    }

    return <Drawn {...props} window={window} />;
  };
}
