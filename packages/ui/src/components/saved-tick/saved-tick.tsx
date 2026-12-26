import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CheckIcon } from "../../icons/lucide-glyphs.js";
import { whenMotionsEnd } from "../../use-disclosure.js";
import { ANNOUNCE, announce, type Retire } from "../announcer/announcer.js";

const SAVED = "Saved";

export function SavedTick({ saves }: { saves: number }): React.JSX.Element {
  const [seen, setSeen] = useState(saves);
  const [landed, setLanded] = useState(0);
  const [standing, setStanding] = useState(false);

  if (saves !== seen) {
    setSeen(saves);

    if (saves > seen) {
      setLanded(landed + 1);
      setStanding(true);
    }
  }

  const tick = useRef<HTMLSpanElement | null>(null);
  const said = useRef(0);
  const taken = useRef<Retire>(() => undefined);
  useEffect(() => {
    if (landed === said.current) return;
    said.current = landed;
    taken.current();
    taken.current = announce(ANNOUNCE.POLITE, SAVED);
  }, [landed]);
  useEffect(() => {
    if (!standing) taken.current();
  }, [standing]);
  useEffect(() => () => taken.current(), []);

  useLayoutEffect(() => {
    if (!standing) return undefined;

    return whenMotionsEnd(tick.current, () => setStanding(false));
  }, [standing, landed]);

  return (
    <span className="ui-saved-tick-region inline-flex min-w-0">
      {standing ? (
        <span
          key={landed}
          ref={tick}
          className="ui-saved-tick inline-flex items-center gap-icon-gap-compact font-ui text-caption font-caption whitespace-nowrap text-muted-foreground [&>svg]:size-caption-leading [&>svg]:flex-none [&>svg]:text-complete"
        >
          <CheckIcon />
          {SAVED}
        </span>
      ) : null}
    </span>
  );
}
