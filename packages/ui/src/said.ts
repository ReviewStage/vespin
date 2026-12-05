import { Predicate } from "effect";
import type { ReactNode } from "react";

export function said(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== "";
}

export function drawsSomething(node: ReactNode): boolean {
  return node !== undefined && node !== null && !Predicate.isBoolean(node);
}
