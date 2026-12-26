import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Predicate } from "effect";

export interface RepositoryGuard {
  readonly holds: string;
  readonly problems: (root: string) => Promise<readonly string[]>;
}

export async function loadModule(root: string, file: string): Promise<Record<string, unknown>> {
  const loaded: unknown = await import(pathToFileURL(path.join(root, file)).href);
  if (!Predicate.isObject(loaded)) throw new Error(`${file} loaded no module`);
  return loaded;
}

export function readText(root: string, file: string): string {
  return readFileSync(path.join(root, file), "utf8");
}

export function readJson(root: string, file: string): Record<string, unknown> {
  return record(JSON.parse(readText(root, file)), file);
}

export function record(value: unknown, where: string): Record<string, unknown> {
  if (!Predicate.isObject(value)) throw new Error(`${where} is not an object`);
  return value;
}

export function text(value: unknown, where: string): string {
  if (typeof value !== "string") throw new Error(`${where} is not a string`);
  return value;
}

export function texts(value: unknown, where: string): readonly string[] {
  if (!Predicate.isObjectOrArray(value) || !Predicate.isIterable(value)) {
    throw new Error(`${where} is not a list`);
  }
  return [...value].map((item) => text(item, where));
}
