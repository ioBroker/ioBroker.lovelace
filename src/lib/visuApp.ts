/**
 * The QR code the ioBroker Visu app (iOS/Android) scans in its tab "Local".
 *
 * The code is a line `iotConfig|port:..|ips:..|cu:..|cp:..|https:..|auth:..`, base64 encoded: where the
 * app finds a server in the local network, and the ioBroker.pro account for the way in from outside.
 * admin, iot and web show such a code for the web instance; this one carries the address and the port
 * of the lovelace instance, which is what the app opens for the application "Lovelace".
 *
 * The ioBroker.pro account belongs to cloud or iot, and they keep it to themselves (`protectedNative`),
 * so this adapter cannot read it. A running cloud instance builds a whole line when it is asked
 * (`qrCode`); the account is taken from that line. iot has no such message. Without an account the
 * code only describes the local network, and `describeVisuApp()` says why.
 *
 * cloud answers with the login and the password it has, whatever they are for. The app signs in only at
 * iobroker.pro, so an instance that works with its APP-KEY or with iobroker.net is not asked - its own
 * settings show no code either, and admin leaves it out of its code.
 */

export interface VisuAppDeps {
    /** this instance, e.g. `lovelace.0` */
    namespace: string;
    /** host this instance runs on */
    host: string;
    config: { bind?: string; port?: number | string; secure?: boolean; auth?: boolean };
    getObject: (id: string) => Promise<any>;
    /** instance objects of an adapter */
    getInstances: (adapter: string) => Promise<any[]>;
    isAlive: (instance: string) => Promise<boolean>;
    sendTo: (instance: string, command: string, message: unknown) => Promise<unknown>;
    log: { debug: (message: string) => void };
}

/** Why the code carries no ioBroker.pro account. */
export type NoAccountReason = 'noCloud' | 'notRunning' | 'noCredentials' | 'otherServer' | 'ssl' | 'failed';

export interface VisuAppPayload {
    /** what the QR code shows */
    payload: string;
    /** the addresses in the code as `<ip>/<netmask>`, in the order the app tries them */
    addresses: string[];
    /** the instance the ioBroker.pro account comes from, empty without one */
    source: string;
    /** the login of that account, empty without one */
    login: string;
    /** why there is no account, undefined with one */
    reason?: NoAccountReason;
    /** the cloud instance the reason is about, empty if there is none */
    instance: string;
    /** the server of that instance, for the reason `otherServer` */
    server?: string;
}

interface Account {
    login: string;
    password: string;
    source: string;
}

const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
/** Networks that exist only inside the computer: containers and virtual machines (the list of admin) */
const INTERNAL_NETWORK = /^(docker|br-|veth|virbr|vmnet|vboxnet|cni|flannel)|vEthernet|VirtualBox|VMware/i;

/**
 * The addresses of this server as `<ip>/<netmask>`, the way the app searches the local network. An
 * instance that listens on every address lists the external IPv4 addresses of its host.
 *
 * The iPhone app takes the first address, the Android app the first one in its own network. So, as admin
 * does for its code, the networks of containers and virtual machines are left out and the private
 * addresses come first.
 *
 * @param deps access to the objects
 * @returns the addresses
 */
export async function getAddresses(deps: Pick<VisuAppDeps, 'config' | 'host' | 'getObject'>): Promise<string[]> {
    const bind = deps.config.bind;
    if (bind && bind !== '0.0.0.0' && bind !== '::') {
        return [bind];
    }
    const hostObject = await deps.getObject(`system.host.${deps.host}`);
    const interfaces = hostObject?.native?.hardware?.networkInterfaces as
        | Record<string, { family?: string | number; internal?: boolean; address?: string; netmask?: string }[]>
        | undefined;
    const all: { name: string; address: string; text: string }[] = [];
    for (const [name, list] of Object.entries(interfaces || {})) {
        for (const iface of list || []) {
            if ((iface.family === 'IPv4' || iface.family === 4) && !iface.internal && iface.address) {
                all.push({
                    name,
                    address: iface.address,
                    text: iface.netmask ? `${iface.address}/${iface.netmask}` : iface.address,
                });
            }
        }
    }
    let useful = all.filter(({ name, address }) => !INTERNAL_NETWORK.test(name) && !address.startsWith('169.254.'));
    useful = useful.length ? useful : all;
    // sort() keeps the order of the equal ones
    useful.sort((a, b) => Number(PRIVATE_IPV4.test(b.address)) - Number(PRIVATE_IPV4.test(a.address)));
    return useful.map(({ text }) => text);
}

/**
 * The ioBroker.pro account in the line a cloud instance built. cloud encodes its line with `btoa`, so
 * every byte is one character.
 *
 * @param code the answer of the cloud instance
 * @returns login and password, undefined if one of them is missing
 */
function accountOf(code: string): { login: string; password: string } | undefined {
    const line = Buffer.from(code, 'base64').toString('latin1');
    const parts = /\|cu:(.*)\|cp:(.*)\|https:(?:true|false)\|auth:(?:true|false)/s.exec(line);
    return parts?.[1] && parts[2] ? { login: parts[1], password: parts[2] } : undefined;
}

/**
 * Which reason is told when several instances have one: that of the instance closest to an account. An
 * instance that only has to be started counts more than one whose settings rule it out.
 */
const REASON_RANK: Record<NoAccountReason, number> = {
    noCloud: 0,
    noCredentials: 1,
    otherServer: 1,
    notRunning: 2,
    failed: 3,
    ssl: 3,
};

interface NoAccount {
    reason: NoAccountReason;
    instance: string;
    server?: string;
}

/**
 * Asks the cloud instances for their ioBroker.pro account.
 *
 * @param deps access to the instances
 * @returns the account, or why there is none and which instance it is about
 */
async function askCloud(deps: VisuAppDeps): Promise<{ account: Account } | NoAccount> {
    const instances = (await deps.getInstances('cloud')) || [];
    if (!instances.length) {
        return { reason: 'noCloud', instance: '' };
    }
    // an enabled instance first
    instances.sort((a, b) => Number(!!b?.common?.enabled) - Number(!!a?.common?.enabled));
    let failure: NoAccount | undefined;
    const note = (reason: NoAccountReason, instance: string, server?: string): void => {
        if (!failure || REASON_RANK[reason] > REASON_RANK[failure.reason]) {
            failure = { reason, instance, server };
        }
    };
    for (const instance of instances) {
        const id = String(instance._id).replace('system.adapter.', '');
        // cloud does not look at its settings before it answers, so they are read here: with its APP-KEY or
        // with iobroker.net it has no account for the app, and what is left in its settings must not get
        // into the code
        if (instance.native?.useCredentials === false) {
            note('noCredentials', id);
            continue;
        }
        const server = typeof instance.native?.server === 'string' ? instance.native.server : '';
        if (server && server !== 'iobroker.pro') {
            note('otherServer', id, server);
            continue;
        }
        if (!(await deps.isAlive(id))) {
            note('notRunning', id);
            continue;
        }
        try {
            const answer = await deps.sendTo(id, 'qrCode', {
                instance: deps.namespace,
                credentialType: instance.native?.credentialType,
                credentialId: instance.native?.credentialId,
            });
            // the line comes as a plain string, a problem as `{ error }`
            if (typeof answer === 'string' && answer) {
                const account = accountOf(answer);
                if (account) {
                    return { account: { ...account, source: id } };
                }
                note('noCredentials', id);
                continue;
            }
            const error = (answer as { error?: unknown } | undefined)?.error;
            deps.log.debug(`${id} did not build the QR code: ${JSON.stringify(answer)}`);
            note(error === 'error_ssl' ? 'ssl' : error === 'error_credentials' ? 'noCredentials' : 'failed', id);
        } catch (e) {
            deps.log.debug(`${id} did not build the QR code: ${String(e)}`);
            note('failed', id);
        }
    }
    return failure || { reason: 'failed', instance: '' };
}

/**
 * Everything the app needs to reach this instance.
 *
 * @param deps access to objects and instances
 * @returns the text of the QR code and what is in it
 */
export async function buildVisuAppPayload(deps: VisuAppDeps): Promise<VisuAppPayload> {
    const [addresses, answer] = await Promise.all([getAddresses(deps), askCloud(deps)]);
    const account = 'account' in answer ? answer.account : undefined;
    const text =
        `iotConfig|port:${deps.config.port}|ips:${addresses.join(',')}|cu:${account?.login || ''}` +
        `|cp:${account?.password || ''}|https:${!!deps.config.secure}|auth:${!!deps.config.auth}`;
    // the bytes cloud would write (one per character), as long as the text allows it
    const encoding = /[\u0100-\uffff]/.test(text) ? 'utf8' : 'latin1';
    return {
        payload: Buffer.from(text, encoding).toString('base64'),
        addresses,
        source: account?.source || '',
        login: account?.login || '',
        ...('account' in answer
            ? { instance: answer.account.source }
            : { reason: answer.reason, instance: answer.instance, server: answer.server }),
    };
}

const TEXTS = {
    address: {
        en: 'Address in the code: %urls',
        de: 'Adresse im Code: %urls',
        ru: 'Адрес в коде: %urls',
        pt: 'Endereço no código: %urls',
        nl: 'Adres in de code: %urls',
        fr: 'Adresse dans le code : %urls',
        it: 'Indirizzo nel codice: %urls',
        es: 'Dirección en el código: %urls',
        pl: 'Adres w kodzie: %urls',
        uk: 'Адреса в коді: %urls',
        'zh-cn': '二维码中的地址：%urls',
    },
    account: {
        en: 'ioBroker.pro account in the code: %login (from %instance)',
        de: 'ioBroker.pro-Konto im Code: %login (von %instance)',
        ru: 'Учётная запись ioBroker.pro в коде: %login (из %instance)',
        pt: 'Conta ioBroker.pro no código: %login (de %instance)',
        nl: 'ioBroker.pro-account in de code: %login (van %instance)',
        fr: 'Compte ioBroker.pro dans le code : %login (de %instance)',
        it: 'Account ioBroker.pro nel codice: %login (da %instance)',
        es: 'Cuenta de ioBroker.pro en el código: %login (de %instance)',
        pl: 'Konto ioBroker.pro w kodzie: %login (z %instance)',
        uk: 'Обліковий запис ioBroker.pro у коді: %login (з %instance)',
        'zh-cn': '二维码中的 ioBroker.pro 账户：%login（来自 %instance）',
    },
    noCloud: {
        en: 'No ioBroker.pro account in the code: there is no cloud instance.',
        de: 'Kein ioBroker.pro-Konto im Code: Es gibt keine cloud-Instanz.',
        ru: 'В коде нет учётной записи ioBroker.pro: нет экземпляра cloud.',
        pt: 'Sem conta ioBroker.pro no código: não existe nenhuma instância cloud.',
        nl: 'Geen ioBroker.pro-account in de code: er is geen cloud-instantie.',
        fr: "Pas de compte ioBroker.pro dans le code : il n'y a pas d'instance cloud.",
        it: "Nessun account ioBroker.pro nel codice: non c'è un'istanza cloud.",
        es: 'Sin cuenta de ioBroker.pro en el código: no hay ninguna instancia cloud.',
        pl: 'Brak konta ioBroker.pro w kodzie: nie ma instancji cloud.',
        uk: 'У коді немає облікового запису ioBroker.pro: немає екземпляра cloud.',
        'zh-cn': '二维码中没有 ioBroker.pro 账户：没有 cloud 实例。',
    },
    notRunning: {
        en: 'No ioBroker.pro account in the code: %instance is not running.',
        de: 'Kein ioBroker.pro-Konto im Code: %instance läuft nicht.',
        ru: 'В коде нет учётной записи ioBroker.pro: %instance не запущен.',
        pt: 'Sem conta ioBroker.pro no código: %instance não está em execução.',
        nl: 'Geen ioBroker.pro-account in de code: %instance draait niet.',
        fr: "Pas de compte ioBroker.pro dans le code : %instance n'est pas en cours d'exécution.",
        it: 'Nessun account ioBroker.pro nel codice: %instance non è in esecuzione.',
        es: 'Sin cuenta de ioBroker.pro en el código: %instance no se está ejecutando.',
        pl: 'Brak konta ioBroker.pro w kodzie: %instance nie jest uruchomiona.',
        uk: 'У коді немає облікового запису ioBroker.pro: %instance не запущено.',
        'zh-cn': '二维码中没有 ioBroker.pro 账户：%instance 未运行。',
    },
    noCredentials: {
        en: 'No ioBroker.pro account in the code: %instance works without login and password (APP-KEY), the app needs both.',
        de: 'Kein ioBroker.pro-Konto im Code: %instance arbeitet ohne Login und Passwort (APP-KEY), die App braucht beides.',
        ru: 'В коде нет учётной записи ioBroker.pro: %instance работает без логина и пароля (APP-KEY), приложению нужны оба.',
        pt: 'Sem conta ioBroker.pro no código: %instance funciona sem login e palavra-passe (APP-KEY), a aplicação precisa de ambos.',
        nl: 'Geen ioBroker.pro-account in de code: %instance werkt zonder login en wachtwoord (APP-KEY), de app heeft beide nodig.',
        fr: "Pas de compte ioBroker.pro dans le code : %instance fonctionne sans identifiant ni mot de passe (APP-KEY), l'application a besoin des deux.",
        it: "Nessun account ioBroker.pro nel codice: %instance funziona senza login e password (APP-KEY), all'app servono entrambi.",
        es: 'Sin cuenta de ioBroker.pro en el código: %instance funciona sin usuario ni contraseña (APP-KEY), la aplicación necesita ambos.',
        pl: 'Brak konta ioBroker.pro w kodzie: %instance działa bez loginu i hasła (APP-KEY), aplikacja potrzebuje obu.',
        uk: 'У коді немає облікового запису ioBroker.pro: %instance працює без логіна та пароля (APP-KEY), застосунку потрібні обидва.',
        'zh-cn': '二维码中没有 ioBroker.pro 账户：%instance 未使用登录名和密码（APP-KEY），而应用两者都需要。',
    },
    otherServer: {
        en: 'No ioBroker.pro account in the code: %instance uses another server (%server), the app signs in only at iobroker.pro.',
        de: 'Kein ioBroker.pro-Konto im Code: %instance nutzt einen anderen Server (%server), die App meldet sich nur bei iobroker.pro an.',
        ru: 'В коде нет учётной записи ioBroker.pro: %instance использует другой сервер (%server), приложение входит только на iobroker.pro.',
        pt: 'Sem conta ioBroker.pro no código: %instance usa outro servidor (%server), a aplicação só inicia sessão em iobroker.pro.',
        nl: 'Geen ioBroker.pro-account in de code: %instance gebruikt een andere server (%server), de app meldt zich alleen bij iobroker.pro aan.',
        fr: "Pas de compte ioBroker.pro dans le code : %instance utilise un autre serveur (%server), l'application ne se connecte qu'à iobroker.pro.",
        it: "Nessun account ioBroker.pro nel codice: %instance usa un altro server (%server), l'app accede solo a iobroker.pro.",
        es: 'Sin cuenta de ioBroker.pro en el código: %instance usa otro servidor (%server), la aplicación solo inicia sesión en iobroker.pro.',
        pl: 'Brak konta ioBroker.pro w kodzie: %instance używa innego serwera (%server), aplikacja loguje się tylko w iobroker.pro.',
        uk: 'У коді немає облікового запису ioBroker.pro: %instance використовує інший сервер (%server), застосунок входить лише на iobroker.pro.',
        'zh-cn': '二维码中没有 ioBroker.pro 账户：%instance 使用其他服务器（%server），而应用只在 iobroker.pro 登录。',
    },
    ssl: {
        en: 'No ioBroker.pro account in the code: with authentication and https together %instance does not hand it out.',
        de: 'Kein ioBroker.pro-Konto im Code: Mit Authentifizierung und https zusammen gibt %instance es nicht heraus.',
        ru: 'В коде нет учётной записи ioBroker.pro: при одновременной аутентификации и https %instance её не выдаёт.',
        pt: 'Sem conta ioBroker.pro no código: com autenticação e https em conjunto, %instance não a fornece.',
        nl: 'Geen ioBroker.pro-account in de code: met authenticatie en https samen geeft %instance het niet af.',
        fr: 'Pas de compte ioBroker.pro dans le code : avec authentification et https ensemble, %instance ne le fournit pas.',
        it: 'Nessun account ioBroker.pro nel codice: con autenticazione e https insieme %instance non lo fornisce.',
        es: 'Sin cuenta de ioBroker.pro en el código: con autenticación y https a la vez, %instance no la entrega.',
        pl: 'Brak konta ioBroker.pro w kodzie: przy uwierzytelnianiu i https jednocześnie %instance go nie wydaje.',
        uk: 'У коді немає облікового запису ioBroker.pro: з автентифікацією та https разом %instance його не видає.',
        'zh-cn': '二维码中没有 ioBroker.pro 账户：同时启用身份验证和 https 时，%instance 不提供账户。',
    },
    failed: {
        en: 'No ioBroker.pro account in the code: %instance did not answer.',
        de: 'Kein ioBroker.pro-Konto im Code: %instance hat nicht geantwortet.',
        ru: 'В коде нет учётной записи ioBroker.pro: %instance не ответил.',
        pt: 'Sem conta ioBroker.pro no código: %instance não respondeu.',
        nl: 'Geen ioBroker.pro-account in de code: %instance heeft niet geantwoord.',
        fr: "Pas de compte ioBroker.pro dans le code : %instance n'a pas répondu.",
        it: 'Nessun account ioBroker.pro nel codice: %instance non ha risposto.',
        es: 'Sin cuenta de ioBroker.pro en el código: %instance no respondió.',
        pl: 'Brak konta ioBroker.pro w kodzie: %instance nie odpowiedziała.',
        uk: 'У коді немає облікового запису ioBroker.pro: %instance не відповів.',
        'zh-cn': '二维码中没有 ioBroker.pro 账户：%instance 没有应答。',
    },
};

/**
 * What the code carries, for the reader of the settings: the addresses in their order, and the
 * ioBroker.pro account with the instance it comes from - or why there is none. No password.
 *
 * @param result what `buildVisuAppPayload()` built
 * @param config the settings the code was built from
 * @param config.port port of this instance
 * @param config.secure whether it speaks https
 * @param lang language of the system
 * @returns two lines of text
 */
export function describeVisuApp(
    result: Omit<VisuAppPayload, 'payload'>,
    config: { port?: number | string; secure?: boolean },
    lang?: string,
): string {
    const text = (key: keyof typeof TEXTS, values: Record<string, string>): string => {
        const texts: Record<string, string> = TEXTS[key];
        return (texts[lang || 'en'] || texts.en).replace(/%(\w+)/g, (all, name: string) => values[name] ?? all);
    };
    const urls = result.addresses.map(
        address => `http${config.secure ? 's' : ''}://${address.split('/')[0]}:${config.port}`,
    );
    return [
        text('address', { urls: urls.join(', ') || '-' }),
        result.reason
            ? text(result.reason, { instance: result.instance || 'cloud', server: result.server || '' })
            : text('account', { login: result.login, instance: result.source }),
    ].join('\n');
}
