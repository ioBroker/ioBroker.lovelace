"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var authSessions_exports = {};
__export(authSessions_exports, {
  SESSION_TTL: () => SESSION_TTL,
  TIMEOUT_PASSWORD_ENTER: () => TIMEOUT_PASSWORD_ENTER,
  addAccessToken: () => addAccessToken,
  findSessionByAccessToken: () => findSessionByAccessToken,
  findSessionByRefreshToken: () => findSessionByRefreshToken,
  isSessionAlive: () => isSessionAlive,
  passwordFingerprint: () => passwordFingerprint,
  removeExpiredSessions: () => removeExpiredSessions,
  sessionsToEndForUser: () => sessionsToEndForUser,
  touchSession: () => touchSession
});
module.exports = __toCommonJS(authSessions_exports);
var import_node_crypto = __toESM(require("node:crypto"));
const SESSION_TTL = 30 * 24 * 60 * 60 * 1e3;
const TIMEOUT_PASSWORD_ENTER = 18e4;
const TOUCH_INTERVAL = 6e4;
function passwordFingerprint(passwordHash) {
  if (typeof passwordHash !== "string" || !passwordHash) {
    return void 0;
  }
  return import_node_crypto.default.createHash("sha256").update(passwordHash).digest("hex");
}
function isSessionAlive(session, now) {
  var _a;
  if (!(session == null ? void 0 : session.refresh_token)) {
    return false;
  }
  return now - ((_a = session.last_used) != null ? _a : session.ts) < SESSION_TTL;
}
function findSessionByAccessToken(sessions, token, now) {
  if (typeof token !== "string" || !token) {
    return void 0;
  }
  return Object.keys(sessions).find((id) => {
    const session = sessions[id];
    if (!isSessionAlive(session, now)) {
      return false;
    }
    if (session.access_tokens && Object.prototype.hasOwnProperty.call(session.access_tokens, token)) {
      return now < session.access_tokens[token];
    }
    return !session.access_tokens && session.access_token === token && now - session.ts < (session.auth_ttl || 0);
  });
}
function findSessionByRefreshToken(sessions, token, now) {
  if (typeof token !== "string" || !token) {
    return void 0;
  }
  return Object.keys(sessions).find(
    (id) => sessions[id].refresh_token === token && (now === void 0 || isSessionAlive(sessions[id], now))
  );
}
function addAccessToken(session, token, ttl, now) {
  const tokens = {};
  for (const [old, expires] of Object.entries(session.access_tokens || {})) {
    if (expires > now) {
      tokens[old] = expires;
    }
  }
  tokens[token] = now + ttl;
  session.access_tokens = tokens;
  session.access_token = token;
  session.auth_ttl = ttl;
  session.ts = now;
  session.last_used = now;
}
function touchSession(session, now) {
  var _a;
  if (now - ((_a = session.last_used) != null ? _a : 0) < TOUCH_INTERVAL) {
    return false;
  }
  session.last_used = now;
  return true;
}
function removeExpiredSessions(sessions, now) {
  const removed = [];
  for (const id of Object.keys(sessions)) {
    const session = sessions[id];
    const over = session.refresh_token ? !isSessionAlive(session, now) : now - session.ts > TIMEOUT_PASSWORD_ENTER;
    if (over) {
      delete sessions[id];
      removed.push(id);
    } else if (session.access_tokens) {
      for (const [token, expires] of Object.entries(session.access_tokens)) {
        if (expires <= now) {
          delete session.access_tokens[token];
        }
      }
    }
  }
  return removed;
}
function sessionsToEndForUser(sessions, isUser, user) {
  var _a;
  const usable = !!(user == null ? void 0 : user.common) && user.common.enabled !== false;
  const fingerprint = usable ? passwordFingerprint((_a = user == null ? void 0 : user.common) == null ? void 0 : _a.password) : void 0;
  return Object.keys(sessions).filter((id) => {
    const session = sessions[id];
    if (!session.refresh_token || !isUser(session)) {
      return false;
    }
    return !usable || session.password !== void 0 && session.password !== fingerprint;
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SESSION_TTL,
  TIMEOUT_PASSWORD_ENTER,
  addAccessToken,
  findSessionByAccessToken,
  findSessionByRefreshToken,
  isSessionAlive,
  passwordFingerprint,
  removeExpiredSessions,
  sessionsToEndForUser,
  touchSession
});
//# sourceMappingURL=authSessions.js.map
