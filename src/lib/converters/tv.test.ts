import { expect } from 'chai';
import { Types } from '@iobroker/type-detector';
import type { PatternControl } from '@iobroker/type-detector';
import { TvConverter, keysToCreate } from './tv';
import type { ConverterParameters } from './converter';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const entityData = require('../../../lib/dataSingleton');

const DEVICE_ID = 'test.tv';

/**
 * One ioBroker state object of the test TV
 *
 * @param id the state id
 * @param type the ioBroker type of the state
 * @param states the common.states of the state, if it has a fixed set of values
 */
function makeObj(
    id: string,
    type: 'boolean' | 'string' | 'number' = 'boolean',
    states?: Record<string, string> | string[],
): ioBroker.Object {
    return {
        _id: id,
        type: 'state',
        common: { name: id, role: '', read: true, write: true, type, ...(states ? { states } : {}) },
        native: {},
    } as unknown as ioBroker.Object;
}

/**
 * Converter parameters for a TV with the given states
 *
 * @param states the states of the device, as the type-detector reports them
 * @param objects the ioBroker objects of those states, by id
 */
function makeParameters(
    states: { id?: string; name: string }[],
    objects: Record<string, ioBroker.Object> = {},
): ConverterParameters {
    const device = makeObj(DEVICE_ID);
    (device.common as Record<string, unknown>).name = 'Living room TV';
    const allObjects: Record<string, ioBroker.Object> = { [DEVICE_ID]: device, ...objects };
    for (const state of states) {
        if (state.id && !allObjects[state.id]) {
            allObjects[state.id] = makeObj(state.id);
        }
    }
    return {
        id: DEVICE_ID,
        controls: { states, type: Types.tv } as unknown as PatternControl,
        friendlyName: 'Living room TV',
        room: undefined,
        func: undefined,
        objects: allObjects,
        existingEntities: [],
        adapter: { log: { debug: () => {}, warn: () => {} } } as unknown as ioBroker.Adapter,
        entityRegistry: { getReservedEntityId: () => undefined, reserveEntityId: () => {} },
    };
}

/** The states every TV has (the pattern requires both) */
const BASE_STATES = [
    { id: `${DEVICE_ID}.power`, name: 'POWER' },
    { id: `${DEVICE_ID}.key`, name: 'KEY' },
];

describe('converters/tv', function () {
    beforeEach(function () {
        entityData.adapter = entityData.adapter || ({} as ioBroker.Adapter);
        entityData.adapter.config = { tvKeyButtons: 'none' };
        entityData.log = entityData.log || { debug: () => {}, warn: () => {}, error: () => {}, info: () => {} };
        entityData.lang = 'en';
    });

    it('builds a media_player with device_class tv', function () {
        const entities = TvConverter.convertEntities(makeParameters(BASE_STATES));
        expect(entities).to.have.lengthOf(1);
        const tv = entities[0];
        expect(tv.entity_id).to.equal('media_player.Living_room_TV');
        expect(tv.attributes.device_class).to.equal('tv');
        // power is on the media player, so the card can switch the TV
        expect(tv.context.COMMANDS.map(c => c.service)).to.include.members(['turn_on', 'turn_off', 'toggle']);
        // 128 | 256 = turn on + turn off
        expect(((tv.attributes.supported_features as number) & 384) === 384).to.be.true;
    });

    it('is on after switching off and on again without a play state', function () {
        const [tv] = TvConverter.convertEntities(makeParameters(BASE_STATES));
        const power = tv.context.ATTRIBUTES.find(a => a.attribute === 'power')!;
        power.getParser!(tv, power, { val: false } as ioBroker.State);
        expect(tv.state).to.equal('off');
        power.getParser!(tv, power, { val: true } as ioBroker.State);
        expect(tv.state).to.equal('on');
    });

    it('uses the volume buttons of the device instead of stepping the level', function () {
        const entities = TvConverter.convertEntities(
            makeParameters([
                ...BASE_STATES,
                { id: `${DEVICE_ID}.volume`, name: 'VOLUME' },
                { id: `${DEVICE_ID}.volumeUp`, name: 'VOLUME_UP' },
                { id: `${DEVICE_ID}.volumeDown`, name: 'VOLUME_DOWN' },
            ]),
        );
        const up = entities[0].context.COMMANDS.filter(c => c.service === 'volume_up');
        const down = entities[0].context.COMMANDS.filter(c => c.service === 'volume_down');
        expect(up).to.have.lengthOf(1);
        expect(down).to.have.lengthOf(1);
        expect(up[0].setId).to.equal(`${DEVICE_ID}.volumeUp`);
        expect(down[0].setId).to.equal(`${DEVICE_ID}.volumeDown`);
    });

    it('maps the input of the TV to the source of the media player', function () {
        const inputId = `${DEVICE_ID}.input`;
        const entities = TvConverter.convertEntities(
            makeParameters([...BASE_STATES, { id: inputId, name: 'INPUT' }], {
                [inputId]: makeObj(inputId, 'string', { TV: 'TV', HDMI1: 'HDMI 1' }),
            }),
        );
        const tv = entities[0];
        expect(tv.attributes.source_list).to.deep.equal(['TV', 'HDMI 1']);
        // 2048 = select source
        expect(((tv.attributes.supported_features as number) & 2048) === 2048).to.be.true;
        const source = tv.context.ATTRIBUTES.find(a => a.attribute === 'source')!;
        source.getParser!(tv, source, { val: 'HDMI1' } as ioBroker.State);
        expect(tv.attributes.source).to.equal('HDMI 1');
        expect(tv.context.COMMANDS.find(c => c.service === 'select_source')).to.be.ok;
    });

    it('shows the running app on the media player and offers a select to start one', function () {
        const appId = `${DEVICE_ID}.app`;
        entityData.adapter.config = { tvKeyButtons: 'none' };
        const entities = TvConverter.convertEntities(
            makeParameters([...BASE_STATES, { id: appId, name: 'APP' }], {
                [appId]: makeObj(appId, 'string', { NETFLIX: 'Netflix', YOUTUBE: 'YouTube' }),
            }),
        );
        const tv = entities[0];
        const appAttr = tv.context.ATTRIBUTES.find(a => a.attribute === 'app_name')!;
        appAttr.getParser!(tv, appAttr, { val: 'NETFLIX' } as ioBroker.State);
        expect(tv.attributes.app_name).to.equal('Netflix');
        expect(tv.attributes.app_id).to.equal('NETFLIX');

        const select = entities.find(e => e.entity_id.startsWith('select.'))!;
        expect(select.entity_id).to.equal('select.Living_room_TV_app');
        expect(select.attributes.friendly_name).to.equal('Living room TV App');
        expect(select.attributes.options).to.deep.equal(['Netflix', 'YouTube']);
        select.context.STATE.getParser!(select, 'state', { val: 'YOUTUBE' } as ioBroker.State);
        expect(select.state).to.equal('YouTube');
    });

    it('makes the art mode of a picture frame TV a switch', function () {
        const artId = `${DEVICE_ID}.artMode`;
        const entities = TvConverter.convertEntities(makeParameters([...BASE_STATES, { id: artId, name: 'ART_MODE' }]));
        const artSwitch = entities.find(e => e.entity_id.startsWith('switch.'))!;
        expect(artSwitch.entity_id).to.equal('switch.Living_room_TV_art_mode');
        expect(artSwitch.attributes.friendly_name).to.equal('Living room TV Art mode');
        expect(artSwitch.context.STATE.setId).to.equal(artId);
        expect(artSwitch.context.STATE.getId).to.equal(artId);
    });

    describe('keys of the remote control', function () {
        const keyId = `${DEVICE_ID}.key`;
        const keyStates = {
            UP: 'Up',
            DOWN: 'Down',
            HOME: 'Home',
            NUMBER_1: '1',
            PLAY: 'Play',
        };

        /**
         * The entities of a TV whose KEY state lists the keys above
         *
         * @param setting the instance setting tvKeyButtons
         */
        function convertWithKeys(setting: string): ReturnType<typeof TvConverter.convertEntities> {
            entityData.adapter.config = { tvKeyButtons: setting };
            return TvConverter.convertEntities(
                makeParameters(BASE_STATES, { [keyId]: makeObj(keyId, 'string', keyStates) }),
            );
        }

        it('creates a button per navigation key, named after the TV', function () {
            const buttons = convertWithKeys('navigation').filter(e => e.entity_id.startsWith('button.'));
            expect(buttons.map(b => b.entity_id)).to.deep.equal([
                'button.Living_room_TV_up',
                'button.Living_room_TV_down',
                'button.Living_room_TV_home',
            ]);
            expect(buttons.map(b => b.attributes.friendly_name)).to.deep.equal([
                'Living room TV Up',
                'Living room TV Down',
                'Living room TV Home',
            ]);
            // a key is write-only and carries its own value
            expect(buttons[0].context.STATE.getId).to.be.null;
            expect(buttons[0].context.COMMANDS[0]).to.include({ service: 'press', setId: keyId, val: 'UP' });
            expect(buttons[0].attributes.icon).to.equal('mdi:chevron-up');
        });

        it('creates every key with "all" and none with "none"', function () {
            const all = convertWithKeys('all').filter(e => e.entity_id.startsWith('button.'));
            expect(all.map(b => b.entity_id)).to.deep.equal([
                'button.Living_room_TV_up',
                'button.Living_room_TV_down',
                'button.Living_room_TV_home',
                'button.Living_room_TV_number_1',
                'button.Living_room_TV_play',
            ]);
            expect(convertWithKeys('none').filter(e => e.entity_id.startsWith('button.'))).to.be.empty;
        });

        it('keeps every key button after a restart', function () {
            // The keys are write-only and built from one device object, they even write to the same
            // state. Without an id of their own they shared one registry key: after a restart every
            // key got the entity_id reserved for the last one, and all but the first were dropped.
            entityData.adapter.config = { tvKeyButtons: 'navigation' };
            const store = new Map<string, string>();
            const firstRun: string[] = [];
            for (const idsOfRun of [firstRun, [] as string[]]) {
                const params = makeParameters(BASE_STATES, { [keyId]: makeObj(keyId, 'string', keyStates) });
                params.entityRegistry = {
                    getReservedEntityId: key => store.get(key),
                    reserveEntityId: (key, entityId) => void store.set(key, entityId),
                };
                TvConverter.convert(params);
                idsOfRun.push(...params.existingEntities.map(e => e.entity_id));
                if (idsOfRun !== firstRun) {
                    expect(idsOfRun).to.deep.equal(firstRun);
                }
            }
            expect(firstRun.filter(id => id.startsWith('button.'))).to.deep.equal([
                'button.Living_room_TV_up',
                'button.Living_room_TV_down',
                'button.Living_room_TV_home',
            ]);
            // the key of the registry names the state and the key of the remote
            expect(store.get(`button.${keyId}?UP`)).to.equal('button.Living_room_TV_up');
        });

        it('plays and pauses through the keys when the TV has no play state', function () {
            const tv = convertWithKeys('none')[0];
            const play = tv.context.COMMANDS.find(c => c.service === 'media_play')!;
            expect(play.setId).to.equal(keyId);
            // 16384 = play; the key list has no PAUSE, so there is no pause service
            expect(((tv.attributes.supported_features as number) & 16384) === 16384).to.be.true;
            expect(tv.context.COMMANDS.find(c => c.service === 'media_pause')).to.be.undefined;
        });

        it('leaves the transport services alone when the TV has its own states', function () {
            entityData.adapter.config = { tvKeyButtons: 'none' };
            const entities = TvConverter.convertEntities(
                makeParameters([...BASE_STATES, { id: `${DEVICE_ID}.play`, name: 'PLAY' }], {
                    [keyId]: makeObj(keyId, 'string', keyStates),
                }),
            );
            const play = entities[0].context.COMMANDS.filter(c => c.service === 'media_play');
            expect(play).to.have.lengthOf(1);
            expect(play[0].setId).to.equal(`${DEVICE_ID}.play`);
        });

        it('falls back to the fixed key list when the device lists none', function () {
            entityData.adapter.config = { tvKeyButtons: 'all' };
            const buttons = TvConverter.convertEntities(makeParameters(BASE_STATES)).filter(e =>
                e.entity_id.startsWith('button.'),
            );
            expect(buttons).to.have.lengthOf(32);
        });
    });

    describe('own states for rewind and fast forward', function () {
        const states = [
            ...BASE_STATES,
            { id: `${DEVICE_ID}.rewind`, name: 'REWIND' },
            { id: `${DEVICE_ID}.forward`, name: 'FORWARD' },
        ];

        it('makes them buttons', function () {
            entityData.adapter.config = { tvKeyButtons: 'none' };
            const entities = TvConverter.convertEntities(makeParameters(states));
            expect(entities.map(entity => entity.entity_id)).to.deep.equal([
                'media_player.Living_room_TV',
                'button.Living_room_TV_rewind',
                'button.Living_room_TV_fast_forward',
            ]);
            expect(entities[2].attributes.friendly_name).to.equal('Living room TV Fast forward');
            expect(entities[2].context.COMMANDS[0].setId).to.equal(`${DEVICE_ID}.forward`);
        });

        it('replace the key buttons with the same entity_id', function () {
            entityData.adapter.config = { tvKeyButtons: 'all' };
            const ids = TvConverter.convertEntities(makeParameters(states)).map(entity => entity.entity_id);
            expect(new Set(ids).size).to.equal(ids.length);
            // the TV itself and one button per key of the fixed list
            expect(ids).to.have.lengthOf(33);
        });
    });

    describe('keysToCreate', function () {
        const supported = [
            { key: 'UP', label: 'Up' },
            { key: 'NUMBER_5', label: '5' },
            { key: 'RED', label: 'Red' },
        ];

        it('keeps only the navigation keys by default', function () {
            expect(keysToCreate(undefined, supported).map(k => k.key)).to.deep.equal(['UP']);
            expect(keysToCreate('navigation', supported).map(k => k.key)).to.deep.equal(['UP']);
        });

        it('keeps everything or nothing when asked to', function () {
            expect(keysToCreate('all', supported)).to.have.lengthOf(3);
            expect(keysToCreate('none', supported)).to.be.empty;
        });
    });
});
