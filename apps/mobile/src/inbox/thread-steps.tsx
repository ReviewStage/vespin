import { type ComponentType, type ReactNode, useEffect, useState } from "react";

const handedOrders = new Map<string, readonly string[]>();

export interface ThreadSteps {
  readonly order: readonly string[];
  readonly previous?: string | undefined;
  readonly next?: string | undefined;
}

export interface ThreadStepsProps {
  readonly id: string;
  readonly draw: (steps: ThreadSteps) => ReactNode;
}

export function handThreadOrder(id: string, order: readonly string[]): void {
  handedOrders.set(id, order);
}

export function threadSteps(id: string, order: readonly string[]): ThreadSteps {
  const at = order.indexOf(id);

  return at < 0 ? { order } : { order, previous: order[at - 1], next: order[at + 1] };
}

export function WithThreadSteps({
  id,
  draw,
  fallback: Fallback,
}: ThreadStepsProps & { readonly fallback: ComponentType<ThreadStepsProps> }) {
  const [handed] = useState(() => handedOrders.get(id));

  useEffect(() => {
    handedOrders.delete(id);
  }, [id]);

  return handed?.includes(id) === true ? (
    draw(threadSteps(id, handed))
  ) : (
    <Fallback id={id} draw={draw} />
  );
}
