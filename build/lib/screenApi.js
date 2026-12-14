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
var screenApi_exports = {};
__export(screenApi_exports, {
  ASK_DOMAIN: () => ASK_DOMAIN,
  ASK_SERVICE: () => ASK_SERVICE,
  DEFAULT_ASK_SECONDS: () => DEFAULT_ASK_SECONDS,
  DEFAULT_SHOW_SECONDS: () => DEFAULT_SHOW_SECONDS,
  MAX_ASK_ANSWERS: () => MAX_ASK_ANSWERS,
  SCREEN_KINDS: () => SCREEN_KINDS,
  agentGetScreens: () => agentGetScreens,
  buildAskEvent: () => buildAskEvent,
  buildHideEvent: () => buildHideEvent,
  buildShowEvent: () => buildShowEvent,
  isScreenError: () => isScreenError,
  pickScreens: () => pickScreens,
  screenAsk: () => screenAsk,
  screenHide: () => screenHide,
  screenShow: () => screenShow
});
module.exports = __toCommonJS(screenApi_exports);
const SCREEN_KINDS = ["text", "view", "image", "url", "camera"];
const DEFAULT_SHOW_SECONDS = 30;
function isScreenError(answer) {
  return !!answer && typeof answer === "object" && typeof answer.error === "string";
}
function textOf(value) {
  return typeof value === "string" ? value.trim() : "";
}
function agentGetScreens(screens, views) {
  const names = views.map((view) => view.name);
  return {
    screens: screens.map((screen) => ({
      id: screen.id,
      name: screen.name,
      ...screen.room ? { room: screen.room } : {},
      online: screen.online,
      kinds: [...SCREEN_KINDS],
      views: names
    }))
  };
}
function pickScreens(message, screens) {
  const params = message && typeof message === "object" ? message : {};
  const wanted = textOf(params.screen);
  const room = textOf(params.room).toLowerCase();
  const online = screens.filter((screen) => screen.online);
  if (wanted) {
    const lower = wanted.toLowerCase();
    const exact = screens.filter((s) => s.id === wanted || s.name.toLowerCase() === lower);
    const partial = exact.length ? exact : screens.filter((s) => s.name.toLowerCase().includes(lower));
    if (!partial.length) {
      return {
        error: `No screen "${wanted}"`,
        reason: "NOT_FOUND",
        candidates: screens.map((s) => s.name)
      };
    }
    if (partial.length > 1) {
      return {
        error: `"${wanted}" fits several screens`,
        reason: "AMBIGUOUS",
        candidates: partial.map((s) => s.name)
      };
    }
    if (!partial[0].online) {
      return { error: `The browser "${partial[0].name}" is not open`, reason: "NOT_CONNECTED" };
    }
    return partial;
  }
  const inRoom = room ? online.filter((s) => s.room && s.room.toLowerCase().includes(room)) : online;
  if (!inRoom.length) {
    return {
      error: room ? `No open browser in "${textOf(params.room)}"` : "No browser is open",
      reason: "NOT_CONNECTED",
      candidates: screens.map((s) => s.name)
    };
  }
  return inRoom;
}
function findView(wanted, views) {
  const lower = wanted.toLowerCase();
  return views.find((view) => view.name.toLowerCase() === lower || view.path.toLowerCase() === lower) || views.find((view) => view.name.toLowerCase().includes(lower));
}
function pictureUrl(params) {
  const image = params.image;
  if (typeof image === "string" && image) {
    if (image.startsWith("data:") || /^https?:\/\//.test(image) || image.startsWith("/")) {
      return image;
    }
    return {
      error: `image must be a data URL, an http(s) URL or a path of this server, not "${image.split(":")[0]}:"`,
      reason: "BAD_REQUEST"
    };
  }
  if (image && typeof image === "object") {
    const data = image.data;
    const type = image.contentType || image.mimeType;
    if (typeof data === "string" && data && typeof type === "string" && type.startsWith("image/")) {
      return data.startsWith("data:") ? data : `data:${type};base64,${data}`;
    }
  }
  return { error: "image is missing", reason: "BAD_REQUEST" };
}
function buildShowEvent(message, options) {
  const params = message && typeof message === "object" ? message : {};
  const kind = textOf(params.kind).toLowerCase();
  if (!kind) {
    return { error: `kind is missing, one of: ${SCREEN_KINDS.join(", ")}`, reason: "BAD_REQUEST" };
  }
  if (!SCREEN_KINDS.includes(kind)) {
    return { error: `This screen cannot show "${kind}"`, reason: "NOT_SUPPORTED" };
  }
  const title = textOf(params.title);
  const seconds = typeof params.seconds === "number" && params.seconds >= 0 ? params.seconds : DEFAULT_SHOW_SECONDS;
  if (kind === "text") {
    const text = textOf(params.text);
    if (!text) {
      return { error: "text is missing", reason: "BAD_REQUEST" };
    }
    const event2 = { command: "notification", message: title ? `${title}: ${text}` : text };
    if (seconds > 0) {
      event2.duration = seconds * 1e3;
    }
    return { event: event2, kind };
  }
  if (kind === "view") {
    const wanted = textOf(params.view);
    if (!wanted) {
      return { error: "view is missing", reason: "BAD_REQUEST" };
    }
    const view = findView(wanted, options.views);
    if (!view) {
      return {
        error: `No view "${wanted}"`,
        reason: "NOT_FOUND",
        candidates: options.views.map((v) => v.name)
      };
    }
    return { event: { command: "navigate", path: view.path }, kind };
  }
  let content;
  if (kind === "image") {
    const url = pictureUrl(params);
    if (isScreenError(url)) {
      return url;
    }
    content = { type: "picture", image: url };
  } else if (kind === "url") {
    const url = textOf(params.url);
    if (!url) {
      return { error: "url is missing", reason: "BAD_REQUEST" };
    }
    content = { type: "iframe", url, aspect_ratio: "75%" };
  } else {
    const camera = textOf(params.camera);
    if (!camera) {
      return { error: "camera is missing", reason: "BAD_REQUEST" };
    }
    if (!options.hasEntity(camera)) {
      return { error: `${camera} is not a camera of this instance`, reason: "NOT_SUPPORTED" };
    }
    content = { type: "picture-entity", entity: camera, camera_view: "live", show_state: false };
  }
  const event = { command: "popup", content, dismissable: true };
  if (title) {
    event.title = title;
  }
  if (seconds > 0) {
    event.timeout = seconds * 1e3;
  }
  return { event, kind };
}
function buildHideEvent() {
  return { command: "close_popup" };
}
const ASK_DOMAIN = "lovelace";
const ASK_SERVICE = "answer";
const MAX_ASK_ANSWERS = 6;
const DEFAULT_ASK_SECONDS = 60;
function buildAskEvent(message, askId) {
  const params = message && typeof message === "object" ? message : {};
  const text = textOf(params.text);
  if (!text) {
    return { error: "text is missing", reason: "BAD_REQUEST" };
  }
  const answers = (Array.isArray(params.answers) ? params.answers : []).map((answer) => textOf(answer)).filter(Boolean);
  if (answers.length < 1) {
    return { error: "answers must be a list of at least one answer", reason: "BAD_REQUEST" };
  }
  if (answers.length > MAX_ASK_ANSWERS) {
    return { error: `At most ${MAX_ASK_ANSWERS} answers fit on a popup`, reason: "BAD_REQUEST" };
  }
  const seconds = typeof params.timeoutSec === "number" && params.timeoutSec > 0 ? params.timeoutSec : DEFAULT_ASK_SECONDS;
  const title = textOf(params.title);
  const event = {
    command: "popup",
    title: title || text,
    // The question is asked, not offered: it has to be answered, and it goes away when it timed out.
    dismissable: false,
    timeout: seconds * 1e3
  };
  if (answers.length <= 2) {
    event.content = { type: "markdown", content: text };
    event.right_button = answers[0];
    event.right_button_action = {
      service: `${ASK_DOMAIN}.${ASK_SERVICE}`,
      data: { ask: askId, index: 0 }
    };
    if (answers[1]) {
      event.left_button = answers[1];
      event.left_button_action = {
        service: `${ASK_DOMAIN}.${ASK_SERVICE}`,
        data: { ask: askId, index: 1 }
      };
    }
  } else {
    event.content = {
      type: "vertical-stack",
      cards: [
        { type: "markdown", content: text },
        {
          type: "grid",
          columns: answers.length > 4 ? 3 : 2,
          square: false,
          cards: answers.map((answer, index) => ({
            type: "button",
            name: answer,
            show_icon: false,
            show_state: false,
            tap_action: {
              action: "perform-action",
              perform_action: `${ASK_DOMAIN}.${ASK_SERVICE}`,
              // `service` is what a frontend before the rename of the action reads.
              service: `${ASK_DOMAIN}.${ASK_SERVICE}`,
              data: { ask: askId, index }
            }
          }))
        }
      ]
    };
  }
  return { event, answers, seconds };
}
let askCounter = 0;
async function screenAsk(message, context) {
  if (!context.waitForAnswer || !context.cancelAnswer) {
    return { error: "This instance cannot ask a question", reason: "NOT_SUPPORTED" };
  }
  const screens = pickScreens(message, context.screens());
  if (isScreenError(screens)) {
    return screens;
  }
  if (screens.length > 1) {
    return {
      error: "A question needs one browser, not several",
      reason: "AMBIGUOUS",
      candidates: screens.map((s) => s.name)
    };
  }
  const askId = `ask_${Date.now().toString(36)}_${++askCounter}`;
  const built = buildAskEvent(message, askId);
  if (isScreenError(built)) {
    return built;
  }
  const answer = context.waitForAnswer(askId, built.seconds, screens[0].id);
  if (!context.send(screens[0].id, built.event)) {
    context.cancelAnswer(askId);
    return { error: `The browser "${screens[0].name}" closed in between`, reason: "NOT_CONNECTED" };
  }
  const index = await answer;
  if (index === null || index === void 0 || !built.answers[index]) {
    return { timeout: true };
  }
  return { answer: built.answers[index], index };
}
function sendToScreens(message, context, event, kind) {
  const screens = pickScreens(message, context.screens());
  if (isScreenError(screens)) {
    return screens;
  }
  const shown = screens.filter((screen) => context.send(screen.id, event));
  if (!shown.length) {
    return {
      error: "The browser closed in between",
      reason: "NOT_CONNECTED",
      candidates: screens.map((s) => s.name)
    };
  }
  return { ok: true, kind, screens: shown.map((s) => s.name) };
}
function screenShow(message, context) {
  const built = buildShowEvent(message, { views: context.views(), hasEntity: context.hasEntity });
  if (isScreenError(built)) {
    return built;
  }
  return sendToScreens(message, context, built.event, built.kind);
}
function screenHide(message, context) {
  return sendToScreens(message, context, buildHideEvent(), "hide");
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ASK_DOMAIN,
  ASK_SERVICE,
  DEFAULT_ASK_SECONDS,
  DEFAULT_SHOW_SECONDS,
  MAX_ASK_ANSWERS,
  SCREEN_KINDS,
  agentGetScreens,
  buildAskEvent,
  buildHideEvent,
  buildShowEvent,
  isScreenError,
  pickScreens,
  screenAsk,
  screenHide,
  screenShow
});
//# sourceMappingURL=screenApi.js.map
