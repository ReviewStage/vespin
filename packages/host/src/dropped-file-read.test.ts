import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { temporaryDirectory } from "@repo/wire/testing";
import { describe, expect, it } from "vitest";
import { droppedFileGrants } from "./dropped-file-read.js";
import { DROPPED_FILE } from "./dropped-files.js";

const WINDOW = {};

const OTHER_WINDOW = {};

const WORDS = new TextEncoder().encode("dropped words");

const MACHINE = { now: () => 0, download: () => Promise.resolve(true) };

describe("droppedFileGrants", () => {
  it("reads a file its window dropped", async (t) => {
    const folder = await temporaryDirectory(t, "dropped-");
    const file = path.join(folder, "notes.txt");
    await writeFile(file, WORDS);
    const grants = droppedFileGrants<object>(MACHINE);

    grants.grant(WINDOW, [file]);

    expect(await grants.look(WINDOW, file)).toEqual({ kind: DROPPED_FILE.FILE, inCloud: false });
    expect(await grants.read(WINDOW, file)).toEqual(Buffer.from(WORDS));
  });

  it("refuses a file no drop in that window granted", async (t) => {
    const folder = await temporaryDirectory(t, "dropped-");
    const file = path.join(folder, "notes.txt");
    await writeFile(file, WORDS);
    const grants = droppedFileGrants<object>(MACHINE);

    grants.grant(OTHER_WINDOW, [file]);

    expect(await grants.look(WINDOW, file)).toEqual({ kind: DROPPED_FILE.ELSEWHERE });
    expect(await grants.read(WINDOW, file)).toBeUndefined();
  });

  it("refuses a dropped file once its grant has lapsed", async (t) => {
    const folder = await temporaryDirectory(t, "dropped-");
    const file = path.join(folder, "notes.txt");
    await writeFile(file, WORDS);
    let now = 0;
    const grants = droppedFileGrants<object>({ ...MACHINE, now: () => now });

    grants.grant(WINDOW, [file]);
    now = 120_001;

    expect(await grants.read(WINDOW, file)).toBeUndefined();
  });

  it("keeps a drop's later files readable while an earlier one downloads", async (t) => {
    const folder = await temporaryDirectory(t, "dropped-");
    const first = path.join(folder, "first.txt");
    const second = path.join(folder, "second.txt");
    await writeFile(first, WORDS);
    await writeFile(second, WORDS);
    let now = 0;
    const grants = droppedFileGrants<object>({ ...MACHINE, now: () => now });

    grants.grant(WINDOW, [first, second]);
    now = 100_000;
    await grants.read(WINDOW, first);
    now = 200_000;

    expect(await grants.read(WINDOW, second)).toEqual(Buffer.from(WORDS));
  });

  it("refuses a dropped folder or symlink", async (t) => {
    const folder = await temporaryDirectory(t, "dropped-");
    const inner = path.join(folder, "inner");
    const file = path.join(folder, "notes.txt");
    const link = path.join(folder, "link.txt");
    await mkdir(inner);
    await writeFile(file, WORDS);
    await symlink(file, link);
    const grants = droppedFileGrants<object>(MACHINE);

    grants.grant(WINDOW, [inner, link]);

    expect(await grants.look(WINDOW, inner)).toEqual({ kind: DROPPED_FILE.ELSEWHERE });
    expect(await grants.read(WINDOW, inner)).toBeUndefined();
    expect(await grants.look(WINDOW, link)).toEqual({ kind: DROPPED_FILE.ELSEWHERE });
    expect(await grants.read(WINDOW, link)).toBeUndefined();
  });
});
