import { expect } from 'chai';
import { Types } from '@iobroker/type-detector';
import type { PatternControl } from '@iobroker/type-detector';
import { MediaPlayerConverter } from './media_player';
import type { ConverterParameters } from './converter';

const DEVICE_ID = 'test.media_device';
const STATE_ID = `${DEVICE_ID}.state`;

function makeObj(id: string, writable = true): ioBroker.Object {
    return {
        _id: id,
        type: 'state',
        common: { name: id, role: '', read: true, write: writable, type: 'boolean' },
        native: {},
    } as unknown as ioBroker.Object;
}

function makeParameters(states: Array<{ id?: string; name: string }>): ConverterParameters {
    const objects: Record<string, ioBroker.Object> = { [DEVICE_ID]: makeObj(DEVICE_ID) };
    for (const s of states) {
        if (s.id) {
            objects[s.id] = makeObj(s.id);
        }
    }
    return {
        id: DEVICE_ID,
        controls: { states, type: Types.media } as unknown as PatternControl,
        friendlyName: 'Test Player',
        room: undefined,
        func: undefined,
        objects,
        existingEntities: [],
        adapter: { log: { debug: () => {}, warn: () => {} } } as unknown as ioBroker.Adapter,
        entityRegistry: { getReservedEntityId: () => undefined, reserveEntityId: () => {} },
    };
}

describe('converters/media_player', function () {
    describe('STATE.historyParser', function () {
        it('raw true/1/"play" → playing', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'STATE' }]);
            const entity = MediaPlayerConverter.convertEntities(params)[0];
            const hp = entity.context.STATE.historyParser!;
            expect(hp('', true)).to.equal('playing');
            expect(hp('', 1)).to.equal('playing');
            expect(hp('', 'play')).to.equal('playing');
        });

        it('raw false/0/"pause" → paused', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'STATE' }]);
            const entity = MediaPlayerConverter.convertEntities(params)[0];
            const hp = entity.context.STATE.historyParser!;
            expect(hp('', false)).to.equal('paused');
            expect(hp('', 0)).to.equal('paused');
            expect(hp('', 'pause')).to.equal('paused');
        });

        it('raw "stop"/2/null → idle', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'STATE' }]);
            const entity = MediaPlayerConverter.convertEntities(params)[0];
            const hp = entity.context.STATE.historyParser!;
            expect(hp('', 'stop')).to.equal('idle');
            expect(hp('', 2)).to.equal('idle');
            expect(hp('', null)).to.equal('idle');
        });
    });

    describe('what is playing', function () {
        it('maps album, track and genre to attributes', function () {
            const [player] = MediaPlayerConverter.convertEntities(
                makeParameters([
                    { id: STATE_ID, name: 'STATE' },
                    { id: `${DEVICE_ID}.album`, name: 'ALBUM' },
                    { id: `${DEVICE_ID}.track`, name: 'TRACK' },
                    { id: `${DEVICE_ID}.genre`, name: 'GENRE' },
                ]),
            );
            const mapped = Object.fromEntries(player.context.ATTRIBUTES.map(a => [a.getId, a.attribute]));
            expect(mapped[`${DEVICE_ID}.album`]).to.equal('media_album_name');
            expect(mapped[`${DEVICE_ID}.track`]).to.equal('media_track');
            expect(mapped[`${DEVICE_ID}.genre`]).to.equal('media_genre');
        });

        it('is music as long as it has an artist, so the cards show the artist', function () {
            const [player] = MediaPlayerConverter.convertEntities(
                makeParameters([
                    { id: STATE_ID, name: 'STATE' },
                    { id: `${DEVICE_ID}.artist`, name: 'ARTIST' },
                ]),
            );
            const artist = player.context.ATTRIBUTES.find(a => a.attribute === 'media_artist')!;
            expect(player.attributes.media_content_type).to.equal('unknown');

            artist.getParser!(player, artist, { val: 'Nina Simone' } as ioBroker.State);
            expect(player.attributes.media_artist).to.equal('Nina Simone');
            expect(player.attributes.media_content_type).to.equal('music');

            artist.getParser!(player, artist, { val: '' } as ioBroker.State);
            expect(player.attributes.media_artist).to.equal('');
            expect(player.attributes.media_content_type).to.equal('unknown');
        });
    });

    describe('states of type-detector 6.4', function () {
        it('switches the player with POWER', function () {
            const params = makeParameters([
                { id: STATE_ID, name: 'STATE' },
                { id: `${DEVICE_ID}.power`, name: 'POWER' },
            ]);
            const [player] = MediaPlayerConverter.convertEntities(params);
            const services = player.context.COMMANDS.map(command => command.service);
            expect(services).to.include.members(['turn_on', 'turn_off', 'toggle']);
        });

        describe('entity.state follows POWER', function () {
            /** A player with STATE and POWER, and functions to pass a value to the parser of each */
            function makePlayer(): {
                player: ReturnType<typeof MediaPlayerConverter.convertEntities>[number];
                setState: (val: ioBroker.StateValue) => void;
                setPower: (val: ioBroker.StateValue) => void;
            } {
                const [player] = MediaPlayerConverter.convertEntities(
                    makeParameters([
                        { id: STATE_ID, name: 'STATE' },
                        { id: `${DEVICE_ID}.power`, name: 'POWER' },
                    ]),
                );
                const power = player.context.ATTRIBUTES.find(a => a.attribute === 'power')!;
                return {
                    player,
                    setState: val => player.context.STATE.getParser!(player, 'state', { val } as ioBroker.State),
                    setPower: val => power.getParser!(player, power, { val } as ioBroker.State),
                };
            }

            it('returns to the play state after switching on', function () {
                const { player, setState, setPower } = makePlayer();
                setState(true);
                setPower(false);
                expect(player.state).to.equal('off');
                expect(player.attributes.power).to.equal('off');
                setPower(true);
                expect(player.state).to.equal('playing');
                expect(player.attributes.power).to.equal('on');
            });

            it('stays off if the play state changes while the player is off', function () {
                const { player, setState, setPower } = makePlayer();
                setPower(false);
                setState(false);
                expect(player.state).to.equal('off');
                setPower(true);
                expect(player.state).to.equal('paused');
            });

            it('does not switch a running player off if POWER has no value', function () {
                const { player, setState, setPower } = makePlayer();
                setState(true);
                setPower(null);
                expect(player.state).to.equal('playing');
            });
        });

        it('offers REWIND and FORWARD as buttons', function () {
            const params = makeParameters([
                { id: STATE_ID, name: 'STATE' },
                { id: `${DEVICE_ID}.rewind`, name: 'REWIND' },
                { id: `${DEVICE_ID}.forward`, name: 'FORWARD' },
            ]);
            const entities = MediaPlayerConverter.convertEntities(params);
            expect(entities).to.have.lengthOf(3);
            const base = entities[0].entity_id.split('.')[1];
            expect(entities[1].entity_id).to.equal(`button.${base}_rewind`);
            expect(entities[2].entity_id).to.equal(`button.${base}_fast_forward`);
            expect(entities[2].context.COMMANDS[0].setId).to.equal(`${DEVICE_ID}.forward`);
        });

        it('keeps both buttons after a restart', function () {
            // write-only and built from one device object: without an id of their own the two buttons
            // shared one key in the registry, and the second was dropped as a duplicate of the first
            const store = new Map<string, string>();
            const runs: string[][] = [];
            for (let run = 0; run < 2; run++) {
                const params = makeParameters([
                    { id: STATE_ID, name: 'STATE' },
                    { id: `${DEVICE_ID}.rewind`, name: 'REWIND' },
                    { id: `${DEVICE_ID}.forward`, name: 'FORWARD' },
                ]);
                params.entityRegistry = {
                    getReservedEntityId: key => store.get(key),
                    reserveEntityId: (key, entityId) => void store.set(key, entityId),
                };
                MediaPlayerConverter.convert(params);
                runs.push(params.existingEntities.map(e => e.entity_id));
            }
            expect(runs[1]).to.deep.equal(runs[0]);
            expect(runs[1].filter(id => id.startsWith('button.'))).to.have.lengthOf(2);
            expect(store.get(`button.${DEVICE_ID}.rewind`)).to.match(/^button\..*_rewind$/);
        });

        it('stays one entity without them', function () {
            expect(
                MediaPlayerConverter.convertEntities(makeParameters([{ id: STATE_ID, name: 'STATE' }])),
            ).to.have.lengthOf(1);
        });
    });
});
