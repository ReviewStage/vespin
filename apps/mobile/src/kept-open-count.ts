import { useEffect } from "react";
import { useHostCount } from "./host/host-provider.js";
import { countKeptOpenWith } from "./kept-open.js";

export function useKeptOpenCount(): void {
  const count = useHostCount();

  useEffect(() => countKeptOpenWith(count), [count]);
}
