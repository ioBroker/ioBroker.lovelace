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
var agentApi_exports = {};
__export(agentApi_exports, {
  AGENT_COMMANDS: () => AGENT_COMMANDS,
  DEFAULT_ENTITIES: () => DEFAULT_ENTITIES,
  HELP: () => HELP,
  MAX_ENTITIES: () => MAX_ENTITIES,
  agentGetCardTypes: () => agentGetCardTypes,
  agentGetDashboardConfig: () => agentGetDashboardConfig,
  agentGetDashboards: () => agentGetDashboards,
  agentGetEntities: () => agentGetEntities,
  agentHelp: () => agentHelp,
  agentSetDashboardConfig: () => agentSetDashboardConfig,
  unknownCommand: () => unknownCommand
});
module.exports = __toCommonJS(agentApi_exports);
var import_health = require("./health");
var import_screenApi = require("./screenApi");
const AGENT_COMMANDS = [
  { command: "help", write: false },
  { command: "getEntities", write: false },
  { command: "getDashboards", write: false },
  { command: "getDashboardConfig", write: false },
  { command: "setDashboardConfig", write: true },
  { command: "getCardTypes", write: false },
  { command: "getStateUsages", write: false },
  { command: "getHealth", write: false },
  { command: "getScreens", write: false, standard: "screen.getScreens" },
  { command: "show", write: true, standard: "screen.show" },
  { command: "hide", write: true, standard: "screen.hide" },
  { command: "ask", write: true, standard: "screen.ask" },
  { command: "getLists", write: false, standard: "list.getLists" },
  { command: "getItems", write: false, standard: "list.getItems" },
  { command: "addItem", write: true, standard: "list.addItem" },
  { command: "updateItem", write: true, standard: "list.updateItem" },
  { command: "completeItem", write: true, standard: "list.completeItem" },
  { command: "removeItem", write: true, standard: "list.removeItem" },
  { command: "send", write: true }
];
const MAX_ENTITIES = 500;
const DEFAULT_ENTITIES = 100;
const HELP = `ioBroker.lovelace shows ioBroker devices in the Home Assistant Lovelace UI: it converts
ioBroker objects into Home Assistant entities (${"`light.living_room_lamp`"}, ${"`sensor.outside_temperature`"}, ...),
serves the frontend on its own web server and writes a service call of the UI back into the ioBroker states. The
dashboards (views, cards, badges) are stored in this instance, not in a file.

An entity is the name the UI uses for one ioBroker device; a card is written with its ${"`entity_id`"}, never with an
ioBroker state ID. An agent that should change the UI therefore reads the entity_ids with ${"`getEntities`"} first.

Commands (sendTo lovelace.0):
- help {}: this text and the list of all commands.
- getEntities {search?, domain?, room?, function?, id?, attributes?, limit?, offset?}: the entities of the UI:
  {entities: [{id, name, domain, state, room?, function?, deviceClass?, unit?, iobId?, device?, iobType?, manual}],
  total, returned, offset, domains: {<domain>: <number>}}. id = the entity_id a card needs, name = the friendly
  name. search: matches the entity_id, the name and the ioBroker ID, without case. domain: only this domain
  (light, switch, sensor, climate, media_player, cover, ...). room / function: the ioBroker room or function the
  entity was detected in, by name without case. id: an ioBroker state ID - answers the entities built from it
  ("which entity is this datapoint?"). attributes: true adds the attributes of each entity and the ioBroker state
  behind each. limit: ${DEFAULT_ENTITIES} by default, at most ${MAX_ENTITIES}; offset: skip this many. domains
  counts all entities that match the other filters, so one call shows what the house has.
- getDashboards {}: every dashboard: {dashboards: [{id, name, main, views: [{path?, title?, cards, badges}]}]}.
  id is the url_path and is what the other dashboard commands take; main: true marks the dashboard a browser
  opens by default.
- getDashboardConfig {dashboard?}: the stored configuration of a dashboard as the frontend uses it:
  {dashboard, name, config: {views: [{title?, path?, cards: [...]}]}}. Without ${"`dashboard`"} the main one.
- setDashboardConfig {dashboard?, config} (changes the UI): stores the configuration and shows it in every open
  browser at once: {ok: true, views, cards, unknownEntities: [ids]}. config must be the whole configuration
  ({views: [...]}), so read it with getDashboardConfig, change it and send it back. unknownEntities names the
  entity_ids in the configuration that this adapter does not serve - a card with one of them stays empty.
  Errors: {error, reason} (BAD_REQUEST for a configuration that is not {views: [...]}).
- getCardTypes {}: the custom cards installed in this instance (type ${"`custom:<name>`"} in a card):
  {cards: [{type, file, version?}]}. The cards of the Home Assistant frontend itself are always there and are
  not listed.
- getStateUsages {ids?}: where the given ioBroker states are used, for the object browser of the admin.
- getHealth {}: what is wrong right now, for the system health of the admin: dashboards that show entities
  which do not exist, a history instance that is gone or disabled.
- send {message, title?} (reaches the user): a notification in the drawer of the frontend.

Every open browser is a screen (family ${"`screen`"} of the catalog): something can be shown on it for a while and
a question can be asked on it. A browser is a screen only while it is open.
- getScreens {} (screen.getScreens): the browsers: {screens: [{id, name, room?, online, kinds, views}]}. name is
  the name of its ioBroker object, which the user can change; kinds are the kinds of ${"`show`"} it can do, views
  the names ${'`show {kind: "view"}`'} takes.
- show {screen?, room?, kind, ..., seconds?, title?} (changes what the user sees, screen.show): shows something
  over what the browser shows: {ok: true, kind, screens: [names]}. kind and what it needs: text {text} (a
  notification at the bottom), view {view} (the browser goes to that view and stays there), image {image} (a data
  URL, an http(s) URL or {data, contentType}), url {url} (a web page in a frame), camera {camera} (the live
  picture of a camera entity of this instance). seconds: how long, ${import_screenApi.DEFAULT_SHOW_SECONDS} by default, 0 = until
  hide. Without screen and room every open browser. Errors: NOT_CONNECTED (no browser open), NOT_FOUND,
  AMBIGUOUS (with candidates), NOT_SUPPORTED (this kind, e.g. a camera of another adapter - send its picture as
  image instead), BAD_REQUEST.
- hide {screen?} (screen.hide): closes what show put over the browser. A notification goes away by itself and a
  view the browser went to stays, there is nothing to hide there.
- ask {text, answers, screen?, title?, timeoutSec?} (asks the user, screen.ask): a question with a button per
  answer, and waits for the tap: {answer, index} or {timeout: true}. answers: ${import_screenApi.MAX_ASK_ANSWERS} at most, the
  first one is the button the user is expected to take. timeoutSec: ${import_screenApi.DEFAULT_ASK_SECONDS} by default. The
  question is asked on one browser - with several open ones name it in screen, otherwise the answer is
  AMBIGUOUS with their names.

The to-do lists of the UI are shopping and to-do lists (family ${"`list`"} of the catalog). The shopping list
(${"`todo.shoppinglist`"}) is always there and is the one meant without ${"`list`"}; ${"`list`"} takes the id or the name
of a list. A change shows in every open browser at once.
- getLists {} (list.getLists): {lists: [{id, name, open, default?}]}. open counts the items that are not done.
- getItems {list?, done?} (list.getItems): {list: {id, name}, items: [{id, text, done, due?, allDay?,
  description?}], open, done}. due in ms since 1970, allDay for a day without a time. done: true or false answers
  only those items.
- addItem {list?, text, due?, description?} (changes the list, list.addItem): {ok: true, list, item}. One item
  per call. A text that is on the list and not done is not added twice: the answer then carries existed: true.
  due: ms since 1970 or ISO 8601 text, YYYY-MM-DD for a day.
- updateItem {list?, id, text?, due?, description?, done?} (changes the list, list.updateItem): changes the item
  with this id (from getItems). text is the new text. due: null removes the due date, done: false puts a done
  item back on the list.
- completeItem {list?, id | text} (changes the list, list.completeItem): ticks the item off; it stays on the
  list as done. text names the item without case, and a part of it is enough when only one item fits.
- removeItem {list?, id | text} (deletes, list.removeItem): takes the item off the list for good. {list?, done:
  true} takes off every item that is done.
  Errors of these commands: NOT_FOUND (no such list or item, with candidates), AMBIGUOUS (several items fit, with
  candidates), BAD_REQUEST.

Writing a card:
- The cards are the ones of the Home Assistant Lovelace UI (type: entities, tile, thermostat, light, gauge,
  history-graph, picture-elements, grid, vertical-stack, ...), written as JSON here, as YAML in the UI.
- Take the entity_ids from getEntities and nothing else: an ID that this adapter does not serve stays an empty
  card. setDashboardConfig answers unknownEntities for exactly that.
- A view needs no path; a card needs at least its ${"`type`"}. ${"`title`"} of a view is the name of its tab.

How to talk to the user:
- Name entities by their friendly name and say which room they are in, not by their entity_id.
- The UI of the user is theirs: setDashboardConfig, show, hide, ask and send change what they see. Only on their explicit
  request, and for setDashboardConfig show what the dashboard will look like (views and cards) first. The
  configuration that was stored before is gone - read it with getDashboardConfig and keep it, so a change can be
  taken back.
- "I bought the milk" is completeItem, not removeItem: removeItem deletes, so only when the user asks to
  delete or to tidy up the list. Say which list an item went to when there are several.
- A device that is missing in getEntities is usually not detected by the type-detector or not enabled for this
  instance: that is a question for the settings of the instance, not for a card.`;
function agentHelp() {
  return { help: HELP, commands: AGENT_COMMANDS };
}
function unknownCommand(command) {
  return {
    error: `Unknown command: ${command}`,
    reason: "NOT_SUPPORTED",
    commands: AGENT_COMMANDS.map((c) => c.command)
  };
}
function textOf(value) {
  return typeof value === "string" ? value.trim() : "";
}
function nameFits(value, wanted) {
  return !!value && value.toLowerCase().includes(wanted);
}
function idsOf(ids) {
  if (!ids) {
    return "";
  }
  if (ids.getId && ids.setId && ids.getId !== ids.setId) {
    return `${ids.getId} / ${ids.setId}`;
  }
  return ids.getId || ids.setId || "";
}
function entityInfo(entity, withAttributes) {
  const context = entity.context || {};
  const attributes = entity.attributes || {};
  const info = {
    id: entity.entity_id,
    name: typeof attributes.friendly_name === "string" ? attributes.friendly_name : entity.entity_id,
    domain: entity.entity_id.split(".")[0],
    state: entity.state,
    manual: !!entity.isManual
  };
  if (context.room) {
    info.room = context.room;
  }
  if (context.func) {
    info.function = context.func;
  }
  if (typeof attributes.device_class === "string") {
    info.deviceClass = attributes.device_class;
  }
  if (typeof attributes.unit_of_measurement === "string") {
    info.unit = attributes.unit_of_measurement;
  }
  const stateIds = idsOf(context.STATE);
  if (stateIds) {
    info.iobId = stateIds;
  }
  if (context.deviceId) {
    info.device = context.deviceId;
  }
  if (context.iobType) {
    info.iobType = context.iobType;
  }
  if (withAttributes) {
    const list = {};
    for (const attribute of context.ATTRIBUTES || []) {
      list[attribute.attribute] = idsOf(attribute);
    }
    for (const [key, value] of Object.entries(attributes)) {
      if (!(key in list)) {
        list[key] = typeof value === "string" ? value : JSON.stringify(value);
      }
    }
    info.attributes = list;
  }
  return info;
}
function usesIobId(entity, iobId) {
  var _a, _b;
  const context = entity.context || {};
  if (context.id === iobId || context.deviceId === iobId) {
    return true;
  }
  if (((_a = context.STATE) == null ? void 0 : _a.getId) === iobId || ((_b = context.STATE) == null ? void 0 : _b.setId) === iobId) {
    return true;
  }
  return (context.ATTRIBUTES || []).some((a) => a.getId === iobId || a.setId === iobId);
}
function agentGetEntities(message, entities) {
  var _a, _b, _c, _d;
  const params = message && typeof message === "object" ? message : {};
  const search = textOf(params.search).toLowerCase();
  const domain = textOf(params.domain).toLowerCase();
  const room = textOf(params.room).toLowerCase();
  const func = textOf(params.function).toLowerCase();
  const iobId = textOf(params.id);
  const withAttributes = params.attributes === true;
  const limit = Math.min(
    MAX_ENTITIES,
    Math.max(1, typeof params.limit === "number" && params.limit > 0 ? Math.floor(params.limit) : DEFAULT_ENTITIES)
  );
  const offset = Math.max(0, typeof params.offset === "number" ? Math.floor(params.offset) : 0);
  const matching = [];
  const domains = {};
  for (const candidate of entities) {
    if (!(candidate == null ? void 0 : candidate.entity_id)) {
      continue;
    }
    const entityDomain = candidate.entity_id.split(".")[0];
    if (domain && entityDomain !== domain) {
      continue;
    }
    if (room && !nameFits((_a = candidate.context) == null ? void 0 : _a.room, room)) {
      continue;
    }
    if (func && !nameFits((_b = candidate.context) == null ? void 0 : _b.func, func)) {
      continue;
    }
    if (iobId && !usesIobId(candidate, iobId)) {
      continue;
    }
    if (search) {
      const name = typeof ((_c = candidate.attributes) == null ? void 0 : _c.friendly_name) === "string" ? candidate.attributes.friendly_name : "";
      const haystack = `${candidate.entity_id} ${name} ${((_d = candidate.context) == null ? void 0 : _d.id) || ""}`.toLowerCase();
      if (!haystack.includes(search)) {
        continue;
      }
    }
    matching.push(candidate);
    domains[entityDomain] = (domains[entityDomain] || 0) + 1;
  }
  matching.sort((a, b) => a.entity_id.localeCompare(b.entity_id));
  const page = matching.slice(offset, offset + limit);
  return {
    entities: page.map((entity) => entityInfo(entity, withAttributes)),
    total: matching.length,
    returned: page.length,
    offset,
    domains
  };
}
const NESTED_CARD_KEYS = ["cards", "sections", "elements", "card"];
function countCards(node) {
  if (Array.isArray(node)) {
    return node.reduce((sum, value) => sum + countCards(value), 0);
  }
  if (!node || typeof node !== "object") {
    return 0;
  }
  const card = node;
  let count = card.type !== void 0 ? 1 : 0;
  for (const key of NESTED_CARD_KEYS) {
    count += countCards(card[key]);
  }
  return count;
}
function agentGetDashboards(dashboards) {
  return {
    dashboards: dashboards.map((dashboard) => {
      const config = dashboard.config || {};
      const views = Array.isArray(config.views) ? config.views : [];
      return {
        id: dashboard.id,
        name: dashboard.name,
        main: dashboard.main,
        views: views.map((raw) => {
          const view = raw || {};
          const info = {
            cards: countCards(view.cards) + countCards(view.sections),
            badges: Array.isArray(view.badges) ? view.badges.length : 0
          };
          if (typeof view.path === "string") {
            info.path = view.path;
          }
          if (typeof view.title === "string") {
            info.title = view.title;
          }
          return info;
        })
      };
    })
  };
}
function dashboardOf(message, dashboards) {
  const params = message && typeof message === "object" ? message : {};
  const wanted = textOf(params.dashboard);
  if (!wanted) {
    return dashboards.find((d) => d.main) || dashboards[0];
  }
  const lower = wanted.toLowerCase();
  return dashboards.find((d) => d.id === wanted) || dashboards.find((d) => d.id.toLowerCase() === lower || d.name.toLowerCase() === lower);
}
function agentGetDashboardConfig(message, dashboards) {
  const dashboard = dashboardOf(message, dashboards);
  if (!dashboard) {
    return {
      error: "No such dashboard",
      reason: "NOT_FOUND",
      candidates: dashboards.map((d) => d.id)
    };
  }
  return { dashboard: dashboard.id, name: dashboard.name, config: dashboard.config || { views: [] } };
}
async function agentSetDashboardConfig(message, context) {
  const params = message && typeof message === "object" ? message : {};
  const config = params.config;
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return { error: "config must be the whole dashboard configuration, {views: [...]}", reason: "BAD_REQUEST" };
  }
  const views = config.views;
  if (!Array.isArray(views)) {
    return { error: "config.views must be an array of views", reason: "BAD_REQUEST" };
  }
  if (views.some((view) => !view || typeof view !== "object" || Array.isArray(view))) {
    return { error: "every view must be an object", reason: "BAD_REQUEST" };
  }
  const dashboards = context.dashboards();
  const dashboard = dashboardOf(message, dashboards);
  if (!dashboard) {
    return { error: "No such dashboard", reason: "NOT_FOUND", candidates: dashboards.map((d) => d.id) };
  }
  const known = /* @__PURE__ */ new Set();
  for (const entity of context.entities()) {
    if (entity == null ? void 0 : entity.entity_id) {
      known.add(entity.entity_id);
    }
  }
  const named = /* @__PURE__ */ new Set();
  (0, import_health.collectNamedEntityIds)(config, named);
  const missing = [...named].filter((id) => !known.has(id));
  await context.setDashboardConfig(config, dashboard.id);
  return {
    ok: true,
    dashboard: dashboard.id,
    views: views.length,
    cards: countCards(views),
    unknownEntities: missing.sort()
  };
}
async function agentGetCardTypes(context) {
  const entries = await context.listCards();
  return {
    cards: entries.filter((entry) => !entry.isDir && entry.file.endsWith(".js")).map((entry) => ({
      type: `custom:${entry.file.replace(/\.js$/, "")}`,
      file: entry.file,
      ...entry.version ? { version: entry.version } : {}
    })).sort((a, b) => a.type.localeCompare(b.type))
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  AGENT_COMMANDS,
  DEFAULT_ENTITIES,
  HELP,
  MAX_ENTITIES,
  agentGetCardTypes,
  agentGetDashboardConfig,
  agentGetDashboards,
  agentGetEntities,
  agentHelp,
  agentSetDashboardConfig,
  unknownCommand
});
//# sourceMappingURL=agentApi.js.map
