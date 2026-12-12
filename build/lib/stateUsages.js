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
var stateUsages_exports = {};
__export(stateUsages_exports, {
  collectStateUsages: () => collectStateUsages,
  filterStateUsages: () => filterStateUsages,
  getStateUsages: () => getStateUsages
});
module.exports = __toCommonJS(stateUsages_exports);
const ACCESS_ORDER = ["read", "write", "trigger"];
const WORDS = {
  'Entity "%s"': {
    en: 'Entity "%s"',
    de: 'Entit\xE4t "%s"',
    ru: '\u041E\u0431\u044A\u0435\u043A\u0442 "%s"',
    pt: 'Entidade "%s"',
    nl: 'Entiteit "%s"',
    fr: 'Entit\xE9 "%s"',
    it: 'Entit\xE0 "%s"',
    es: 'Entidad "%s"',
    pl: 'Encja "%s"',
    uk: '\u0421\u0443\u0442\u043D\u0456\u0441\u0442\u044C "%s"',
    "zh-cn": '\u5B9E\u4F53 "%s"'
  },
  'Manual entity "%s"': {
    en: 'Manual entity "%s"',
    de: 'Manuelle Entit\xE4t "%s"',
    ru: '\u0421\u043E\u0437\u0434\u0430\u043D\u043D\u044B\u0439 \u0432\u0440\u0443\u0447\u043D\u0443\u044E \u043E\u0431\u044A\u0435\u043A\u0442 "%s"',
    pt: 'Entidade manual "%s"',
    nl: 'Handmatige entiteit "%s"',
    fr: 'Entit\xE9 manuelle "%s"',
    it: 'Entit\xE0 manuale "%s"',
    es: 'Entidad manual "%s"',
    pl: 'R\u0119czna encja "%s"',
    uk: '\u0421\u0442\u0432\u043E\u0440\u0435\u043D\u0430 \u0432\u0440\u0443\u0447\u043D\u0443 \u0441\u0443\u0442\u043D\u0456\u0441\u0442\u044C "%s"',
    "zh-cn": '\u624B\u52A8\u5B9E\u4F53 "%s"'
  },
  State: {
    en: "State",
    de: "Status",
    ru: "\u0421\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435",
    pt: "Estado",
    nl: "Status",
    fr: "\xC9tat",
    it: "Stato",
    es: "Estado",
    pl: "Stan",
    uk: "\u0421\u0442\u0430\u043D",
    "zh-cn": "\u72B6\u6001"
  },
  'Attribute "%s"': {
    en: 'Attribute "%s"',
    de: 'Attribut "%s"',
    ru: '\u0410\u0442\u0440\u0438\u0431\u0443\u0442 "%s"',
    pt: 'Atributo "%s"',
    nl: 'Attribuut "%s"',
    fr: 'Attribut "%s"',
    it: 'Attributo "%s"',
    es: 'Atributo "%s"',
    pl: 'Atrybut "%s"',
    uk: '\u0410\u0442\u0440\u0438\u0431\u0443\u0442 "%s"',
    "zh-cn": '\u5C5E\u6027 "%s"'
  },
  'Service "%s"': {
    en: 'Service "%s"',
    de: 'Dienst "%s"',
    ru: '\u0421\u0435\u0440\u0432\u0438\u0441 "%s"',
    pt: 'Servi\xE7o "%s"',
    nl: 'Service "%s"',
    fr: 'Service "%s"',
    it: 'Servizio "%s"',
    es: 'Servicio "%s"',
    pl: 'Us\u0142uga "%s"',
    uk: '\u0421\u0435\u0440\u0432\u0456\u0441 "%s"',
    "zh-cn": '\u670D\u52A1 "%s"'
  },
  "Further state": {
    en: "Further state",
    de: "Weiterer Status",
    ru: "\u0414\u0440\u0443\u0433\u043E\u0435 \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435",
    pt: "Outro estado",
    nl: "Overige status",
    fr: "Autre \xE9tat",
    it: "Altro stato",
    es: "Otro estado",
    pl: "Inny stan",
    uk: "\u0406\u043D\u0448\u0438\u0439 \u0441\u0442\u0430\u043D",
    "zh-cn": "\u5176\u4ED6\u72B6\u6001"
  }
};
function translate(word, lang, arg) {
  const texts = WORDS[word];
  const text = lang && texts[lang] || texts.en;
  return arg === void 0 ? text : text.replace("%s", arg);
}
function collectStateUsages(options) {
  const { namespace, lang } = options;
  const instanceObjectId = `system.adapter.${namespace}`;
  const instanceLink = `#tab-instances/config/${instanceObjectId}`;
  const result = [];
  const byPlace = /* @__PURE__ */ new Map();
  const add = (id, access, where, objectId, link) => {
    if (!id || typeof id !== "string") {
      return;
    }
    const key = JSON.stringify([id, ...where]);
    const existing = byPlace.get(key);
    if (existing) {
      existing.access = ACCESS_ORDER.filter((item) => {
        var _a;
        return ((_a = existing.access) == null ? void 0 : _a.includes(item)) || access.includes(item);
      });
      return;
    }
    const usage = { id, access: [...access], where, objectId, link };
    byPlace.set(key, usage);
    result.push(usage);
  };
  for (const entity of options.entities) {
    if (!(entity == null ? void 0 : entity.entity_id) || !entity.context) {
      continue;
    }
    const objectId = entity.isManual && entity.context.id || instanceObjectId;
    const link = entity.isManual && entity.context.id ? `#tab-objects/settings/${entity.context.id}` : instanceLink;
    const entityWhere = [translate(entity.isManual ? 'Manual entity "%s"' : 'Entity "%s"', lang, entity.entity_id)];
    const used = /* @__PURE__ */ new Set();
    const addUsed = (id, access, where) => {
      if (id) {
        used.add(id);
      }
      add(id, access, where, objectId, link);
    };
    const state = entity.context.STATE;
    if (state) {
      addUsed(state.getId, ["read"], [...entityWhere, translate("State", lang)]);
      addUsed(state.setId, ["write"], [...entityWhere, translate("State", lang)]);
    }
    for (const attribute of entity.context.ATTRIBUTES || []) {
      const where = [...entityWhere, translate('Attribute "%s"', lang, attribute.attribute)];
      addUsed(attribute.getId, ["read"], where);
      addUsed(attribute.setId, ["write"], where);
    }
    for (const command of entity.context.COMMANDS || []) {
      const where = [...entityWhere, translate('Service "%s"', lang, command.service)];
      addUsed(command.setId, ["write"], where);
      addUsed(command.playId, ["write"], where);
      addUsed(command.pauseId, ["write"], where);
      addUsed(command.getId, ["read"], where);
    }
    for (const id of entity.iobIds || []) {
      if (!used.has(id)) {
        addUsed(id, ["read"], [...entityWhere, translate("Further state", lang)]);
      }
    }
  }
  return result;
}
function filterStateUsages(usages, ids) {
  if (!(ids == null ? void 0 : ids.length)) {
    return usages;
  }
  const wanted = new Set(ids);
  return usages.filter((usage) => !usage.pattern && wanted.has(usage.id));
}
function getStateUsages(message, entities, namespace, defaultLang) {
  const request = message && typeof message === "object" ? message : {};
  const lang = typeof request.lang === "string" && request.lang ? request.lang : defaultLang || "en";
  const ids = Array.isArray(request.ids) ? request.ids.filter((id) => typeof id === "string" && !!id) : void 0;
  const usages = collectStateUsages({ entities: entities || [], namespace, lang });
  return { version: 1, usages: filterStateUsages(usages, ids) };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  collectStateUsages,
  filterStateUsages,
  getStateUsages
});
//# sourceMappingURL=stateUsages.js.map
