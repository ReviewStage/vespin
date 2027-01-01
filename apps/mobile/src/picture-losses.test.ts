import {
  PRODUCT_EVENT,
  PRODUCT_PICTURE_KIND,
  productEventFromWire,
} from "@repo/features/analytics";
import { PICTURE_FAILURE, PICTURE_MEDIA, pictureFailureOf } from "@repo/features/picture-failure";
import { expect, it, vi } from "vitest";
import { type PictureLoss, pictureLossesOnce, pictureLossReporter } from "./picture-losses.js";

const SIGNED = "https://vespin.dev/api/pictures/board.png?token=secret-token";

const LOSS: PictureLoss = {
  media: PICTURE_MEDIA.IMAGE,
  kind: PRODUCT_PICTURE_KIND.AGENT,
  failure: PICTURE_FAILURE.NOT_FOUND,
  renews: false,
};

type Sentry = Parameters<typeof pictureLossReporter>[0];

function reporter() {
  const addBreadcrumb = vi.fn();
  const captureException = vi.fn<Sentry["captureException"]>(() => "event");

  return {
    addBreadcrumb,
    captureException,
    report: pictureLossReporter({ addBreadcrumb, captureException }),
  };
}

it("captures a lost picture as one warning a launch, grouped by what was lost and why", () => {
  const { addBreadcrumb, captureException, report } = reporter();

  report(LOSS);
  report(LOSS);
  report({ ...LOSS, media: PICTURE_MEDIA.VIDEO, failure: PICTURE_FAILURE.DECODE });

  expect(addBreadcrumb).toHaveBeenCalledTimes(3);
  expect(captureException.mock.calls.map(([, hint]) => hint.captureContext)).toEqual([
    {
      level: "warning",
      fingerprint: ["ios.picture_lost", "image", "not_found"],
      tags: { picture_media: "image", picture_kind: "agent", picture_failure: "not_found" },
    },
    {
      level: "warning",
      fingerprint: ["ios.picture_lost", "video", "decode"],
      tags: { picture_media: "video", picture_kind: "agent", picture_failure: "decode" },
    },
  ]);
});

it("leaves only a breadcrumb for an unreached network and a sign-in about to be renewed", () => {
  const { addBreadcrumb, captureException, report } = reporter();

  report({ ...LOSS, failure: PICTURE_FAILURE.NETWORK });
  report({ ...LOSS, failure: PICTURE_FAILURE.TIMEOUT });
  report({ ...LOSS, failure: PICTURE_FAILURE.UNAUTHORIZED, renews: true });
  report({ ...LOSS, failure: PICTURE_FAILURE.UNKNOWN, renews: true });
  expect(addBreadcrumb).toHaveBeenCalledTimes(4);
  expect(captureException).not.toHaveBeenCalled();

  report({ ...LOSS, failure: PICTURE_FAILURE.UNAUTHORIZED });
  expect(captureException).toHaveBeenCalledTimes(1);
});

it("tells each picture's failure once before its renewal and once after, and reads unknown words offline as the network", () => {
  const once = pictureLossesOnce();
  const told: PictureLoss[] = [];
  let online = true;
  const heard = { online: () => online, tell: (loss: PictureLoss) => told.push(loss) };

  once("a", LOSS, heard);
  once("a", LOSS, heard);
  once("b", { ...LOSS, renews: true }, heard);
  once("b", LOSS, heard);
  online = false;
  once("c", { ...LOSS, failure: PICTURE_FAILURE.UNKNOWN }, heard);
  once("c", { ...LOSS, failure: PICTURE_FAILURE.DECODE }, heard);

  expect(told.map(({ failure, renews }) => [failure, renews])).toEqual([
    ["not_found", false],
    ["not_found", true],
    ["not_found", false],
    ["network", false],
    ["decode", false],
  ]);
});

it("sends neither Sentry nor PostHog the signed address a loader's words quote", () => {
  const { addBreadcrumb, captureException, report } = reporter();
  const counted: Record<string, string | boolean>[] = [];

  const failure = pictureFailureOf(`Could not load ${SIGNED}: Bearer secret-token`);
  pictureLossesOnce()(
    SIGNED,
    { ...LOSS, failure },
    {
      online: () => true,
      tell: (loss) => {
        report(loss);
        counted.push({
          picture_media: loss.media,
          picture_kind: loss.kind,
          picture_failure: loss.failure,
          picture_renews: loss.renews,
        });
      },
    },
  );

  const [error, hint] = captureException.mock.calls[0] ?? [];
  const sent = [String(error), JSON.stringify([hint, addBreadcrumb.mock.calls, counted])].join();
  expect(sent).toContain("unknown");
  expect(sent).not.toMatch(/secret-token|https?:|board\.png/u);

  const event = { name: PRODUCT_EVENT.PICTURE_FAILED, at: 1, properties: counted[0] ?? {} };
  expect(productEventFromWire(event)).toEqual(event);
  expect(
    productEventFromWire({ ...event, properties: { ...LOSS, picture_failure: SIGNED } }),
  ).toBeUndefined();
});
