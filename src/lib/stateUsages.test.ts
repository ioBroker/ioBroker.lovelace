import { expect } from 'chai';
import {
    collectStateUsages,
    filterStateUsages,
    getStateUsages,
    type StateUsage,
    type UsageEntity,
} from './stateUsages';

/**
 * An entity as the converters build it, reduced to what the usages need.
 *
 * @param entity_id the entity_id
 * @param context the ioBroker context of the entity
 * @param extra further fields of the entity
 * @param extra.isManual the entity was configured by the user
 * @param extra.iobIds the ioBroker states the entity is subscribed to
 */
function entity(
    entity_id: string,
    context: UsageEntity['context'],
    extra?: { isManual?: boolean; iobIds?: string[] },
): UsageEntity {
    return { entity_id, context, ...extra };
}

describe('lib/stateUsages', function () {
    it('reports the main state as read and, when it is written, as write', function () {
        const usages = collectStateUsages({
            entities: [entity('switch.lamp', { id: 'hm.0.lamp', STATE: { getId: 'hm.0.lamp.STATE' } })],
            namespace: 'lovelace.0',
        });
        expect(usages).to.have.lengthOf(1);
        expect(usages[0]).to.deep.include({
            id: 'hm.0.lamp.STATE',
            access: ['read'],
            where: ['Entity "switch.lamp"', 'State'],
            objectId: 'system.adapter.lovelace.0',
            link: '#tab-instances/config/system.adapter.lovelace.0',
        });
    });

    it('merges read and write of the same state in the same place', function () {
        const usages = collectStateUsages({
            entities: [
                entity('light.lamp', {
                    id: 'hm.0.lamp',
                    STATE: { getId: 'hm.0.lamp.LEVEL', setId: 'hm.0.lamp.LEVEL' },
                }),
            ],
            namespace: 'lovelace.0',
        });
        expect(usages).to.have.lengthOf(1);
        expect(usages[0].access).to.deep.equal(['read', 'write']);
    });

    it('names the attribute and the service a state belongs to', function () {
        const usages = collectStateUsages({
            entities: [
                entity('climate.heating', {
                    id: 'hm.0.heating',
                    STATE: { getId: 'hm.0.heating.ACTUAL' },
                    ATTRIBUTES: [
                        { attribute: 'temperature', getId: 'hm.0.heating.SET', setId: 'hm.0.heating.SET' },
                        { attribute: 'humidity', getId: 'hm.0.heating.HUMIDITY' },
                    ],
                    COMMANDS: [{ service: 'set_temperature', setId: 'hm.0.heating.SET' }],
                }),
            ],
            namespace: 'lovelace.0',
        });
        const places = usages.map(u => ({ id: u.id, where: u.where[1], access: u.access }));
        expect(places).to.deep.equal([
            { id: 'hm.0.heating.ACTUAL', where: 'State', access: ['read'] },
            { id: 'hm.0.heating.SET', where: 'Attribute "temperature"', access: ['read', 'write'] },
            { id: 'hm.0.heating.HUMIDITY', where: 'Attribute "humidity"', access: ['read'] },
            { id: 'hm.0.heating.SET', where: 'Service "set_temperature"', access: ['write'] },
        ]);
    });

    it('reports the play/pause states of a command as written and the one it reads first', function () {
        const usages = collectStateUsages({
            entities: [
                entity('media_player.radio', {
                    id: 'sonos.0.radio',
                    COMMANDS: [
                        { service: 'media_play_pause', playId: 'sonos.0.radio.play', pauseId: 'sonos.0.radio.pause' },
                        { service: 'volume_up', setId: 'sonos.0.radio.volume', getId: 'sonos.0.radio.volume' },
                    ],
                }),
            ],
            namespace: 'lovelace.0',
        });
        expect(usages.map(u => [u.id, u.access])).to.deep.equal([
            ['sonos.0.radio.play', ['write']],
            ['sonos.0.radio.pause', ['write']],
            ['sonos.0.radio.volume', ['read', 'write']],
        ]);
    });

    it('points a manual entity at the custom settings of its object', function () {
        const usages = collectStateUsages({
            entities: [
                entity(
                    'light.manual',
                    { id: 'alias.0.manual', STATE: { getId: 'alias.0.manual.state' } },
                    { isManual: true },
                ),
            ],
            namespace: 'lovelace.0',
        });
        expect(usages[0]).to.deep.include({
            where: ['Manual entity "light.manual"', 'State'],
            objectId: 'alias.0.manual',
            link: '#tab-objects/settings/alias.0.manual',
        });
    });

    it('reports a subscribed state that is in none of the mappings', function () {
        const usages = collectStateUsages({
            entities: [
                entity(
                    'input_select.mode',
                    { id: 'javascript.0.mode', STATE: { getId: 'javascript.0.mode' } },
                    { iobIds: ['javascript.0.mode', 'javascript.0.mode.list'] },
                ),
            ],
            namespace: 'lovelace.0',
        });
        expect(usages.map(u => [u.id, u.where[1]])).to.deep.equal([
            ['javascript.0.mode', 'State'],
            ['javascript.0.mode.list', 'Further state'],
        ]);
    });

    it('keeps one usage per entity when two entities use the same state', function () {
        const usages = collectStateUsages({
            entities: [
                entity('sensor.battery', { id: 'hm.0.lamp.LOWBAT', STATE: { getId: 'hm.0.lamp.LOWBAT' } }),
                entity('binary_sensor.battery', { id: 'hm.0.lamp', STATE: { getId: 'hm.0.lamp.LOWBAT' } }),
            ],
            namespace: 'lovelace.0',
        });
        expect(usages).to.have.lengthOf(2);
        expect(usages.map(u => u.where[0])).to.deep.equal([
            'Entity "sensor.battery"',
            'Entity "binary_sensor.battery"',
        ]);
    });

    it('translates the places and falls back to English for an unknown language', function () {
        const entities = [
            entity('light.lamp', {
                id: 'hm.0.lamp',
                STATE: { getId: 'hm.0.lamp.STATE' },
                ATTRIBUTES: [{ attribute: 'brightness', getId: 'hm.0.lamp.LEVEL' }],
            }),
        ];
        const german = collectStateUsages({ entities, namespace: 'lovelace.0', lang: 'de' });
        expect(german.map(u => u.where)).to.deep.equal([
            ['Entität "light.lamp"', 'Status'],
            ['Entität "light.lamp"', 'Attribut "brightness"'],
        ]);
        const unknown = collectStateUsages({
            entities,
            namespace: 'lovelace.0',
            lang: 'kl' as ioBroker.Languages,
        });
        expect(unknown[0].where).to.deep.equal(['Entity "light.lamp"', 'State']);
    });

    it('filters by the requested ids', function () {
        const usages = collectStateUsages({
            entities: [
                entity('light.lamp', {
                    id: 'hm.0.lamp',
                    STATE: { getId: 'hm.0.lamp.STATE' },
                    ATTRIBUTES: [{ attribute: 'brightness', getId: 'hm.0.lamp.LEVEL' }],
                }),
            ],
            namespace: 'lovelace.0',
        });
        expect(filterStateUsages(usages, ['hm.0.lamp.LEVEL']).map(u => u.id)).to.deep.equal(['hm.0.lamp.LEVEL']);
        expect(filterStateUsages(usages, [])).to.have.lengthOf(2);
        expect(filterStateUsages(usages)).to.have.lengthOf(2);
    });

    describe('dashboards', function () {
        const entities = [
            entity('light.lamp', {
                id: 'hm.0.lamp',
                STATE: { getId: 'hm.0.lamp.STATE', setId: 'hm.0.lamp.STATE' },
                ATTRIBUTES: [{ attribute: 'brightness', getId: 'hm.0.lamp.LEVEL' }],
            }),
            entity('switch.other', { id: 'hm.0.sw', STATE: { getId: 'hm.0.sw.STATE' } }),
        ];

        /**
         * The usages that name a card of a dashboard
         *
         * @param dashboards the dashboards to walk
         * @param resolveCardEntities resolves the entities of a filter card
         */
        function onDashboards(
            dashboards: { name: string; config: unknown }[],
            resolveCardEntities?: (card: Record<string, unknown>) => string[],
        ): StateUsage[] {
            return collectStateUsages({ entities, namespace: 'lovelace.0', dashboards, resolveCardEntities }).filter(
                usage => usage.where[0].startsWith('Dashboard'),
            );
        }

        it('names the dashboard, the view and the card that shows an entity', function () {
            const usages = onDashboards([
                {
                    name: 'Home',
                    config: {
                        views: [
                            { title: 'Living room', cards: [{ type: 'light', entity: 'light.lamp', title: 'Lamp' }] },
                        ],
                    },
                },
            ]);
            expect(usages.map(u => [u.id, u.access])).to.deep.equal([
                ['hm.0.lamp.STATE', ['read', 'write']],
                ['hm.0.lamp.LEVEL', ['read']],
            ]);
            expect(usages[0].where).to.deep.equal(['Dashboard "Home"', 'View "Living room"', 'Card "Lamp"']);
            expect(usages[0].link).to.equal('#tab-instances/config/system.adapter.lovelace.0');
        });

        it('finds the entities of nested cards, of a list and of a template', function () {
            const usages = onDashboards([
                {
                    name: 'Rooms',
                    config: {
                        views: [
                            {
                                path: 'second',
                                cards: [
                                    {
                                        type: 'vertical-stack',
                                        cards: [
                                            { type: 'entities', entities: ['light.lamp', { entity: 'switch.other' }] },
                                            { type: 'markdown', content: "{{ states('light.lamp') }}" },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                },
            ]);
            // a nested card belongs to the card it is in, so all of them are one place
            expect(usages.map(u => u.id)).to.have.members(['hm.0.lamp.STATE', 'hm.0.lamp.LEVEL', 'hm.0.sw.STATE']);
            for (const usage of usages) {
                expect(usage.where).to.deep.equal(['Dashboard "Rooms"', 'View "second"', 'Card "vertical-stack"']);
            }
        });

        it('reports the cards of the sections of a view and its badges', function () {
            const usages = onDashboards([
                {
                    name: 'Home',
                    config: {
                        views: [
                            {
                                title: 'Grid',
                                sections: [{ type: 'grid', cards: [{ type: 'tile', entity: 'light.lamp' }] }],
                                badges: [{ type: 'entity', entity: 'switch.other' }],
                            },
                        ],
                    },
                },
            ]);
            expect(usages.map(u => [u.id, u.where[2]])).to.deep.equal([
                ['hm.0.lamp.STATE', 'Card "light.lamp"'],
                ['hm.0.lamp.LEVEL', 'Card "light.lamp"'],
                ['hm.0.sw.STATE', 'Badge "switch.other"'],
            ]);
        });

        it('keeps two cards without a name apart', function () {
            const usages = onDashboards([
                {
                    name: 'Home',
                    config: {
                        views: [{ cards: [{ entities: ['light.lamp'] }, { entities: ['switch.other'] }] }],
                    },
                },
            ]);
            expect(usages.map(u => u.where.join(' > '))).to.deep.equal([
                'Dashboard "Home" > View "#1" > Card "#1"',
                'Dashboard "Home" > View "#1" > Card "#1"',
                'Dashboard "Home" > View "#1" > Card "#2"',
            ]);
        });

        it('reports the entities a filter card lists (custom:auto-entities)', function () {
            const usages = onDashboards(
                [
                    {
                        name: 'Home',
                        config: {
                            views: [
                                {
                                    title: 'All',
                                    cards: [
                                        { type: 'custom:auto-entities', filter: { include: [{ domain: 'light' }] } },
                                    ],
                                },
                            ],
                        },
                    },
                ],
                card => (card.type === 'custom:auto-entities' ? ['light.lamp'] : []),
            );
            expect(usages.map(u => u.id)).to.deep.equal(['hm.0.lamp.STATE', 'hm.0.lamp.LEVEL']);
            expect(usages[0].where[2]).to.equal('Card "custom:auto-entities"');
        });

        it('reports the state a condition of the view looks at', function () {
            const usages = onDashboards([
                {
                    name: 'Home',
                    config: {
                        views: [
                            {
                                title: 'Guests',
                                visible: [{ condition: 'state', entity: 'switch.other', state: 'on' }],
                                cards: [],
                            },
                        ],
                    },
                },
            ]);
            expect(usages.map(u => [u.id, u.where])).to.deep.equal([
                ['hm.0.sw.STATE', ['Dashboard "Home"', 'View "Guests"']],
            ]);
        });

        it('ignores entity ids it does not serve and a config without views', function () {
            const usages = onDashboards([
                { name: 'Ghosts', config: { views: [{ cards: [{ type: 'entities', entities: ['light.ghost'] }] }] } },
                { name: 'Strategy', config: { strategy: { type: 'original-states' } } },
            ]);
            expect(usages).to.be.empty;
        });

        it('translates the places of a card', function () {
            const usages = collectStateUsages({
                entities,
                namespace: 'lovelace.0',
                lang: 'de',
                dashboards: [
                    { name: 'Home', config: { views: [{ title: 'Wohnzimmer', cards: [{ entity: 'light.lamp' }] }] } },
                ],
            }).filter(usage => usage.where[0].startsWith('Dashboard'));
            expect(usages[0].where).to.deep.equal(['Dashboard "Home"', 'Ansicht "Wohnzimmer"', 'Karte "light.lamp"']);
        });
    });

    describe('getStateUsages', function () {
        const entities = [
            entity('light.lamp', {
                id: 'hm.0.lamp',
                STATE: { getId: 'hm.0.lamp.STATE', setId: 'hm.0.lamp.STATE' },
                ATTRIBUTES: [{ attribute: 'brightness', getId: 'hm.0.lamp.LEVEL' }],
            }),
        ];

        it('answers the request of admin with version and usages', function () {
            const answer = getStateUsages(
                { ids: ['hm.0.lamp.STATE'], lang: 'de' },
                { entities, namespace: 'lovelace.0' },
            );
            expect(answer.version).to.equal(1);
            expect(answer.usages).to.have.lengthOf(1);
            expect(answer.usages[0].where[0]).to.equal('Entität "light.lamp"');
        });

        it('answers every usage when the request names no ids', function () {
            expect(getStateUsages({}, { entities, namespace: 'lovelace.0' }).usages).to.have.lengthOf(2);
            expect(getStateUsages(null, { entities, namespace: 'lovelace.0' }).usages).to.have.lengthOf(2);
        });

        it('uses the language of the adapter when the request names none', function () {
            const answer = getStateUsages({}, { entities, namespace: 'lovelace.0', lang: 'de' });
            expect(answer.usages[0].where[1]).to.equal('Status');
        });

        it('answers an empty list while the entities are not read yet', function () {
            expect(getStateUsages({}, { namespace: 'lovelace.0' })).to.deep.equal({ version: 1, usages: [] });
        });
    });
});
