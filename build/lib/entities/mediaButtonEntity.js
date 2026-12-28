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
var mediaButtonEntity_exports = {};
__export(mediaButtonEntity_exports, {
  MediaButtonEntity: () => MediaButtonEntity,
  mediaButtons: () => mediaButtons,
  playerBaseName: () => playerBaseName
});
module.exports = __toCommonJS(mediaButtonEntity_exports);
var import_buttonEntity = require("./buttonEntity");
var import_entity_id = require("./entity_id");
const MEDIA_BUTTONS = [
  { name: "REWIND", label: "Rewind", suffix: "rewind", icon: "mdi:rewind" },
  { name: "FORWARD", label: "Fast forward", suffix: "fast_forward", icon: "mdi:fast-forward" }
];
class MediaButtonEntity extends import_buttonEntity.ButtonEntity {
}
function playerBaseName(params) {
  var _a, _b, _c;
  return (params.forcedEntityId || (0, import_entity_id.getEntityId)("media_player", null, (_a = params.objects) == null ? void 0 : _a[params.id], (_b = params.room) == null ? void 0 : _b._id, (_c = params.func) == null ? void 0 : _c._id)).split(".")[1];
}
function mediaButtons(params, playerName) {
  var _a;
  const result = [];
  for (const { name, label, suffix, icon } of MEDIA_BUTTONS) {
    const stateId = (_a = params.controls.states.find((s) => s.id && s.name === name)) == null ? void 0 : _a.id;
    if (stateId) {
      const entityId = `button.${playerBaseName(params)}_${suffix}`;
      result.push(new MediaButtonEntity(params, stateId, `${playerName} ${label}`, entityId, icon));
    }
  }
  return result;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  MediaButtonEntity,
  mediaButtons,
  playerBaseName
});
//# sourceMappingURL=mediaButtonEntity.js.map
