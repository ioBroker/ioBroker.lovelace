import { expect } from 'chai';
import {
    AGENT_COMMANDS,
    DEFAULT_ENTITIES,
    MAX_ENTITIES,
    agentGetCardTypes,
    agentGetDashboardConfig,
    agentGetDashboards,
    agentGetEntities,
    agentHelp,
    agentSetDashboardConfig,
    unknownCommand,
    type AgentContext,
    type AgentDashboard,
} from './agentApi';

/**
 * An entity as the server keeps it, reduced to what the agent API reads.
 *
 * @param entity_id the entity_id
 * @param name the friendly name
 * @param context the ioBroker context of the entity
 * @param extra further fields of the entity
 */
function entity(
    entity_id: string,
    name: string,
    context: Record<string, unknown> = {},
    extra: Record<string, unknown> = {},
): Record<string, unknown> {
    return {
        entity_id,
        state: 'on',
        ...extra,
        attributes: { friendly_name: name, ...(extra.attributes || {}) },
        context,
    };
}

const ENTITIES = [
    entity('light.living_room_lamp', 'Living room lamp', {
        id: 'hm.0.lamp',
        iobType: 'light',
        room: 'Living room',
        func: 'Light',
        deviceId: 'hm.0.lamp',
        STATE: { getId: 'hm.0.lamp.STATE', setId: 'hm.0.lamp.STATE' },
    }),
    entity('switch.kitchen_socket', 'Kitchen socket', {
        id: 'hm.0.socket',
        iobType: 'socket',
        room: 'Kitchen',
        func: 'Power',
        STATE: { getId: 'hm.0.socket.STATE' },
    }),
    entity(
        'sensor.outside_temperature',
        'Outside temperature',
        {
            id: 'hm.0.weather',
            iobType: 'temperature',
            STATE: { getId: 'hm.0.weather.TEMP' },
            ATTRIBUTES: [{ attribute: 'humidity', getId: 'hm.0.weather.HUM' }],
        },
        {
            isManual: true,
            attributes: { device_class: 'temperature', unit_of_measurement: '°C' },
        },
    ),
];

describe('lib/agentApi', function () {
    describe('help', function () {
        it('answers the help text and every command with its write flag', function () {
            const answer = agentHelp();
            expect(answer.help).to.include('getEntities');
            expect(answer.help).to.include('setDashboardConfig');
            expect(answer.commands).to.deep.equal(AGENT_COMMANDS);
            const write = answer.commands.filter(c => c.write).map(c => c.command);
            expect(write).to.have.members([
                'setDashboardConfig',
                'show',
                'hide',
                'ask',
                'addItem',
                'updateItem',
                'completeItem',
                'removeItem',
                'send',
            ]);
            // a command of the shared catalog carries its `<family>.<command>`, which is how a client
            // finds every adapter of a kind
            expect(answer.commands.find(c => c.command === 'show')?.standard).to.equal('screen.show');
            expect(answer.commands.find(c => c.command === 'addItem')?.standard).to.equal('list.addItem');
            expect(answer.help).to.include('addItem {list?, text');
        });

        it('answers an unknown command instead of leaving the caller waiting', function () {
            const answer = unknownCommand('whatIsThis');
            expect(answer.error).to.include('whatIsThis');
            expect(answer.reason).to.equal('NOT_SUPPORTED');
            expect(answer.commands).to.include('getEntities');
        });
    });

    describe('getEntities', function () {
        it('answers every entity with the fields a card needs, and counts the domains', function () {
            const answer = agentGetEntities({}, ENTITIES);
            expect(answer.total).to.equal(3);
            expect(answer.returned).to.equal(3);
            expect(answer.domains).to.deep.equal({ light: 1, switch: 1, sensor: 1 });
            const lamp = answer.entities.find(e => e.id === 'light.living_room_lamp');
            expect(lamp).to.deep.equal({
                id: 'light.living_room_lamp',
                name: 'Living room lamp',
                domain: 'light',
                state: 'on',
                manual: false,
                room: 'Living room',
                function: 'Light',
                iobId: 'hm.0.lamp.STATE',
                device: 'hm.0.lamp',
                iobType: 'light',
            });
        });

        it('reports device_class, unit and the manual flag', function () {
            const answer = agentGetEntities({ domain: 'sensor' }, ENTITIES);
            expect(answer.entities).to.have.length(1);
            expect(answer.entities[0].deviceClass).to.equal('temperature');
            expect(answer.entities[0].unit).to.equal('°C');
            expect(answer.entities[0].manual).to.equal(true);
        });

        it('names both ioBroker states when reading and writing differ', function () {
            const entities = [
                entity('light.lamp', 'Lamp', { STATE: { getId: 'hm.0.lamp.STATE', setId: 'hm.0.lamp.SET' } }),
            ];
            expect(agentGetEntities({}, entities).entities[0].iobId).to.equal('hm.0.lamp.STATE / hm.0.lamp.SET');
        });

        it('filters by domain, room and function', function () {
            expect(agentGetEntities({ domain: 'switch' }, ENTITIES).entities.map(e => e.id)).to.deep.equal([
                'switch.kitchen_socket',
            ]);
            expect(agentGetEntities({ room: 'kitchen' }, ENTITIES).entities.map(e => e.id)).to.deep.equal([
                'switch.kitchen_socket',
            ]);
            expect(agentGetEntities({ function: 'light' }, ENTITIES).entities.map(e => e.id)).to.deep.equal([
                'light.living_room_lamp',
            ]);
        });

        it('searches the entity_id, the friendly name and the ioBroker id', function () {
            expect(agentGetEntities({ search: 'LAMP' }, ENTITIES).total).to.equal(1);
            expect(agentGetEntities({ search: 'outside temp' }, ENTITIES).total).to.equal(1);
            expect(agentGetEntities({ search: 'hm.0.socket' }, ENTITIES).total).to.equal(1);
            expect(agentGetEntities({ search: 'nothing here' }, ENTITIES).total).to.equal(0);
        });

        it('answers the entities built from one ioBroker state, also through an attribute', function () {
            expect(agentGetEntities({ id: 'hm.0.weather.TEMP' }, ENTITIES).entities.map(e => e.id)).to.deep.equal([
                'sensor.outside_temperature',
            ]);
            expect(agentGetEntities({ id: 'hm.0.weather.HUM' }, ENTITIES).entities.map(e => e.id)).to.deep.equal([
                'sensor.outside_temperature',
            ]);
        });

        it('adds the attributes and the state behind each only when asked', function () {
            expect(agentGetEntities({ domain: 'sensor' }, ENTITIES).entities[0].attributes).to.equal(undefined);
            const withAttributes = agentGetEntities({ domain: 'sensor', attributes: true }, ENTITIES).entities[0];
            expect(withAttributes.attributes).to.deep.equal({
                humidity: 'hm.0.weather.HUM',
                friendly_name: 'Outside temperature',
                device_class: 'temperature',
                unit_of_measurement: '°C',
            });
        });

        it('pages with limit and offset, sorted by entity_id, and still counts all matches', function () {
            const answer = agentGetEntities({ limit: 1, offset: 1 }, ENTITIES);
            expect(answer.entities.map(e => e.id)).to.deep.equal(['sensor.outside_temperature']);
            expect(answer.total).to.equal(3);
            expect(answer.returned).to.equal(1);
            expect(answer.offset).to.equal(1);
            expect(answer.domains).to.deep.equal({ light: 1, switch: 1, sensor: 1 });
        });

        it('caps the limit so one answer cannot grow without bound', function () {
            const many = Array.from({ length: MAX_ENTITIES + 50 }, (_unused, i) =>
                entity(`light.lamp_${String(i).padStart(4, '0')}`, `Lamp ${i}`),
            );
            expect(agentGetEntities({ limit: 99999 }, many).returned).to.equal(MAX_ENTITIES);
            expect(agentGetEntities({}, many).returned).to.equal(DEFAULT_ENTITIES);
        });

        it('survives a message that is not an object and an entity without an id', function () {
            expect(agentGetEntities('nonsense', [...ENTITIES, { state: 'on' }]).total).to.equal(3);
        });
    });

    describe('dashboards', function () {
        const dashboards: AgentDashboard[] = [
            {
                id: 'lovelace',
                name: 'Home',
                main: true,
                config: {
                    views: [
                        {
                            title: 'Living room',
                            path: 'living',
                            cards: [
                                { type: 'entities', entities: ['light.living_room_lamp'] },
                                { type: 'vertical-stack', cards: [{ type: 'tile' }, { type: 'gauge' }] },
                            ],
                            badges: [{ entity: 'sensor.outside_temperature' }],
                        },
                        { title: 'Empty' },
                    ],
                },
            },
            { id: 'guests', name: 'Guests', main: false, config: { views: [] } },
        ];

        it('lists the dashboards with their views and counts nested cards', function () {
            const answer = agentGetDashboards(dashboards);
            expect(answer.dashboards[0]).to.deep.equal({
                id: 'lovelace',
                name: 'Home',
                main: true,
                views: [
                    { cards: 4, badges: 1, path: 'living', title: 'Living room' },
                    { cards: 0, badges: 0, title: 'Empty' },
                ],
            });
            expect(answer.dashboards[1].id).to.equal('guests');
        });

        it('answers the main dashboard without a name and another one by id or name', function () {
            expect((agentGetDashboardConfig({}, dashboards) as { dashboard: string }).dashboard).to.equal('lovelace');
            expect((agentGetDashboardConfig({ dashboard: 'guests' }, dashboards) as { name: string }).name).to.equal(
                'Guests',
            );
            expect(
                (agentGetDashboardConfig({ dashboard: 'Guests' }, dashboards) as { dashboard: string }).dashboard,
            ).to.equal('guests');
        });

        it('answers NOT_FOUND with the ids that exist for an unknown dashboard', function () {
            const answer = agentGetDashboardConfig({ dashboard: 'nope' }, dashboards) as {
                reason: string;
                candidates: string[];
            };
            expect(answer.reason).to.equal('NOT_FOUND');
            expect(answer.candidates).to.deep.equal(['lovelace', 'guests']);
        });
    });

    describe('setDashboardConfig', function () {
        /**
         * A context whose stored configurations can be inspected after the call.
         *
         * @param stored collects what was stored
         * @param stored.config the configuration that was stored
         * @param stored.urlPath the dashboard it was stored for
         */
        function context(stored: { config?: unknown; urlPath?: string }): AgentContext {
            return {
                entities: () => ENTITIES,
                dashboards: () => [
                    { id: 'lovelace', name: 'Home', main: true, config: { views: [] } },
                    { id: 'guests', name: 'Guests', main: false, config: { views: [] } },
                ],
                setDashboardConfig: (config: unknown, urlPath?: string) => {
                    stored.config = config;
                    stored.urlPath = urlPath;
                    return Promise.resolve();
                },
                listCards: () => Promise.resolve([]),
            };
        }

        it('stores the configuration of the main dashboard and counts views and cards', async function () {
            const stored: { config?: unknown; urlPath?: string } = {};
            const config = {
                views: [{ cards: [{ type: 'entities', entities: ['light.living_room_lamp'] }, { type: 'tile' }] }],
            };
            const answer = (await agentSetDashboardConfig({ config }, context(stored))) as {
                ok: true;
                dashboard: string;
                views: number;
                cards: number;
                unknownEntities: string[];
            };
            expect(answer.ok).to.equal(true);
            expect(answer.dashboard).to.equal('lovelace');
            expect(answer.views).to.equal(1);
            expect(answer.cards).to.equal(2);
            expect(answer.unknownEntities).to.deep.equal([]);
            expect(stored.config).to.deep.equal(config);
            expect(stored.urlPath).to.equal('lovelace');
        });

        it('stores the configuration of another dashboard under its url_path', async function () {
            const stored: { config?: unknown; urlPath?: string } = {};
            await agentSetDashboardConfig({ dashboard: 'guests', config: { views: [] } }, context(stored));
            expect(stored.urlPath).to.equal('guests');
        });

        it('names the entity_ids of the configuration the adapter does not serve', async function () {
            const stored: { config?: unknown; urlPath?: string } = {};
            const answer = (await agentSetDashboardConfig(
                {
                    config: {
                        views: [
                            {
                                cards: [
                                    { type: 'entities', entities: ['light.living_room_lamp', 'light.does_not_exist'] },
                                    { type: 'tile', entity: 'switch.invented' },
                                ],
                            },
                        ],
                    },
                },
                context(stored),
            )) as { unknownEntities: string[] };
            expect(answer.unknownEntities).to.deep.equal(['light.does_not_exist', 'switch.invented']);
        });

        it('names an entity of a domain the adapter has no entity of, and the target of an action', async function () {
            const stored: { config?: unknown; urlPath?: string } = {};
            const answer = (await agentSetDashboardConfig(
                {
                    config: {
                        views: [
                            {
                                cards: [
                                    { type: 'tile', entity: 'vacuum.invented' },
                                    {
                                        type: 'button',
                                        tap_action: {
                                            action: 'perform-action',
                                            perform_action: 'light.turn_on',
                                            target: { entity_id: 'light.target_gone' },
                                        },
                                    },
                                ],
                            },
                        ],
                    },
                },
                context(stored),
            )) as { unknownEntities: string[] };
            expect(answer.unknownEntities).to.deep.equal(['light.target_gone', 'vacuum.invented']);
        });

        it('does not take an ioBroker state id or a file name for an entity_id', async function () {
            const stored: { config?: unknown; urlPath?: string } = {};
            const answer = (await agentSetDashboardConfig(
                {
                    config: {
                        views: [
                            {
                                cards: [
                                    { type: 'custom:my-card', image: '/local/picture.png', state: 'hm.0.lamp.STATE' },
                                    // a file and a service that start like an entity of a domain the adapter has
                                    {
                                        type: 'button',
                                        entity: 'light.living_room_lamp',
                                        image: '/local/light.png',
                                        tap_action: { action: 'perform-action', perform_action: 'light.turn_on' },
                                    },
                                    { type: 'markdown', content: 'Switch light.turn_off or {{ states("light.x") }}' },
                                ],
                            },
                        ],
                    },
                },
                context(stored),
            )) as { unknownEntities: string[] };
            expect(answer.unknownEntities).to.deep.equal([]);
        });

        it('refuses a configuration that is not {views: [...]} and stores nothing', async function () {
            const stored: { config?: unknown; urlPath?: string } = {};
            for (const config of [undefined, 'views', [], {}, { views: {} }, { views: ['no object'] }]) {
                const answer = (await agentSetDashboardConfig({ config }, context(stored))) as { reason: string };
                expect(answer.reason, JSON.stringify(config)).to.equal('BAD_REQUEST');
            }
            expect(stored.config).to.equal(undefined);
        });

        it('refuses an unknown dashboard and stores nothing', async function () {
            const stored: { config?: unknown; urlPath?: string } = {};
            const answer = (await agentSetDashboardConfig(
                { dashboard: 'nope', config: { views: [] } },
                context(stored),
            )) as { reason: string; candidates: string[] };
            expect(answer.reason).to.equal('NOT_FOUND');
            expect(answer.candidates).to.deep.equal(['lovelace', 'guests']);
            expect(stored.config).to.equal(undefined);
        });
    });

    describe('getCardTypes', function () {
        it('answers the custom cards with the type a card has to use', async function () {
            const context = {
                entities: () => ENTITIES,
                dashboards: () => [],
                setDashboardConfig: () => Promise.resolve(),
                listCards: () =>
                    Promise.resolve([
                        { file: 'button-card.js', isDir: false, version: '4.1.2' },
                        { file: 'mini-graph-card.js', isDir: false },
                        { file: 'readme.md', isDir: false },
                        { file: 'subfolder', isDir: true },
                    ]),
            } as AgentContext;
            expect((await agentGetCardTypes(context)).cards).to.deep.equal([
                { type: 'custom:button-card', file: 'button-card.js', version: '4.1.2' },
                { type: 'custom:mini-graph-card', file: 'mini-graph-card.js' },
            ]);
        });
    });
});
