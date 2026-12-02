import { formatCount } from "./number-format.js";

export const COUNTER_FROM = 0.8;

export function lengthCountShown(length: number, limit: number): boolean {
  return length >= limit * COUNTER_FROM;
}

export function lengthCountWords(length: number, limit: number): string {
  return `${formatCount(length)}/${formatCount(limit)}`;
}
