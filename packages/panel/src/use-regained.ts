import { selectConnected } from "./connection.js";
import { useAppStateMoved } from "./use-app-state.js";

export function useRegained(regained: () => void): void {
  useAppStateMoved(selectConnected, (connected, was) => {
    if (connected === true && was === false) regained();
  });
}
