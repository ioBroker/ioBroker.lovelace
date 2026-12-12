import { expect } from 'chai';
import { collectStateUsages, filterStateUsages, getStateUsages, type UsageEntity } from './stateUsages';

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

    describe('getStateUsages', function () {
        const entities = [
            entity('light.lamp', {
                id: 'hm.0.lamp',
                STATE: { getId: 'hm.0.lamp.STATE', setId: 'hm.0.lamp.STATE' },
                ATTRIBUTES: [{ attribute: 'brightness', getId: 'hm.0.lamp.LEVEL' }],
            }),
        ];

        it('answers the request of admin with version and usages', function () {
            const answer = getStateUsages({ ids: ['hm.0.lamp.STATE'], lang: 'de' }, entities, 'lovelace.0');
            expect(answer.version).to.equal(1);
            expect(answer.usages).to.have.lengthOf(1);
            expect(answer.usages[0].where[0]).to.equal('Entität "light.lamp"');
        });

        it('answers every usage when the request names no ids', function () {
            expect(getStateUsages({}, entities, 'lovelace.0').usages).to.have.lengthOf(2);
            expect(getStateUsages(null, entities, 'lovelace.0').usages).to.have.lengthOf(2);
        });

        it('uses the language of the adapter when the request names none', function () {
            const answer = getStateUsages({}, entities, 'lovelace.0', 'de');
            expect(answer.usages[0].where[1]).to.equal('Status');
        });

        it('answers an empty list while the entities are not read yet', function () {
            expect(getStateUsages({}, undefined, 'lovelace.0')).to.deep.equal({ version: 1, usages: [] });
        });
    });
});
