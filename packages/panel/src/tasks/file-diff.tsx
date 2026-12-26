import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { DIFF_LAYOUT } from "@repo/settings/diff-view";
import { ERROR_STATE_PLACEMENT, ErrorState } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { DIFF_LOAD_FAILED, useSideBundles } from "../bundle-loader.js";
import {
  type DiffFileTexts,
  type DiffLook,
  type DiffSelection,
  type DiffViewHandle,
  type DiffViewProps,
  sameLook,
} from "../diff-view/contract.js";
import { failureShown } from "../failure-report.js";
import { useFileViewSettings } from "./file-view-settings.js";

const SPLIT_MIN_WIDTH = 640;

export function useSplitRoom(element: HTMLElement | null): boolean {
  const [roomy, setRoomy] = useState(true);
  useEffect(() => {
    if (element === null) return undefined;
    const measure = () => setRoomy(element.getBoundingClientRect().width >= SPLIT_MIN_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);

    return () => observer.disconnect();
  }, [element]);

  return roomy;
}

export function useDiffLook(roomy: boolean): DiffLook {
  const { settings } = useFileViewSettings();

  return {
    layout: roomy ? settings.diffLayout : DIFF_LAYOUT.UNIFIED,
    indicators: settings.diffIndicators,
    inlineDiff: settings.inlineDiff,
    backgrounds: settings.diffBackgrounds,
    lineNumbers: settings.lineNumbers,
    wrap: settings.wordWrap,
    themes: { dark: settings.diffDarkTheme, light: settings.diffLightTheme },
    font: settings.diffFont,
    fontSize: settings.diffFontSize,
    lineHeight: settings.diffLineHeight,
    ligatures: settings.diffLigatures,
  };
}

function sameSelection(a: DiffSelection | undefined, b: DiffSelection | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;

  return a.start === b.start && a.side === b.side && a.end === b.end && a.endSide === b.endSide;
}

export function PierreDiff({
  patch,
  look,
  selected,
  excerpt = false,
  whole,
  className,
}: {
  patch: string;
  look: DiffLook;
  selected?: DiffSelection | undefined;
  excerpt?: boolean;
  whole?: DiffFileTexts | undefined;
  className: string;
}): React.JSX.Element {
  const { diffView } = useSideBundles();
  const loaded = useQuery(diffView);
  const retry = () => void loaded.refetch();
  const module = loaded.data;
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<DiffViewHandle | undefined>(undefined);

  const props: DiffViewProps = {
    patch,
    look,
    selected,
    excerpt,
    whole,
  };

  const drawn = useRef(props);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const element = host.current;

    if (module === undefined || element === null) return undefined;
    drawn.current = latest.current;
    const mounted = module.mount(element, latest.current);
    handle.current = mounted;

    return () => {
      handle.current = undefined;
      mounted.unmount();
    };
  }, [module]);

  useEffect(() => {
    if (handle.current === undefined) return;
    const was = drawn.current;

    if (
      was.patch === patch &&
      sameLook(was.look, look) &&
      sameSelection(was.selected, selected) &&
      was.excerpt === excerpt &&
      was.whole === whole
    ) {
      return;
    }

    drawn.current = latest.current;
    handle.current.update(latest.current);
  });

  if (loaded.isError) {
    return (
      <ErrorState
        failure={failureShown({
          surface: FAILURE_SURFACE.DIFF_READ,
          cause: loaded.error,
        })}
        placement={ERROR_STATE_PLACEMENT.CENTERED}
        onRetry={retry}
      >
        {DIFF_LOAD_FAILED}
      </ErrorState>
    );
  }

  return <div ref={host} className={className} data-diff-layout={look.layout} />;
}
