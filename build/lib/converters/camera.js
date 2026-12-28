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
var camera_exports = {};
__export(camera_exports, {
  CameraConverter: () => CameraConverter
});
module.exports = __toCommonJS(camera_exports);
var import_type_detector = require("@iobroker/type-detector");
var import_converter = __toESM(require("./converter"));
var import_binarySensorEntity = require("../entities/binarySensorEntity");
var import_buttonEntity = require("../entities/buttonEntity");
var import_cameraEntity = require("../entities/cameraEntity");
var import_numberEntity = require("../entities/numberEntity");
var import_selectEntity = require("../entities/selectEntity");
var import_sensorEntity = require("../entities/sensorEntity");
var import_switchEntity = require("../entities/switchEntity");
const adapterData = require("../../../lib/dataSingleton");
const SWITCHES = [
  { state: "PRIVACY", label: "Privacy", icon: "mdi:eye-off" },
  { state: "PRIVACY_RECORDING", label: "Recording privacy", icon: "mdi:video-off" },
  { state: "RECORDING_VIDEO", label: "Video recording", icon: "mdi:record-rec" },
  { state: "RECORDING_SNAPSHOT", label: "Snapshot recording", icon: "mdi:image-multiple" },
  { state: "NIGHTMODE", label: "Night mode", icon: "mdi:weather-night", setting: true },
  { state: "HDR", label: "HDR", icon: "mdi:hdr", setting: true },
  { state: "AUTOFOCUS", label: "Autofocus", icon: "mdi:focus-auto", setting: true },
  { state: "AUTOWHITEBALANCE", label: "Auto white balance", icon: "mdi:white-balance-auto", setting: true },
  { state: "BRIGHTNESS", label: "Brightness", icon: "mdi:brightness-auto", setting: true },
  { state: "FLIP_HORIZONTAL", label: "Flip horizontal", icon: "mdi:flip-horizontal", setting: true },
  { state: "FLIP_VERTICAL", label: "Flip vertical", icon: "mdi:flip-vertical", setting: true },
  { state: "SPEAKER_MUTE", label: "Speaker mute", icon: "mdi:volume-off", setting: true },
  { state: "MICROPHONE_MUTE", label: "Microphone mute", icon: "mdi:microphone-off", setting: true },
  { state: "MICROPHONE_AGC", label: "Microphone gain control", icon: "mdi:microphone-settings", setting: true },
  { state: "LED", label: "LED", icon: "mdi:led-on", setting: true }
];
const LEVELS = [
  { state: "PTZ", label: "Position", icon: "mdi:rotate-3d-variant" },
  { state: "PAN", label: "Pan", icon: "mdi:pan-horizontal", range: { min: -180, max: 180 } },
  { state: "TILT", label: "Tilt", icon: "mdi:pan-vertical", range: { min: -90, max: 90 } },
  { state: "ZOOM", label: "Zoom", icon: "mdi:magnify-plus-outline" },
  { state: "PRESET", label: "Preset", icon: "mdi:crosshairs-gps" },
  { state: "ROTATION", label: "Rotation", icon: "mdi:rotate-right", range: { min: 0, max: 360 }, setting: true },
  { state: "NIGHTVISION", label: "Night vision", icon: "mdi:weather-night", setting: true },
  { state: "NIGHTVISION_ILLUMINATION", label: "Night vision illumination", icon: "mdi:flashlight", setting: true },
  { state: "LED_BRIGHTNESS", label: "LED brightness", icon: "mdi:brightness-6", setting: true },
  { state: "SPEAKER_VOLUME", label: "Speaker volume", icon: "mdi:volume-high", setting: true },
  { state: "MICROPHONE_VOLUME", label: "Microphone volume", icon: "mdi:microphone", setting: true }
];
let defaultStates;
function defaultStatesOf(state) {
  var _a, _b;
  if (!defaultStates) {
    defaultStates = {};
    for (const pattern of (_b = (_a = import_type_detector.ChannelDetector.getPatterns()[import_type_detector.Types.camera]) == null ? void 0 : _a.states) != null ? _b : []) {
      const states = pattern.defaultStates;
      if (pattern.name && states) {
        defaultStates[pattern.name] = states;
      }
    }
  }
  return defaultStates[state];
}
function optionsOfLevel(obj, defaults) {
  var _a;
  const common = (_a = obj == null ? void 0 : obj.common) != null ? _a : {};
  if (common.states) {
    return defaults != null ? defaults : {};
  }
  if (!defaults) {
    return void 0;
  }
  const highest = Math.max(...Object.keys(defaults).map(Number));
  return typeof common.max === "number" && common.max > highest ? void 0 : defaults;
}
function nameOfObject(obj) {
  var _a;
  const name = (_a = obj == null ? void 0 : obj.common) == null ? void 0 : _a.name;
  if (name && typeof name === "object") {
    return name[adapterData.lang || "en"] || name.en || "";
  }
  return typeof name === "string" ? name : "";
}
class CameraConverter extends import_converter.default {
  /** @inheritdoc */
  static convertEntities(params) {
    const camera = new import_cameraEntity.CameraEntity(params);
    if (params.controls.type !== import_type_detector.Types.camera) {
      return [camera];
    }
    const { controls, objects, friendlyName, room, func } = params;
    const baseName = camera.entity_id.split(".")[1];
    const name = camera.attributes.friendly_name || friendlyName || baseName;
    const idOf = (state) => {
      var _a;
      return (_a = controls.states.find((s) => s.id && s.name === state)) == null ? void 0 : _a.id;
    };
    const extras = [];
    for (const { state, label, icon, setting } of SWITCHES) {
      const id = idOf(state);
      if (id) {
        const entity = new import_switchEntity.SwitchEntity({
          ...params,
          friendlyName: `${name} ${label}`,
          forcedEntityId: `switch.${baseName}_${state.toLowerCase()}`,
          controls: { ...controls, states: [{ ...controls.states.find((s) => s.id === id), name: "SET" }] }
        });
        entity.attributes.icon = icon;
        if (setting) {
          entity.context.entityCategory = "config";
        }
        extras.push(entity);
      }
    }
    for (const { state, label, icon, range, setting } of LEVELS) {
      const id = idOf(state);
      if (!id) {
        continue;
      }
      const suffix = state.toLowerCase();
      const fallback = optionsOfLevel(objects[id], defaultStatesOf(state));
      const entity = fallback ? new import_selectEntity.SelectEntity(params, {
        setId: id,
        name: `${name} ${label}`,
        entityId: `select.${baseName}_${suffix}`,
        icon,
        fallback
      }) : new import_numberEntity.NumberEntity(params, {
        setId: id,
        name: `${name} ${label}`,
        entityId: `number.${baseName}_${suffix}`,
        icon,
        range
      });
      if (setting) {
        entity.context.entityCategory = "config";
      }
      extras.push(entity);
    }
    const framerate = idOf("FRAMERATE");
    if (framerate) {
      const entity = import_sensorEntity.SensorEntity.electricity(
        framerate,
        `${name} Frame rate`,
        room,
        func,
        objects[framerate],
        `sensor.${baseName}_framerate`,
        "",
        "fps",
        "measurement"
      );
      delete entity.attributes.device_class;
      entity.attributes.icon = "mdi:filmstrip";
      entity.context.entityCategory = "diagnostic";
      extras.push(entity);
    }
    const shutter = idOf("PRIVACY_HARD");
    if (shutter) {
      extras.push(
        new import_binarySensorEntity.BinarySensorEntity(
          {
            ...params,
            friendlyName: `${name} Privacy shutter`,
            forcedEntityId: `binary_sensor.${baseName}_privacy_hard`
          },
          { stateId: shutter, icon: "mdi:camera-off" }
        )
      );
    }
    const doorbell = idOf("DOORBELL");
    if (doorbell) {
      extras.push(
        new import_binarySensorEntity.BinarySensorEntity(
          {
            ...params,
            friendlyName: `${name} Doorbell`,
            forcedEntityId: `binary_sensor.${baseName}_doorbell`
          },
          { stateId: doorbell, icon: "mdi:doorbell" }
        )
      );
    }
    const zones = controls.states.filter((s) => s.id && s.name === "ZONE");
    zones.forEach((zone, index) => {
      const zoneId = zone.id;
      const segment = zoneId.split(".").pop().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^zone_?|^_+|_+$/g, "");
      const zoneName = nameOfObject(objects[zoneId]) || `Zone ${index + 1}`;
      extras.push(
        new import_binarySensorEntity.BinarySensorEntity(
          {
            ...params,
            // adapters like to repeat the name of the device in the name of a state
            friendlyName: zoneName.toLowerCase().startsWith(name.toLowerCase()) ? zoneName : `${name} ${zoneName}`,
            forcedEntityId: `binary_sensor.${baseName}_zone_${segment || index + 1}`
          },
          { stateId: zoneId, deviceClass: "motion", icon: "mdi:motion-sensor" }
        )
      );
    });
    const snapshot = idOf("SNAPSHOT");
    if (snapshot) {
      extras.push(
        new import_buttonEntity.ButtonEntity(params, snapshot, `${name} Snapshot`, `button.${baseName}_snapshot`, "mdi:camera")
      );
    }
    for (const entity of extras) {
      entity.context.deviceId = camera.context.deviceId;
    }
    return [camera, ...extras];
  }
}
import_converter.default.converters[import_type_detector.Types.image] = CameraConverter;
import_converter.default.converters[import_type_detector.Types.camera] = CameraConverter;
adapterData.services.camera = {
  enable_motion_detection: {
    name: "Enable motion detection",
    description: "Enables the motion detection.",
    fields: {},
    target: { entity: [{ domain: ["camera"] }] }
  },
  disable_motion_detection: {
    name: "Disable motion detection",
    description: "Disables the motion detection.",
    fields: {},
    target: { entity: [{ domain: ["camera"] }] }
  },
  turn_off: {
    name: "Turn off",
    description: "Turns off the camera.",
    fields: {},
    target: { entity: [{ domain: ["camera"] }] }
  },
  turn_on: {
    name: "Turn on",
    description: "Turns on the camera.",
    fields: {},
    target: { entity: [{ domain: ["camera"] }] }
  },
  snapshot: {
    name: "Take snapshot",
    description: "Takes a snapshot from a camera.",
    fields: {
      filename: {
        required: true,
        example: "/tmp/snapshot_{{ entity_id.name }}.jpg",
        selector: { text: null },
        name: "Filename",
        description: "Template of a filename. Variable available is `entity_id`."
      }
    },
    target: { entity: [{ domain: ["camera"] }] }
  },
  play_stream: {
    name: "Play stream",
    description: "Plays the camera stream on a supported media player.",
    fields: {
      media_player: {
        required: true,
        selector: { entity: { domain: "media_player" } },
        name: "Media player",
        description: "Media players to stream to."
      },
      format: {
        default: "hls",
        selector: { select: { options: ["hls"] } },
        name: "Format",
        description: "Stream format supported by the media player."
      }
    },
    target: { entity: [{ domain: ["camera"] }] }
  },
  record: {
    name: "Record",
    description: "Creates a recording of a live camera feed.",
    fields: {
      filename: {
        required: true,
        example: "/tmp/snapshot_{{ entity_id.name }}.mp4",
        selector: { text: null },
        name: "Filename",
        description: "Template of a filename. Variable available is `entity_id`."
      },
      duration: {
        default: 30,
        selector: { number: { min: 1, max: 3600, unit_of_measurement: "seconds" } },
        name: "Duration",
        description: "Planned duration of the recording. The actual duration may vary."
      },
      lookback: {
        default: 0,
        selector: { number: { min: 0, max: 300, unit_of_measurement: "seconds" } },
        name: "Lookback",
        description: "Planned lookback period to include in the recording (in addition to the duration). Only available if there is currently an active HLS stream. The actual length of the lookback period may vary."
      }
    },
    target: { entity: [{ domain: ["camera"] }] }
  }
};
delete adapterData.services.camera;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CameraConverter
});
//# sourceMappingURL=camera.js.map
