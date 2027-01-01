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
var import_express = __toESM(require("express"));
var utils = __toESM(require("@iobroker/adapter-core"));
var import_webserver = require("@iobroker/webserver");
var import_server = __toESM(require("./lib/server"));
var import_themesYaml = require("./lib/themesYaml");
var import_stateUsages = require("./lib/stateUsages");
var import_visuApp = require("./lib/visuApp");
var import_agentApi = require("./lib/agentApi");
var import_screenApi = require("./lib/screenApi");
var import_listApi = require("./lib/listApi");
const words = require("../admin/words");
function formatEntityIds(obj) {
  if (!obj) {
    return "";
  }
  if (obj.getId && obj.setId && obj.getId !== obj.setId) {
    return `${obj.getId} / ${obj.setId}`;
  }
  return obj.getId || obj.setId || "";
}
function formatEntityAttributes(entity) {
  var _a;
  const parts = [];
  const seen = /* @__PURE__ */ new Set();
  for (const attr of ((_a = entity.context) == null ? void 0 : _a.ATTRIBUTES) || []) {
    parts.push(`${attr.attribute}: ${formatEntityIds(attr)}`);
    seen.add(attr.attribute);
  }
  for (const [key, value] of Object.entries(entity.attributes || {})) {
    if (!seen.has(key)) {
      parts.push(`${key}: ${String(value)}`);
    }
  }
  return parts.sort().join("\n");
}
async function buildCardsNative(a) {
  const entries = await a.apiServer.listCards();
  const rows = entries.map((entry) => ({
    file: entry.file,
    version: entry.version || "",
    size: entry.isDir ? "<dir>" : String(entry.size),
    modified: entry.modifiedAt ? new Date(entry.modifiedAt).toISOString() : ""
  })).sort((x, y) => x.file.localeCompare(y.file));
  return { native: { _cardsTable: rows, _cardsFolder: `${a.namespace}%2Fcards` } };
}
let adapter;
function startAdapter(options) {
  adapter = utils.adapter(
    Object.assign({}, options, {
      name: "lovelace",
      // NOTE: Object.assign result is cast to AdapterOptions below
      ready: () => main(adapter),
      unload: (callback) => {
        var _a, _b;
        try {
          adapter.log.info("cleaned everything up...");
          adapter.apiServer && adapter.apiServer.destroy();
          if (adapter.webServer && typeof ((_a = adapter.webServer.server) == null ? void 0 : _a.close) === "function") {
            adapter.webServer.server.close(callback);
            adapter.webServer = null;
          } else {
            callback();
          }
        } catch (e) {
          adapter.log.error(`Error on unload: ${String(e)} - ${(_b = e == null ? void 0 : e.stack) != null ? _b : ""}`);
          callback();
        }
      },
      objectChange: (id, obj) => {
        void adapter.apiServer.onObjectChange(id, obj);
      },
      fileChange: (id, fileName) => {
        var _a;
        (_a = adapter.apiServer) == null ? void 0 : _a.onFileChange(id, fileName);
      },
      stateChange: (id, state) => {
        if (state) {
          void adapter.apiServer.onStateChange(id, state);
        } else {
          adapter.log.debug(`state ${id} deleted`);
        }
      },
      message: (obj) => {
        var _a, _b, _c, _d, _e, _f;
        const agentContext = () => ({
          entities: () => adapter.apiServer.getHassStates(),
          dashboards: () => adapter.apiServer.getDashboardList(),
          setDashboardConfig: (config, urlPath) => adapter.apiServer.setDashboardConfig(config, urlPath),
          listCards: () => adapter.apiServer.listCards()
        });
        const answer = (result) => {
          if (!obj.callback) {
            return;
          }
          void Promise.resolve(result).catch((e) => ({ error: e.message || String(e) })).then((value) => adapter.sendTo(obj.from, obj.command, value, obj.callback));
        };
        if (obj.command === "help") {
          answer((0, import_agentApi.agentHelp)());
        } else if (obj.command === "getEntities") {
          answer((0, import_agentApi.agentGetEntities)(obj.message, adapter.apiServer.getHassStates()));
        } else if (obj.command === "getDashboards") {
          answer((0, import_agentApi.agentGetDashboards)(adapter.apiServer.getDashboardList()));
        } else if (obj.command === "getDashboardConfig") {
          answer((0, import_agentApi.agentGetDashboardConfig)(obj.message, adapter.apiServer.getDashboardList()));
        } else if (obj.command === "setDashboardConfig") {
          answer((0, import_agentApi.agentSetDashboardConfig)(obj.message, agentContext()));
        } else if (obj.command === "getCardTypes") {
          answer((0, import_agentApi.agentGetCardTypes)(agentContext()));
        } else if (obj.command === "getScreens") {
          answer((0, import_screenApi.agentGetScreens)(adapter.apiServer.listScreens(), adapter.apiServer.listDashboardViews()));
        } else if (obj.command === "show" || obj.command === "hide" || obj.command === "ask") {
          const screenContext = {
            screens: () => adapter.apiServer.listScreens(),
            views: () => adapter.apiServer.listDashboardViews(),
            hasEntity: (entityId) => adapter.apiServer.getHassStates().some(
              (e) => e.entity_id === entityId
            ),
            send: (browserId, event) => adapter.apiServer.sendScreenEvent(browserId, event),
            waitForAnswer: (askId, seconds, browserId) => adapter.apiServer.waitForAnswer(askId, seconds, browserId),
            cancelAnswer: (askId) => adapter.apiServer.cancelAnswer(askId)
          };
          answer(
            obj.command === "show" ? (0, import_screenApi.screenShow)(obj.message, screenContext) : obj.command === "hide" ? (0, import_screenApi.screenHide)(obj.message, screenContext) : (0, import_screenApi.screenAsk)(obj.message, screenContext)
          );
        } else if (obj.command === "getLists") {
          answer((0, import_listApi.listGetLists)(adapter.apiServer.listContext()));
        } else if (obj.command === "getItems") {
          answer((0, import_listApi.listGetItems)(obj.message, adapter.apiServer.listContext()));
        } else if (obj.command === "addItem") {
          answer((0, import_listApi.listAddItem)(obj.message, adapter.apiServer.listContext()));
        } else if (obj.command === "updateItem") {
          answer((0, import_listApi.listUpdateItem)(obj.message, adapter.apiServer.listContext()));
        } else if (obj.command === "completeItem") {
          answer((0, import_listApi.listCompleteItem)(obj.message, adapter.apiServer.listContext()));
        } else if (obj.command === "removeItem") {
          answer((0, import_listApi.listRemoveItem)(obj.message, adapter.apiServer.listContext()));
        } else if (obj.command === "browse") {
          obj.callback && adapter.sendTo(obj.from, obj.command, adapter.apiServer.getHassStates(), obj.callback);
        } else if (obj.command === "getStateUsages") {
          obj.callback && adapter.sendTo(
            obj.from,
            obj.command,
            (0, import_stateUsages.getStateUsages)(obj.message, {
              namespace: adapter.namespace,
              entities: (_a = adapter.apiServer) == null ? void 0 : _a.getHassStates(),
              dashboards: (_b = adapter.apiServer) == null ? void 0 : _b.getDashboardConfigs(),
              resolveCardEntities: (card) => {
                var _a2;
                return ((_a2 = adapter.apiServer) == null ? void 0 : _a2.resolveCardEntities(card)) || [];
              },
              lang: (_c = adapter.apiServer) == null ? void 0 : _c.lang
            }),
            obj.callback
          );
        } else if (obj.command === "getHealth") {
          if (obj.callback) {
            const send = (findings) => adapter.sendTo(obj.from, obj.command, findings, obj.callback);
            (adapter.apiServer ? adapter.apiServer.getHealth() : Promise.resolve([])).then(send, (e) => {
              adapter.log.warn(`Cannot collect the findings for the system health: ${e}`);
              send([]);
            });
          }
        } else if (obj.command === "regenerateEntityIds") {
          const format = (_d = obj.message) == null ? void 0 : _d.format;
          void adapter.apiServer._regenerateAutoEntityIds(format).then(
            (renamed) => obj.callback && adapter.sendTo(obj.from, obj.command, { renamed }, obj.callback)
          ).catch(
            (e) => obj.callback && adapter.sendTo(obj.from, obj.command, { error: e.message }, obj.callback)
          );
        } else if (obj.command === "listCards") {
          if (obj.callback) {
            void adapter.apiServer.refreshCardResources().catch((e) => adapter.log.warn(`Could not refresh card resources: ${String(e)}`)).then(() => buildCardsNative(adapter)).then((native) => adapter.sendTo(obj.from, obj.command, native, obj.callback));
          }
        } else if (obj.command === "listCardNames") {
          if (obj.callback) {
            void adapter.apiServer.listCards().then(
              (entries) => adapter.sendTo(
                obj.from,
                obj.command,
                entries.filter((entry) => !entry.isDir).map((entry) => ({ value: entry.file, label: entry.file })),
                obj.callback
              )
            );
          }
        } else if (obj.command === "deleteCard") {
          if (obj.callback) {
            const file = (_e = obj.message) == null ? void 0 : _e.file;
            void (async () => {
              if (file) {
                try {
                  await adapter.delFileAsync(adapter.namespace, `/cards/${file}`);
                } catch (e) {
                  adapter.log.warn(`Could not delete card ${file}: ${String(e)}`);
                }
              }
              await adapter.apiServer.refreshCardResources().catch(
                (e) => adapter.log.warn(`Could not refresh card resources: ${String(e)}`)
              );
              adapter.sendTo(obj.from, obj.command, await buildCardsNative(adapter), obj.callback);
            })();
          }
        } else if (obj.command === "getThemes") {
          if (obj.callback) {
            const sent = (_f = obj.message) == null ? void 0 : _f.themes;
            const themesYaml = typeof sent === "string" && sent.trim() ? sent : adapter.config.themes || "";
            let names = [];
            try {
              names = Object.keys((0, import_themesYaml.parseThemes)(themesYaml));
            } catch {
              names = [];
            }
            const list = [
              { value: "default", label: "default" },
              ...names.map((name) => ({ value: name, label: name }))
            ];
            adapter.sendTo(obj.from, obj.command, list, obj.callback);
          }
        } else if (obj.command === "listEntities") {
          if (obj.callback) {
            const entities = adapter.apiServer.getHassStates().map((e) => {
              var _a2;
              return {
                entity_id: e.entity_id,
                states: formatEntityIds((_a2 = e.context) == null ? void 0 : _a2.STATE),
                attributes: formatEntityAttributes(e),
                manual: !!e.isManual
              };
            });
            entities.sort((a, b) => a.entity_id.localeCompare(b.entity_id));
            adapter.sendTo(obj.from, obj.command, { native: { _entitiesTable: entities } }, obj.callback);
          }
        } else if (obj.command === "qrCode" || obj.command === "qrCodeInfo") {
          if (!String(obj.from).startsWith("system.adapter.admin.")) {
            adapter.log.warn(`${obj.command} asked by ${obj.from}: refused, only admin gets it.`);
            answer({ error: "only for admin" });
          } else {
            const wantsInfo = obj.command === "qrCodeInfo";
            answer(
              (0, import_visuApp.buildVisuAppPayload)({
                namespace: adapter.namespace,
                host: adapter.host || "",
                config: adapter.config,
                getObject: (id) => adapter.getForeignObjectAsync(id),
                getInstances: async (name) => (await adapter.getObjectViewAsync("system", "instance", {
                  startkey: `system.adapter.${name}.`,
                  endkey: `system.adapter.${name}.\u9999`
                })).rows.map((row) => row.value),
                isAlive: async (instance) => {
                  var _a2;
                  return !!((_a2 = await adapter.getForeignStateAsync(`system.adapter.${instance}.alive`)) == null ? void 0 : _a2.val);
                },
                sendTo: (instance, command, message) => adapter.sendToAsync(instance, command, message, {
                  timeout: 5e3
                }),
                log: adapter.log
              }).then(
                (result) => {
                  var _a2;
                  return wantsInfo ? {
                    text: (0, import_visuApp.describeVisuApp)(result, adapter.config, (_a2 = adapter.apiServer) == null ? void 0 : _a2.lang),
                    style: { whiteSpace: "pre-line" }
                  } : result.payload;
                }
              )
            );
          }
        } else if (obj.command === "send") {
          void adapter.apiServer.onStateChange(`${adapter.namespace}.notifications.add`, {
            val: obj.message,
            ack: false
          }).then(
            (list) => obj.callback && adapter.sendTo(obj.from, obj.command, list, obj.callback)
          );
        } else if (obj.command === "checkIdForDuplicates") {
          if (obj.callback) {
            if (obj.message) {
              const entities = adapter.apiServer.getHassStates();
              const params = obj.message;
              const entityId = `${params.entity}.${params.name}`;
              const objectId = params.objectId;
              const entity = entities.find((e) => e.entity_id === entityId);
              if (entity) {
                if (entity.isManual) {
                  if (entity.context.id === objectId) {
                    adapter.sendTo(obj.from, obj.command, "", obj.callback);
                  } else {
                    adapter.sendTo(obj.from, obj.command, "labelDuplicateId", obj.callback);
                  }
                } else {
                  adapter.sendTo(obj.from, obj.command, "labelOverwriteAutoEntity", obj.callback);
                }
              } else {
                adapter.sendTo(obj.from, obj.command, "", obj.callback);
              }
            } else {
              adapter.sendTo(obj.from, obj.command, "Internal error - Message null", obj.callback);
            }
          }
        } else {
          answer((0, import_agentApi.unknownCommand)(obj.command));
        }
      }
    })
  );
  return adapter;
}
async function initWebServer(settings) {
  const server = {
    app: (0, import_express.default)(),
    server: null,
    api: null,
    io: null,
    settings
  };
  settings.port = parseInt(String(settings.port), 10);
  if (settings.port) {
    if (settings.secure && !adapter.config.certificates) {
      return null;
    }
    try {
      const webserver = new import_webserver.WebServer({ app: server.app, adapter, secure: settings.secure });
      server.server = await webserver.init();
    } catch (err) {
      adapter.log.error(`Cannot create web-server: ${String(err)}`);
      if (adapter.terminate) {
        adapter.terminate(utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
      } else {
        process.exit(utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
      }
      return;
    }
    if (!server.server) {
      adapter.log.error(`Cannot create web-server`);
      if (adapter.terminate) {
        adapter.terminate(utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
      } else {
        process.exit(utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
      }
      return;
    }
    server.server.__server = server;
  } else {
    adapter.log.error("port missing");
    if (adapter.terminate) {
      adapter.terminate(utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
    } else {
      process.exit(utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
    }
  }
  if (server.server) {
    let serverListening = false;
    let serverPort = settings.port;
    server.server.on("error", (e) => {
      var _a;
      if (e.toString().includes("EACCES") && serverPort <= 1024) {
        adapter.log.error(
          `node.js process has no rights to start server on the port ${serverPort}.
Do you know that on linux you need special permissions for ports under 1024?
You can call in shell following scrip to allow it for node.js: "iobroker fix"`
        );
      } else {
        adapter.log.error(`Cannot start server on ${(_a = settings.bind) != null ? _a : "0.0.0.0"}:${serverPort}: ${String(e)}`);
      }
      if (!serverListening) {
        if (adapter.terminate) {
          adapter.terminate(utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
        } else {
          process.exit(utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
        }
      }
    });
    adapter.getPort(
      settings.port,
      !settings.bind || settings.bind === "0.0.0.0" ? void 0 : settings.bind,
      (port) => {
        if (port !== settings.port && !adapter.config.findNextPort) {
          adapter.log.error(`port ${settings.port} already in use`);
          if (adapter.terminate) {
            adapter.terminate(utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
          } else {
            process.exit(utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
          }
        }
        serverPort = port;
        server.server.listen(
          port,
          !settings.bind || settings.bind === "0.0.0.0" ? void 0 : settings.bind,
          () => {
            serverListening = true;
            adapter.log.info(`http${settings.secure ? "s" : ""} server listening on port ${port}`);
          }
        );
      }
    );
  }
  if (server.server) {
    return server;
  }
  return null;
}
async function main(adp) {
  var _a, _b;
  if (adp.config.secure) {
    adp.subscribeForeignObjects("system.group.*");
    adp.subscribeForeignObjects("system.user.*");
    const [certificates, leConfig] = await adp.getCertificatesAsync();
    adp.config.certificates = certificates;
    adp.config.leConfig = leConfig;
    adp.webServer = (_a = await initWebServer(adp.config)) != null ? _a : null;
    if (adp.webServer) {
      adp.apiServer = new import_server.default({
        adapter: adp,
        server: adp.webServer.server,
        app: adp.webServer.app,
        words
      });
    }
  } else {
    adp.webServer = (_b = await initWebServer(adp.config)) != null ? _b : null;
    if (adp.webServer) {
      adp.apiServer = new import_server.default({
        adapter: adp,
        server: adp.webServer.server,
        app: adp.webServer.app,
        words
      });
    }
  }
}
if (require.main === module) {
  startAdapter();
} else {
  module.exports = startAdapter;
}
//# sourceMappingURL=main.js.map
