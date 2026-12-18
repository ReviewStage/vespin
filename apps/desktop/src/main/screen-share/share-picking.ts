import type { SharePick, SharePickerOffer, SharePickSource } from "@repo/features/voice-wire";

const SYSTEM_PICKER_MACOS = 15;

const DARWIN = "darwin";

export function systemPickerAnswers(platform: string, systemVersion: string): boolean {
  return platform === DARWIN && Number.parseInt(systemVersion, 10) >= SYSTEM_PICKER_MACOS;
}

export interface ListedSource<Source> {
  readonly source: Source;
  readonly shown: SharePickSource;
}

export interface SharePickingSeams<Page, Source> {
  readonly systemPicker: boolean;
  readonly screenRecording: () => Promise<boolean>;
  readonly list: () => Promise<readonly ListedSource<Source>[]>;
  readonly agentName: () => string | undefined;
  readonly offer: (page: Page, offer: SharePickerOffer) => boolean;
  readonly mintId: () => string;
}

export interface SharePicking<Page, Source> {
  readonly ask: (page: Page, grant: (granted: boolean) => void) => void;
  readonly pick: (page: Page, pick: SharePick) => boolean;
  readonly take: (page: Page) => Source | undefined;
  readonly end: () => void;
}

interface OpenPick<Source> {
  readonly pickId: string;
  readonly listed: readonly ListedSource<Source>[];
  readonly grant: (granted: boolean) => void;
}

const NOTHING_LISTED: readonly never[] = [];

export function sharePicking<Page, Source>(
  seams: SharePickingSeams<Page, Source>,
): SharePicking<Page, Source> {
  const open = new Map<Page, OpenPick<Source>>();
  const asking = new Map<Page, number>();
  const chosen = new Map<Page, Source>();
  let asked = 0;

  const settle = (page: Page, granted: boolean) => {
    const held = open.get(page);

    if (held === undefined) return;
    open.delete(page);
    held.grant(granted);
  };

  const offerPick = async (page: Page, ask: number, grant: (granted: boolean) => void) => {
    const still = () => asking.get(page) === ask;
    const recording = await seams.screenRecording().catch(() => false);

    if (!still()) return grant(false);

    if (!recording) return grant(true);
    const listed = await seams.list().catch(() => NOTHING_LISTED);
    const agentName = seams.agentName();

    if (!still() || agentName === undefined) return grant(false);
    const pickId = seams.mintId();
    open.set(page, { pickId, listed, grant });
    const sources = listed.map((each) => each.shown);

    if (!seams.offer(page, { pickId, agentName, sources })) settle(page, false);
  };

  return {
    ask: (page, grant) => {
      settle(page, false);
      chosen.delete(page);

      if (seams.systemPicker) return grant(true);
      asked += 1;
      asking.set(page, asked);
      void offerPick(page, asked, grant);
    },
    pick: (page, { pickId, sourceId }) => {
      const held = open.get(page);

      if (held === undefined || held.pickId !== pickId) return false;
      open.delete(page);
      asking.delete(page);

      const listed =
        sourceId === null ? undefined : held.listed.find((each) => each.shown.id === sourceId);

      if (listed !== undefined) chosen.set(page, listed.source);
      held.grant(listed !== undefined);

      return true;
    },
    take: (page) => {
      const source = chosen.get(page);
      chosen.delete(page);

      return source;
    },
    end: () => {
      asking.clear();
      chosen.clear();

      for (const page of [...open.keys()]) settle(page, false);
    },
  };
}
