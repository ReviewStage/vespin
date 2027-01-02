import { expect, test } from "vitest";
import { tracedServiceRequests } from "./sentry-requests.js";

const TRACED = tracedServiceRequests("https://vespin.dev");

test.each([
  "https://vespin.dev/api/inbox/read",
  "https://vespin.dev/api/live/task-record?taskId=1",
  "https://vespin.dev/api/live/tasks?poll=true",
  "https://vespin.dev/api/live/tasks?sync=&page=",
  "https://vespin.dev/api/live/tasks?sync=41&page=&hold=false",
  "https://vespin.dev/api/live/tasks?hold=false&sync=41",
  "https://vespin.dev/api/tasks?after=1",
])("a request the service answers at once is traced: %s", (url) => {
  expect(TRACED.test(url)).toBe(true);
});

test.each([
  "https://vespin.dev/api/live/tasks?poll=true&after=digest",
  "https://vespin.dev/api/live/tasks?sync=41&page=",
])("a live read the service holds open is not traced: %s", (url) => {
  expect(TRACED.test(url)).toBe(false);
});

test.each([
  "https://vespin.dev/k7x2/batch/",
  "https://vespin.dev.example.test/api/inbox",
  "https://vespinxdev/api/inbox",
  "https://store.example.test/file?next=https://vespin.dev/api/inbox",
])("a request to anything but the service's API is not traced: %s", (url) => {
  expect(TRACED.test(url)).toBe(false);
});
