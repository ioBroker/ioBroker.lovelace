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
var numberEntity_exports = {};
__export(numberEntity_exports, {
  NumberEntity: () => NumberEntity
});
module.exports = __toCommonJS(numberEntity_exports);
var import_baseEntity = require("./baseEntity");
const adapterData = require("../../../lib/dataSingleton");
class NumberEntity extends import_baseEntity.BaseEntity {
  /**
   * @param params - converter parameters of the device
   * @param options - the states and the look of the entity
   */
  constructor(params, options) {
    var _a, _b, _c, _d;
    super(
      options.name,
      params.room,
      params.func,
      params.objects[params.id],
      "number",
      (_a = options.entityId) != null ? _a : params.forcedEntityId
    );
    const { setId } = options;
    const getId = options.getId || setId;
    const common = (_c = (_b = params.objects[setId]) == null ? void 0 : _b.common) != null ? _c : {};
    const fallback = (_d = options.range) != null ? _d : { min: 0, max: 100 };
    const hasRange = typeof common.min === "number" && typeof common.max === "number";
    this.attributes.min = typeof common.min === "number" ? common.min : fallback.min;
    this.attributes.max = typeof common.max === "number" ? common.max : fallback.max;
    this.attributes.step = typeof common.step === "number" && common.step > 0 ? common.step : 1;
    this.attributes.mode = hasRange ? "auto" : "box";
    if (common.unit) {
      this.attributes.unit_of_measurement = common.unit;
    }
    if (options.icon) {
      this.attributes.icon = options.icon;
    }
    this.context.stateType = "number";
    this.context.STATE.getId = getId;
    this.context.STATE.setId = setId;
    this.context.COMMANDS = [
      {
        service: "set_value",
        setId,
        parseCommand: (_entity, command, data, user) => {
          const value = Number(data.service_data.value);
          if (isNaN(value)) {
            return Promise.reject(new Error(`Not a number: ${String(data.service_data.value)}`));
          }
          return adapterData.adapter.setForeignStateAsync(command.setId, value, false, { user });
        }
      }
    ];
    this.addID2entity(getId);
    this.addID2entity(setId);
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  NumberEntity
});
//# sourceMappingURL=numberEntity.js.map
