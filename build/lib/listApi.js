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
var listApi_exports = {};
__export(listApi_exports, {
  SHOPPING_LIST_NAMES: () => SHOPPING_LIST_NAMES,
  isListError: () => isListError,
  listAddItem: () => listAddItem,
  listCompleteItem: () => listCompleteItem,
  listGetItems: () => listGetItems,
  listGetLists: () => listGetLists,
  listItem: () => listItem,
  listRemoveItem: () => listRemoveItem,
  listUpdateItem: () => listUpdateItem,
  parseDue: () => parseDue,
  pickItem: () => pickItem,
  pickList: () => pickList
});
module.exports = __toCommonJS(listApi_exports);
const COMPLETED = "completed";
const NEEDS_ACTION = "needs_action";
const MAX_CANDIDATES = 20;
const SHOPPING_LIST_NAMES = [
  "shopping list",
  "shoppinglist",
  "einkaufsliste",
  "einkaufszettel",
  "\u0441\u043F\u0438\u0441\u043E\u043A \u043F\u043E\u043A\u0443\u043F\u043E\u043A",
  "lista de compras",
  "boodschappenlijst",
  "liste de courses",
  "lista della spesa",
  "lista de la compra",
  "lista zakup\xF3w",
  "\u8D2D\u7269\u6E05\u5355"
];
function isListError(answer) {
  return !!answer && typeof answer === "object" && typeof answer.error === "string";
}
function paramsOf(message) {
  if (typeof message === "string") {
    return { text: message };
  }
  return message && typeof message === "object" ? message : {};
}
function textOf(value) {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}
function pickList(message, lists, defaultList) {
  const wanted = textOf(paramsOf(message).list);
  if (!wanted) {
    const list = lists.find((candidate) => candidate.id === defaultList) || (lists.length === 1 ? lists[0] : null);
    return list || { error: "Name the list", reason: "BAD_REQUEST", candidates: lists.map((l) => l.name) };
  }
  const lower = wanted.toLowerCase();
  const exact = lists.filter((l) => l.id.toLowerCase() === lower || l.name.toLowerCase() === lower);
  const partial = exact.length ? exact : lists.filter((l) => l.name.toLowerCase().includes(lower));
  if (partial.length === 1) {
    return partial[0];
  }
  if (partial.length > 1) {
    return { error: `"${wanted}" fits several lists`, reason: "AMBIGUOUS", candidates: partial.map((l) => l.name) };
  }
  const shoppingList = lists.find((candidate) => candidate.id === defaultList);
  if (shoppingList && SHOPPING_LIST_NAMES.some((name) => lower === name || lower.includes(name))) {
    return shoppingList;
  }
  return { error: `No list "${wanted}"`, reason: "NOT_FOUND", candidates: lists.map((l) => l.name) };
}
function parseDue(value) {
  if (value === void 0) {
    return void 0;
  }
  if (value === null || value === "") {
    return null;
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const numeric = typeof value === "number" ? value : /^\d+$/.test(textOf(value)) ? Number(value) : NaN;
  const time = Number.isFinite(numeric) ? numeric : typeof value === "string" ? Date.parse(value) : NaN;
  if (!Number.isFinite(time) || time <= 0) {
    return {
      error: `Cannot read the due date ${JSON.stringify(value)}: ms since 1970 or ISO 8601 text`,
      reason: "BAD_REQUEST"
    };
  }
  return new Date(time).toISOString();
}
function listItem(item) {
  const answer = {
    id: item.uid || "",
    text: item.summary || "",
    done: item.status === COMPLETED
  };
  if (item.due) {
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(item.due);
    const time = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime() : Date.parse(item.due);
    if (Number.isFinite(time)) {
      answer.due = time;
      if (day) {
        answer.allDay = true;
      }
    }
  }
  if (item.description) {
    answer.description = item.description;
  }
  return answer;
}
function pickItem(message, items) {
  const params = paramsOf(message);
  const id = textOf(params.id);
  if (id) {
    return items.find((item) => item.uid === id) || {
      error: `No item with the ID "${id}"`,
      reason: "NOT_FOUND"
    };
  }
  const wanted = textOf(params.text);
  if (!wanted) {
    return { error: "Name the item: id or text", reason: "BAD_REQUEST" };
  }
  const lower = wanted.toLowerCase();
  const open = items.filter((item) => item.status !== COMPLETED);
  const done = items.filter((item) => item.status === COMPLETED);
  for (const pool of [open, done]) {
    const exact = pool.find((item) => (item.summary || "").toLowerCase() === lower);
    if (exact) {
      return exact;
    }
    const partial = pool.filter((item) => (item.summary || "").toLowerCase().includes(lower));
    const texts = [...new Set(partial.map((item) => item.summary || ""))];
    if (texts.length === 1) {
      return partial[0];
    }
    if (texts.length > 1) {
      return {
        error: `"${wanted}" fits several items`,
        reason: "AMBIGUOUS",
        candidates: texts.slice(0, MAX_CANDIDATES)
      };
    }
  }
  return {
    error: `No item "${wanted}" on the list`,
    reason: "NOT_FOUND",
    candidates: open.map((item) => item.summary || "").slice(0, MAX_CANDIDATES)
  };
}
async function listAndItems(message, context) {
  const list = pickList(message, context.lists(), context.defaultList);
  if (isListError(list)) {
    return list;
  }
  const items = await context.items(list.id);
  if (!items) {
    return { error: `No list "${list.name}"`, reason: "NOT_FOUND" };
  }
  return { list: { id: list.id, name: list.name }, items };
}
function listGetLists(context) {
  return {
    lists: context.lists().map((list) => list.id === context.defaultList ? { ...list, default: true } : list)
  };
}
async function listGetItems(message, context) {
  const found = await listAndItems(message, context);
  if (isListError(found)) {
    return found;
  }
  const all = found.items.map(listItem);
  const only = paramsOf(message).done;
  return {
    list: found.list,
    items: typeof only === "boolean" ? all.filter((item) => item.done === only) : all,
    open: all.filter((item) => !item.done).length,
    done: all.filter((item) => item.done).length
  };
}
async function listAddItem(message, context) {
  const params = paramsOf(message);
  const text = textOf(params.text);
  if (!text) {
    return { error: "The text of the item is missing", reason: "BAD_REQUEST" };
  }
  const due = parseDue(params.due);
  if (isListError(due)) {
    return due;
  }
  const found = await listAndItems(message, context);
  if (isListError(found)) {
    return found;
  }
  const lower = text.toLowerCase();
  const existing = found.items.find(
    (item) => item.status !== COMPLETED && (item.summary || "").trim().toLowerCase() === lower
  );
  if (existing) {
    return { ok: true, list: found.list, item: listItem(existing), existed: true };
  }
  const added = await context.add(found.list.id, {
    summary: text,
    due: due != null ? due : null,
    description: textOf(params.description) || null
  });
  if (!added) {
    return { error: `No list "${found.list.name}"`, reason: "NOT_FOUND" };
  }
  return { ok: true, list: found.list, item: listItem(added) };
}
async function listUpdateItem(message, context) {
  const params = paramsOf(message);
  const id = textOf(params.id);
  if (!id) {
    return { error: "The id of the item is missing (getItems answers it)", reason: "BAD_REQUEST" };
  }
  const due = parseDue(params.due);
  if (isListError(due)) {
    return due;
  }
  const changes = {};
  if (textOf(params.text)) {
    changes.summary = textOf(params.text);
  }
  if (due !== void 0) {
    changes.due = due;
  }
  if (params.description !== void 0) {
    changes.description = textOf(params.description) || null;
  }
  if (typeof params.done === "boolean") {
    changes.status = params.done ? COMPLETED : NEEDS_ACTION;
  }
  if (!Object.keys(changes).length) {
    return { error: "Nothing to change: text, due, description or done", reason: "BAD_REQUEST" };
  }
  const found = await listAndItems(message, context);
  if (isListError(found)) {
    return found;
  }
  const item = pickItem({ id }, found.items);
  if (isListError(item)) {
    return item;
  }
  const updated = await context.update(found.list.id, id, changes);
  if (!updated) {
    return { error: `No item with the ID "${id}"`, reason: "NOT_FOUND" };
  }
  return { ok: true, list: found.list, item: listItem(updated) };
}
async function listCompleteItem(message, context) {
  const found = await listAndItems(message, context);
  if (isListError(found)) {
    return found;
  }
  const item = pickItem(message, found.items);
  if (isListError(item)) {
    return item;
  }
  if (item.status === COMPLETED) {
    return { ok: true, list: found.list, item: listItem(item), alreadyDone: true };
  }
  const updated = await context.update(found.list.id, item.uid || "", { status: COMPLETED });
  if (!updated) {
    return { error: `No item "${item.summary || ""}" on the list`, reason: "NOT_FOUND" };
  }
  return { ok: true, list: found.list, item: listItem(updated) };
}
async function listRemoveItem(message, context) {
  const params = paramsOf(message);
  const found = await listAndItems(message, context);
  if (isListError(found)) {
    return found;
  }
  if (params.done === true && !textOf(params.id) && !textOf(params.text)) {
    const done = found.items.filter((item2) => item2.status === COMPLETED).map((item2) => item2.uid || "");
    const removed2 = done.length ? await context.remove(found.list.id, done) : 0;
    return { ok: true, list: found.list, removed: removed2 || 0 };
  }
  const item = pickItem(message, found.items);
  if (isListError(item)) {
    return item;
  }
  const removed = await context.remove(found.list.id, [item.uid || ""]);
  if (!removed) {
    return { error: `No item "${item.summary || ""}" on the list`, reason: "NOT_FOUND" };
  }
  return { ok: true, list: found.list, removed, item: listItem(item) };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SHOPPING_LIST_NAMES,
  isListError,
  listAddItem,
  listCompleteItem,
  listGetItems,
  listGetLists,
  listItem,
  listRemoveItem,
  listUpdateItem,
  parseDue,
  pickItem,
  pickList
});
//# sourceMappingURL=listApi.js.map
