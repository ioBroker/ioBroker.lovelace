"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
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
var fs = __toESM(require("node:fs"));
var os = __toESM(require("node:os"));
const HEALTH_DOMAIN = "iobroker_health";
function isDocker() {
  try {
    return fs.existsSync("/.dockerenv") || fs.existsSync("/run/.containerenv") || fs.readFileSync("/proc/self/cgroup", "utf8").includes("docker");
  } catch {
    return false;
  }
}
function systemFacts() {
  const names = { win32: "Windows", darwin: "OSX" };
  return {
    platform: isDocker() ? "docker" : names[process.platform] || process.platform,
    system: `${process.platform} ${os.arch()}`,
    node: process.version,
    memory: os.totalmem()
  };
}
const INFO_LABELS = {
  installation_type: ["Installation type", "Installationsart"],
  version: ["ioBroker.lovelace", "ioBroker.lovelace"],
  js_controller: ["js-controller", "js-controller"],
  nodejs: ["Node.js", "Node.js"],
  platform: ["Platform", "Plattform"],
  host: ["Host", "Host"],
  memory: ["Memory", "Arbeitsspeicher"],
  entities: ["Entities", "Entit\xE4ten"]
};
const HEALTH_LABELS = {
  score: ["Score", "Bewertung"],
  problems: ["Problems", "Probleme"],
  errors: ["Errors", "Fehler"],
  warnings: ["Warnings", "Warnungen"],
  last_check: ["Last check", "Letzte Pr\xFCfung"]
};
const HEALTH_TITLE = ["System health (ioBroker Admin)", "Systemgesundheit (ioBroker Admin)"];
class SystemHealthModule {
  adapter;
  isAdmin;
  getEntityCount;
  getSystemFacts;
  /**
   * Constructor
   *
   * @param options - options
   * @param options.adapter - ioBroker adapter instance
   * @param options.isAdmin - whether the user of a connection is an administrator
   * @param options.getEntityCount - the number of entities the adapter serves
   * @param options.getSystemFacts - the machine the adapter runs on (for tests)
   */
  constructor(options) {
    this.adapter = options.adapter;
    this.isAdmin = options.isAdmin;
    this.getEntityCount = options.getEntityCount;
    this.getSystemFacts = options.getSystemFacts || systemFacts;
  }
  /**
   * The labels of the rows, as backend translations of the category `system_health`.
   *
   * @param lang - the language of the frontend
   * @returns translation key -> text; German for `de`, English for every other language
   */
  getTranslations(lang) {
    const index = lang === "de" ? 1 : 0;
    const resources = {
      [`component.${HEALTH_DOMAIN}.title`]: HEALTH_TITLE[index]
    };
    for (const [key, labels] of Object.entries(INFO_LABELS)) {
      resources[`component.homeassistant.system_health.info.${key}`] = labels[index];
    }
    for (const [key, labels] of Object.entries(HEALTH_LABELS)) {
      resources[`component.${HEALTH_DOMAIN}.system_health.info.${key}`] = labels[index];
    }
    return resources;
  }
  /**
   * What the admin adapter found about the health of the system.
   *
   * @returns the rows; undefined when no admin instance has checked the system
   */
  async _adminHealth() {
    var _a, _b;
    let states;
    try {
      states = await this.adapter.getForeignStatesAsync("admin.*.health.*");
    } catch {
      return void 0;
    }
    const scoreId = Object.keys(states || {}).filter((id) => {
      var _a2;
      return /^admin\.\d+\.health\.score$/.test(id) && typeof ((_a2 = states[id]) == null ? void 0 : _a2.val) === "number";
    }).sort((a, b) => Number(a.split(".")[1]) - Number(b.split(".")[1]))[0];
    if (!scoreId) {
      return void 0;
    }
    const prefix = scoreId.slice(0, -"score".length);
    const info = { score: `${String(states[scoreId].val)} / 100` };
    for (const key of ["problems", "errors", "warnings"]) {
      const val = (_a = states[prefix + key]) == null ? void 0 : _a.val;
      if (typeof val === "number") {
        info[key] = val;
      }
    }
    const lastCheck = (_b = states[`${prefix}lastCheck`]) == null ? void 0 : _b.val;
    if (typeof lastCheck === "number" && lastCheck > 0) {
      info.last_check = { type: "date", value: new Date(lastCheck).toISOString() };
    }
    return info;
  }
  /**
   * Collects the system information.
   *
   * @param full - everything (for an administrator), or only what the About page shows to everyone
   * @returns the information by domain, `homeassistant` being the system itself
   */
  async _collect(full) {
    var _a;
    const system = this.getSystemFacts();
    const info = { installation_type: `ioBroker (${system.platform})` };
    if (!full) {
      return { homeassistant: { info } };
    }
    const host = this.adapter.host || os.hostname();
    info.version = this.adapter.version || null;
    try {
      const hostObj = await this.adapter.getForeignObjectAsync(`system.host.${host}`);
      if (typeof ((_a = hostObj == null ? void 0 : hostObj.common) == null ? void 0 : _a.installedVersion) === "string") {
        info.js_controller = hostObj.common.installedVersion;
      }
    } catch {
    }
    info.nodejs = system.node;
    info.platform = system.system.startsWith(system.platform) ? system.system : `${system.platform} (${system.system})`;
    info.host = host;
    info.memory = `${(system.memory / 1024 ** 3).toFixed(1)} GB`;
    info.entities = this.getEntityCount();
    const result = { homeassistant: { info } };
    const health = await this._adminHealth();
    if (health) {
      result[HEALTH_DOMAIN] = { info: health };
    }
    return result;
  }
  /**
   * Handle a message of the frontend.
   *
   * @param ws - websocket connection
   * @param message - the message
   * @returns true if handled
   */
  async processMessage(ws, message) {
    if (message.type !== "system_health/info") {
      return false;
    }
    ws.send(JSON.stringify({ id: message.id, type: "result", success: true, result: null }));
    let data;
    try {
      data = await this._collect(await this.isAdmin(ws));
    } catch {
      data = { homeassistant: { info: { installation_type: "ioBroker" } } };
    }
    ws.send(
      JSON.stringify([
        { id: message.id, type: "event", event: { type: "initial", data } },
        { id: message.id, type: "event", event: { type: "finish" } }
      ])
    );
    return true;
  }
}
module.exports = SystemHealthModule;
//# sourceMappingURL=systemHealth.js.map
