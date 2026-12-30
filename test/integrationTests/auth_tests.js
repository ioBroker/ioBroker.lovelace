/* global it before */
const crypto = require('node:crypto');
const WebSocket = require('ws');
const tools = require('./testTools');
const expect = require('chai').expect;

const base = `http://127.0.0.1:${tools.lovelacePort}`;
const clientId = `${base}/`;
const USER = 'tester';
const PASSWORD = 'geheim123';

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
 * @returns {Promise<object>} the answer to the form with the password
 */
async function submitLogin(password) {
    const flow = await postFlow('/auth/login_flow', {
        client_id: clientId,
        handler: ['iobroker', null],
        redirect_uri: `${base}/?auth_callback=1`,
    });
    expect(flow.flow_id, 'id of the login flow').to.be.a('string');
    return postFlow(`/auth/login_flow/${flow.flow_id}`, { username: USER, password, client_id: clientId });
}

/**
 * Logs in and fetches the tokens.
 *
 * @returns {Promise<{access_token: string, refresh_token: string, expires_in: number, token_type: string}>} the tokens
 */
async function login() {
    const step = await submitLogin(PASSWORD);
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
            await harness.objects.setObjectAsync(`system.user.${USER}`, {
                type: 'user',
                common: { name: USER, enabled: true, password: hashPassword(PASSWORD), dontDelete: false },
                native: {},
            });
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

            const without = await (await fetch(url)).json();
            expect(without).to.deep.equal({ abort: { reason: 'login_expired' } });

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

        it('renews the tokens while the login is valid', async () => {
            const tokens = await login();
            const { status, json } = await postToken({
                client_id: clientId,
                grant_type: 'refresh_token',
                refresh_token: tokens.refresh_token,
            });
            expect(status).to.equal(200);
            expect(json.access_token).to.be.a('string').that.does.not.equal(tokens.access_token);

            const { answer, ws } = await connectWith(json.access_token);
            ws.close();
            expect(answer).to.equal('auth_ok');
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
