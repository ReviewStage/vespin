import { useEffect, useState } from "react";

export const DROP_PAYLOAD = {
  FILES: "files",
  LINK: "link",
  TEXT: "text",
} as const;

export type DropPayload = (typeof DROP_PAYLOAD)[keyof typeof DROP_PAYLOAD];

export const DROP_LEAVE = {
  OUTSIDE: "outside",
  WINDOW: "window",
} as const;

export type DropLeave = (typeof DROP_LEAVE)[keyof typeof DROP_LEAVE];

export type Dropped =
  | { readonly kind: typeof DROP_PAYLOAD.FILES; readonly files: readonly File[] }
  | { readonly kind: typeof DROP_PAYLOAD.LINK; readonly link: string; readonly text: string }
  | { readonly kind: typeof DROP_PAYLOAD.TEXT; readonly text: string };

export interface DropTargetHandlers {
  readonly onDragOver: (event: React.DragEvent<Element>) => void;
  readonly onDragLeave: (event: React.DragEvent<Element>) => void;
  readonly onDrop: (event: React.DragEvent<Element>) => void;
}

export interface DropTarget {
  readonly over: boolean;
  readonly clear: () => void;
  readonly target: DropTargetHandlers;
}

export interface DropTargetOptions {
  readonly takes?: readonly DropPayload[] | undefined;
  readonly open?: (() => boolean) | undefined;
  readonly leave?: DropLeave | undefined;
}

const TYPE = {
  FILES: "Files",
  LINK: "text/uri-list",
  TEXT: "text/plain",
} as const;

const ONLY_FILES: readonly DropPayload[] = [DROP_PAYLOAD.FILES];

const ALWAYS_OPEN = () => true;

const claimed = new WeakSet<Event>();

function carried(transfer: DataTransfer | null): readonly DropPayload[] {
  const types = transfer?.types ?? [];

  return [
    ...(types.includes(TYPE.FILES) ? [DROP_PAYLOAD.FILES] : []),
    ...(types.includes(TYPE.LINK) ? [DROP_PAYLOAD.LINK] : []),
    ...(types.includes(TYPE.TEXT) ? [DROP_PAYLOAD.TEXT] : []),
  ];
}

export function carriesFiles(transfer: DataTransfer | null): boolean {
  return carried(transfer).includes(DROP_PAYLOAD.FILES);
}

function firstLink(list: string): string | undefined {
  return list
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find((line) => line !== "" && !line.startsWith("#"));
}

function readDropped(transfer: DataTransfer, takes: readonly DropPayload[]): Dropped | undefined {
  const offered = carried(transfer).filter((kind) => takes.includes(kind));

  for (const kind of offered) {
    if (kind === DROP_PAYLOAD.FILES) {
      const files = Array.from(transfer.files);

      if (files.length > 0) return { kind, files };
    }

    if (kind === DROP_PAYLOAD.LINK) {
      const link = firstLink(transfer.getData(TYPE.LINK));

      if (link !== undefined) return { kind, link, text: transfer.getData(TYPE.TEXT) || link };
    }

    if (kind === DROP_PAYLOAD.TEXT) {
      const text = transfer.getData(TYPE.TEXT);

      if (text !== "") return { kind, text };
    }
  }

  return undefined;
}

export function useDropTarget(
  take: (dropped: Dropped) => void,
  { takes = ONLY_FILES, open = ALWAYS_OPEN, leave = DROP_LEAVE.OUTSIDE }: DropTargetOptions = {},
): DropTarget {
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (!over) return undefined;
    const done = () => setOver(false);
    window.addEventListener("drop", done, true);
    window.addEventListener("dragend", done, true);

    return () => {
      window.removeEventListener("drop", done, true);
      window.removeEventListener("dragend", done, true);
    };
  }, [over]);

  const takesThis = (event: React.DragEvent<Element>) =>
    open() &&
    !claimed.has(event.nativeEvent) &&
    carried(event.dataTransfer).some((kind) => takes.includes(kind));

  return {
    over: over && open(),
    clear: () => setOver(false),
    target: {
      onDragOver: (event) => {
        if (!takesThis(event)) {
          setOver(false);

          return;
        }

        claimed.add(event.nativeEvent);
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setOver(true);
      },
      onDragLeave: (event) => {
        const into = event.relatedTarget;

        const left =
          leave === DROP_LEAVE.WINDOW
            ? into === null
            : !(into instanceof Node && event.currentTarget.contains(into));

        if (left) setOver(false);
      },
      onDrop: (event) => {
        setOver(false);

        if (!takesThis(event)) return;
        claimed.add(event.nativeEvent);
        const inside = event.defaultPrevented;
        event.preventDefault();
        const dropped = readDropped(event.dataTransfer, takes);

        if (dropped === undefined) return;

        if (dropped.kind !== DROP_PAYLOAD.FILES && inside) return;
        take(dropped);
      },
    },
  };
}

function refuseStray(event: DragEvent): void {
  if (event.defaultPrevented || !carriesFiles(event.dataTransfer)) return;
  event.preventDefault();

  if (event.dataTransfer !== null) event.dataTransfer.dropEffect = "none";
}

export function useStrayDropGuard(): void {
  useEffect(() => {
    window.addEventListener("dragover", refuseStray);
    window.addEventListener("drop", refuseStray);

    return () => {
      window.removeEventListener("dragover", refuseStray);
      window.removeEventListener("drop", refuseStray);
    };
  }, []);
}
