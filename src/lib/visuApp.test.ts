import { expect } from 'chai';
import { buildVisuAppPayload, describeVisuApp, getAddresses, type VisuAppDeps } from './visuApp';

const hostObject = {
    native: {
        hardware: {
            networkInterfaces: {
                lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1', netmask: '255.0.0.0' }],
                eth0: [
                    { family: 'IPv4', internal: false, address: '192.168.1.10', netmask: '255.255.255.0' },
                    { family: 'IPv6', internal: false, address: 'fe80::1', netmask: 'ffff:ffff:ffff:ffff::' },
                ],
                wlan0: [{ family: 4, internal: false, address: '10.0.0.5', netmask: '255.255.0.0' }],
            },
        },
    },
};

/**
 * The line a cloud instance builds, encoded as cloud does it (btoa: one byte per character). Its port and
 * addresses are those cloud found, not the ones this adapter writes.
 *
 * @param login ioBroker.pro login
 * @param password ioBroker.pro password
 */
function cloudLine(login: string, password: string): string {
    return Buffer.from(
        `iotConfig|port:8091|ips:172.17.0.1/255.255.0.0|cu:${login}|cp:${password}|https:false|auth:false`,
        'latin1',
    ).toString('base64');
}

const CLOUD = [{ _id: 'system.adapter.cloud.0', common: { enabled: true }, native: {} }];

function makeDeps(over: Partial<VisuAppDeps> = {}): { deps: VisuAppDeps; sent: any[] } {
    const sent: any[] = [];
    const deps: VisuAppDeps = {
        namespace: 'lovelace.0',
        host: 'pi',
        config: { bind: '0.0.0.0', port: 8091, secure: false, auth: false },
        getObject: (id: string) => Promise.resolve(id === 'system.host.pi' ? hostObject : null),
        getInstances: () => Promise.resolve([]),
        isAlive: () => Promise.resolve(true),
        sendTo: (instance, command, message) => {
            sent.push({ instance, command, message });
            return Promise.resolve(cloudLine('me@example.com', 'secret'));
        },
        log: { debug: () => {} },
        ...over,
    };
    return { deps, sent };
}

const decode = (payload: string): string => Buffer.from(payload, 'base64').toString('utf8');

describe('visuApp (QR code of the ioBroker Visu app)', function () {
    it('lists the external IPv4 addresses of the host when the instance listens on all of them', async function () {
        const { deps } = makeDeps();
        expect(await getAddresses(deps)).to.deep.equal(['192.168.1.10/255.255.255.0', '10.0.0.5/255.255.0.0']);
    });

    it('names only the address the instance is bound to', async function () {
        const { deps } = makeDeps({ config: { bind: '192.168.1.10', port: 8091 } });
        expect(await getAddresses(deps)).to.deep.equal(['192.168.1.10']);
    });

    it('builds the line with the port of this instance, without an account when there is no cloud', async function () {
        const { deps, sent } = makeDeps({ config: { bind: '0.0.0.0', port: 8091, secure: true, auth: true } });
        const result = await buildVisuAppPayload(deps);

        expect(decode(result.payload)).to.equal(
            'iotConfig|port:8091|ips:192.168.1.10/255.255.255.0,10.0.0.5/255.255.0.0|cu:|cp:|https:true|auth:true',
        );
        expect(result.source).to.equal('');
        expect(sent).to.have.lengthOf(0);
    });

    it('puts the addresses of the home network first and leaves out those of containers', async function () {
        const interfaces = {
            docker0: [{ family: 'IPv4', internal: false, address: '172.17.0.1', netmask: '255.255.0.0' }],
            'br-1a2b': [{ family: 'IPv4', internal: false, address: '172.18.0.1', netmask: '255.255.0.0' }],
            tun0: [{ family: 'IPv4', internal: false, address: '100.64.0.2', netmask: '255.255.255.255' }],
            usb0: [{ family: 'IPv4', internal: false, address: '169.254.7.7', netmask: '255.255.0.0' }],
            eth0: [{ family: 'IPv4', internal: false, address: '192.168.1.10', netmask: '255.255.255.0' }],
        };
        const { deps } = makeDeps({
            getObject: () => Promise.resolve({ native: { hardware: { networkInterfaces: interfaces } } }),
        });
        expect(await getAddresses(deps)).to.deep.equal(['192.168.1.10/255.255.255.0', '100.64.0.2/255.255.255.255']);
    });

    it('keeps the addresses of containers when the host has no other', async function () {
        const interfaces = {
            docker0: [{ family: 'IPv4', internal: false, address: '172.17.0.1', netmask: '255.255.0.0' }],
        };
        const { deps } = makeDeps({
            getObject: () => Promise.resolve({ native: { hardware: { networkInterfaces: interfaces } } }),
        });
        expect(await getAddresses(deps)).to.deep.equal(['172.17.0.1/255.255.0.0']);
    });

    it('takes the account from the line of a running cloud instance, the rest from this instance', async function () {
        const { deps, sent } = makeDeps({
            getInstances: (adapter: string) =>
                Promise.resolve(
                    adapter === 'cloud'
                        ? [
                              { _id: 'system.adapter.cloud.1', common: { enabled: false }, native: {} },
                              {
                                  _id: 'system.adapter.cloud.0',
                                  common: { enabled: true },
                                  native: { credentialType: 'manager', credentialId: 'abc' },
                              },
                          ]
                        : [],
                ),
            isAlive: (instance: string) => Promise.resolve(instance === 'cloud.0'),
        });
        const result = await buildVisuAppPayload(deps);

        expect(decode(result.payload)).to.equal(
            'iotConfig|port:8091|ips:192.168.1.10/255.255.255.0,10.0.0.5/255.255.0.0' +
                '|cu:me@example.com|cp:secret|https:false|auth:false',
        );
        expect(result).to.include({ source: 'cloud.0', login: 'me@example.com', instance: 'cloud.0' });
        expect(result.reason).to.equal(undefined);
        expect(sent).to.deep.equal([
            {
                instance: 'cloud.0',
                command: 'qrCode',
                message: { instance: 'lovelace.0', credentialType: 'manager', credentialId: 'abc' },
            },
        ]);
    });

    it('writes a password with an umlaut with the bytes cloud writes', async function () {
        const { deps } = makeDeps({
            getInstances: () => Promise.resolve(CLOUD),
            sendTo: () => Promise.resolve(cloudLine('me@example.com', 'pässword|x')),
        });
        const result = await buildVisuAppPayload(deps);
        expect(Buffer.from(result.payload, 'base64').toString('latin1')).to.contain('|cp:pässword|x|https:false|');
    });

    it('says why there is no account, and builds the line without one', async function () {
        const cases: [Partial<VisuAppDeps>, string, string][] = [
            [{ getInstances: () => Promise.resolve([]) }, 'noCloud', ''],
            [{ isAlive: () => Promise.resolve(false) }, 'notRunning', 'cloud.0'],
            // a cloud instance that works with its APP-KEY answers with a line without a password
            [{ sendTo: () => Promise.resolve(cloudLine('email.com', '')) }, 'noCredentials', 'cloud.0'],
            [{ sendTo: () => Promise.resolve({ error: 'error_credentials' }) }, 'noCredentials', 'cloud.0'],
            [{ sendTo: () => Promise.resolve({ error: 'error_ssl' }) }, 'ssl', 'cloud.0'],
            [{ sendTo: () => Promise.resolve({ error: 'error_no_web' }) }, 'failed', 'cloud.0'],
            [{ sendTo: () => Promise.reject(new Error('timeout')) }, 'failed', 'cloud.0'],
        ];
        for (const [over, reason, instance] of cases) {
            const { deps } = makeDeps({ getInstances: () => Promise.resolve(CLOUD), ...over });
            const result = await buildVisuAppPayload(deps);
            expect(result, reason).to.include({ source: '', login: '', reason, instance });
            expect(decode(result.payload), reason).to.match(
                /^iotConfig\|port:8091\|ips:.*\|cu:\|cp:\|https:false\|auth:false$/,
            );
        }
    });

    it('does not ask a cloud instance that is not running, and names the one that only has to be started', async function () {
        const two = [
            { _id: 'system.adapter.cloud.0', common: { enabled: true }, native: {} },
            { _id: 'system.adapter.cloud.1', common: { enabled: true }, native: {} },
        ];
        const { deps, sent } = makeDeps({
            getInstances: () => Promise.resolve(two),
            isAlive: (instance: string) => Promise.resolve(instance === 'cloud.1'),
            sendTo: (instance, command, message) => {
                sent.push({ instance, command, message });
                return Promise.resolve(cloudLine('', ''));
            },
        });
        const result = await buildVisuAppPayload(deps);
        expect(sent.map(m => m.instance)).to.deep.equal(['cloud.1']);
        // cloud.1 has no account at all, cloud.0 may have one
        expect(result).to.include({ reason: 'notRunning', instance: 'cloud.0' });

        // an instance that was asked and refused says more than one that is not running
        const refused = makeDeps({
            getInstances: () => Promise.resolve(two),
            isAlive: (instance: string) => Promise.resolve(instance === 'cloud.1'),
            sendTo: () => Promise.resolve({ error: 'error_ssl' }),
        });
        expect(await buildVisuAppPayload(refused.deps)).to.include({ reason: 'ssl', instance: 'cloud.1' });
    });

    it('does not ask a cloud instance whose account is not one of iobroker.pro', async function () {
        // cloud answers `qrCode` with the login and password it has, whatever its settings say
        const cases: [Record<string, unknown>, string, string | undefined][] = [
            // works with its APP-KEY, the login is left from before
            [{ useCredentials: false, login: 'old@example.com', pass: 'old' }, 'noCredentials', undefined],
            [{ useCredentials: true, server: 'iobroker.net' }, 'otherServer', 'iobroker.net'],
        ];
        for (const [native, reason, server] of cases) {
            const { deps, sent } = makeDeps({
                getInstances: () =>
                    Promise.resolve([{ _id: 'system.adapter.cloud.0', common: { enabled: true }, native }]),
            });
            const result = await buildVisuAppPayload(deps);
            expect(sent, reason).to.have.lengthOf(0);
            expect(result, reason).to.include({ source: '', login: '', reason, instance: 'cloud.0' });
            expect(result.server, reason).to.equal(server);
            expect(decode(result.payload), reason).to.contain('|cu:|cp:|');
        }

        // asked: iobroker.pro, or no server set (which is iobroker.pro for cloud)
        for (const native of [{ useCredentials: true, server: 'iobroker.pro' }, { server: '' }, {}]) {
            const { deps, sent } = makeDeps({
                getInstances: () =>
                    Promise.resolve([{ _id: 'system.adapter.cloud.0', common: { enabled: true }, native }]),
            });
            const result = await buildVisuAppPayload(deps);
            expect(sent, JSON.stringify(native)).to.have.lengthOf(1);
            expect(result, JSON.stringify(native)).to.include({ source: 'cloud.0', login: 'me@example.com' });
        }
    });

    it('prefers an instance that only has to be started to one whose settings rule it out', async function () {
        const { deps, sent } = makeDeps({
            getInstances: () =>
                Promise.resolve([
                    { _id: 'system.adapter.cloud.0', common: { enabled: true }, native: { useCredentials: false } },
                    { _id: 'system.adapter.cloud.1', common: { enabled: true }, native: { useCredentials: true } },
                ]),
            isAlive: (instance: string) => Promise.resolve(instance === 'cloud.0'),
        });
        const result = await buildVisuAppPayload(deps);
        expect(sent).to.have.lengthOf(0);
        expect(result).to.include({ reason: 'notRunning', instance: 'cloud.1' });
    });

    describe('describeVisuApp', function () {
        const addresses = ['192.168.1.10/255.255.255.0', '10.0.0.5'];

        it('names the addresses in their order and the account with its instance, not the password', async function () {
            const { deps } = makeDeps({ getInstances: () => Promise.resolve(CLOUD) });
            const result = await buildVisuAppPayload(deps);
            const text = describeVisuApp(result, deps.config, 'en');
            expect(text).to.equal(
                'Address in the code: http://192.168.1.10:8091, http://10.0.0.5:8091\n' +
                    'ioBroker.pro account in the code: me@example.com (from cloud.0)',
            );
            expect(text).to.not.contain('secret');
        });

        it('says in the language of the system why there is no account', function () {
            const none = { addresses, source: '', login: '' };
            expect(
                describeVisuApp(
                    { ...none, reason: 'noCredentials', instance: 'cloud.0' },
                    { port: 8443, secure: true },
                    'de',
                ),
            ).to.equal(
                'Adresse im Code: https://192.168.1.10:8443, https://10.0.0.5:8443\n' +
                    'Kein ioBroker.pro-Konto im Code: cloud.0 arbeitet ohne Login und Passwort (APP-KEY), die App braucht beides.',
            );
            expect(describeVisuApp({ ...none, reason: 'noCloud', instance: '' }, { port: 8091 }, 'de')).to.contain(
                'Es gibt keine cloud-Instanz.',
            );
            expect(
                describeVisuApp({ ...none, reason: 'notRunning', instance: 'cloud.0' }, { port: 8091 }, 'de'),
            ).to.contain('cloud.0 läuft nicht.');
            expect(
                describeVisuApp(
                    { ...none, reason: 'otherServer', instance: 'cloud.0', server: 'iobroker.net' },
                    { port: 8091 },
                    'de',
                ),
            ).to.contain(
                'cloud.0 nutzt einen anderen Server (iobroker.net), die App meldet sich nur bei iobroker.pro an.',
            );
        });

        it('falls back to English for a language it has no texts for, and has every text in every language', function () {
            const none = { addresses: [], source: '', login: '' };
            expect(describeVisuApp({ ...none, reason: 'ssl', instance: 'cloud.0' }, { port: 8091 }, 'xx')).to.equal(
                'Address in the code: -\n' +
                    'No ioBroker.pro account in the code: with authentication and https together cloud.0 does not hand it out.',
            );
            const languages = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];
            const reasons = ['noCloud', 'notRunning', 'noCredentials', 'otherServer', 'ssl', 'failed'] as const;
            for (const lang of languages) {
                const texts = new Set<string>();
                for (const reason of reasons) {
                    const text = describeVisuApp(
                        { ...none, reason, instance: 'cloud.7', server: 'iobroker.net' },
                        { port: 8091 },
                        lang,
                    );
                    expect(text, `${lang} ${reason}`).to.not.match(/%\w/);
                    expect(text.includes('iobroker.net'), `${lang} ${reason}`).to.equal(reason === 'otherServer');
                    if (reason !== 'noCloud') {
                        expect(text, `${lang} ${reason}`).to.contain('cloud.7');
                    }
                    texts.add(text);
                }
                expect(texts.size, lang).to.equal(reasons.length);
                const account = describeVisuApp(
                    { ...none, source: 'cloud.7', login: 'me@example.com', instance: 'cloud.7' },
                    { port: 8091 },
                    lang,
                );
                expect(account, lang).to.contain('me@example.com').and.to.contain('cloud.7');
                if (lang !== 'en') {
                    expect(account, lang).to.not.equal(
                        describeVisuApp(
                            { ...none, source: 'cloud.7', login: 'me@example.com', instance: 'cloud.7' },
                            { port: 8091 },
                            'en',
                        ),
                    );
                }
            }
        });
    });
});
