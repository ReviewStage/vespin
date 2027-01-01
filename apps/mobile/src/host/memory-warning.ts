import {
  PRODUCT_EVENT,
  type ProductEvent,
  type ProductEventPropertiesFor,
} from "@repo/features/analytics";

interface MemoryWarnings {
  readonly addEventListener: (
    event: "memoryWarning",
    listener: () => void,
  ) => { readonly remove: () => void };
}

interface MemoryWarningTelemetry {
  readonly keep: () => void;
  readonly capture: (event: ProductEvent) => void;
  readonly context: () => ProductEventPropertiesFor<typeof PRODUCT_EVENT.APP_MEMORY_WARNING>;
}

export function memoryWarningsOver(
  warnings: MemoryWarnings,
  { keep, capture, context }: MemoryWarningTelemetry,
) {
  return (listener: () => void): (() => void) => {
    const subscription = warnings.addEventListener("memoryWarning", () => {
      listener();
      keep();
      capture({ name: PRODUCT_EVENT.APP_MEMORY_WARNING, at: Date.now(), properties: context() });
    });

    return () => subscription.remove();
  };
}
