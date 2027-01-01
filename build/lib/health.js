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
var health_exports = {};
__export(health_exports, {
  collectHealth: () => collectHealth,
  collectNamedEntityIds: () => collectNamedEntityIds,
  dashboardFindings: () => dashboardFindings,
  historyFinding: () => historyFinding,
  unknownEntitiesOf: () => unknownEntitiesOf
});
module.exports = __toCommonJS(health_exports);
const MAX_FINDINGS = 20;
const MAX_LIST_LENGTH = 330;
const TEXTS = {
  unknownEntitiesTitle: {
    en: "Dashboards that show entities which do not exist",
    de: "Dashboards, die Entit\xE4ten zeigen, die es nicht gibt",
    ru: "\u041F\u0430\u043D\u0435\u043B\u0438, \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u044E\u0449\u0438\u0435 \u043D\u0435\u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u0435 \u043E\u0431\u044A\u0435\u043A\u0442\u044B",
    pt: "Pain\xE9is que mostram entidades que n\xE3o existem",
    nl: "Dashboards die entiteiten tonen die niet bestaan",
    fr: "Tableaux de bord affichant des entit\xE9s qui n'existent pas",
    it: "Dashboard che mostrano entit\xE0 inesistenti",
    es: "Paneles que muestran entidades que no existen",
    pl: "Pulpity pokazuj\u0105ce encje, kt\xF3re nie istniej\u0105",
    uk: "\u041F\u0430\u043D\u0435\u043B\u0456, \u0449\u043E \u043F\u043E\u043A\u0430\u0437\u0443\u044E\u0442\u044C \u0441\u0443\u0442\u043D\u043E\u0441\u0442\u0456, \u044F\u043A\u0438\u0445 \u043D\u0435 \u0456\u0441\u043D\u0443\u0454",
    "zh-cn": "\u663E\u793A\u4E86\u4E0D\u5B58\u5728\u7684\u5B9E\u4F53\u7684\u4EEA\u8868\u677F"
  },
  unknownEntities: {
    en: 'Dashboard "%name" shows entities that do not exist (%count): %list',
    de: 'Das Dashboard "%name" zeigt Entit\xE4ten, die es nicht gibt (%count): %list',
    ru: '\u041F\u0430\u043D\u0435\u043B\u044C "%name" \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0435\u0442 \u043D\u0435\u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u0435 \u043E\u0431\u044A\u0435\u043A\u0442\u044B (%count): %list',
    pt: 'O painel "%name" mostra entidades que n\xE3o existem (%count): %list',
    nl: 'Dashboard "%name" toont entiteiten die niet bestaan (%count): %list',
    fr: `Le tableau de bord "%name" affiche des entit\xE9s qui n'existent pas (%count) : %list`,
    it: 'La dashboard "%name" mostra entit\xE0 inesistenti (%count): %list',
    es: 'El panel "%name" muestra entidades que no existen (%count): %list',
    pl: 'Pulpit "%name" pokazuje encje, kt\xF3re nie istniej\u0105 (%count): %list',
    uk: '\u041F\u0430\u043D\u0435\u043B\u044C "%name" \u043F\u043E\u043A\u0430\u0437\u0443\u0454 \u0441\u0443\u0442\u043D\u043E\u0441\u0442\u0456, \u044F\u043A\u0438\u0445 \u043D\u0435 \u0456\u0441\u043D\u0443\u0454 (%count): %list',
    "zh-cn": '\u4EEA\u8868\u677F"%name"\u663E\u793A\u4E86\u4E0D\u5B58\u5728\u7684\u5B9E\u4F53\uFF08%count\uFF09\uFF1A%list'
  },
  historyTitle: {
    en: "Instance for the history is missing or disabled",
    de: "Instanz f\xFCr den Verlauf fehlt oder ist deaktiviert",
    ru: "\u042D\u043A\u0437\u0435\u043C\u043F\u043B\u044F\u0440 \u0434\u043B\u044F \u0438\u0441\u0442\u043E\u0440\u0438\u0438 \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u0438\u043B\u0438 \u043E\u0442\u043A\u043B\u044E\u0447\u0451\u043D",
    pt: "A inst\xE2ncia do hist\xF3rico est\xE1 em falta ou desativada",
    nl: "Instantie voor de geschiedenis ontbreekt of is uitgeschakeld",
    fr: "L'instance de l'historique est absente ou d\xE9sactiv\xE9e",
    it: "L'istanza per la cronologia manca o \xE8 disattivata",
    es: "La instancia del historial falta o est\xE1 desactivada",
    pl: "Instancja historii nie istnieje lub jest wy\u0142\u0105czona",
    uk: "\u0415\u043A\u0437\u0435\u043C\u043F\u043B\u044F\u0440 \u0434\u043B\u044F \u0456\u0441\u0442\u043E\u0440\u0456\u0457 \u0432\u0456\u0434\u0441\u0443\u0442\u043D\u0456\u0439 \u0430\u0431\u043E \u0432\u0438\u043C\u043A\u043D\u0435\u043D\u0438\u0439",
    "zh-cn": "\u5386\u53F2\u8BB0\u5F55\u5B9E\u4F8B\u4E0D\u5B58\u5728\u6216\u5DF2\u505C\u7528"
  },
  historyMissing: {
    en: "The instance %name is selected for the history, but it does not exist.",
    de: "F\xFCr den Verlauf ist die Instanz %name gew\xE4hlt, aber es gibt sie nicht.",
    ru: "\u0414\u043B\u044F \u0438\u0441\u0442\u043E\u0440\u0438\u0438 \u0432\u044B\u0431\u0440\u0430\u043D \u044D\u043A\u0437\u0435\u043C\u043F\u043B\u044F\u0440 %name, \u043D\u043E \u0435\u0433\u043E \u043D\u0435 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u0435\u0442.",
    pt: "A inst\xE2ncia %name est\xE1 selecionada para o hist\xF3rico, mas n\xE3o existe.",
    nl: "Voor de geschiedenis is de instantie %name gekozen, maar die bestaat niet.",
    fr: "L'instance %name est s\xE9lectionn\xE9e pour l'historique, mais elle n'existe pas.",
    it: "Per la cronologia \xE8 selezionata l'istanza %name, ma non esiste.",
    es: "La instancia %name est\xE1 seleccionada para el historial, pero no existe.",
    pl: "Dla historii wybrano instancj\u0119 %name, ale ona nie istnieje.",
    uk: "\u0414\u043B\u044F \u0456\u0441\u0442\u043E\u0440\u0456\u0457 \u0432\u0438\u0431\u0440\u0430\u043D\u043E \u0435\u043A\u0437\u0435\u043C\u043F\u043B\u044F\u0440 %name, \u0430\u043B\u0435 \u0439\u043E\u0433\u043E \u043D\u0435 \u0456\u0441\u043D\u0443\u0454.",
    "zh-cn": "\u5386\u53F2\u8BB0\u5F55\u9009\u62E9\u4E86\u5B9E\u4F8B %name\uFF0C\u4F46\u8BE5\u5B9E\u4F8B\u4E0D\u5B58\u5728\u3002"
  },
  historyDisabled: {
    en: "The instance %name is selected for the history, but it is disabled.",
    de: "F\xFCr den Verlauf ist die Instanz %name gew\xE4hlt, aber sie ist deaktiviert.",
    ru: "\u0414\u043B\u044F \u0438\u0441\u0442\u043E\u0440\u0438\u0438 \u0432\u044B\u0431\u0440\u0430\u043D \u044D\u043A\u0437\u0435\u043C\u043F\u043B\u044F\u0440 %name, \u043D\u043E \u043E\u043D \u043E\u0442\u043A\u043B\u044E\u0447\u0451\u043D.",
    pt: "A inst\xE2ncia %name est\xE1 selecionada para o hist\xF3rico, mas est\xE1 desativada.",
    nl: "Voor de geschiedenis is de instantie %name gekozen, maar die is uitgeschakeld.",
    fr: "L'instance %name est s\xE9lectionn\xE9e pour l'historique, mais elle est d\xE9sactiv\xE9e.",
    it: "Per la cronologia \xE8 selezionata l'istanza %name, ma \xE8 disattivata.",
    es: "La instancia %name est\xE1 seleccionada para el historial, pero est\xE1 desactivada.",
    pl: "Dla historii wybrano instancj\u0119 %name, ale jest ona wy\u0142\u0105czona.",
    uk: "\u0414\u043B\u044F \u0456\u0441\u0442\u043E\u0440\u0456\u0457 \u0432\u0438\u0431\u0440\u0430\u043D\u043E \u0435\u043A\u0437\u0435\u043C\u043F\u043B\u044F\u0440 %name, \u0430\u043B\u0435 \u0439\u043E\u0433\u043E \u0432\u0438\u043C\u043A\u043D\u0435\u043D\u043E.",
    "zh-cn": "\u5386\u53F2\u8BB0\u5F55\u9009\u62E9\u4E86\u5B9E\u4F8B %name\uFF0C\u4F46\u8BE5\u5B9E\u4F8B\u5DF2\u505C\u7528\u3002"
  },
  historyEffect: {
    en: "History graphs, the logbook, statistics and the energy dashboard stay empty.",
    de: "Verlaufsdiagramme, Logbuch, Statistiken und das Energie-Dashboard bleiben leer.",
    ru: "\u0413\u0440\u0430\u0444\u0438\u043A\u0438 \u0438\u0441\u0442\u043E\u0440\u0438\u0438, \u0436\u0443\u0440\u043D\u0430\u043B, \u0441\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430 \u0438 \u043F\u0430\u043D\u0435\u043B\u044C \u044D\u043D\u0435\u0440\u0433\u0438\u0438 \u043E\u0441\u0442\u0430\u044E\u0442\u0441\u044F \u043F\u0443\u0441\u0442\u044B\u043C\u0438.",
    pt: "Os gr\xE1ficos de hist\xF3rico, o di\xE1rio, as estat\xEDsticas e o painel de energia ficam vazios.",
    nl: "Geschiedenisgrafieken, het logboek, statistieken en het energiedashboard blijven leeg.",
    fr: "Les graphiques d'historique, le journal, les statistiques et le tableau de bord \xE9nergie restent vides.",
    it: "I grafici della cronologia, il registro, le statistiche e la dashboard energia restano vuoti.",
    es: "Los gr\xE1ficos del historial, el registro, las estad\xEDsticas y el panel de energ\xEDa quedan vac\xEDos.",
    pl: "Wykresy historii, dziennik, statystyki i pulpit energii pozostaj\u0105 puste.",
    uk: "\u0413\u0440\u0430\u0444\u0456\u043A\u0438 \u0456\u0441\u0442\u043E\u0440\u0456\u0457, \u0436\u0443\u0440\u043D\u0430\u043B, \u0441\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430 \u0442\u0430 \u043F\u0430\u043D\u0435\u043B\u044C \u0435\u043D\u0435\u0440\u0433\u0456\u0457 \u0437\u0430\u043B\u0438\u0448\u0430\u044E\u0442\u044C\u0441\u044F \u043F\u043E\u0440\u043E\u0436\u043D\u0456\u043C\u0438.",
    "zh-cn": "\u5386\u53F2\u56FE\u8868\u3001\u65E5\u5FD7\u3001\u7EDF\u8BA1\u548C\u80FD\u6E90\u4EEA\u8868\u677F\u5C06\u4FDD\u6301\u4E3A\u7A7A\u3002"
  }
};
function fill(texts, values) {
  const result = {};
  for (const [lang, text] of Object.entries(texts)) {
    result[lang] = text.replace(
      /%([a-z]+)/g,
      (match, key) => key in values ? String(values[key]) : match
    );
  }
  return result;
}
const ENTITY_KEYS = /* @__PURE__ */ new Set(["entity", "entity_id", "camera_image", "image_entity"]);
const ENTITY_ID_REG_EX = /^[a-z][a-z0-9_]*\.[\p{L}\p{N}_]+$/u;
function addEntityIds(value, found) {
  if (typeof value === "string") {
    for (const part of value.split(",")) {
      const id = part.trim();
      if (ENTITY_ID_REG_EX.test(id)) {
        found.add(id);
      }
    }
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string") {
        addEntityIds(item, found);
      }
    }
  }
}
function collectNamedEntityIds(node, found) {
  if (Array.isArray(node)) {
    for (const value of node) {
      collectNamedEntityIds(value, found);
    }
    return;
  }
  if (!node || typeof node !== "object") {
    return;
  }
  const object = node;
  for (const [key, value] of Object.entries(object)) {
    if (key === "filter" && object.type === "custom:auto-entities") {
      continue;
    }
    if (ENTITY_KEYS.has(key) || key === "entities") {
      addEntityIds(value, found);
    }
    collectNamedEntityIds(value, found);
  }
}
function viewLabel(view, index) {
  for (const key of ["title", "path"]) {
    const value = view[key];
    if (typeof value === "string" && value) {
      return value;
    }
  }
  return `#${index + 1}`;
}
function viewAddress(view, index) {
  const path = view.path;
  return typeof path === "string" && path && encodeURI(path) === encodeURIComponent(path) ? encodeURIComponent(path) : String(index);
}
function unknownEntitiesOf(config, known) {
  const result = /* @__PURE__ */ new Map();
  const root = config && typeof config === "object" && !Array.isArray(config) ? config : {};
  const add = (node, where) => {
    const found = /* @__PURE__ */ new Set();
    collectNamedEntityIds(node, found);
    for (const id of found) {
      if (!known.has(id) && !result.has(id)) {
        result.set(id, where);
      }
    }
  };
  const views = Array.isArray(root.views) ? root.views : [];
  views.forEach((view, index) => {
    if (view && typeof view === "object") {
      const object = view;
      add(view, { label: viewLabel(object, index), address: viewAddress(object, index) });
    }
  });
  const rest = { ...root };
  delete rest.views;
  add(rest, { label: "", address: "" });
  return result;
}
function dashboardFindings(dashboards, known) {
  var _a;
  const findings = [];
  for (const dashboard of dashboards) {
    const unknown = unknownEntitiesOf(dashboard == null ? void 0 : dashboard.config, known);
    if (!unknown.size) {
      continue;
    }
    const parts = [];
    let length = 0;
    for (const [id, view] of unknown) {
      const part = view.label ? `${id} (${view.label})` : id;
      if (parts.length && length + part.length > MAX_LIST_LENGTH) {
        break;
      }
      parts.push(part);
      length += part.length + 2;
    }
    const first = (_a = [...unknown.values()].find((view) => view.address)) == null ? void 0 : _a.address;
    const left = unknown.size - parts.length;
    const list = parts.join(", ") + (left > 0 ? `, \u2026 (+${left})` : "");
    findings.push({
      count: unknown.size,
      finding: {
        check: "unknownEntities",
        severity: "warning",
        lens: "config",
        subject: dashboard.id,
        title: TEXTS.unknownEntitiesTitle,
        message: fill(TEXTS.unknownEntities, { name: dashboard.name, count: unknown.size, list }),
        // the placeholders of common.localLinks: admin opens the dashboard, at the first view that shows
        // such an entity (the one the message names first)
        link: `%protocol%://%ip%:%port%/${[encodeURI(dashboard.id), first].filter(Boolean).join("/")}`
      }
    });
  }
  return findings.sort((a, b) => b.count - a.count).map((entry) => entry.finding);
}
async function historyFinding(history, getObject) {
  var _a;
  if (!history || typeof history !== "string") {
    return void 0;
  }
  let instance;
  try {
    instance = await getObject(`system.adapter.${history}`);
  } catch {
    return void 0;
  }
  let problem;
  if (!instance) {
    problem = TEXTS.historyMissing;
  } else if (((_a = instance.common) == null ? void 0 : _a.enabled) === false) {
    problem = TEXTS.historyDisabled;
  } else {
    return void 0;
  }
  const message = {};
  for (const [lang, text] of Object.entries(fill(problem, { name: history }))) {
    message[lang] = `${text} ${TEXTS.historyEffect[lang]}`;
  }
  return {
    check: "historyInstance",
    severity: "warning",
    lens: "config",
    subject: history,
    title: TEXTS.historyTitle,
    message
  };
}
async function collectHealth(sources) {
  const findings = [];
  const history = await historyFinding(sources.history, sources.getObject);
  if (history) {
    findings.push(history);
  }
  const known = new Set(sources.entityIds);
  if (sources.ready && known.size) {
    findings.push(...dashboardFindings(sources.dashboards, known));
  }
  return findings.slice(0, MAX_FINDINGS);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  collectHealth,
  collectNamedEntityIds,
  dashboardFindings,
  historyFinding,
  unknownEntitiesOf
});
//# sourceMappingURL=health.js.map
