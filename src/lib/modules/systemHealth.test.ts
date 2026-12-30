import { expect } from 'chai';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SystemHealthModule = require('../modules/systemHealth');

const SYSTEM = { platform: 'docker', system: 'linux x64', node: 'v22.21.1', memory: 8 * 1024 ** 3 };

const LAST_CHECK = Date.parse('2026-12-30T08:00:00.000Z');

const HEALTH_STATES = {
    'admin.1.health.score': { val: 40 },
    'admin.0.health.score': { val: 87 },
    'admin.0.health.problems': { val: 2 },
    'admin.0.health.errors': { val: 0 },
    'admin.0.health.warnings': { val: 2 },
    'admin.0.health.lastCheck': { val: LAST_CHECK },
    'admin.0.health.report': { val: '{}' },
};

function makeModule(options: {
    admin?: boolean;
    system?: typeof SYSTEM;
    hostObject?: () => Promise<unknown>;
    states?: Record<string, unknown>;
}): { mod: any; sent: any[]; ws: { send(data: string): void } } {
    const sent: any[] = [];
    const mod = new SystemHealthModule({
        adapter: {
            host: 'myhost',
            version: '7.7.0',
            namespace: 'lovelace.0',
            getForeignObjectAsync: (id: string) =>
                options.hostObject
                    ? options.hostObject()
                    : Promise.resolve(id === 'system.host.myhost' ? { common: { installedVersion: '7.0.7' } } : null),
            getForeignStatesAsync: () => Promise.resolve(options.states || {}),
        },
        isAdmin: () => options.admin !== false,
        getEntityCount: () => 44,
        getSystemFacts: () => options.system || SYSTEM,
    });
    return { mod, sent, ws: { send: (data: string) => sent.push(JSON.parse(data)) } };
}

describe('modules/systemHealth', function () {
    it('acknowledges the subscription, sends everything in one event and ends it', async function () {
        const { mod, sent, ws } = makeModule({ states: HEALTH_STATES });
        const handled = await mod.processMessage(ws, { type: 'system_health/info', id: 7 });

        expect(handled).to.equal(true);
        expect(sent[0]).to.deep.equal({ id: 7, type: 'result', success: true, result: null });
        expect(sent[1]).to.have.lengthOf(2);
        expect(sent[1][0]).to.include({ id: 7, type: 'event' });
        expect(sent[1][0].event.type).to.equal('initial');
        expect(sent[1][1]).to.deep.equal({ id: 7, type: 'event', event: { type: 'finish' } });
    });

    it('tells an administrator about the host and the adapter', async function () {
        const { mod, sent, ws } = makeModule({});
        await mod.processMessage(ws, { type: 'system_health/info', id: 1 });

        expect(sent[1][0].event.data).to.deep.equal({
            homeassistant: {
                info: {
                    installation_type: 'ioBroker (docker)',
                    version: '7.7.0',
                    js_controller: '7.0.7',
                    nodejs: 'v22.21.1',
                    platform: 'docker (linux x64)',
                    host: 'myhost',
                    memory: '8.0 GB',
                    entities: 44,
                },
            },
        });
    });

    it('adds what the first admin instance found about the health of the system', async function () {
        const { mod, sent, ws } = makeModule({ states: HEALTH_STATES });
        await mod.processMessage(ws, { type: 'system_health/info', id: 1 });

        expect(sent[1][0].event.data.iobroker_health).to.deep.equal({
            info: {
                score: '87 / 100',
                problems: 2,
                errors: 0,
                warnings: 2,
                last_check: { type: 'date', value: '2026-12-30T08:00:00.000Z' },
            },
        });
    });

    it('tells a user who is no administrator only the kind of installation', async function () {
        const { mod, sent, ws } = makeModule({ admin: false, states: HEALTH_STATES });
        await mod.processMessage(ws, { type: 'system_health/info', id: 1 });

        expect(sent[1][0].event.data).to.deep.equal({
            homeassistant: { info: { installation_type: 'ioBroker (docker)' } },
        });
    });

    it('does not repeat the platform when it is the operating system', async function () {
        const { mod, sent, ws } = makeModule({ system: { ...SYSTEM, platform: 'linux' } });
        await mod.processMessage(ws, { type: 'system_health/info', id: 1 });

        expect(sent[1][0].event.data.homeassistant.info).to.include({
            installation_type: 'ioBroker (linux)',
            platform: 'linux x64',
        });
    });

    it('still answers when the object of the host cannot be read', async function () {
        const { mod, sent, ws } = makeModule({ hostObject: () => Promise.reject(new Error('no access')) });
        await mod.processMessage(ws, { type: 'system_health/info', id: 1 });

        const info = sent[1][0].event.data.homeassistant.info;
        expect(info).to.include({ installation_type: 'ioBroker (docker)', version: '7.7.0', entities: 44 });
        expect(info).to.not.have.property('js_controller');
    });

    it('describes the machine it runs on when nothing else is given', async function () {
        const sent: any[] = [];
        const mod = new SystemHealthModule({
            adapter: {
                namespace: 'lovelace.0',
                getForeignObjectAsync: () => Promise.resolve(null),
                getForeignStatesAsync: () => Promise.resolve({}),
            },
            isAdmin: () => true,
            getEntityCount: () => 0,
        });
        await mod.processMessage(
            { send: (data: string) => sent.push(JSON.parse(data)) },
            { type: 'system_health/info', id: 1 },
        );

        const info = sent[1][0].event.data.homeassistant.info;
        expect(info.installation_type).to.match(/^ioBroker \(.+\)$/);
        expect(info.nodejs).to.equal(process.version);
        expect(info.memory).to.match(/^\d+\.\d GB$/);
        expect(info.host).to.be.a('string').that.is.not.empty;
    });

    it('names the rows in German for German and in English for every other language', function () {
        const { mod } = makeModule({});
        const de = mod.getTranslations('de');
        const fr = mod.getTranslations('fr');

        expect(de['component.homeassistant.system_health.info.installation_type']).to.equal('Installationsart');
        expect(fr['component.homeassistant.system_health.info.installation_type']).to.equal('Installation type');
        expect(de['component.iobroker_health.title']).to.equal('Systemgesundheit (ioBroker Admin)');
        expect(fr['component.iobroker_health.system_health.info.last_check']).to.equal('Last check');
    });

    it('leaves other messages to the other modules', async function () {
        const { mod, sent, ws } = makeModule({});
        expect(await mod.processMessage(ws, { type: 'system_health/other', id: 1 })).to.equal(false);
        expect(sent).to.have.lengthOf(0);
    });
});
