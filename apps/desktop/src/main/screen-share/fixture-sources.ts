import { SHARE_PICK_SOURCE_KIND } from "@repo/features/voice-wire";
import { BrowserWindow, screen, type Video } from "electron";
import { pickerThumbnailOf } from "./display-media";
import type { ListedSource } from "./share-picking";

const STAND_IN_SIZE = { width: 960, height: 600 } as const;

const PAGE_STYLE = `
  * { box-sizing: border-box; margin: 0; }
  body { font: 14px/1.4 -apple-system, system-ui, sans-serif; color: #262626; background: #fafafa; height: 100vh; display: flex; flex-direction: column; }
  header { display: flex; align-items: center; gap: 12px; padding: 12px 20px; background: #f0f0f0; border-bottom: 1px solid #e0e0e0; }
  .dots { display: flex; gap: 6px; } .dots i { width: 12px; height: 12px; border-radius: 6px; background: #d4d4d4; }
  .address { flex: 1; text-align: center; padding: 4px 12px; border-radius: 6px; background: #e5e5e5; color: #737373; }
  main { flex: 1; padding: 24px; display: flex; gap: 20px; }
  h1 { font-size: 22px; margin-bottom: 12px; }
  .bar { height: 10px; border-radius: 5px; background: #e0e0e0; margin: 10px 0; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; flex: 1; }
  .card { background: #ffffff; border: 1px solid #e5e5e5; border-radius: 10px; padding: 12px; }
  .art { height: 110px; border-radius: 6px; background: #ececec; margin-bottom: 10px; }
  .side { width: 220px; display: flex; flex-direction: column; gap: 8px; }
  .side div { padding: 10px; border-radius: 8px; background: #f0f0f0; }
  .side .on { background: #e0e0e0; font-weight: 600; }
  .note { flex: 1; background: #ffffff; border: 1px solid #e5e5e5; border-radius: 10px; padding: 20px; }
  .sheet { margin: 0 auto; width: 520px; background: #ffffff; border: 1px solid #e5e5e5; padding: 36px; }
`;

function standInPage(title: string, body: string): string {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${PAGE_STYLE}</style></head><body>${body}</body></html>`;

  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

const SHOP_CARD =
  '<div class="card"><div class="art"></div><div class="bar"></div><div class="bar" style="width:60%"></div></div>';

const FIXTURE_WINDOWS = [
  {
    id: "window:fixture-shop",
    app: "Safari",
    page: standInPage(
      "Fixture Shop",
      `<header><span class="dots"><i></i><i></i><i></i></span><span class="address">shop.example</span></header><main><div style="flex:1"><h1>Fixture Shop</h1><div class="grid">${SHOP_CARD.repeat(6)}</div></div></main>`,
    ),
  },
  {
    id: "window:fixture-notes",
    app: "Notes",
    page: standInPage(
      "Onboarding checklist",
      `<header><span class="dots"><i></i><i></i><i></i></span></header><main><div class="side"><div class="on">Onboarding checklist</div><div>Release notes</div><div>Team lunch</div></div><div class="note"><h1>Onboarding checklist</h1>${'<div class="bar"></div>'.repeat(8)}</div></main>`,
    ),
  },
  {
    id: "window:fixture-preview",
    app: "Preview",
    page: standInPage(
      "Quarterly plan",
      `<header><span class="dots"><i></i><i></i><i></i></span><span class="address">Quarterly plan.pdf</span></header><main><div class="sheet"><h1>Quarterly plan</h1>${'<div class="bar"></div>'.repeat(10)}</div></main>`,
    ),
  },
] as const;

interface StandIn {
  readonly window: BrowserWindow;
  readonly listed: ListedSource<Video>;
}

export interface FixtureShareSources {
  readonly list: () => Promise<readonly ListedSource<Video>[]>;
  readonly close: () => void;
}

async function openStandIn(
  fixture: (typeof FIXTURE_WINDOWS)[number],
  at: number,
): Promise<StandIn> {
  const area = screen.getPrimaryDisplay().workArea;

  const window = new BrowserWindow({
    ...STAND_IN_SIZE,
    x: area.x + area.width - STAND_IN_SIZE.width - at * 24,
    y: area.y + at * 24,
    show: false,
    frame: false,
    focusable: false,
    skipTaskbar: true,
    title: fixture.app,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  await window.loadURL(fixture.page);
  window.showInactive();

  const thumbnail = pickerThumbnailOf(await window.webContents.capturePage());

  return {
    window,
    listed: {
      source: { id: window.getMediaSourceId(), name: fixture.app },
      shown: {
        id: fixture.id,
        kind: SHARE_PICK_SOURCE_KIND.WINDOW,
        name: fixture.app,
        ...(thumbnail === undefined ? undefined : { thumbnail }),
      },
    },
  };
}

export function fixtureShareSources(): FixtureShareSources {
  let standing: Promise<readonly StandIn[]> | undefined;

  return {
    list: async () => {
      standing ??= Promise.all(FIXTURE_WINDOWS.map((fixture, at) => openStandIn(fixture, at)));
      const opened = await standing;

      return opened.flatMap((each) => (each.window.isDestroyed() ? [] : [each.listed]));
    },
    close: () => {
      const closing = standing;
      standing = undefined;
      void closing?.then((opened) => {
        for (const { window } of opened) if (!window.isDestroyed()) window.destroy();
      });
    },
  };
}
