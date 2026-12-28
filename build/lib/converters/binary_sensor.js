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
var binary_sensor_exports = {};
__export(binary_sensor_exports, {
  BinarySensorConverter: () => BinarySensorConverter,
  connectivityIndicator: () => import_indicators2.connectivityIndicator,
  default: () => binary_sensor_default,
  processBattery: () => import_indicators2.processBattery,
  processButtonSensor: () => processButtonSensor,
  processCoAlarm: () => processCoAlarm,
  processContact: () => processContact,
  processDoor: () => processDoor,
  processError: () => import_indicators2.processError,
  processFireAlarm: () => processFireAlarm,
  processFloodAlarm: () => processFloodAlarm,
  processMaintenance: () => import_indicators2.processMaintenance,
  processManualEntity: () => processManualEntity,
  processMotion: () => processMotion,
  processPresence: () => processPresence,
  processWindow: () => processWindow,
  processWorking: () => import_indicators2.processWorking
});
module.exports = __toCommonJS(binary_sensor_exports);
var import_type_detector = require("@iobroker/type-detector");
var import_converter = require("./converter");
var import_binarySensorEntity = require("../entities/binarySensorEntity");
var import_indicators = require("./indicators");
var import_indicators2 = require("./indicators");
const ILLUMINANCE = {
  state: "SECOND",
  suffix: "illuminance",
  label: "Illuminance",
  deviceClass: "illuminance",
  unit: "lx"
};
function withIlluminance(parameters, sensor) {
  const baseName = sensor.entity_id.split(".")[1];
  const illuminance = (0, import_indicators.generateMeasurementSensors)(
    { ...parameters, friendlyName: String(sensor.attributes.friendly_name || baseName) },
    [ILLUMINANCE],
    baseName
  );
  for (const entity of illuminance) {
    entity.context.deviceId = sensor.context.deviceId;
  }
  return [sensor, ...illuminance];
}
function processMotion(parameters) {
  return withIlluminance(
    parameters,
    new import_binarySensorEntity.BinarySensorEntity(parameters, { deviceClass: "motion", icon: "mdi:motion-sensor" })
  );
}
function processPresence(parameters) {
  return withIlluminance(
    parameters,
    new import_binarySensorEntity.BinarySensorEntity(parameters, { deviceClass: "occupancy", icon: "mdi:account-eye" })
  );
}
function processDoor(parameters) {
  return [new import_binarySensorEntity.BinarySensorEntity(parameters, { deviceClass: "door", icon: "mdi:door" })];
}
function processWindow(parameters) {
  return [new import_binarySensorEntity.BinarySensorEntity(parameters, { deviceClass: "window", icon: "mdi:window-maximize" })];
}
function processFireAlarm(parameters) {
  return [new import_binarySensorEntity.BinarySensorEntity(parameters, { deviceClass: "smoke" })];
}
function processFloodAlarm(parameters) {
  return [new import_binarySensorEntity.BinarySensorEntity(parameters, { deviceClass: "moisture" })];
}
function processContact(parameters) {
  return [new import_binarySensorEntity.BinarySensorEntity(parameters, { deviceClass: "opening" })];
}
function processCoAlarm(parameters) {
  return [new import_binarySensorEntity.BinarySensorEntity(parameters, { deviceClass: "carbon_monoxide" })];
}
function processButtonSensor(parameters) {
  return [new import_binarySensorEntity.BinarySensorEntity(parameters, { deviceClass: "button" })];
}
function isUnreachRole(role) {
  return typeof role === "string" && /\.unreach$/i.test(role);
}
function processManualEntity(_id, obj, entity, _objects, custom) {
  var _a;
  entity.attributes.device_class = custom.attr_device_class;
  const invert = custom.invert_state === void 0 || custom.invert_state === null ? custom.attr_device_class === "connectivity" && isUnreachRole((_a = obj.common) == null ? void 0 : _a.role) : !!custom.invert_state;
  if (invert) {
    (0, import_binarySensorEntity.invertBinaryState)(entity);
  }
  return [entity];
}
class BinarySensorConverter extends import_converter.Converter {
  /** @param params - converter parameters */
  static convertEntities(params) {
    switch (params.controls.type) {
      case import_type_detector.Types.motion:
        return processMotion(params);
      case import_type_detector.Types.presence:
        return processPresence(params);
      case import_type_detector.Types.door:
        return processDoor(params);
      case import_type_detector.Types.window:
        return processWindow(params);
      case import_type_detector.Types.fireAlarm:
        return processFireAlarm(params);
      case import_type_detector.Types.floodAlarm:
        return processFloodAlarm(params);
      case import_type_detector.Types.buttonSensor:
        return processButtonSensor(params);
      case import_type_detector.Types.contact:
        return processContact(params);
      case import_type_detector.Types.coAlarm:
        return processCoAlarm(params);
      default:
        return [];
    }
  }
}
import_converter.Converter.converters[import_type_detector.Types.motion] = BinarySensorConverter;
import_converter.Converter.converters[import_type_detector.Types.presence] = BinarySensorConverter;
import_converter.Converter.converters[import_type_detector.Types.door] = BinarySensorConverter;
import_converter.Converter.converters[import_type_detector.Types.window] = BinarySensorConverter;
import_converter.Converter.converters[import_type_detector.Types.fireAlarm] = BinarySensorConverter;
import_converter.Converter.converters[import_type_detector.Types.floodAlarm] = BinarySensorConverter;
import_converter.Converter.converters[import_type_detector.Types.buttonSensor] = BinarySensorConverter;
import_converter.Converter.converters[import_type_detector.Types.contact] = BinarySensorConverter;
import_converter.Converter.converters[import_type_detector.Types.coAlarm] = BinarySensorConverter;
var binary_sensor_default = {
  processMotion,
  processPresence,
  processDoor,
  processWindow,
  processFireAlarm,
  processFloodAlarm,
  processButtonSensor,
  processContact,
  processCoAlarm,
  processManualEntity,
  BinarySensorConverter
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  BinarySensorConverter,
  connectivityIndicator,
  processBattery,
  processButtonSensor,
  processCoAlarm,
  processContact,
  processDoor,
  processError,
  processFireAlarm,
  processFloodAlarm,
  processMaintenance,
  processManualEntity,
  processMotion,
  processPresence,
  processWindow,
  processWorking
});
//# sourceMappingURL=binary_sensor.js.map
