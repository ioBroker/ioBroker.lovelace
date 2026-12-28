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
var buttonEntity_exports = {};
__export(buttonEntity_exports, {
  ButtonEntity: () => ButtonEntity
});
module.exports = __toCommonJS(buttonEntity_exports);
var import_baseEntity = require("./baseEntity");
const adapterData = require("../../../lib/dataSingleton");
class ButtonEntity extends import_baseEntity.BaseEntity {
  /**
   * @param params - converter parameters of the device
   * @param stateId - the ioBroker state id of the button
   * @param name - friendly name, e.g. `Living room player Rewind`
   * @param entityId - the entity_id to use, e.g. `button.living_room_player_rewind`
   * @param icon - the mdi icon
   */
  constructor(params, stateId, name, entityId, icon) {
    super(name, params.room, params.func, params.objects[params.id], "button", entityId);
    this.context.STATE.getId = null;
    this.context.STATE.setId = stateId;
    this.context.registryId = stateId;
    this.state = "unknown";
    this.attributes.icon = icon;
    this.context.COMMANDS = [
      {
        service: "press",
        setId: stateId,
        parseCommand: (_entity, command, _data, user) => adapterData.adapter.setForeignStateAsync(command.setId, true, false, { user })
      }
    ];
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ButtonEntity
});
//# sourceMappingURL=buttonEntity.js.map
