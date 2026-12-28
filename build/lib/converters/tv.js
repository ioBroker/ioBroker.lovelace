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
var tv_exports = {};
__export(tv_exports, {
  TvConverter: () => TvConverter,
  keysToCreate: () => keysToCreate
});
module.exports = __toCommonJS(tv_exports);
var import_type_detector = require("@iobroker/type-detector");
var import_converter = __toESM(require("./converter"));
var import_switchEntity = require("../entities/switchEntity");
var import_tvEntity = require("../entities/tvEntity");
var import_mediaButtonEntity = require("../entities/mediaButtonEntity");
const adapterData = require("../../../lib/dataSingleton");
const NAVIGATION_KEYS = [
  "UP",
  "DOWN",
  "LEFT",
  "RIGHT",
  "SELECT",
  "BACK",
  "EXIT",
  "HOME",
  "MENU",
  "INFO",
  "GUIDE",
  "CHANNEL_UP",
  "CHANNEL_DOWN"
];
function keysToCreate(setting, supported) {
  if (setting === "none") {
    return [];
  }
  if (setting === "all") {
    return supported;
  }
  return supported.filter((entry) => NAVIGATION_KEYS.includes(entry.key));
}
function keySuffix(key) {
  return key.toLowerCase().replace(/[^a-z0-9]+/g, "_");
}
class TvConverter extends import_converter.default {
  /** @inheritdoc */
  static convertEntities(params) {
    var _a, _b;
    const { controls, objects, friendlyName } = params;
    const tv = new import_tvEntity.TvEntity(params);
    const entities = [tv];
    const baseName = (0, import_mediaButtonEntity.playerBaseName)(params);
    const name = tv.attributes.friendly_name || friendlyName || baseName;
    const app = controls.states.find((s) => s.id && s.name === "APP");
    if (app == null ? void 0 : app.id) {
      entities.push(new import_tvEntity.TvAppEntity(params, app.id, `${name} App`, `select.${baseName}_app`));
    }
    const artMode = controls.states.find((s) => s.id && s.name === "ART_MODE");
    if (artMode == null ? void 0 : artMode.id) {
      entities.push(
        new import_switchEntity.SwitchEntity({
          ...params,
          friendlyName: `${name} Art mode`,
          forcedEntityId: `switch.${baseName}_art_mode`,
          controls: {
            ...controls,
            states: [{ ...artMode, name: "SET" }]
          }
        })
      );
    }
    const buttons = (0, import_mediaButtonEntity.mediaButtons)(params, name);
    entities.push(...buttons);
    const taken = new Set(buttons.map((button) => button.entity_id));
    const key = controls.states.find((s) => s.id && s.name === "KEY");
    if (key == null ? void 0 : key.id) {
      const setting = (_b = (_a = adapterData.adapter) == null ? void 0 : _a.config) == null ? void 0 : _b.tvKeyButtons;
      const keys = keysToCreate(setting != null ? setting : "navigation", (0, import_tvEntity.keysOfTv)(objects[key.id]));
      for (const entry of keys) {
        const entityId = `button.${baseName}_${keySuffix(entry.key)}`;
        if (!taken.has(entityId)) {
          entities.push(new import_tvEntity.TvKeyEntity(params, key.id, entry.key, `${name} ${entry.label}`, entityId));
        }
      }
    }
    return entities;
  }
}
import_converter.default.converters[import_type_detector.Types.tv] = TvConverter;
adapterData.services.button = {
  press: {
    name: "Press",
    description: "Presses the button, e.g. sends the key to the TV.",
    fields: {},
    target: { entity: [{ domain: ["button"] }] }
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  TvConverter,
  keysToCreate
});
//# sourceMappingURL=tv.js.map
