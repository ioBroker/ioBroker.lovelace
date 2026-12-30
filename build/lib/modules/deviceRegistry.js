"use strict";
function aliasTargets(obj) {
  var _a, _b;
  const target = (_b = (_a = obj == null ? void 0 : obj.common) == null ? void 0 : _a.alias) == null ? void 0 : _b.id;
  if (typeof target === "string") {
    return [target];
  }
  if (target && typeof target === "object") {
    const { read, write } = target;
    return [read, write].filter((id) => typeof id === "string");
  }
  return [];
}
class DeviceRegistry {
  entityData;
  sendResponse;
  getObject;
  /**
   * Constructor
   *
   * @param options - options including adapter.
   * @param options.adapter - ioBroker adapter instance
   * @param options.entityData - shared entity data singleton
   * @param options.sendResponse - function to send a response to a client
   * @param options.getObject - the ioBroker object of a state, as far as the adapter has read it
   */
  constructor(options) {
    this.entityData = options.entityData;
    this.sendResponse = options.sendResponse;
    this.getObject = options.getObject || (() => void 0);
  }
  /**
   * Create device registry entry from an entity on the fly.
   *
   * @param entity - the entity to create the entry from
   * @returns the created entry
   */
  _createEntryFromEntity(entity) {
    return {
      id: entity.context.deviceId,
      config_entries: [],
      config_entries_subentries: {},
      connections: [],
      identifiers: [[entity.attributes.friendly_name, entity.context.deviceId]],
      manufacturer: null,
      model: null,
      model_id: null,
      name: entity.attributes.friendly_name,
      labels: [],
      sw_version: null,
      hw_version: null,
      serial_number: null,
      via_device_id: null,
      area_id: entity.context.roomId || null,
      name_by_user: null,
      entry_type: null,
      disabled_by: null,
      configuration_url: null,
      primary_config_entry: null
    };
  }
  /**
   * The devices that are the same hardware as the given one. In ioBroker that is an alias device and
   * the device its states stand for, when both are shown: Home Assistant's "linked devices".
   *
   * @param deviceId - id of the device
   * @returns ids of the other devices
   */
  _linkedDevices(deviceId) {
    const stateIds = this.entityData.iobID2entity || {};
    const devicesOf = (stateId) => (stateIds[stateId] || []).map((entity) => entity.context.deviceId).filter((id) => !!id);
    const linked = /* @__PURE__ */ new Set();
    for (const stateId of Object.keys(stateIds)) {
      const targets = aliasTargets(this.getObject(stateId));
      if (!targets.length) {
        continue;
      }
      const aliasDevices = devicesOf(stateId);
      const targetDevices = targets.flatMap(devicesOf);
      if (aliasDevices.includes(deviceId)) {
        targetDevices.forEach((id) => linked.add(id));
      }
      if (targetDevices.includes(deviceId)) {
        aliasDevices.forEach((id) => linked.add(id));
      }
    }
    linked.delete(deviceId);
    return [...linked].sort();
  }
  /**
   * Process incoming messages from the frontend.
   *
   * @param ws - the websocket connection
   * @param message - the message from the frontend
   * @returns true if the message was processed, false if not
   */
  processMessage(ws, message) {
    if (message.type === "config/device_registry/list") {
      const entries = [];
      const seen = /* @__PURE__ */ new Set();
      for (const entity of this.entityData.entities) {
        const deviceId = entity.context.deviceId;
        if (!deviceId || seen.has(deviceId)) {
          continue;
        }
        seen.add(deviceId);
        entries.push(this._createEntryFromEntity(entity));
      }
      this.sendResponse(ws, message.id, entries);
      return true;
    }
    if (message.type === "config/device_registry/list_linked_devices") {
      this.sendResponse(ws, message.id, { linked_devices: this._linkedDevices(String(message.device_id)) });
      return true;
    }
    return false;
  }
}
module.exports = DeviceRegistry;
//# sourceMappingURL=deviceRegistry.js.map
