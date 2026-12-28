"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var select_exports = {};
__export(select_exports, {
  SelectConverter: () => SelectConverter
});
module.exports = __toCommonJS(select_exports);
var import_type_detector = require("@iobroker/type-detector");
var import_converter = __toESM(require("./converter"));
var import_selectEntity = require("../entities/selectEntity");
class SelectConverter extends import_converter.default {
  /** @inheritdoc */
  static convertEntities(params) {
    var _a, _b;
    const { states } = params.controls;
    const setId = (_a = states.find((s) => s.id && s.name === "SET")) == null ? void 0 : _a.id;
    if (!setId) {
      return [];
    }
    const getId = (_b = states.find((s) => s.id && s.name === "ACTUAL")) == null ? void 0 : _b.id;
    return [new import_selectEntity.SelectEntity(params, { setId, getId, name: params.friendlyName })];
  }
}
import_converter.default.converters[import_type_detector.Types.modeSelect] = SelectConverter;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SelectConverter
});
//# sourceMappingURL=select.js.map
