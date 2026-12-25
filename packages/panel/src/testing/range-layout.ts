if (typeof Range !== "undefined") {
  Range.prototype.getClientRects ??= () => document.createElement("span").getClientRects();
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
}
