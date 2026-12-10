import { useKeptShown, whileKeptShown } from "@repo/ui";
import { useEffect, useState } from "react";

export function useModifierHeld(watching: boolean): boolean {
  const shown = useKeptShown();
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!watching) return undefined;

    return whileKeptShown(shown, () => {
      const heard = (event: KeyboardEvent) => setHeld(event.metaKey || event.ctrlKey);
      const lost = () => setHeld(false);
      window.addEventListener("keydown", heard);
      window.addEventListener("keyup", heard);
      window.addEventListener("blur", lost);

      return () => {
        window.removeEventListener("keydown", heard);
        window.removeEventListener("keyup", heard);
        window.removeEventListener("blur", lost);
        setHeld(false);
      };
    });
  }, [watching, shown]);

  return watching && held;
}
