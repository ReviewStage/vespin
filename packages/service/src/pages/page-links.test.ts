import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { PAGE_OWNER } from "@repo/features/page-wire";
import { REDACTED, scrubbedUrl } from "@repo/features/sentry-addresses";
import { Redacted } from "effect";
import {
  mintPageLink,
  mintPageShareLink,
  PAGE_LINK_ROUTE,
  type PageSandbox,
  readPageLink,
  readPageShareLink,
} from "./page-links.js";

const KEY = "synthetic-page-link-key-for-tests-only-0000";

const SANDBOX: PageSandbox = {
  origin: PAGE_SANDBOX_ORIGIN,
  key: Redacted.make(KEY),
  appOrigins: ["https://tryluke.dev"],
};

const PAGE = {
  userId: "user-1",
  owner: { kind: PAGE_OWNER.TASK, taskId: "3f6c1b2a-8d4e-4f10-9a7b-5c2d1e0fa21b" },
  pageId: "0b6f6b52-2c1e-4f8e-9a4d-7f1c2e9d5a01",
  version: 2,
} as const;

const MINTED_AT = Date.parse("2026-11-02T03:00:00Z");

const tokenOf = (link: string) => new URL(link).pathname.slice(`/${PAGE_LINK_ROUTE.STEP}/`.length);

it("a link whose claims were changed, that another key signed, or that was minted for another sandbox admits nothing", () => {
  const token = tokenOf(mintPageLink(SANDBOX, PAGE, MINTED_AT));
  const [, signature] = token.split(".");

  const [anotherPage] = tokenOf(
    mintPageLink(SANDBOX, { ...PAGE, pageId: "9d1e2c3b-4a5f-4e6d-8c7b-0a1f2e3d4c5b" }, MINTED_AT),
  ).split(".");

  const anotherKey = { ...SANDBOX, key: Redacted.make(`${KEY}-another`) };
  const anotherSandbox = { ...SANDBOX, origin: "https://elsewhere.example" };

  assert.deepEqual(readPageLink(SANDBOX, token, MINTED_AT), PAGE);

  for (const forged of [
    `${anotherPage}.${signature}`,
    tokenOf(mintPageLink(anotherKey, PAGE, MINTED_AT)),
    tokenOf(mintPageLink(anotherSandbox, PAGE, MINTED_AT)),
    `${token}.${signature}`,
    "",
  ]) {
    assert.equal(readPageLink(SANDBOX, forged, MINTED_AT), undefined, forged);
  }
});

it("a link issued before the token code was shared still reads back", () => {
  const issued =
    "eyJzaXRlIjoiaHR0cHM6Ly92ZXNwaW4ucGFnZSIsInVzZXJJZCI6InVzZXItMSIsIm93bmVyIjp7ImtpbmQiOiJ0YXNrIiwidGFza0lkIjoiM2Y2YzFiMmEtOGQ0ZS00ZjEwLTlhN2ItNWMyZDFlMGZhMjFiIn0sInBhZ2VJZCI6IjBiNmY2YjUyLTJjMWUtNGY4ZS05YTRkLTdmMWMyZTlkNWEwMSIsInZlcnNpb24iOjIsInVudGlsIjoxNzkzNTg4NDYwMDAwfQ.Hu48UHyWq7jxJYnVHulAxHjdwOJGhHaUQuOLCcV5nV0";

  assert.deepEqual(readPageLink(SANDBOX, issued, MINTED_AT), PAGE);
});

it("a link's address reaches Sentry with its host kept and its token redacted", () => {
  assert.equal(
    scrubbedUrl(mintPageLink(SANDBOX, PAGE, MINTED_AT)),
    `${PAGE_SANDBOX_ORIGIN}/${PAGE_LINK_ROUTE.STEP}/${REDACTED}`,
  );
});

it("a frame's link and a shared link each read back only as themselves", () => {
  const framed = tokenOf(mintPageLink(SANDBOX, PAGE, MINTED_AT));
  const shared = tokenOf(mintPageShareLink(SANDBOX, PAGE));

  assert.deepEqual(readPageShareLink(SANDBOX, shared), PAGE);
  assert.equal(readPageShareLink(SANDBOX, framed), undefined);
  assert.equal(readPageLink(SANDBOX, shared, MINTED_AT), undefined);
});
