import {
  PRODUCT_OPEN_ORDER,
  type ProductOpenOrder,
  type ProductSurface,
} from "@repo/features/analytics";

interface TabVisits {
  readonly arrived: (surface: ProductSurface) => ProductOpenOrder | undefined;
  readonly left: (surface: ProductSurface) => void;
}

export function tabVisits(): TabVisits {
  const visited = new Set<ProductSurface>();
  const away = new Set<ProductSurface>();

  return {
    arrived: (surface) => {
      const wasAway = away.delete(surface);

      if (visited.has(surface)) return wasAway ? PRODUCT_OPEN_ORDER.LATER : undefined;
      visited.add(surface);

      return PRODUCT_OPEN_ORDER.FIRST;
    },
    left: (surface) => {
      away.add(surface);
    },
  };
}
