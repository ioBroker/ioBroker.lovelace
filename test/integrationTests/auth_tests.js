/* global it before */
const crypto = require('node:crypto');
const WebSocket = require('ws');
const tools = require('./testTools');
const expect = require('chai').expect;

const base = `http://127.0.0.1:${tools.lovelacePort}`;
const clientId = `${base}/`;
const USER = 'tester';
const PASSWORD = 'geheim123';
const GUEST = 'gast';
const GUEST_PASSWORD = 'gast12345';

/**
 * Hash of a password the way js-controller stores it in the object of a user.
 *
 * @param {string} password the password
 * @returns {string} what belongs into common.password
 */
function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    return `pbkdf2$10000$${crypto.pbkdf2Sync(password, salt, 10000, 256, 'sha256').toString('hex')}$${salt}`;
}

/**
 * One step of the login form, sent the way the frontend sends it: JSON without a content type.
 *
 * @param {string} urlPath path of the request
 * @param {object} data what the form holds
 * @returns {Promise<object>} the answer
 */
async function postFlow(urlPath, data) {
    const res = await fetch(base + urlPath, { method: 'POST', body: JSON.stringify(data) });
    return res.json();
}

/**
 * Request to the token endpoint, a form as the frontend sends it.
 *
 * @param {Record<string, string>} fields fields of the form
 * @returns {Promise<{status: number, json: object}>} status and answer
 */
async function postToken(fields) {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) {
        form.append(name, value);
    }
    const res = await fetch(`${base}/auth/token`, { method: 'POST', body: form });
    return { status: res.status, json: await res.json() };
}

/**
 * Walks through the login form.
 *
 * @param {string} password password to type in
 * @param {string} [username] name to type in
 * @returns {Promise<object>} the answer to the form with the password
 */
async function submitLogin(password, username = USER) {
    const flow = await postFlow('/auth/login_flow', {
        client_id: clientId,
        handler: ['iobroker', null],
        redirect_uri: `${base}/?auth_callback=1`,
    });
    expect(flow.flow_id, 'id of the login flow').to.be.a('string');
    return postFlow(`/auth/login_flow/${flow.flow_id}`, { username, password, client_id: clientId });
}

/**
 * Logs in and fetches the tokens.
 *
 * @param {string} [username] the user
 * @param {string} [password] the password of the user
 * @returns {Promise<{access_token: string, refresh_token: string, expires_in: number, token_type: string}>} the tokens
 */
async function login(username = USER, password = PASSWORD) {
    const step = await submitLogin(password, username);
    expect(step.type, JSON.stringify(step.errors)).to.equal('create_entry');
    const { json } = await postToken({ client_id: clientId, code: step.result, grant_type: 'authorization_code' });
    return json;
}

/**
 * Opens a websocket and answers the request for a token.
 *
 * @param {string} token access token to send
 * @returns {Promise<{answer: string, ws: WebSocket}>} `auth_ok` or `auth_invalid`, and the connection
 */
function connectWith(token) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${tools.lovelacePort}`);
        const timer = setTimeout(() => reject(new Error('no answer to the token')), 10000);
        ws.on('error', reject);
        ws.on('message', data => {
            const message = JSON.parse(data.toString('utf8'));
            if (message.type === 'auth_required') {
                ws.send(JSON.stringify({ type: 'auth', access_token: token }));
            } else if (message.type === 'auth_ok' || message.type === 'auth_invalid') {
                clearTimeout(timer);
                resolve({ answer: message.type, ws });
            }
        });
    });
}

exports.runTests = function (suite) {
    // the login of the frontend against the users of ioBroker (setting "Authentication")
    suite('login with authentication', getHarness => {
        let entityId;

        before(async () => {
            tools.clearClient();
            const harness = getHarness();
            for (const [name, password] of [
                [USER, PASSWORD],
                [GUEST, GUEST_PASSWORD],
                ['changer', PASSWORD],
            ]) {
                await harness.objects.setObjectAsync(`system.user.${name}`, {
                    type: 'user',
                    common: { name, enabled: true, password: hashPassword(password), dontDelete: false },
                    native: {},
                });
            }
            // the first user is an administrator, by the group that owns the configuration (the default of
            // a real installation; the test database has no ACL on the object)
            const group = await harness.objects.getObjectAsync('system.group.administrator');
            group.common.members = [...new Set([...(group.common.members || []), `system.user.${USER}`])];
            await harness.objects.setObjectAsync('system.group.administrator', group);
            const configuration = await harness.objects.getObjectAsync('lovelace.0.configuration');
            configuration.acl = { object: 1636, owner: 'system.user.admin', ownerGroup: 'system.group.administrator' };
            await harness.objects.setObjectAsync('lovelace.0.configuration', configuration);
            const instance = await harness.objects.getObjectAsync('system.adapter.lovelace.0');
            instance.native.auth = true;
            await harness.objects.setObjectAsync('system.adapter.lovelace.0', instance);
            const deviceId = 'adapter.0.light.BrightnessWithState';
            const objects = await tools.loadMultipleObjects(['../testData/light_brightness.json']);
            const entities = await tools.startAndGetEntities(harness, objects, [deviceId], []);
            entityId = entities.find(e => e.context.deviceId === deviceId || e.context.id === deviceId).entity_id;
        });

        it('refuses the token that is only good without authentication', async () => {
            const { answer, ws } = await connectWith('no_token');
            ws.close();
            expect(answer).to.equal('auth_invalid');
        });

        it('refuses a wrong password', async () => {
            const step = await submitLogin('not the password');
            expect(step.type).to.equal('form');
            expect(step.errors).to.deep.equal({ base: 'invalid_auth' });
        });

        it('logs in with the password of the ioBroker user', async () => {
            const tokens = await login();
            expect(tokens.token_type).to.equal('Bearer');
            expect(tokens.expires_in).to.equal(3600);
            expect(tokens.access_token).to.be.a('string').with.length.above(20);
            expect(tokens.refresh_token).to.be.a('string').with.length.above(20);

            const { answer, ws } = await connectWith(tokens.access_token);
            expect(answer).to.equal('auth_ok');
            const [user] = await tools.request(ws, { id: 1, type: 'auth/current_user' }, m => m.type === 'result');
            ws.close();
            expect(user.result.name).to.equal(USER);
        });

        it('serves protected pages only with a token', async () => {
            const tokens = await login();
            const headers = { authorization: `Bearer ${tokens.access_token}` };
            const period = `${base}/api/history/period/${new Date(Date.now() - 3600000).toISOString()}`;
            const url = `${period}?filter_entity_id=${entityId}`;

            const without = await fetch(url);
            expect(without.status).to.equal(401);
            expect(await without.json()).to.deep.equal({ abort: { reason: 'login_expired' } });
            const wrong = await fetch(url, { headers: { authorization: 'Bearer nonsense' } });
            expect(wrong.status).to.equal(401);

            const withToken = await fetch(url, { headers });
            expect(withToken.status).to.equal(200);
            expect(await withToken.json()).to.be.an('array');
        });

        it('refuses a history request that names no entity, and keeps running', async () => {
            const tokens = await login();
            const headers = { authorization: `Bearer ${tokens.access_token}` };
            const period = `${base}/api/history/period/${new Date(Date.now() - 3600000).toISOString()}`;

            const refused = await fetch(period, { headers });
            expect(refused.status).to.equal(400);
            expect(await refused.json()).to.deep.equal({ message: 'filter_entity_id is missing' });

            // this request used to end the adapter
            const after = await fetch(`${period}?filter_entity_id=${entityId}`, { headers });
            expect(after.status).to.equal(200);
        });

        it('renews the access token again and again with the refresh token of the login', async () => {
            const tokens = await login();
            const renew = () =>
                postToken({ client_id: clientId, grant_type: 'refresh_token', refresh_token: tokens.refresh_token });

            // the frontend keeps the refresh token of the login, whatever a renewal answers
            const first = await renew();
            const second = await renew();
            for (const { status, json } of [first, second]) {
                expect(status).to.equal(200);
                expect(json.access_token).to.be.a('string').that.does.not.equal(tokens.access_token);
                expect(json.expires_in).to.equal(3600);
            }
            expect(second.json.access_token).to.not.equal(first.json.access_token);

            // two tabs share the stored tokens: the token of the one stays good when the other renews
            for (const token of [tokens.access_token, first.json.access_token, second.json.access_token]) {
                const { answer, ws } = await connectWith(token);
                ws.close();
                expect(answer).to.equal('auth_ok');
            }
        });

        it('tells the frontend that a login is over when the refresh token is unknown', async () => {
            const { status, json } = await postToken({
                client_id: clientId,
                grant_type: 'refresh_token',
                refresh_token: 'unknown',
            });
            // 400 is what makes the frontend show the login page
            expect(status).to.equal(400);
            expect(json.error).to.equal('invalid_grant');
        });

        it('ends the logins of a user whose password changes', async () => {
            const harness = getHarness();
            const tokens = await login('changer', PASSWORD);
            const other = await login();
            const { answer, ws } = await connectWith(tokens.access_token);
            expect(answer).to.equal('auth_ok');
            const closed = new Promise(resolve => ws.on('close', resolve));

            const user = await harness.objects.getObjectAsync('system.user.changer');
            user.common.password = hashPassword('a new password');
            await harness.objects.setObjectAsync('system.user.changer', user);

            await closed;
            const renewed = await postToken({
                client_id: clientId,
                grant_type: 'refresh_token',
                refresh_token: tokens.refresh_token,
            });
            expect(renewed.status).to.equal(400);
            const again = await connectWith(tokens.access_token);
            again.ws.close();
            expect(again.answer).to.equal('auth_invalid');

            // the login of another user is not touched
            const untouched = await connectWith(other.access_token);
            untouched.ws.close();
            expect(untouched.answer).to.equal('auth_ok');
        });

        it('does not hand out the users without a login', async () => {
            const { providers } = await (await fetch(`${base}/auth/providers`)).json();
            expect(providers).to.have.lengthOf(1);
            expect(providers[0]).to.not.have.property('users');
        });

        it('tells somebody who forgot the password what to do, in the language of the browser', async () => {
            const german = await fetch(`${base}/auth/forgot_password`, {
                headers: { 'accept-language': 'de-DE,de;q=0.9' },
            });
            expect(german.status).to.equal(200);
            expect(german.headers.get('content-type')).to.include('text/html');
            expect(await german.text()).to.include('Passwort vergessen?');
            const other = await fetch(`${base}/auth/forgot_password`, { headers: { 'accept-language': 'fr' } });
            expect(await other.text()).to.include('iobroker user passwd');
        });

        it('takes an uploaded picture only with a login', async () => {
            const tokens = await login();
            const upload = headers => {
                const form = new FormData();
                form.append('file', new Blob(['not really a picture'], { type: 'image/png' }), 'test.png');
                return fetch(`${base}/api/image/upload`, { method: 'POST', body: form, headers });
            };
            expect((await upload({})).status).to.equal(401);
            const accepted = await upload({ authorization: `Bearer ${tokens.access_token}` });
            expect(accepted.status).to.equal(200);
            expect((await accepted.json()).name).to.equal('test.png');
        });

        it('leaves the settings to administrators', async () => {
            const isResult = m => m.type === 'result';
            const admin = await connectWith((await login()).access_token);
            const guest = await connectWith((await login(GUEST, GUEST_PASSWORD)).access_token);
            expect(admin.answer).to.equal('auth_ok');
            expect(guest.answer).to.equal('auth_ok');
            try {
                const [adminUser] = await tools.request(admin.ws, { id: 1, type: 'auth/current_user' }, isResult);
                const [guestUser] = await tools.request(guest.ws, { id: 1, type: 'auth/current_user' }, isResult);
                expect(adminUser.result.is_admin).to.be.true;
                expect(guestUser.result.is_admin).to.be.false;

                // the panels: without them the addresses of the settings do not open
                const [adminPanels] = await tools.request(admin.ws, { id: 2, type: 'get_panels' }, isResult);
                const [guestPanels] = await tools.request(guest.ws, { id: 2, type: 'get_panels' }, isResult);
                expect(adminPanels.result).to.include.keys('lovelace', 'config', 'browser-mod-config', 'profile');
                expect(guestPanels.result).to.include.keys('lovelace', 'profile', 'browser-mod');
                expect(guestPanels.result).to.not.have.any.keys('config', 'browser-mod-config');

                // reading and switching is for everybody
                const [config] = await tools.request(guest.ws, { id: 3, type: 'lovelace/config' }, isResult);
                expect(config.success).to.be.true;
                const [called] = await tools.request(
                    guest.ws,
                    {
                        id: 4,
                        type: 'call_service',
                        domain: 'light',
                        service: 'turn_on',
                        target: { entity_id: entityId },
                    },
                    isResult,
                );
                expect(called.success).to.be.true;

                // changing the configuration is not
                const save = { type: 'lovelace/config/save', url_path: null, config: { views: [{ title: 'Hacked' }] } };
                for (const message of [
                    save,
                    { type: 'config/entity_registry/update', entity_id: entityId, name: 'Hacked' },
                    { type: 'energy/save_prefs', energy_sources: [] },
                    { type: 'config/auth/list' },
                ]) {
                    const [refused] = await tools.request(guest.ws, { id: 10, ...message }, isResult);
                    expect(refused.success, message.type).to.be.false;
                    expect(refused.error.code, message.type).to.equal('unauthorized');
                }
                const [after] = await tools.request(guest.ws, { id: 11, type: 'lovelace/config' }, isResult);
                expect(JSON.stringify(after.result)).to.not.include('Hacked');

                // an administrator may
                const [saved] = await tools.request(
                    admin.ws,
                    { id: 12, ...save, config: { views: [{ title: 'By admin' }] } },
                    isResult,
                );
                expect(saved.success).to.be.true;
                const [users] = await tools.request(admin.ws, { id: 13, type: 'config/auth/list' }, isResult);
                expect(users.success).to.be.true;
            } finally {
                admin.ws.close();
                guest.ws.close();
            }
        });

        it('ends the session on logout, also for a connection that is still open', async () => {
            const tokens = await login();
            const { answer, ws } = await connectWith(tokens.access_token);
            expect(answer).to.equal('auth_ok');
            const closed = new Promise(resolve => ws.on('close', resolve));

            // the logout of the frontend: a form with the refresh token as `token`
            const form = new FormData();
            form.append('token', tokens.refresh_token);
            const res = await fetch(`${base}/auth/revoke`, { method: 'POST', body: form });
            expect(res.status).to.equal(200);

            await closed;
            const again = await connectWith(tokens.access_token);
            again.ws.close();
            expect(again.answer).to.equal('auth_invalid');

            // and no new token for the old login
            const renewed = await postToken({
                client_id: clientId,
                grant_type: 'refresh_token',
                refresh_token: tokens.refresh_token,
            });
            expect(renewed.json).to.not.have.property('access_token');
        });

        it('ends the session by the revoke action of the token endpoint, too', async () => {
            const tokens = await login();
            const { status, json } = await postToken({ token: tokens.refresh_token, action: 'revoke' });
            expect(status).to.equal(200);
            expect(json).to.deep.equal({ result: 'revoked' });

            const { answer, ws } = await connectWith(tokens.access_token);
            ws.close();
            expect(answer).to.equal('auth_invalid');
        });

        it('ends no session when the logout names an unknown one', async () => {
            const tokens = await login();
            const { status } = await postToken({ token: 'unknown', action: 'revoke' });
            expect(status).to.equal(404);
            const noToken = await postToken({ action: 'revoke' });
            expect(noToken.status).to.equal(404);
            const form = new FormData();
            form.append('token', 'unknown');
            const revoke = await fetch(`${base}/auth/revoke`, { method: 'POST', body: form });
            expect(revoke.status).to.equal(200);

            const { answer, ws } = await connectWith(tokens.access_token);
            ws.close();
            expect(answer).to.equal('auth_ok');
        });
    });
};
