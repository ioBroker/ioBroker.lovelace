"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var ownWrites_exports = {};
__export(ownWrites_exports, {
  OwnWrites: () => OwnWrites
});
module.exports = __toCommonJS(ownWrites_exports);
class OwnWrites {
  /**
   * @param maxAge how long a write is waited for (ms). A write whose event never arrives must not keep the
   *               changes of others away for good.
   * @param now the clock, for tests
   */
  constructor(maxAge = 1e4, now = Date.now) {
    this.maxAge = maxAge;
    this.now = now;
  }
  pending = [];
  counter = 0;
  /** Forgets the writes whose event did not arrive in time */
  expire() {
    const limit = this.now() - this.maxAge;
    this.pending = this.pending.filter((write) => write.ts > limit);
  }
  /**
   * An own write starts. Call it before the write, with what is written.
   *
   * @param value the new content of the object
   * @returns the key of this write, for {@link cancel}
   */
  begin(value) {
    var _a;
    this.expire();
    const key = String(++this.counter);
    this.pending.push({ key, content: (_a = JSON.stringify(value)) != null ? _a : "", ts: this.now() });
    return key;
  }
  /**
   * The write was not needed or failed, so no event will come for it.
   *
   * @param key what {@link begin} returned
   * @returns true if no own write is on its way any more
   */
  cancel(key) {
    this.pending = this.pending.filter((write) => write.key !== key);
    this.expire();
    return !this.pending.length;
  }
  /**
   * A change of the object arrived. If it is the echo of an own write, that write and every older one are
   * settled.
   *
   * @param value the content of the object as the event carries it
   * @returns true if the copy is to be replaced by it: no own write is on its way (any more)
   */
  arrived(value) {
    var _a;
    this.expire();
    const content = (_a = JSON.stringify(value)) != null ? _a : "";
    const index = this.pending.findIndex((write) => write.content === content);
    if (index !== -1) {
      this.pending.splice(0, index + 1);
    }
    return !this.pending.length;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  OwnWrites
});
//# sourceMappingURL=ownWrites.js.map
