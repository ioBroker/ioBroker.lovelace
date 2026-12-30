/**
 * The page behind "Forgot password?" of the login page.
 *
 * The frontend links the documentation of Home Assistant there, a fixed address without a language. `npm run
 * rename` puts {@link FORGOT_PASSWORD_PATH} in its place, and the adapter answers with what to do in ioBroker, in
 * the language of the browser. So the help is there without the internet and without a change of the frontend.
 */

/** The address the login page links; `tasks.ts` writes it into the frontend */
export const FORGOT_PASSWORD_PATH = '/auth/forgot_password';

const DOCS = 'https://github.com/ioBroker/ioBroker.lovelace/blob/master/docs';

interface Texts {
    title: string;
    intro: string;
    admin: string;
    server: string;
    after: string;
    docs: string;
    back: string;
}

const TEXTS: Record<'en' | 'de', Texts> = {
    en: {
        title: 'Forgot your password?',
        intro: 'The dashboard uses the users of ioBroker, so the password is set in ioBroker:',
        admin: 'Somebody who can still log in to the admin interface sets a new one there: Users → edit the user → new password.',
        server: 'If nobody can log in to admin any more, set it on the server (console or SSH):',
        after: 'A new password ends all logins of that user in the dashboard.',
        docs: 'Documentation',
        back: 'Back to the login',
    },
    de: {
        title: 'Passwort vergessen?',
        intro: 'Das Dashboard nutzt die Benutzer von ioBroker, das Passwort wird also in ioBroker gesetzt:',
        admin: 'Wer sich noch im Admin anmelden kann, setzt dort ein neues: Benutzer → Benutzer bearbeiten → neues Passwort.',
        server: 'Kann sich niemand mehr im Admin anmelden, auf dem Server setzen (Konsole oder SSH):',
        after: 'Ein neues Passwort beendet alle Anmeldungen dieses Benutzers im Dashboard.',
        docs: 'Dokumentation',
        back: 'Zurück zur Anmeldung',
    },
};

/**
 * The language of the page: the first one the browser asks for that the page has, else English.
 *
 * @param acceptLanguage the header `Accept-Language`, e.g. `de-DE,de;q=0.9,en;q=0.8`
 */
export function pickLanguage(acceptLanguage: unknown): 'en' | 'de' {
    const wanted = String(typeof acceptLanguage === 'string' ? acceptLanguage : '')
        .split(',')
        .map((part, index) => {
            const [tag, ...params] = part.trim().split(';');
            const q = params.map(param => /^\s*q=([0-9.]+)\s*$/.exec(param)?.[1]).find(value => value !== undefined);
            return { lang: tag.trim().toLowerCase().split('-')[0], q: q === undefined ? 1 : Number(q) || 0, index };
        })
        .filter(entry => entry.q > 0)
        .sort((a, b) => b.q - a.q || a.index - b.index);
    for (const { lang } of wanted) {
        if (lang === 'de' || lang === 'en') {
            return lang;
        }
    }
    return 'en';
}

/**
 * The page as html.
 *
 * @param acceptLanguage the header `Accept-Language` of the request
 */
export function forgotPasswordPage(acceptLanguage?: unknown): string {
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
<p>${t.docs}: <a href="${DOCS}/en/features.md#forgot-your-password">English</a> · <a href="${DOCS}/de/features.md#passwort-vergessen">Deutsch</a></p>
<p><a href="/">${t.back}</a></p>
</footer>
</body>
</html>
`;
}
