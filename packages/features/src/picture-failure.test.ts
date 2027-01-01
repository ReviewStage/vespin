import { assert, test } from "vitest";
import { PICTURE_FAILURE, pictureFailureOf } from "./picture-failure.js";

const SIGNED = "https://blob.example.com/404/timed-out-offline.png?token=secret-token&status=500";

const LOADER = "Download marked as failed because of invalid response status code";

test("a loader's words come to one closed code", () => {
  const said = [
    [`${LOADER} 401`, PICTURE_FAILURE.UNAUTHORIZED],
    [`${LOADER} 403`, PICTURE_FAILURE.UNAUTHORIZED],
    [`${LOADER} 404`, PICTURE_FAILURE.NOT_FOUND],
    [`${LOADER} 410`, PICTURE_FAILURE.NOT_FOUND],
    [`${LOADER} 429`, PICTURE_FAILURE.HTTP_4XX],
    [`${LOADER} 503`, PICTURE_FAILURE.HTTP_5XX],
    [`${LOADER} 304`, PICTURE_FAILURE.UNKNOWN],
    ["The request timed out.", PICTURE_FAILURE.TIMEOUT],
    ["The Internet connection appears to be offline.", PICTURE_FAILURE.NETWORK],
    ["The network connection was lost.", PICTURE_FAILURE.NETWORK],
    ["Could not connect to the server.", PICTURE_FAILURE.NETWORK],
    ["A server with the specified hostname could not be found.", PICTURE_FAILURE.NETWORK],
    ["The requested URL was not found on this server.", PICTURE_FAILURE.NOT_FOUND],
    ["You do not have permission to access the requested resource.", PICTURE_FAILURE.UNAUTHORIZED],
    ["Downloaded image decode failed", PICTURE_FAILURE.DECODE],
    ["Downloaded image has 0 pixels", PICTURE_FAILURE.DECODE],
    ["Failed to load the player item: Cannot Decode", PICTURE_FAILURE.DECODE],
    ["Failed to load the player item: Cannot Open", PICTURE_FAILURE.DECODE],
    ["La connexion Internet semble interrompue.", PICTURE_FAILURE.UNKNOWN],
    ["", PICTURE_FAILURE.UNKNOWN],
    [undefined, PICTURE_FAILURE.UNKNOWN],
  ] as const;

  for (const [words, failure] of said) assert.equal(pictureFailureOf(words), failure, words);
});

test("an address in the words neither decides the code nor leaves with it", () => {
  assert.equal(pictureFailureOf(`Could not load ${SIGNED}`), PICTURE_FAILURE.UNKNOWN);
  assert.equal(pictureFailureOf(`${LOADER} 503 (${SIGNED})`), PICTURE_FAILURE.HTTP_5XX);
  assert.equal(
    pictureFailureOf("Could not load data:image/png;base64,offline"),
    PICTURE_FAILURE.UNKNOWN,
  );
});
