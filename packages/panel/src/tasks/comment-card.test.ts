// @vitest-environment jsdom

import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { COMMENT_SUBJECT } from "@repo/features/tasks-view";
import { taskListFollowing } from "@repo/host/task-list-following";
import { NO_EXPERIMENTS } from "@repo/settings";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { KeptPane } from "@repo/ui";
import { act, type ComponentProps, createElement, type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { useAppCommand } from "../app-commands.js";
import { PanelHostData } from "../host-data.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { testQueryClientNow, withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { holdMotion, releaseMotion } from "../testing/motion-held.js";
import { useWindowEscape } from "../window-escape.js";
import { AttachmentViewer } from "./attachment-viewer.js";
import { CommentFocusScope } from "./comment-focus.js";
import { DescriptionCommentLayer, PageCommentLayer } from "./description-comments.js";
import type { DescriptionCommentsControl } from "./description-comments-control.js";
import { MediaCommentsProvider } from "./media-comments-context.js";

const THREAD: DescriptionCommentThread = {
  id: "0f9b5f6e-6a8e-4c51-9a0e-2c1f2f0b7a11",
  scope: DESCRIPTION_COMMENT_SCOPE.PAGE,
  quote: "",
  page: { id: "page-1", version: 1 },
  section: "",
  status: DESCRIPTION_COMMENT_STATUS.OPEN,
  entries: [
    {
      id: "entry-1",
      kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
      writer: { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: "agent-1" },
      words: "Moved the button.",
      at: 1,
    },
  ],
  createdAt: 1,
  updatedAt: 1,
  revision: 1,
};

const RESOLVED: DescriptionCommentThread = {
  ...THREAD,
  status: DESCRIPTION_COMMENT_STATUS.RESOLVED,
};

const DOORS = { agents: undefined, me: undefined };

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  releaseMotion();
  vi.restoreAllMocks();
  clearSelection.mockClear();
  document.body.replaceChildren();
});

function controlOver(
  threads: readonly DescriptionCommentThread[],
  acted: DescriptionCommentsControl["act"] = () => Promise.resolve(true),
): DescriptionCommentsControl {
  return {
    taskId: "task-1",
    threads,
    read: true,
    failed: false,
    onRetry: () => undefined,
    notes: new Map(),
    start: () => Promise.reject(new Error("No comment is started here.")),
    act: acted,
  };
}

const clearSelection = vi.fn();

function Window({ children }: { children: ReactNode }): ReactNode {
  useWindowEscape(undefined);
  useAppCommand(APP_COMMAND.CLEAR_SELECTION, clearSelection);

  return children;
}

async function draw(
  drawn: ReactNode,
  onPicture: readonly DescriptionCommentThread[] = [],
): Promise<void> {
  holdMotion();
  writeAppState(
    stateWith(NO_EXPERIMENTS, {
      [LIVE_READ.DESCRIPTION_COMMENTS]: {
        [COMMENT_SUBJECT.DESCRIPTION]: {},
        [COMMENT_SUBJECT.PAGE]: {},
        [COMMENT_SUBJECT.MEDIA]: { shot: { rows: onPicture } },
      },
    }),
  );
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: [] });

  await act(async () =>
    root?.render(
      withQueryClient(
        createElement(PanelHostData, {
          client: testQueryClientNow(),
          taskList: following.collections,
          children: createElement(Window, null, drawn),
        }),
      ),
    ),
  );
}

type LayerProps = ComponentProps<typeof PageCommentLayer>;

function drawPage(
  threads: readonly DescriptionCommentThread[],
  props: Partial<LayerProps>,
): Promise<void> {
  const nothing = () => undefined;

  return draw(
    createElement(PageCommentLayer, {
      control: controlOver(threads),
      doors: DOORS,
      page: { id: "page-1", version: 1 },
      room: { current: document.body },
      starting: { current: null },
      marks: new Map(),
      selected: undefined,
      over: undefined,
      picking: false,
      pending: undefined,
      open: undefined,
      floats: true,
      pinsHidden: false,
      onOpen: nothing,
      onHint: nothing,
      onReply: nothing,
      onWholePage: nothing,
      onStopPick: nothing,
      onStarted: nothing,
      onCancel: nothing,
      drafted: undefined,
      onReopen: nothing,
      onCovered: nothing,
      ...props,
    }),
  );
}

function header(): HTMLButtonElement[] {
  return [
    ...document.querySelectorAll<HTMLButtonElement>(
      '.comment-card[data-open="true"] header button',
    ),
  ];
}

function headerNames(): (string | null)[] {
  return header().map((button) => button.getAttribute("aria-label") ?? button.textContent);
}

function pressEscapeOutside(): void {
  expect(document.activeElement).not.toBe(null);
  expect(document.activeElement?.closest(".comment-card") ?? null).toBeNull();
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
}

test.each([
  { thread: THREAD, word: "Resolve", action: DESCRIPTION_COMMENT_ACTION.RESOLVE },
  { thread: RESOLVED, word: "Reopen", action: DESCRIPTION_COMMENT_ACTION.REOPEN },
])(
  "a thread's card is headed by a labeled $word and no close",
  async ({ thread, word, action }) => {
    const acted = vi.fn(() => Promise.resolve(true));
    await drawPage([thread], { open: [thread.id], control: controlOver([thread], acted) });

    expect(headerNames()).toEqual([word]);
    expect(header()[0]?.textContent).toBe(word);
    act(() => header()[0]?.click());
    expect(acted).toHaveBeenCalledExactlyOnceWith(thread.id, { action });
  },
);

test("a pin's hover preview draws each comment as its thread card does", async () => {
  const box = { left: 300, top: 40, right: 500, bottom: 80 };
  const path = "body > p:nth-of-type(1)";
  const at = Date.now() - 5 * 60 * 60 * 1000;

  const thread: DescriptionCommentThread = {
    ...THREAD,
    page: { id: "page-1", version: 1, element: path },
    entries: THREAD.entries.map((entry) => ({ ...entry, at })),
  };

  const message = (within: string) => document.querySelector(`${within} .ui-ct__msg`);
  await drawPage([thread], { marks: new Map([[path, box]]), over: path });
  await vi.waitFor(() => expect(message(".ui-hover-card")).not.toBeNull());

  const preview = message(".ui-hover-card");
  expect(preview?.querySelector(".ui-ct__time")?.textContent).toBe("5h ago");
  expect(preview?.querySelector(".ui-ct__text")?.textContent).toBe("Moved the button.");
  const previewed = preview?.querySelector(".ui-ct__meta .ui-ct__name")?.textContent;
  act(() => root?.unmount());

  await drawPage([thread], { marks: new Map([[path, box]]), open: [thread.id] });
  const card = message('.comment-card[data-open="true"]');
  expect(card?.querySelector(".ui-ct__time")?.textContent).toBe("5h ago");
  expect(card?.querySelector(".ui-ct__name")?.textContent).toBe(previewed);
});

test("Escape outside a page's card closes it, and a new comment's card keeps its close", async () => {
  const onOpen = vi.fn();
  await drawPage([THREAD], { open: [THREAD.id], onOpen });
  pressEscapeOutside();
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(undefined);
  act(() => root?.unmount());

  const onCancel = vi.fn();
  await drawPage([], { pending: { element: undefined, box: undefined }, onCancel });
  expect(headerNames()).toEqual(["Close"]);
  act(() => header()[0]?.click());
  expect(onCancel).toHaveBeenCalledOnce();
});

test("Escape outside a new comment cancels it, even with a file attached", async () => {
  const onCancel = vi.fn();
  const pending = { element: undefined, box: undefined, crop: "iVBORw0KGgo=" };
  await drawPage([], { pending, onCancel });
  expect(document.querySelector('.comment-card [data-held="true"]')).not.toBeNull();
  act(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  pressEscapeOutside();
  expect(onCancel).toHaveBeenCalledOnce();
});

test("a card kept open while a held comment is edited leaves Escape to the next layer", async () => {
  const onOpen = vi.fn();
  const nothing = () => undefined;

  await drawPage([THREAD], {
    open: [THREAD.id],
    onOpen,
    review: {
      held: [],
      landed: false,
      sending: false,
      failed: false,
      editing: true,
      edit: nothing,
      remove: nothing,
      discard: nothing,
      markEditing: nothing,
      send: () => Promise.resolve(true),
      hold: nothing,
      holdReply: () => true,
    },
  });
  pressEscapeOutside();
  expect(onOpen).not.toHaveBeenCalled();
  expect(clearSelection).toHaveBeenCalledOnce();
});

test("Escape outside a description's card closes it before it clears a selection", async () => {
  const body = document.body.appendChild(document.createElement("div"));

  await draw(
    createElement(CommentFocusScope, {
      taskId: "task-1",
      reveal: { thread: THREAD.id, ask: 1 },
      children: createElement(DescriptionCommentLayer, {
        body: { current: body },
        scroller: { current: body },
        shown: true,
        unitClass: "description-unit",
        sections: [],
        text: "",
        doors: { ...DOORS, control: controlOver([THREAD]) },
        editor: undefined,
      }),
    }),
  );
  expect(headerNames()).toEqual(["Resolve"]);
  pressEscapeOutside();
  expect(headerNames()).toEqual([]);
  expect(clearSelection).not.toHaveBeenCalled();
});

test("Escape outside a picture's card closes the card and leaves the viewer open", async () => {
  fakeActPort({});
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 400, 300),
  );
  const onClose = vi.fn();
  const { page: _page, ...onNothing } = THREAD;

  const thread: DescriptionCommentThread = {
    ...onNothing,
    scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
    media: { id: "shot", region: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } },
  };

  await draw(
    createElement(
      MediaCommentsProvider,
      { value: { doors: DOORS } },
      createElement(AttachmentViewer, {
        files: [
          {
            name: "shot.png",
            mediaType: "image/png",
            url: "data:image/png;base64,iVBORw0KGgo=",
            mediaId: "shot",
          },
        ],
        at: 0,
        onAt: () => undefined,
        onClose,
      }),
    ),
    [thread],
  );

  const pin = await vi.waitFor(async () => {
    await act(async () => undefined);
    const drawn = document.querySelector<HTMLElement>(".page-comment-pin button");

    if (drawn === null) throw new Error("no pin drawn");

    return drawn;
  });

  act(() => pin.click());
  expect(headerNames()).toEqual(["Resolve"]);
  pressEscapeOutside();
  expect(headerNames()).toEqual([]);
  expect(onClose).not.toHaveBeenCalled();
});

function observedNow(): ReadonlyMap<object, readonly Node[]> {
  const observed = new Map<object, readonly Node[]>();

  for (const { prototype } of [MutationObserver, ResizeObserver]) {
    const { observe, disconnect } = prototype;
    vi.spyOn(prototype, "observe").mockImplementation(function (
      this: MutationObserver & ResizeObserver,
      target: Element,
      options?: MutationObserverInit & ResizeObserverOptions,
    ) {
      observed.set(this, [...(observed.get(this) ?? []), target]);
      observe.call(this, target, options);
    });
    vi.spyOn(prototype, "disconnect").mockImplementation(function (
      this: MutationObserver & ResizeObserver,
    ) {
      observed.delete(this);
      disconnect.call(this);
    });
  }

  return observed;
}

test("a description hidden with its page or tab drops its selection's Comment and observes nothing", async () => {
  const observed = observedNow();
  const text = "Ship the button.";
  const scroller = document.body.appendChild(document.createElement("div"));
  const body = scroller.appendChild(document.createElement("div"));
  const unit = body.appendChild(document.createElement("p"));
  unit.className = "description-unit";
  const words = unit.appendChild(document.createTextNode(text));
  const sections = [{ heading: "", text, from: 0, to: text.length }];
  const doors = { ...DOORS, control: controlOver([]) };
  let show: (next: { page: boolean; tab: boolean }) => void = () => undefined;

  function Page(): ReactNode {
    const [shown, setShown] = useState({ page: true, tab: true });
    show = setShown;

    return createElement(KeptPane, {
      shown: shown.page,
      children: createElement(DescriptionCommentLayer, {
        body: { current: body },
        scroller: { current: scroller },
        shown: shown.tab,
        unitClass: "description-unit",
        sections,
        text,
        doors,
        editor: undefined,
      }),
    });
  }

  await draw(createElement(CommentFocusScope, { taskId: "task-1", children: createElement(Page) }));

  const offered = () => document.querySelector(".comment-bubble") !== null;

  const watched = () => [...observed.values()].flat();

  act(() => {
    window.getSelection()?.setBaseAndExtent(words, 0, words, text.length);
    document.dispatchEvent(new Event("selectionchange"));
  });
  expect(offered()).toBe(true);
  expect(watched()).toEqual(expect.arrayContaining([scroller, body]));
  expect(watched()).not.toContain(document.body);

  act(() => show({ page: false, tab: true }));
  expect(offered()).toBe(false);
  expect(watched()).toEqual([]);

  act(() => show({ page: true, tab: true }));
  expect(offered()).toBe(true);
  expect(watched()).toEqual(expect.arrayContaining([scroller, body]));

  act(() => show({ page: true, tab: false }));
  expect(offered()).toBe(false);
});
