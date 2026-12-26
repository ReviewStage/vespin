import { expect, it } from "vitest";
import { findLeaks } from "./sanitize.js";

const JWT = ["eyJhbGciOiJSUzI1NiJ9", "eyJzdWIiOiJ4In0", "c2lnbmF0dXJlLXZhbHVl"].join(".");

it("names a credential shape or an address, and not the placeholder address", () => {
  expect(findLeaks(`${JWT}, mail dev@example.org`)).toEqual(["jwt", "email"]);
  expect(findLeaks("mail user@example.com")).toEqual([]);
});
