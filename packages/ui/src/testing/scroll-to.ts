if (typeof Element !== "undefined" && !("scrollTo" in Element.prototype)) {
  Object.defineProperty(Element.prototype, "scrollTo", {
    configurable: true,
    writable: true,
    value(this: Element, { top }: ScrollToOptions) {
      if (top !== undefined) this.scrollTop = top;
    },
  });
}
