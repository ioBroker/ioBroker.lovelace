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
var visuApp_exports = {};
__export(visuApp_exports, {
  buildVisuAppPayload: () => buildVisuAppPayload,
  describeVisuApp: () => describeVisuApp,
  getAddresses: () => getAddresses
});
module.exports = __toCommonJS(visuApp_exports);
const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const INTERNAL_NETWORK = /^(docker|br-|veth|virbr|vmnet|vboxnet|cni|flannel)|vEthernet|VirtualBox|VMware/i;
async function getAddresses(deps) {
  var _a, _b;
  const bind = deps.config.bind;
  if (bind && bind !== "0.0.0.0" && bind !== "::") {
    return [bind];
  }
  const hostObject = await deps.getObject(`system.host.${deps.host}`);
  const interfaces = (_b = (_a = hostObject == null ? void 0 : hostObject.native) == null ? void 0 : _a.hardware) == null ? void 0 : _b.networkInterfaces;
  const all = [];
  for (const [name, list] of Object.entries(interfaces || {})) {
    for (const iface of list || []) {
      if ((iface.family === "IPv4" || iface.family === 4) && !iface.internal && iface.address) {
        all.push({
          name,
          address: iface.address,
          text: iface.netmask ? `${iface.address}/${iface.netmask}` : iface.address
        });
      }
    }
  }
  let useful = all.filter(({ name, address }) => !INTERNAL_NETWORK.test(name) && !address.startsWith("169.254."));
  useful = useful.length ? useful : all;
  useful.sort((a, b) => Number(PRIVATE_IPV4.test(b.address)) - Number(PRIVATE_IPV4.test(a.address)));
  return useful.map(({ text }) => text);
}
function accountOf(code) {
  const line = Buffer.from(code, "base64").toString("latin1");
  const parts = /\|cu:(.*)\|cp:(.*)\|https:(?:true|false)\|auth:(?:true|false)/s.exec(line);
  return (parts == null ? void 0 : parts[1]) && parts[2] ? { login: parts[1], password: parts[2] } : void 0;
}
const REASON_RANK = {
  noCloud: 0,
  noCredentials: 1,
  otherServer: 1,
  notRunning: 2,
  failed: 3,
  ssl: 3
};
async function askCloud(deps) {
  var _a, _b, _c, _d;
  const instances = await deps.getInstances("cloud") || [];
  if (!instances.length) {
    return { reason: "noCloud", instance: "" };
  }
  instances.sort((a, b) => {
    var _a2, _b2;
    return Number(!!((_a2 = b == null ? void 0 : b.common) == null ? void 0 : _a2.enabled)) - Number(!!((_b2 = a == null ? void 0 : a.common) == null ? void 0 : _b2.enabled));
  });
  let failure;
  const note = (reason, instance, server) => {
    if (!failure || REASON_RANK[reason] > REASON_RANK[failure.reason]) {
      failure = { reason, instance, server };
    }
  };
  for (const instance of instances) {
    const id = String(instance._id).replace("system.adapter.", "");
    if (((_a = instance.native) == null ? void 0 : _a.useCredentials) === false) {
      note("noCredentials", id);
      continue;
    }
    const server = typeof ((_b = instance.native) == null ? void 0 : _b.server) === "string" ? instance.native.server : "";
    if (server && server !== "iobroker.pro") {
      note("otherServer", id, server);
      continue;
    }
    if (!await deps.isAlive(id)) {
      note("notRunning", id);
      continue;
    }
    try {
      const answer = await deps.sendTo(id, "qrCode", {
        instance: deps.namespace,
        credentialType: (_c = instance.native) == null ? void 0 : _c.credentialType,
        credentialId: (_d = instance.native) == null ? void 0 : _d.credentialId
      });
      if (typeof answer === "string" && answer) {
        const account = accountOf(answer);
        if (account) {
          return { account: { ...account, source: id } };
        }
        note("noCredentials", id);
        continue;
      }
      const error = answer == null ? void 0 : answer.error;
      deps.log.debug(`${id} did not build the QR code: ${JSON.stringify(answer)}`);
      note(error === "error_ssl" ? "ssl" : error === "error_credentials" ? "noCredentials" : "failed", id);
    } catch (e) {
      deps.log.debug(`${id} did not build the QR code: ${String(e)}`);
      note("failed", id);
    }
  }
  return failure || { reason: "failed", instance: "" };
}
async function buildVisuAppPayload(deps) {
  const [addresses, answer] = await Promise.all([getAddresses(deps), askCloud(deps)]);
  const account = "account" in answer ? answer.account : void 0;
  const text = `iotConfig|port:${deps.config.port}|ips:${addresses.join(",")}|cu:${(account == null ? void 0 : account.login) || ""}|cp:${(account == null ? void 0 : account.password) || ""}|https:${!!deps.config.secure}|auth:${!!deps.config.auth}`;
  const encoding = /[\u0100-\uffff]/.test(text) ? "utf8" : "latin1";
  return {
    payload: Buffer.from(text, encoding).toString("base64"),
    addresses,
    source: (account == null ? void 0 : account.source) || "",
    login: (account == null ? void 0 : account.login) || "",
    ..."account" in answer ? { instance: answer.account.source } : { reason: answer.reason, instance: answer.instance, server: answer.server }
  };
}
const TEXTS = {
  address: {
    en: "Address in the code: %urls",
    de: "Adresse im Code: %urls",
    ru: "\u0410\u0434\u0440\u0435\u0441 \u0432 \u043A\u043E\u0434\u0435: %urls",
    pt: "Endere\xE7o no c\xF3digo: %urls",
    nl: "Adres in de code: %urls",
    fr: "Adresse dans le code : %urls",
    it: "Indirizzo nel codice: %urls",
    es: "Direcci\xF3n en el c\xF3digo: %urls",
    pl: "Adres w kodzie: %urls",
    uk: "\u0410\u0434\u0440\u0435\u0441\u0430 \u0432 \u043A\u043E\u0434\u0456: %urls",
    "zh-cn": "\u4E8C\u7EF4\u7801\u4E2D\u7684\u5730\u5740\uFF1A%urls"
  },
  account: {
    en: "ioBroker.pro account in the code: %login (from %instance)",
    de: "ioBroker.pro-Konto im Code: %login (von %instance)",
    ru: "\u0423\u0447\u0451\u0442\u043D\u0430\u044F \u0437\u0430\u043F\u0438\u0441\u044C ioBroker.pro \u0432 \u043A\u043E\u0434\u0435: %login (\u0438\u0437 %instance)",
    pt: "Conta ioBroker.pro no c\xF3digo: %login (de %instance)",
    nl: "ioBroker.pro-account in de code: %login (van %instance)",
    fr: "Compte ioBroker.pro dans le code : %login (de %instance)",
    it: "Account ioBroker.pro nel codice: %login (da %instance)",
    es: "Cuenta de ioBroker.pro en el c\xF3digo: %login (de %instance)",
    pl: "Konto ioBroker.pro w kodzie: %login (z %instance)",
    uk: "\u041E\u0431\u043B\u0456\u043A\u043E\u0432\u0438\u0439 \u0437\u0430\u043F\u0438\u0441 ioBroker.pro \u0443 \u043A\u043E\u0434\u0456: %login (\u0437 %instance)",
    "zh-cn": "\u4E8C\u7EF4\u7801\u4E2D\u7684 ioBroker.pro \u8D26\u6237\uFF1A%login\uFF08\u6765\u81EA %instance\uFF09"
  },
  noCloud: {
    en: "No ioBroker.pro account in the code: there is no cloud instance.",
    de: "Kein ioBroker.pro-Konto im Code: Es gibt keine cloud-Instanz.",
    ru: "\u0412 \u043A\u043E\u0434\u0435 \u043D\u0435\u0442 \u0443\u0447\u0451\u0442\u043D\u043E\u0439 \u0437\u0430\u043F\u0438\u0441\u0438 ioBroker.pro: \u043D\u0435\u0442 \u044D\u043A\u0437\u0435\u043C\u043F\u043B\u044F\u0440\u0430 cloud.",
    pt: "Sem conta ioBroker.pro no c\xF3digo: n\xE3o existe nenhuma inst\xE2ncia cloud.",
    nl: "Geen ioBroker.pro-account in de code: er is geen cloud-instantie.",
    fr: "Pas de compte ioBroker.pro dans le code : il n'y a pas d'instance cloud.",
    it: "Nessun account ioBroker.pro nel codice: non c'\xE8 un'istanza cloud.",
    es: "Sin cuenta de ioBroker.pro en el c\xF3digo: no hay ninguna instancia cloud.",
    pl: "Brak konta ioBroker.pro w kodzie: nie ma instancji cloud.",
    uk: "\u0423 \u043A\u043E\u0434\u0456 \u043D\u0435\u043C\u0430\u0454 \u043E\u0431\u043B\u0456\u043A\u043E\u0432\u043E\u0433\u043E \u0437\u0430\u043F\u0438\u0441\u0443 ioBroker.pro: \u043D\u0435\u043C\u0430\u0454 \u0435\u043A\u0437\u0435\u043C\u043F\u043B\u044F\u0440\u0430 cloud.",
    "zh-cn": "\u4E8C\u7EF4\u7801\u4E2D\u6CA1\u6709 ioBroker.pro \u8D26\u6237\uFF1A\u6CA1\u6709 cloud \u5B9E\u4F8B\u3002"
  },
  notRunning: {
    en: "No ioBroker.pro account in the code: %instance is not running.",
    de: "Kein ioBroker.pro-Konto im Code: %instance l\xE4uft nicht.",
    ru: "\u0412 \u043A\u043E\u0434\u0435 \u043D\u0435\u0442 \u0443\u0447\u0451\u0442\u043D\u043E\u0439 \u0437\u0430\u043F\u0438\u0441\u0438 ioBroker.pro: %instance \u043D\u0435 \u0437\u0430\u043F\u0443\u0449\u0435\u043D.",
    pt: "Sem conta ioBroker.pro no c\xF3digo: %instance n\xE3o est\xE1 em execu\xE7\xE3o.",
    nl: "Geen ioBroker.pro-account in de code: %instance draait niet.",
    fr: "Pas de compte ioBroker.pro dans le code : %instance n'est pas en cours d'ex\xE9cution.",
    it: "Nessun account ioBroker.pro nel codice: %instance non \xE8 in esecuzione.",
    es: "Sin cuenta de ioBroker.pro en el c\xF3digo: %instance no se est\xE1 ejecutando.",
    pl: "Brak konta ioBroker.pro w kodzie: %instance nie jest uruchomiona.",
    uk: "\u0423 \u043A\u043E\u0434\u0456 \u043D\u0435\u043C\u0430\u0454 \u043E\u0431\u043B\u0456\u043A\u043E\u0432\u043E\u0433\u043E \u0437\u0430\u043F\u0438\u0441\u0443 ioBroker.pro: %instance \u043D\u0435 \u0437\u0430\u043F\u0443\u0449\u0435\u043D\u043E.",
    "zh-cn": "\u4E8C\u7EF4\u7801\u4E2D\u6CA1\u6709 ioBroker.pro \u8D26\u6237\uFF1A%instance \u672A\u8FD0\u884C\u3002"
  },
  noCredentials: {
    en: "No ioBroker.pro account in the code: %instance works without login and password (APP-KEY), the app needs both.",
    de: "Kein ioBroker.pro-Konto im Code: %instance arbeitet ohne Login und Passwort (APP-KEY), die App braucht beides.",
    ru: "\u0412 \u043A\u043E\u0434\u0435 \u043D\u0435\u0442 \u0443\u0447\u0451\u0442\u043D\u043E\u0439 \u0437\u0430\u043F\u0438\u0441\u0438 ioBroker.pro: %instance \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442 \u0431\u0435\u0437 \u043B\u043E\u0433\u0438\u043D\u0430 \u0438 \u043F\u0430\u0440\u043E\u043B\u044F (APP-KEY), \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044E \u043D\u0443\u0436\u043D\u044B \u043E\u0431\u0430.",
    pt: "Sem conta ioBroker.pro no c\xF3digo: %instance funciona sem login e palavra-passe (APP-KEY), a aplica\xE7\xE3o precisa de ambos.",
    nl: "Geen ioBroker.pro-account in de code: %instance werkt zonder login en wachtwoord (APP-KEY), de app heeft beide nodig.",
    fr: "Pas de compte ioBroker.pro dans le code : %instance fonctionne sans identifiant ni mot de passe (APP-KEY), l'application a besoin des deux.",
    it: "Nessun account ioBroker.pro nel codice: %instance funziona senza login e password (APP-KEY), all'app servono entrambi.",
    es: "Sin cuenta de ioBroker.pro en el c\xF3digo: %instance funciona sin usuario ni contrase\xF1a (APP-KEY), la aplicaci\xF3n necesita ambos.",
    pl: "Brak konta ioBroker.pro w kodzie: %instance dzia\u0142a bez loginu i has\u0142a (APP-KEY), aplikacja potrzebuje obu.",
    uk: "\u0423 \u043A\u043E\u0434\u0456 \u043D\u0435\u043C\u0430\u0454 \u043E\u0431\u043B\u0456\u043A\u043E\u0432\u043E\u0433\u043E \u0437\u0430\u043F\u0438\u0441\u0443 ioBroker.pro: %instance \u043F\u0440\u0430\u0446\u044E\u0454 \u0431\u0435\u0437 \u043B\u043E\u0433\u0456\u043D\u0430 \u0442\u0430 \u043F\u0430\u0440\u043E\u043B\u044F (APP-KEY), \u0437\u0430\u0441\u0442\u043E\u0441\u0443\u043D\u043A\u0443 \u043F\u043E\u0442\u0440\u0456\u0431\u043D\u0456 \u043E\u0431\u0438\u0434\u0432\u0430.",
    "zh-cn": "\u4E8C\u7EF4\u7801\u4E2D\u6CA1\u6709 ioBroker.pro \u8D26\u6237\uFF1A%instance \u672A\u4F7F\u7528\u767B\u5F55\u540D\u548C\u5BC6\u7801\uFF08APP-KEY\uFF09\uFF0C\u800C\u5E94\u7528\u4E24\u8005\u90FD\u9700\u8981\u3002"
  },
  otherServer: {
    en: "No ioBroker.pro account in the code: %instance uses another server (%server), the app signs in only at iobroker.pro.",
    de: "Kein ioBroker.pro-Konto im Code: %instance nutzt einen anderen Server (%server), die App meldet sich nur bei iobroker.pro an.",
    ru: "\u0412 \u043A\u043E\u0434\u0435 \u043D\u0435\u0442 \u0443\u0447\u0451\u0442\u043D\u043E\u0439 \u0437\u0430\u043F\u0438\u0441\u0438 ioBroker.pro: %instance \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442 \u0434\u0440\u0443\u0433\u043E\u0439 \u0441\u0435\u0440\u0432\u0435\u0440 (%server), \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u0432\u0445\u043E\u0434\u0438\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u043D\u0430 iobroker.pro.",
    pt: "Sem conta ioBroker.pro no c\xF3digo: %instance usa outro servidor (%server), a aplica\xE7\xE3o s\xF3 inicia sess\xE3o em iobroker.pro.",
    nl: "Geen ioBroker.pro-account in de code: %instance gebruikt een andere server (%server), de app meldt zich alleen bij iobroker.pro aan.",
    fr: "Pas de compte ioBroker.pro dans le code : %instance utilise un autre serveur (%server), l'application ne se connecte qu'\xE0 iobroker.pro.",
    it: "Nessun account ioBroker.pro nel codice: %instance usa un altro server (%server), l'app accede solo a iobroker.pro.",
    es: "Sin cuenta de ioBroker.pro en el c\xF3digo: %instance usa otro servidor (%server), la aplicaci\xF3n solo inicia sesi\xF3n en iobroker.pro.",
    pl: "Brak konta ioBroker.pro w kodzie: %instance u\u017Cywa innego serwera (%server), aplikacja loguje si\u0119 tylko w iobroker.pro.",
    uk: "\u0423 \u043A\u043E\u0434\u0456 \u043D\u0435\u043C\u0430\u0454 \u043E\u0431\u043B\u0456\u043A\u043E\u0432\u043E\u0433\u043E \u0437\u0430\u043F\u0438\u0441\u0443 ioBroker.pro: %instance \u0432\u0438\u043A\u043E\u0440\u0438\u0441\u0442\u043E\u0432\u0443\u0454 \u0456\u043D\u0448\u0438\u0439 \u0441\u0435\u0440\u0432\u0435\u0440 (%server), \u0437\u0430\u0441\u0442\u043E\u0441\u0443\u043D\u043E\u043A \u0432\u0445\u043E\u0434\u0438\u0442\u044C \u043B\u0438\u0448\u0435 \u043D\u0430 iobroker.pro.",
    "zh-cn": "\u4E8C\u7EF4\u7801\u4E2D\u6CA1\u6709 ioBroker.pro \u8D26\u6237\uFF1A%instance \u4F7F\u7528\u5176\u4ED6\u670D\u52A1\u5668\uFF08%server\uFF09\uFF0C\u800C\u5E94\u7528\u53EA\u5728 iobroker.pro \u767B\u5F55\u3002"
  },
  ssl: {
    en: "No ioBroker.pro account in the code: with authentication and https together %instance does not hand it out.",
    de: "Kein ioBroker.pro-Konto im Code: Mit Authentifizierung und https zusammen gibt %instance es nicht heraus.",
    ru: "\u0412 \u043A\u043E\u0434\u0435 \u043D\u0435\u0442 \u0443\u0447\u0451\u0442\u043D\u043E\u0439 \u0437\u0430\u043F\u0438\u0441\u0438 ioBroker.pro: \u043F\u0440\u0438 \u043E\u0434\u043D\u043E\u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E\u0439 \u0430\u0443\u0442\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u0438 \u0438 https %instance \u0435\u0451 \u043D\u0435 \u0432\u044B\u0434\u0430\u0451\u0442.",
    pt: "Sem conta ioBroker.pro no c\xF3digo: com autentica\xE7\xE3o e https em conjunto, %instance n\xE3o a fornece.",
    nl: "Geen ioBroker.pro-account in de code: met authenticatie en https samen geeft %instance het niet af.",
    fr: "Pas de compte ioBroker.pro dans le code : avec authentification et https ensemble, %instance ne le fournit pas.",
    it: "Nessun account ioBroker.pro nel codice: con autenticazione e https insieme %instance non lo fornisce.",
    es: "Sin cuenta de ioBroker.pro en el c\xF3digo: con autenticaci\xF3n y https a la vez, %instance no la entrega.",
    pl: "Brak konta ioBroker.pro w kodzie: przy uwierzytelnianiu i https jednocze\u015Bnie %instance go nie wydaje.",
    uk: "\u0423 \u043A\u043E\u0434\u0456 \u043D\u0435\u043C\u0430\u0454 \u043E\u0431\u043B\u0456\u043A\u043E\u0432\u043E\u0433\u043E \u0437\u0430\u043F\u0438\u0441\u0443 ioBroker.pro: \u0437 \u0430\u0432\u0442\u0435\u043D\u0442\u0438\u0444\u0456\u043A\u0430\u0446\u0456\u0454\u044E \u0442\u0430 https \u0440\u0430\u0437\u043E\u043C %instance \u0439\u043E\u0433\u043E \u043D\u0435 \u0432\u0438\u0434\u0430\u0454.",
    "zh-cn": "\u4E8C\u7EF4\u7801\u4E2D\u6CA1\u6709 ioBroker.pro \u8D26\u6237\uFF1A\u540C\u65F6\u542F\u7528\u8EAB\u4EFD\u9A8C\u8BC1\u548C https \u65F6\uFF0C%instance \u4E0D\u63D0\u4F9B\u8D26\u6237\u3002"
  },
  failed: {
    en: "No ioBroker.pro account in the code: %instance did not answer.",
    de: "Kein ioBroker.pro-Konto im Code: %instance hat nicht geantwortet.",
    ru: "\u0412 \u043A\u043E\u0434\u0435 \u043D\u0435\u0442 \u0443\u0447\u0451\u0442\u043D\u043E\u0439 \u0437\u0430\u043F\u0438\u0441\u0438 ioBroker.pro: %instance \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B.",
    pt: "Sem conta ioBroker.pro no c\xF3digo: %instance n\xE3o respondeu.",
    nl: "Geen ioBroker.pro-account in de code: %instance heeft niet geantwoord.",
    fr: "Pas de compte ioBroker.pro dans le code : %instance n'a pas r\xE9pondu.",
    it: "Nessun account ioBroker.pro nel codice: %instance non ha risposto.",
    es: "Sin cuenta de ioBroker.pro en el c\xF3digo: %instance no respondi\xF3.",
    pl: "Brak konta ioBroker.pro w kodzie: %instance nie odpowiedzia\u0142a.",
    uk: "\u0423 \u043A\u043E\u0434\u0456 \u043D\u0435\u043C\u0430\u0454 \u043E\u0431\u043B\u0456\u043A\u043E\u0432\u043E\u0433\u043E \u0437\u0430\u043F\u0438\u0441\u0443 ioBroker.pro: %instance \u043D\u0435 \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0432.",
    "zh-cn": "\u4E8C\u7EF4\u7801\u4E2D\u6CA1\u6709 ioBroker.pro \u8D26\u6237\uFF1A%instance \u6CA1\u6709\u5E94\u7B54\u3002"
  }
};
function describeVisuApp(result, config, lang) {
  const text = (key, values) => {
    const texts = TEXTS[key];
    return (texts[lang || "en"] || texts.en).replace(/%(\w+)/g, (all, name) => {
      var _a;
      return (_a = values[name]) != null ? _a : all;
    });
  };
  const urls = result.addresses.map(
    (address) => `http${config.secure ? "s" : ""}://${address.split("/")[0]}:${config.port}`
  );
  return [
    text("address", { urls: urls.join(", ") || "-" }),
    result.reason ? text(result.reason, { instance: result.instance || "cloud", server: result.server || "" }) : text("account", { login: result.login, instance: result.source })
  ].join("\n");
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  buildVisuAppPayload,
  describeVisuApp,
  getAddresses
});
//# sourceMappingURL=visuApp.js.map
