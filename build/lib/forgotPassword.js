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
var forgotPassword_exports = {};
__export(forgotPassword_exports, {
  FORGOT_PASSWORD_PATH: () => FORGOT_PASSWORD_PATH,
  forgotPasswordPage: () => forgotPasswordPage,
  pickLanguage: () => pickLanguage
});
module.exports = __toCommonJS(forgotPassword_exports);
const FORGOT_PASSWORD_PATH = "/auth/forgot_password";
const DOCS = "https://github.com/ioBroker/ioBroker.lovelace/blob/master/docs";
const TEXTS = {
  en: {
    title: "Forgot your password?",
    intro: "The dashboard uses the users of ioBroker, so the password is set in ioBroker:",
    admin: "Somebody who can still log in to the admin interface sets a new one there: Users \u2192 edit the user \u2192 new password.",
    server: "If nobody can log in to admin any more, set it on the server (console or SSH):",
    after: "A new password ends all logins of that user in the dashboard.",
    docs: "Documentation",
    back: "Back to the login"
  },
  de: {
    title: "Passwort vergessen?",
    intro: "Das Dashboard nutzt die Benutzer von ioBroker, das Passwort wird also in ioBroker gesetzt:",
    admin: "Wer sich noch im Admin anmelden kann, setzt dort ein neues: Benutzer \u2192 Benutzer bearbeiten \u2192 neues Passwort.",
    server: "Kann sich niemand mehr im Admin anmelden, auf dem Server setzen (Konsole oder SSH):",
    after: "Ein neues Passwort beendet alle Anmeldungen dieses Benutzers im Dashboard.",
    docs: "Dokumentation",
    back: "Zur\xFCck zur Anmeldung"
  }
};
function pickLanguage(acceptLanguage) {
  const wanted = String(typeof acceptLanguage === "string" ? acceptLanguage : "").split(",").map((part, index) => {
    const [tag, ...params] = part.trim().split(";");
    const q = params.map((param) => {
      var _a;
      return (_a = /^\s*q=([0-9.]+)\s*$/.exec(param)) == null ? void 0 : _a[1];
    }).find((value) => value !== void 0);
    return { lang: tag.trim().toLowerCase().split("-")[0], q: q === void 0 ? 1 : Number(q) || 0, index };
  }).filter((entry) => entry.q > 0).sort((a, b) => b.q - a.q || a.index - b.index);
  for (const { lang } of wanted) {
    if (lang === "de" || lang === "en") {
      return lang;
    }
  }
  return "en";
}
function forgotPasswordPage(acceptLanguage) {
  const lang = pickLanguage(acceptLanguage);
  const t = TEXTS[lang];
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t.title}</title>
<link rel="icon" href="/static/icons/favicon.ico">
<style>
html{font-family:ui-sans-serif,system-ui,sans-serif;background:#fafafa;color:#212121;line-height:1.5}
body{max-width:560px;margin:0 auto;padding:32px 16px}
h1{font-size:1.5rem;font-weight:400}
code{display:block;margin:8px 0;padding:8px 12px;border-radius:8px;background:rgba(127,127,127,.18);overflow-x:auto}
a{color:#3399cc}
li{margin-bottom:12px}
footer{margin-top:32px;font-size:.9rem}
@media (prefers-color-scheme:dark){html{background:#111;color:#e1e1e1}}
</style>
</head>
<body>
<h1>${t.title}</h1>
<p>${t.intro}</p>
<ul>
<li>${t.admin}</li>
<li>${t.server}<code>iobroker user passwd &lt;user&gt;</code></li>
</ul>
<p>${t.after}</p>
<footer>
<p>${t.docs}: <a href="${DOCS}/en/features.md#forgot-your-password">English</a> \xB7 <a href="${DOCS}/de/features.md#passwort-vergessen">Deutsch</a></p>
<p><a href="/">${t.back}</a></p>
</footer>
</body>
</html>
`;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  FORGOT_PASSWORD_PATH,
  forgotPasswordPage,
  pickLanguage
});
//# sourceMappingURL=forgotPassword.js.map
