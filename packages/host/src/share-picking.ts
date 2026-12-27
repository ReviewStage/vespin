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
  readonly ask: (page: Page, grant: (granted: boolean) => void) => Promise<void>;
  readonly pick: (page: Page, pick: SharePick) => boolean;
  readonly take: (page: Page) => Source | undefined;
  readonly end: () => void;
}

interface Asking<Page, Source> {
  readonly page: Page;
  readonly pickId: string;
  readonly grant: (granted: boolean) => void;
  listed: readonly ListedSource<Source>[];
}

export function sharePicking<Page, Source>(
  seams: SharePickingSeams<Page, Source>,
): SharePicking<Page, Source> {
  let asking: Asking<Page, Source> | undefined;
  let chosen: { readonly page: Page; readonly source: Source } | undefined;

  const settle = (granted: boolean) => {
    const held = asking;
    asking = undefined;
    held?.grant(granted);
  };

  const offerPick = async (held: Asking<Page, Source>) => {
    const recording = await seams.screenRecording();

    if (asking !== held) return;

    if (!recording) return settle(true);
    held.listed = await seams.list();
    const agentName = seams.agentName();

    if (asking !== held) return;
    const sources = held.listed.map((each) => each.shown);

    if (
      agentName === undefined ||
      !seams.offer(held.page, { pickId: held.pickId, agentName, sources })
    ) {
      settle(false);
    }
  };

  return {
    ask: (page, grant) => {
      settle(false);
      chosen = undefined;

      if (seams.systemPicker) {
        grant(true);

        return Promise.resolve();
      }

      const held: Asking<Page, Source> = { page, pickId: seams.mintId(), grant, listed: [] };
      asking = held;

      return offerPick(held).catch((cause: unknown) => {
        if (asking === held) settle(false);

        throw cause;
      });
    },
    pick: (page, { pickId, sourceId }) => {
      const held = asking;

      if (held?.page !== page || held.pickId !== pickId) return false;
      const listed = held.listed.find((each) => each.shown.id === sourceId);
      chosen = listed === undefined ? undefined : { page, source: listed.source };
      settle(listed !== undefined);

      return true;
    },
    take: (page) => {
      const held = chosen;
      chosen = undefined;

      return held?.page === page ? held.source : undefined;
    },
    end: () => {
      chosen = undefined;
      settle(false);
    },
  };
}
