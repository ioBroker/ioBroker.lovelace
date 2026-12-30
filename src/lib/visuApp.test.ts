import { expect } from 'chai';
import { buildVisuAppPayload, getAddresses, type VisuAppDeps } from './visuApp';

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
            return Promise.resolve('PAYLOAD-OF-CLOUD');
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

    it('lets a running cloud instance build the line for this instance, so its account is in it', async function () {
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

        expect(result).to.deep.equal({ payload: 'PAYLOAD-OF-CLOUD', source: 'cloud.0' });
        expect(sent).to.deep.equal([
            {
                instance: 'cloud.0',
                command: 'qrCode',
                message: { instance: 'lovelace.0', credentialType: 'manager', credentialId: 'abc' },
            },
        ]);
    });

    it('falls back to the line without an account when the cloud instance refuses or fails', async function () {
        for (const sendTo of [
            () => Promise.resolve({ error: 'error_ssl' }),
            () => Promise.reject(new Error('timeout')),
        ]) {
            const { deps } = makeDeps({
                getInstances: () =>
                    Promise.resolve([{ _id: 'system.adapter.cloud.0', common: { enabled: true }, native: {} }]),
                sendTo,
            });
            const result = await buildVisuAppPayload(deps);
            expect(result.source).to.equal('');
            expect(decode(result.payload)).to.match(
                /^iotConfig\|port:8091\|ips:.*\|cu:\|cp:\|https:false\|auth:false$/,
            );
        }
    });

    it('does not ask a cloud instance that is not running', async function () {
        const { deps, sent } = makeDeps({
            getInstances: () =>
                Promise.resolve([{ _id: 'system.adapter.cloud.0', common: { enabled: true }, native: {} }]),
            isAlive: () => Promise.resolve(false),
        });
        const result = await buildVisuAppPayload(deps);
        expect(sent).to.have.lengthOf(0);
        expect(result.source).to.equal('');
    });
});
