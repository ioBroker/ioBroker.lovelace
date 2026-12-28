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
var selectEntity_exports = {};
__export(selectEntity_exports, {
  SelectEntity: () => SelectEntity,
  optionsOfState: () => optionsOfState
});
module.exports = __toCommonJS(selectEntity_exports);
var import_baseEntity = require("./baseEntity");
var import_statesMap = require("../statesMap");
const adapterData = require("../../../lib/dataSingleton");
function optionsOfState(obj, fallback = {}) {
  var _a, _b, _c;
  const common = (_a = obj == null ? void 0 : obj.common) != null ? _a : {};
  const states = (0, import_statesMap.normalizeStates)(common.states);
  const value2label = {};
  if (Array.isArray(states)) {
    for (const value of states) {
      value2label[String(value)] = fallback[String(value)] || String(value);
    }
  } else if (states) {
    for (const value of Object.keys(states)) {
      value2label[value] = String((_c = (_b = states[value]) != null ? _b : fallback[value]) != null ? _c : value);
    }
  } else {
    for (const value of Object.keys(fallback)) {
      value2label[value] = fallback[value];
    }
  }
  const label2value = {};
  for (const [value, label] of Object.entries(value2label)) {
    label2value[label] = value;
  }
  return { labels: Object.values(value2label), label2value, value2label };
}
class SelectEntity extends import_baseEntity.BaseEntity {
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
      "select",
      (_a = options.entityId) != null ? _a : params.forcedEntityId
    );
    const { setId } = options;
    const getId = options.getId || setId;
    const { labels, label2value, value2label } = optionsOfState(params.objects[setId], options.fallback);
    const isNumber = ((_c = (_b = params.objects[setId]) == null ? void 0 : _b.common) == null ? void 0 : _c.type) === "number";
    this.attributes.icon = (_d = options.icon) != null ? _d : "mdi:form-dropdown";
    this.attributes.options = labels;
    this.context.STATE.getId = getId;
    this.context.STATE.setId = setId;
    const toLabel = (value) => value === null || value === void 0 ? "unknown" : value2label[String(value)] || String(value);
    this.context.STATE.getParser = (entity, _attribute, state) => {
      entity.state = toLabel(state == null ? void 0 : state.val);
    };
    this.context.STATE.historyParser = (_id, value) => toLabel(value);
    this.context.COMMANDS = [
      {
        service: "select_option",
        setId,
        parseCommand: (_entity, command, data, user) => {
          var _a2;
          const asked = data.service_data.option;
          const wanted = typeof asked === "string" ? asked : "";
          const value = (_a2 = label2value[wanted]) != null ? _a2 : wanted;
          return adapterData.adapter.setForeignStateAsync(
            command.setId,
            isNumber && value !== "" && !isNaN(Number(value)) ? Number(value) : value,
            false,
            { user }
          );
        }
      }
    ];
    this.addID2entity(getId);
    this.addID2entity(setId);
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SelectEntity,
  optionsOfState
});
//# sourceMappingURL=selectEntity.js.map
