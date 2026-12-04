import {
  ALERT_KIND,
  ALERT_TITLE,
  type AlertKind,
  alertMarkerOf,
  isAlertKind,
} from "@repo/features/markdown-alert";
import { isWireString } from "@repo/wire";
import type { Element, ElementContent, Root } from "hast";
import type { ReactNode } from "react";
import {
  CircleAlert,
  Info,
  Lightbulb,
  type LucideIcon,
  MessageSquareWarning,
  TriangleAlert,
} from "../icons/icons.js";

const ALERT_PROPERTY = "dataAlert";

interface AlertFace {
  readonly title: string;
  readonly Glyph: LucideIcon;
}

const ALERT_FACE: Readonly<Record<AlertKind, AlertFace>> = {
  [ALERT_KIND.NOTE]: { title: ALERT_TITLE[ALERT_KIND.NOTE], Glyph: Info },
  [ALERT_KIND.TIP]: { title: ALERT_TITLE[ALERT_KIND.TIP], Glyph: Lightbulb },
  [ALERT_KIND.IMPORTANT]: { title: ALERT_TITLE[ALERT_KIND.IMPORTANT], Glyph: MessageSquareWarning },
  [ALERT_KIND.WARNING]: { title: ALERT_TITLE[ALERT_KIND.WARNING], Glyph: TriangleAlert },
  [ALERT_KIND.CAUTION]: { title: ALERT_TITLE[ALERT_KIND.CAUTION], Glyph: CircleAlert },
};

function empty(node: ElementContent): boolean {
  if (node.type === "text") return node.value.trim() === "";

  return node.type === "element" && node.tagName === "br";
}

function lineEndsAt(node: ElementContent | undefined): boolean {
  if (node === undefined) return true;

  if (node.type === "text") return node.value.startsWith("\n");

  return node.type === "element" && node.tagName === "br";
}

function takeMarker(quote: Element): AlertKind | undefined {
  const first = quote.children.find((child) => !empty(child));

  if (first?.type !== "element" || first.tagName !== "p") return undefined;
  const words = first.children[0];

  if (words?.type !== "text") return undefined;
  const marker = alertMarkerOf(words.value);

  if (marker === undefined) return undefined;

  if (!words.value.slice(0, marker.length).endsWith("\n") && !lineEndsAt(first.children[1])) {
    return undefined;
  }

  words.value = words.value.slice(marker.length);

  while (first.children[0] !== undefined && empty(first.children[0])) first.children.shift();

  if (first.children.length === 0) quote.children = quote.children.filter((each) => each !== first);

  return marker.kind;
}

function markAlerts(holder: Root | Element): void {
  for (const child of holder.children) {
    if (child.type !== "element") continue;

    if (child.tagName === "blockquote") {
      const kind = takeMarker(child);

      if (kind !== undefined) child.properties = { ...child.properties, [ALERT_PROPERTY]: kind };
    }

    markAlerts(child);
  }
}

export const alertQuotes = () => (tree: Root) => markAlerts(tree);

export function alertKindOf(node: Element | undefined): AlertKind | undefined {
  const kind = node?.properties[ALERT_PROPERTY];

  return isWireString(kind) && isAlertKind(kind) ? kind : undefined;
}

export function MarkdownAlert({
  kind,
  children,
}: {
  kind: AlertKind;
  children: ReactNode;
}): React.JSX.Element {
  const { title, Glyph } = ALERT_FACE[kind];

  return (
    <div className="ui-markdown-alert" data-kind={kind}>
      <p className="ui-markdown-alert-title">
        <Glyph aria-hidden="true" />
        {title}
      </p>
      {children}
    </div>
  );
}
