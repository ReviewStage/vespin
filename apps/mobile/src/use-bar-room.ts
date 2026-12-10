import { HeaderHeightContext } from "expo-router/react-navigation";
import { use } from "react";

export function useBarRoom(): number | undefined {
  const height = use(HeaderHeightContext);

  return height === undefined || height <= 0 ? undefined : height;
}
