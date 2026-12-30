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
var visuApp_exports = {};
__export(visuApp_exports, {
  buildVisuAppPayload: () => buildVisuAppPayload,
  getAddresses: () => getAddresses
});
module.exports = __toCommonJS(visuApp_exports);
async function getAddresses(deps) {
  var _a, _b;
  const bind = deps.config.bind;
  if (bind && bind !== "0.0.0.0" && bind !== "::") {
    return [bind];
  }
  const addresses = [];
  const hostObject = await deps.getObject(`system.host.${deps.host}`);
  const interfaces = (_b = (_a = hostObject == null ? void 0 : hostObject.native) == null ? void 0 : _a.hardware) == null ? void 0 : _b.networkInterfaces;
  for (const list of Object.values(interfaces || {})) {
    for (const iface of list || []) {
      if ((iface.family === "IPv4" || iface.family === 4) && !iface.internal && iface.address) {
        addresses.push(`${iface.address}/${iface.netmask}`);
      }
    }
  }
  return addresses;
}
async function askCloud(deps) {
  var _a, _b;
  const instances = await deps.getInstances("cloud") || [];
  instances.sort((a, b) => {
    var _a2, _b2;
    return Number(!!((_a2 = b == null ? void 0 : b.common) == null ? void 0 : _a2.enabled)) - Number(!!((_b2 = a == null ? void 0 : a.common) == null ? void 0 : _b2.enabled));
  });
  for (const instance of instances) {
    const id = String(instance._id).replace("system.adapter.", "");
    if (!await deps.isAlive(id)) {
      continue;
    }
    try {
      const answer = await deps.sendTo(id, "qrCode", {
        instance: deps.namespace,
        credentialType: (_a = instance.native) == null ? void 0 : _a.credentialType,
        credentialId: (_b = instance.native) == null ? void 0 : _b.credentialId
      });
      if (typeof answer === "string" && answer) {
        return { payload: answer, source: id };
      }
      deps.log.debug(`${id} did not build the QR code: ${JSON.stringify(answer)}`);
    } catch (e) {
      deps.log.debug(`${id} did not build the QR code: ${String(e)}`);
    }
  }
  return void 0;
}
async function buildVisuAppPayload(deps) {
  const fromCloud = await askCloud(deps);
  if (fromCloud) {
    return fromCloud;
  }
  const addresses = await getAddresses(deps);
  const text = `iotConfig|port:${deps.config.port}|ips:${addresses.join(",")}|cu:|cp:|https:${!!deps.config.secure}|auth:${!!deps.config.auth}`;
  return { payload: Buffer.from(text, "utf8").toString("base64"), source: "" };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  buildVisuAppPayload,
  getAddresses
});
//# sourceMappingURL=visuApp.js.map
