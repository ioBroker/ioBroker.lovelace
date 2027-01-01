import { expect } from 'chai';
import fs from 'node:fs';
import path from 'node:path';
import {
    collectHealth,
    collectNamedEntityIds,
    dashboardFindings,
    historyFinding,
    unknownEntitiesOf,
    type HealthFinding,
} from './health';

const LANGUAGES = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];

/**
 * What admin checks before it takes a finding (readAdapterFindings in admin, src/lib/health/adapters.ts).
 *
 * @param finding the finding
 */
function expectValidForAdmin(finding: HealthFinding): void {
    expect(finding.check).to.match(/^[A-Za-z0-9_-]{1,64}$/);
    expect(['error', 'warning', 'info']).to.include(finding.severity);
    expect(['running', 'config', 'devices', 'security', 'recovery', 'tidy']).to.include(finding.lens);
    expect(finding.subject).to.be.a('string').and.not.empty;
    expect(Object.keys(finding.title)).to.have.members(LANGUAGES);
    expect(Object.keys(finding.message)).to.have.members(LANGUAGES);
    for (const lang of LANGUAGES) {
        expect(finding.title[lang].length, `title ${lang}`).to.be.within(1, 120);
        expect(finding.message[lang].length, `message ${lang}`).to.be.within(1, 500);
        expect(finding.message[lang], `message ${lang}`).to.not.match(/%[a-z]/);
    }
    if (finding.link !== undefined) {
        expect(finding.link).to.match(/^(#|https?:\/\/|%\w+%:\/\/)/);
    }
}

const idsOf = (node: unknown): string[] => {
    const found = new Set<string>();
    collectNamedEntityIds(node, found);
    return [...found].sort();
};

describe('health', function () {
    it('io-package.json tells admin to ask for the findings', function () {
        const ioPackage = JSON.parse(fs.readFileSync(path.join(__dirname, '../../io-package.json'), 'utf8'));
        expect(ioPackage.common.supportedMessages.health).to.equal(true);
    });

    describe('collectNamedEntityIds', function () {
        it('reads the fields that name an entity', function () {
            expect(
                idsOf({
                    type: 'entities',
                    entity: 'light.one',
                    entities: ['light.two', { entity: 'light.three', name: 'Three' }, { type: 'divider' }],
                    camera_image: 'camera.door',
                    tap_action: { action: 'perform-action', target: { entity_id: ['light.four', 'light.five'] } },
                    hold_action: { action: 'call-service', service_data: { entity_id: 'light.six, light.seven' } },
                    visibility: [{ condition: 'state', entity: 'binary_sensor.home', state: 'on' }],
                }),
            ).to.deep.equal([
                'binary_sensor.home',
                'camera.door',
                'light.five',
                'light.four',
                'light.one',
                'light.seven',
                'light.six',
                'light.three',
                'light.two',
            ]);
        });

        it('finds the cards inside stacks and sections', function () {
            expect(
                idsOf({
                    sections: [
                        { cards: [{ type: 'vertical-stack', cards: [{ type: 'tile', entity: 'light.deep' }] }] },
                    ],
                    badges: [{ type: 'entity', entity: 'sensor.badge' }],
                }),
            ).to.deep.equal(['light.deep', 'sensor.badge']);
        });

        it('keeps ids with capital and non latin letters', function () {
            expect(idsOf({ entity: 'light.Hue_Color', entities: ['sensor.Температура'] })).to.deep.equal([
                'light.Hue_Color',
                'sensor.Температура',
            ]);
        });

        it('takes nothing that only looks like an entity', function () {
            expect(
                idsOf({
                    type: 'markdown',
                    content: 'The lamp is {{ states("light.in_template") }}, see sensor.in_text',
                    image: '/local/image.png',
                    tap_action: { action: 'perform-action', perform_action: 'light.turn_on', service: 'light.toggle' },
                    entity: '{{ "light.templated" }}',
                    entities: ['[[entity]]', 'light.*', 'all', ''],
                    url: 'https://example.com/camera.jpg',
                }),
            ).to.deep.equal([]);
        });

        it('leaves the filter of auto-entities alone', function () {
            expect(
                idsOf({
                    type: 'custom:auto-entities',
                    filter: { include: [{ entity_id: 'light.maybe_gone' }], exclude: [{ entity_id: 'light.other' }] },
                    card: { type: 'entities', entity: 'light.in_card' },
                }),
            ).to.deep.equal(['light.in_card']);
        });
    });

    describe('unknownEntitiesOf', function () {
        it('names the view an unknown entity is in first', function () {
            const config = {
                views: [
                    { title: 'Living room', cards: [{ type: 'tile', entity: 'light.known' }] },
                    { path: 'garden', cards: [{ type: 'tile', entity: 'light.gone' }] },
                    {
                        cards: [
                            { type: 'tile', entity: 'light.gone' },
                            { type: 'tile', entity: 'sensor.gone' },
                        ],
                    },
                ],
            };
            expect([...unknownEntitiesOf(config, new Set(['light.known']))]).to.deep.equal([
                ['light.gone', { label: 'garden', address: 'garden' }],
                // no path: the frontend finds the view by its position
                ['sensor.gone', { label: '#3', address: '2' }],
            ]);
        });

        it('copes with a config that is none', function () {
            expect(unknownEntitiesOf(null, new Set()).size).to.equal(0);
            expect(unknownEntitiesOf({ views: 'nope' }, new Set()).size).to.equal(0);
            expect(unknownEntitiesOf({ views: [null, 'x'] }, new Set()).size).to.equal(0);
            expect(unknownEntitiesOf({ strategy: { type: 'original-states' } }, new Set()).size).to.equal(0);
        });
    });

    describe('dashboardFindings', function () {
        const known = new Set(['light.known']);

        it('reports nothing for a dashboard whose entities exist', function () {
            const dashboards = [
                { id: 'lovelace', name: 'Home', config: { views: [{ cards: [{ entity: 'light.known' }] }] } },
            ];
            expect(dashboardFindings(dashboards, known)).to.deep.equal([]);
        });

        it('reports one finding per dashboard, the one with the most first', function () {
            const dashboards = [
                {
                    id: 'lovelace',
                    name: 'Home',
                    config: { views: [{ title: 'Main', cards: [{ entity: 'light.a' }] }] },
                },
                {
                    id: 'tablet-wall',
                    name: 'Tablet',
                    config: { views: [{ title: 'Main', cards: [{ entity: 'light.b' }, { entity: 'light.c' }] }] },
                },
            ];
            const findings = dashboardFindings(dashboards, known);
            expect(findings.map(f => f.subject)).to.deep.equal(['tablet-wall', 'lovelace']);
            findings.forEach(expectValidForAdmin);
            expect(findings[0].message.en).to.equal(
                'Dashboard "Tablet" shows entities that do not exist (2): light.b (Main), light.c (Main)',
            );
            expect(findings[0].message.de).to.include('Das Dashboard "Tablet" zeigt Entitäten, die es nicht gibt (2)');
            // admin opens the dashboard: the placeholders of common.localLinks
            expect(findings[0].link).to.equal('%protocol%://%ip%:%port%/tablet-wall/0');
            expect(findings[1].link).to.equal('%protocol%://%ip%:%port%/lovelace/0');
        });

        it('links to the first view that shows such an entity, not to the default view', function () {
            const linkOf = (config: unknown): string | undefined =>
                dashboardFindings([{ id: 'lovelace', name: 'Home', config }], known)[0].link;
            const gone = [{ type: 'tile', entity: 'light.gone' }];

            expect(
                linkOf({
                    views: [
                        { title: 'Home', path: 'home', cards: [{ type: 'tile', entity: 'light.known' }] },
                        { title: 'Sensoren', path: 'sensoren', cards: gone },
                        { title: 'Later', path: 'later', cards: [{ type: 'tile', entity: 'sensor.gone' }] },
                    ],
                }),
            ).to.equal('%protocol%://%ip%:%port%/lovelace/sensoren');
            // as the frontend reads the address: decodeURI
            expect(linkOf({ views: [{ path: 'küche oben', cards: gone }] })).to.equal(
                '%protocol%://%ip%:%port%/lovelace/k%C3%BCche%20oben',
            );
            // a path the address would read differently: the position finds the view
            expect(linkOf({ views: [{ cards: [] }, { path: 'a/b?c', cards: gone }] })).to.equal(
                '%protocol%://%ip%:%port%/lovelace/1',
            );
            // named outside of every view: the dashboard
            expect(linkOf({ views: [{ cards: [] }], background: { entity: 'light.gone' } })).to.equal(
                '%protocol%://%ip%:%port%/lovelace',
            );
        });

        it('keeps the message short when many entities are missing', function () {
            const cards = Array.from({ length: 80 }, (_, i) => ({
                entity: `sensor.a_rather_long_name_of_a_sensor_${i}`,
            }));
            const [finding] = dashboardFindings(
                [{ id: 'lovelace', name: 'Home', config: { views: [{ title: 'All of them', cards }] } }],
                known,
            );
            expectValidForAdmin(finding);
            expect(finding.message.en).to.include('(80)');
            expect(finding.message.en).to.match(/, … \(\+7\d\)$/);
        });

        it('takes a name with a $ as it is', function () {
            const [finding] = dashboardFindings(
                [{ id: 'x', name: 'Cost $& more', config: { views: [{ cards: [{ entity: 'light.a' }] }] } }],
                known,
            );
            expect(finding.message.en).to.include('Dashboard "Cost $& more" shows');
        });
    });

    describe('historyFinding', function () {
        it('says nothing when no history is selected', async function () {
            expect(await historyFinding('', () => Promise.reject(new Error('not asked')))).to.equal(undefined);
            expect(await historyFinding(undefined, () => Promise.reject(new Error('not asked')))).to.equal(undefined);
        });

        it('reports an instance that does not exist', async function () {
            let asked = '';
            const finding = await historyFinding('history.0', id => {
                asked = id;
                return Promise.resolve(null);
            });
            expect(asked).to.equal('system.adapter.history.0');
            expectValidForAdmin(finding!);
            expect(finding!.subject).to.equal('history.0');
            expect(finding!.message.en).to.equal(
                'The instance history.0 is selected for the history, but it does not exist. ' +
                    'History graphs, the logbook, statistics and the energy dashboard stay empty.',
            );
        });

        it('reports an instance that is disabled', async function () {
            const finding = await historyFinding('sql.0', () => Promise.resolve({ common: { enabled: false } }));
            expectValidForAdmin(finding!);
            expect(finding!.message.en).to.include('but it is disabled.');
            expect(finding!.message.de).to.include('aber sie ist deaktiviert.');
        });

        it('leaves an enabled instance to admin, which reports it if it does not run', async function () {
            expect(await historyFinding('sql.0', () => Promise.resolve({ common: { enabled: true } }))).to.equal(
                undefined,
            );
        });

        it('says nothing when the instance cannot be read', async function () {
            expect(await historyFinding('sql.0', () => Promise.reject(new Error('permissionError')))).to.equal(
                undefined,
            );
        });
    });

    describe('collectHealth', function () {
        const dashboards = [
            { id: 'lovelace', name: 'Home', config: { views: [{ cards: [{ entity: 'light.gone' }] }] } },
        ];
        const noHistory = { history: '', getObject: () => Promise.resolve(null) };

        it('reports the history and the dashboards', async function () {
            const findings = await collectHealth({
                ready: true,
                entityIds: ['light.known'],
                dashboards,
                history: 'history.0',
                getObject: () => Promise.resolve(null),
            });
            expect(findings.map(f => f.check)).to.deep.equal(['historyInstance', 'unknownEntities']);
        });

        it('says nothing about the dashboards while the entities are not read', async function () {
            expect(
                await collectHealth({ ready: false, entityIds: ['light.known'], dashboards, ...noHistory }),
            ).to.deep.equal([]);
            expect(await collectHealth({ ready: true, entityIds: [], dashboards, ...noHistory })).to.deep.equal([]);
        });

        it('reports no more than admin takes', async function () {
            const many = Array.from({ length: 30 }, (_, i) => ({ ...dashboards[0], id: `dashboard-${i}` }));
            const findings = await collectHealth({
                ready: true,
                entityIds: ['light.known'],
                dashboards: many,
                ...noHistory,
            });
            expect(findings).to.have.lengthOf(20);
            expect(new Set(findings.map(f => f.subject)).size).to.equal(20);
        });
    });
});
