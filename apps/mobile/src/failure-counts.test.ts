import {
  PRODUCT_EVENT,
  PRODUCT_SURFACE,
  type ProductEvent,
  productEventFromWire,
} from "@repo/features/analytics";
import {
  FAILURE_KIND,
  FAILURE_SURFACE,
  refusedAnswer,
  writeFailureReport,
} from "@repo/features/shown-failure";
import type { ErrorBoundaryProps } from "expo-router";
import { act, Component, createElement, type ReactNode } from "react";
import { create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type FailureCounts, failureCountsOver, useCountedBoundary } from "./failure-counts.js";

const PRIVATE = "Bearer sk-live-123 at https://example.com/acme/plan?token=abc";

const CONTEXT = { screen: "/tasks/[id]", app_build: "412" } as const;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function rig() {
  const captured: ProductEvent[] = [];

  const counts = failureCountsOver({
    capture: (event) => captured.push(event),
    context: () => CONTEXT,
  });

  const told = () => {
    for (const event of captured) expect(productEventFromWire({ ...event })).toEqual(event);
    expect(JSON.stringify(captured)).not.toMatch(/Bearer|sk-live|example\.com|acme|token/);

    return captured.map(({ name, properties }) => [name, properties]);
  };

  return { counts, told };
}

const shownOn = (surface: string) => [
  PRODUCT_EVENT.APP_ERROR_BOUNDARY,
  { surface, recovered: false, ...CONTEXT },
];

const retriedOn = (surface: string, recovered: boolean) => [
  PRODUCT_EVENT.APP_ERROR_RETRY,
  { surface, recovered, ...CONTEXT },
];

interface TryProps {
  readonly counts: FailureCounts;
  readonly children?: ReactNode;
}

let press: ErrorBoundaryProps["retry"];

function Fallback({ counts, ...props }: ErrorBoundaryProps & Pick<TryProps, "counts">) {
  press = useCountedBoundary(counts, PRODUCT_SURFACE.SCREEN, props);

  return null;
}

class Try extends Component<TryProps, { readonly error: Error | undefined }> {
  override state = { error: undefined };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  retry = () =>
    new Promise<void>((resolve) => this.setState({ error: undefined }, () => resolve()));

  override render() {
    const { error } = this.state;
    const { counts, children } = this.props;

    return error === undefined
      ? children
      : createElement(Fallback, { counts, error, retry: this.retry });
  }
}

it("counts a boundary's fallback, a retry that fails again, and one that recovers, without the error's words", async () => {
  const { counts, told } = rig();
  let broken = true;

  function Screen() {
    if (broken) throw new Error(PRIVATE);

    return null;
  }

  await act(async () => {
    create(createElement(Try, { counts }, createElement(Screen)));
  });
  expect(told()).toEqual([shownOn(PRODUCT_SURFACE.SCREEN)]);

  await act(async () => void press());
  expect(told()).toHaveLength(3);
  expect(told()).toEqual(expect.arrayContaining([retriedOn(PRODUCT_SURFACE.SCREEN, false)]));

  broken = false;
  await act(async () => void press());
  expect(told()).toHaveLength(4);
  expect(told().at(-1)).toEqual(retriedOn(PRODUCT_SURFACE.SCREEN, true));
});

it("counts a failed host and how each pressed retry ended, and no retry nobody pressed or whose provider left", () => {
  const { counts, told } = rig();
  const starts = counts.hostStarts();

  starts.opened();
  starts.failed();
  starts.retried();
  starts.failed();
  starts.retried();
  starts.opened();
  starts.opened();
  starts.retried();
  counts.hostStarts().opened();

  expect(told()).toEqual([
    shownOn(PRODUCT_SURFACE.HOST),
    retriedOn(PRODUCT_SURFACE.HOST, false),
    shownOn(PRODUCT_SURFACE.HOST),
    retriedOn(PRODUCT_SURFACE.HOST, true),
  ]);
});

it("counts a shown failure by its listed surface, kind and code, and any code it does not list as other", () => {
  const { counts, told } = rig();
  const { UNEXPECTED, REFUSED } = FAILURE_KIND;

  for (const failure of [
    refusedAnswer({ failure: "not-found" }),
    { cause: new Error(PRIVATE, { cause: { fault: "network" } }), kind: UNEXPECTED },
    { cause: new Error(PRIVATE), kind: UNEXPECTED },
    { cause: { code: PRIVATE, message: PRIVATE }, kind: UNEXPECTED },
    { cause: PRIVATE, kind: REFUSED },
  ]) {
    counts.failureShown({
      ...writeFailureReport(failure, undefined),
      about: { taskId: PRIVATE },
      act: PRIVATE,
    });
  }

  expect(told()).toEqual(
    [
      [REFUSED, "not-found"],
      [UNEXPECTED, "network"],
      [UNEXPECTED, "other"],
      [UNEXPECTED, "other"],
      [REFUSED, "other"],
    ].map(([failure_kind, failure_code]) => [
      PRODUCT_EVENT.FAILURE_SHOWN,
      { failure_surface: FAILURE_SURFACE.ACT, failure_kind, failure_code, ...CONTEXT },
    ]),
  );
});
