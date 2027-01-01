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
var adminCommands_exports = {};
__export(adminCommands_exports, {
  panelsForUser: () => panelsForUser,
  requiresAdmin: () => requiresAdmin
});
module.exports = __toCommonJS(adminCommands_exports);
const ADMIN_COMMANDS = /* @__PURE__ */ new Set([
  // dashboards and their resources
  "lovelace/config/save",
  "lovelace/config/delete",
  "lovelace/dashboards/create",
  "lovelace/dashboards/update",
  "lovelace/dashboards/delete",
  "lovelace/resources/create",
  "lovelace/resources/update",
  "lovelace/resources/delete",
  // what all users share
  "energy/save_prefs",
  "frontend/set_system_data",
  "frontend/update_panel",
  "image/delete",
  "config/core/update",
  // the users
  "config/auth/list",
  "config/auth/create",
  "config/auth/update",
  "config/auth/delete",
  "person/create",
  "person/update",
  "person/delete",
  // statistics
  "recorder/validate_statistics",
  "recorder/update_statistics_issues",
  "recorder/clear_statistics",
  "recorder/update_statistics_metadata",
  "recorder/change_statistics_unit",
  "recorder/adjust_sum_statistics",
  "recorder/import_statistics",
  // what was called by whom (Tools -> Action history)
  "logbook/get_action_calls"
]);
const REGISTRY_CHANGE = /^config\/[a-z_]+_registry\/(create|update|delete|remove|reorder)$/;
function requiresAdmin(type) {
  return typeof type === "string" && (ADMIN_COMMANDS.has(type) || REGISTRY_CHANGE.test(type));
}
function panelsForUser(panels, isAdmin) {
  if (isAdmin) {
    return panels;
  }
  return Object.fromEntries(Object.entries(panels).filter(([, panel]) => !panel.require_admin));
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  panelsForUser,
  requiresAdmin
});
//# sourceMappingURL=adminCommands.js.map
