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
var tvEntity_exports = {};
__export(tvEntity_exports, {
  TvAppEntity: () => TvAppEntity,
  TvEntity: () => TvEntity,
  TvKeyEntity: () => TvKeyEntity,
  keysOfTv: () => keysOfTv
});
module.exports = __toCommonJS(tvEntity_exports);
var import_type_detector = require("@iobroker/type-detector");
var import_baseEntity = require("./baseEntity");
var import_mediaPlayerEntity = require("./mediaPlayerEntity");
var import_statesMap = require("../statesMap");
const adapterData = require("../../../lib/dataSingleton");
const SUPPORT_PAUSE = 1;
const SUPPORT_VOLUME_BUTTONS = 1024;
const SUPPORT_SELECT_SOURCE = 2048;
const SUPPORT_STOP = 4096;
const SUPPORT_PLAY = 16384;
function keysOfTv(keyObj) {
  var _a;
  const common = (_a = keyObj == null ? void 0 : keyObj.common) != null ? _a : {};
  const states = (0, import_statesMap.normalizeStates)(common.states);
  const fixed = import_type_detector.TV_KEYS;
  if (Array.isArray(states)) {
    return states.map((key) => ({ key: String(key), label: fixed[String(key)] || String(key) }));
  }
  if (states) {
    return Object.keys(states).map((key) => {
      var _a2, _b;
      return { key, label: String((_b = (_a2 = states[key]) != null ? _a2 : fixed[key]) != null ? _b : key) };
    });
  }
  return Object.keys(fixed).map((key) => ({ key, label: fixed[key] }));
}
const KEY_ICONS = {
  UP: "mdi:chevron-up",
  DOWN: "mdi:chevron-down",
  LEFT: "mdi:chevron-left",
  RIGHT: "mdi:chevron-right",
  SELECT: "mdi:checkbox-blank-circle-outline",
  BACK: "mdi:undo-variant",
  EXIT: "mdi:exit-to-app",
  HOME: "mdi:home",
  MENU: "mdi:menu",
  INFO: "mdi:information-outline",
  GUIDE: "mdi:television-guide",
  CHANNEL_UP: "mdi:chevron-double-up",
  CHANNEL_DOWN: "mdi:chevron-double-down",
  PLAY: "mdi:play",
  PAUSE: "mdi:pause",
  STOP: "mdi:stop",
  REWIND: "mdi:rewind",
  FAST_FORWARD: "mdi:fast-forward",
  RED: "mdi:circle",
  GREEN: "mdi:circle",
  YELLOW: "mdi:circle",
  BLUE: "mdi:circle"
};
function iconOfKey(key) {
  if (KEY_ICONS[key]) {
    return KEY_ICONS[key];
  }
  const digit = /^NUMBER_(\d)$/.exec(key);
  return digit ? `mdi:numeric-${digit[1]}` : "mdi:remote";
}
function writeValue(value) {
  return (_entity, command, _data, user) => adapterData.adapter.setForeignStateAsync(command.setId, value, false, { user });
}
function optionsOfState(obj, fallback) {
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
class TvEntity extends import_mediaPlayerEntity.MediaPlayerEntity {
  /** @param params - converter parameters */
  constructor(params) {
    var _a, _b;
    super(params);
    const { controls, objects } = params;
    this.attributes.device_class = "tv";
    this.attributes.icon = "mdi:television";
    for (const [name, service] of [
      ["VOLUME_UP", "volume_up"],
      ["VOLUME_DOWN", "volume_down"]
    ]) {
      const state = controls.states.find((s) => s.id && s.name === name);
      if (state == null ? void 0 : state.id) {
        this.context.COMMANDS = this.context.COMMANDS.filter((command) => command.service !== service);
        this.context.COMMANDS.push({ service, setId: state.id, parseCommand: writeValue(true) });
        this.attributes.supported_features = ((_a = this.attributes.supported_features) != null ? _a : 0) | SUPPORT_VOLUME_BUTTONS;
      }
    }
    const input = controls.states.find((s) => s.id && s.name === "INPUT");
    if (input == null ? void 0 : input.id) {
      const inputId = input.id;
      const { labels, label2value, value2label } = optionsOfState(objects[inputId], import_type_detector.TV_INPUTS);
      this.attributes.source_list = labels;
      this.context.ATTRIBUTES.push({
        attribute: "source",
        getId: inputId,
        getParser: (entity, _attribute, state) => {
          const value = state == null ? void 0 : state.val;
          entity.attributes.source = value === null || value === void 0 ? void 0 : value2label[String(value)] || String(value);
        }
      });
      this.context.COMMANDS.push({
        service: "select_source",
        setId: inputId,
        parseCommand: (_entity, command, data, user) => {
          var _a2;
          const asked = data.service_data.source;
          const wanted = typeof asked === "string" ? asked : "";
          return adapterData.adapter.setForeignStateAsync(
            command.setId,
            (_a2 = label2value[wanted]) != null ? _a2 : wanted,
            false,
            { user }
          );
        }
      });
      this.attributes.supported_features = ((_b = this.attributes.supported_features) != null ? _b : 0) | SUPPORT_SELECT_SOURCE;
      this.addID2entity(inputId);
    }
    const app = controls.states.find((s) => s.id && s.name === "APP");
    if (app == null ? void 0 : app.id) {
      const appId = app.id;
      const { value2label } = optionsOfState(objects[appId], import_type_detector.TV_APPS);
      this.context.ATTRIBUTES.push({
        attribute: "app_name",
        getId: appId,
        getParser: (entity, _attribute, state) => {
          const value = state == null ? void 0 : state.val;
          entity.attributes.app_id = value === null || value === void 0 ? void 0 : value;
          entity.attributes.app_name = value === null || value === void 0 ? void 0 : value2label[String(value)] || String(value);
        }
      });
      this.addID2entity(appId);
    }
    const key = controls.states.find((s) => s.id && s.name === "KEY");
    if (key == null ? void 0 : key.id) {
      const keyId = key.id;
      const keys = new Set(keysOfTv(objects[keyId]).map((entry) => entry.key));
      const addFromKey = (service, keyName, feature) => {
        var _a2;
        if (!keys.has(keyName) || this.context.COMMANDS.some((command) => command.service === service)) {
          return;
        }
        this.context.COMMANDS.push({ service, setId: keyId, parseCommand: writeValue(keyName) });
        this.attributes.supported_features = ((_a2 = this.attributes.supported_features) != null ? _a2 : 0) | feature;
      };
      addFromKey("media_play", "PLAY", SUPPORT_PLAY);
      addFromKey("media_pause", "PAUSE", SUPPORT_PAUSE);
      addFromKey("media_stop", "STOP", SUPPORT_STOP);
      if (keys.has("PLAY") && keys.has("PAUSE") && !this.context.COMMANDS.some((c) => c.service === "media_play_pause")) {
        this.context.COMMANDS.push({
          service: "media_play_pause",
          setId: keyId,
          parseCommand: (entity, command, _data, user) => {
            const playing = entity.state === "playing";
            entity.state = playing ? "paused" : "playing";
            return adapterData.adapter.setForeignStateAsync(
              command.setId,
              playing ? "PAUSE" : "PLAY",
              false,
              { user }
            );
          }
        });
      }
    }
  }
}
class TvKeyEntity extends import_baseEntity.BaseEntity {
  /**
   * @param params - converter parameters of the TV
   * @param keyId - the ioBroker state id of `media.key`
   * @param key - the key to send, e.g. `CHANNEL_UP`
   * @param name - friendly name, e.g. `Living room TV Channel up`
   * @param entityId - the entity_id to use, e.g. `button.living_room_tv_channel_up`
   */
  constructor(params, keyId, key, name, entityId) {
    super(name, params.room, params.func, params.objects[params.id], "button", entityId);
    this.context.STATE.getId = null;
    this.context.STATE.setId = keyId;
    this.state = "unknown";
    this.attributes.icon = iconOfKey(key);
    this.context.COMMANDS = [{ service: "press", setId: keyId, val: key, parseCommand: writeValue(key) }];
  }
}
class TvAppEntity extends import_baseEntity.BaseEntity {
  /**
   * @param params - converter parameters of the TV
   * @param appId - the ioBroker state id of `media.app`
   * @param name - friendly name, e.g. `Living room TV App`
   * @param entityId - the entity_id to use, e.g. `select.living_room_tv_app`
   */
  constructor(params, appId, name, entityId) {
    super(name, params.room, params.func, params.objects[params.id], "select", entityId);
    const { labels, label2value, value2label } = optionsOfState(params.objects[appId], import_type_detector.TV_APPS);
    this.attributes.icon = "mdi:apps";
    this.attributes.options = labels;
    this.context.STATE.getId = appId;
    this.context.STATE.setId = appId;
    this.context.STATE.getParser = (entity, _attribute, state) => {
      const value = state == null ? void 0 : state.val;
      entity.state = value === null || value === void 0 ? "unknown" : value2label[String(value)] || String(value);
    };
    this.context.COMMANDS = [
      {
        service: "select_option",
        setId: appId,
        parseCommand: (_entity, command, data, user) => {
          var _a;
          const asked = data.service_data.option;
          const wanted = typeof asked === "string" ? asked : "";
          return adapterData.adapter.setForeignStateAsync(
            command.setId,
            (_a = label2value[wanted]) != null ? _a : wanted,
            false,
            { user }
          );
        }
      }
    ];
    this.addID2entity(appId);
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  TvAppEntity,
  TvEntity,
  TvKeyEntity,
  keysOfTv
});
//# sourceMappingURL=tvEntity.js.map
