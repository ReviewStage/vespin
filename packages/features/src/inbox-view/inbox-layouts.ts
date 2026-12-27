import type { InboxModel, InboxThread, InboxThreadRow } from "./inbox-model.js";

interface FeedLayout<Row extends InboxThreadRow> {
  readonly needsYou: readonly InboxThread<Row>[];
  readonly fresh: readonly InboxThread<Row>[];
  readonly earlier: readonly InboxThread<Row>[];
  readonly handled: readonly InboxThread<Row>[];
}

interface MailLayout<Row extends InboxThreadRow> {
  readonly pinned: readonly InboxThread<Row>[];
  readonly rest: readonly InboxThread<Row>[];
}

function feedSection({
  need,
  unread,
  handled,
}: InboxThread<InboxThreadRow>): keyof FeedLayout<InboxThreadRow> {
  if (need !== undefined) return "needsYou";

  if (unread) return "fresh";

  return handled ? "handled" : "earlier";
}

export function feed<Row extends InboxThreadRow>({ threads }: InboxModel<Row>): FeedLayout<Row> {
  const inSection = (section: keyof FeedLayout<Row>) =>
    threads.filter((thread) => feedSection(thread) === section);

  return {
    needsYou: inSection("needsYou"),
    fresh: inSection("fresh"),
    earlier: inSection("earlier"),
    handled: inSection("handled"),
  };
}

export function mail<Row extends InboxThreadRow>({ threads }: InboxModel<Row>): MailLayout<Row> {
  return {
    pinned: threads.filter(({ row, putOff }) => row.pinned === true && !putOff),
    rest: threads.filter(({ row, actionable }) => row.pinned !== true && actionable),
  };
}

export function focus<Row extends InboxThreadRow>({
  threads,
}: InboxModel<Row>): readonly InboxThread<Row>[] {
  return threads.filter(({ actionable }) => actionable);
}
