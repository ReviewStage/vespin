import assert from "node:assert/strict";
import { test } from "vitest";
import {
  OLDER_READ,
  type OlderReadStanding,
  olderAnswerStanding,
  olderAskedHere,
  olderReads,
} from "./older-reads.js";

/** A read the test answers by hand, counting how many times it was asked. */
function heldRead() {
  const answers: ((standing: OlderReadStanding | undefined) => void)[] = [];

  const read = () =>
    new Promise<OlderReadStanding | undefined>((resolve) => {
      answers.push(resolve);
    });

  return { read, answers };
}

test("an ask of the cursor being read is held off, and one that failed is asked again only by Try again", async () => {
  const reads = olderReads<string>();
  const { read, answers } = heldRead();

  reads.ask("thread", "m50", false, read);
  reads.ask("thread", "m50", false, read);
  reads.ask("thread", "m50", true, read);
  assert.equal(answers.length, 1);
  assert.equal(reads.standing("thread", "m50"), OLDER_READ.READING);

  answers[0]?.(OLDER_READ.FAILED);
  await Promise.resolve();
  assert.equal(reads.standing("thread", "m50"), OLDER_READ.FAILED);

  reads.ask("thread", "m50", false, read);
  assert.equal(answers.length, 1);
  reads.ask("thread", "m50", true, read);
  assert.equal(answers.length, 2);
});

test("a page that landed stays out until the cursor moves past it, and the answer to an ask another replaced says nothing", async () => {
  const reads = olderReads<number>();
  const { read, answers } = heldRead();

  reads.ask("agent", 40, false, read);
  answers[0]?.(OLDER_READ.READING);
  await Promise.resolve();
  reads.ask("agent", 40, false, read);
  assert.equal(answers.length, 1);

  reads.moved("agent", 20);
  assert.equal(reads.now(), undefined);

  reads.ask("agent", 20, false, read);
  reads.ask("other", 7, false, read);
  answers[1]?.(OLDER_READ.FAILED);
  await Promise.resolve();
  assert.equal(reads.standing("agent", 20), undefined);
  assert.equal(reads.reading("other"), 7);
});

test("a read that throws stands failed", async () => {
  const reads = olderReads<string>();

  reads.ask("thread", "m50", false, () => Promise.reject(new Error("unreached")));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(reads.standing("thread", "m50"), OLDER_READ.FAILED);
});

test("a transcript's page that landed stays out, one that did not frees the cursor, and one the service did not answer stands failed", () => {
  assert.equal(olderAnswerStanding({ landed: true }), OLDER_READ.READING);
  assert.equal(olderAnswerStanding({ landed: false }), undefined);
  assert.equal(olderAnswerStanding({ failure: "unanswered" }), OLDER_READ.FAILED);
});

test("a refused page offers Try again only while it is still the page the surface reads next, as a Manager thread's refused replies once a newer page passed them do not", () => {
  const asked = { agentId: "manager", root: "m-12", before: 40 };
  const refused = { pending: false, threw: false, answer: { failure: "unanswered" }, of: asked };

  assert.equal(olderAskedHere(refused, asked), OLDER_READ.FAILED);
  assert.equal(olderAskedHere(refused, { ...asked, before: 20 }), undefined);
  assert.equal(olderAskedHere(refused, { ...asked, root: "m-13" }), undefined);
  assert.equal(
    olderAskedHere({ ...refused, answer: undefined, threw: true }, asked),
    OLDER_READ.FAILED,
  );
  assert.equal(
    olderAskedHere({ pending: true, threw: false, answer: undefined, of: asked }, asked),
    OLDER_READ.READING,
  );
});
