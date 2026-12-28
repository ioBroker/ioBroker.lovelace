import { expect } from 'chai';
import { Types } from '@iobroker/type-detector';
import type { PatternControl } from '@iobroker/type-detector';
import { CameraEntity } from '../entities/cameraEntity';
import { CameraConverter } from './camera';
import { Converter, type ConverterParameters } from './converter';

const DEVICE_ID = 'test.camera_device';
const URL_ID = `${DEVICE_ID}.url`;

function makeObj(id: string, name = 'Test Device'): ioBroker.Object {
    return { _id: id, type: 'device', common: { name, role: '' }, native: {} };
}

function makeParameters(
    states: Array<{ id?: string; name: string }>,
    type: Types = Types.image,
    overrides: Partial<ConverterParameters> = {},
): ConverterParameters {
    const objects: Record<string, ioBroker.Object> = { [DEVICE_ID]: makeObj(DEVICE_ID, 'Some Camera') };
    for (const s of states) {
        if (s.id) {
            objects[s.id] = makeObj(s.id, s.name);
        }
    }
    return {
        id: DEVICE_ID,
        controls: { states, type } as unknown as PatternControl,
        friendlyName: undefined,
        room: undefined,
        func: undefined,
        objects,
        existingEntities: [],
        adapter: { log: { debug: () => {}, warn: () => {} } } as unknown as ioBroker.Adapter,
        entityRegistry: { getReservedEntityId: () => undefined, reserveEntityId: () => {} },
        ...overrides,
    };
}

describe('converters/camera', function () {
    it('entity_id starts with camera domain', function () {
        const params = makeParameters([{ id: URL_ID, name: 'URL' }]);
        const entity = new CameraEntity(params);

        expect(entity.entity_id).to.match(/^camera\./);
    });

    describe('with URL state', function () {
        it('context.STATE.getId === URL_ID', function () {
            const params = makeParameters([{ id: URL_ID, name: 'URL' }]);
            const entity = new CameraEntity(params);

            expect(entity.context.STATE.getId).to.equal(URL_ID);
        });

        it('context.STATE.getParser sets entity.state to "on" for truthy URL value', function () {
            const params = makeParameters([{ id: URL_ID, name: 'URL' }]);
            const entity = new CameraEntity(params);
            const state = {
                val: 'http://example.com/img.jpg',
                ts: 0,
                lc: 0,
                ack: true,
                from: '',
                q: 0,
            } as ioBroker.State;

            entity.context.STATE.getParser!(entity, 'state', state);
            expect(entity.state).to.equal('on');
        });

        it('context.STATE.getParser sets entity.state to "off" for empty URL value', function () {
            const params = makeParameters([{ id: URL_ID, name: 'URL' }]);
            const entity = new CameraEntity(params);
            const state = { val: '', ts: 0, lc: 0, ack: true, from: '', q: 0 } as ioBroker.State;

            entity.context.STATE.getParser!(entity, 'state', state);
            expect(entity.state).to.equal('off');
        });

        it('ATTRIBUTES has one entry with attribute "url" and correct getId', function () {
            const params = makeParameters([{ id: URL_ID, name: 'URL' }]);
            const entity = new CameraEntity(params);

            expect(entity.context.ATTRIBUTES).to.have.lengthOf(1);
            expect(entity.context.ATTRIBUTES[0].attribute).to.equal('url');
            expect(entity.context.ATTRIBUTES[0].getId).to.equal(URL_ID);
        });

        it('attributes.access_token is a non-empty string', function () {
            const params = makeParameters([{ id: URL_ID, name: 'URL' }]);
            const entity = new CameraEntity(params);

            expect(entity.attributes.access_token).to.be.a('string').and.have.length.greaterThan(0);
        });

        it('attributes.model_name === "Simulated URL"', function () {
            const params = makeParameters([{ id: URL_ID, name: 'URL' }]);
            const entity = new CameraEntity(params);

            expect(entity.attributes.model_name).to.equal('Simulated URL');
        });

        it('attributes.brand === "ioBroker"', function () {
            const params = makeParameters([{ id: URL_ID, name: 'URL' }]);
            const entity = new CameraEntity(params);

            expect(entity.attributes.brand).to.equal('ioBroker');
        });

        it('attributes.motion_detection === false', function () {
            const params = makeParameters([{ id: URL_ID, name: 'URL' }]);
            const entity = new CameraEntity(params);

            expect(entity.attributes.motion_detection).to.equal(false);
        });

        it('iobIds includes URL_ID', function () {
            const params = makeParameters([{ id: URL_ID, name: 'URL' }]);
            const entity = new CameraEntity(params);

            expect(entity.iobIds).to.include(URL_ID);
        });
    });

    describe('without URL state', function () {
        it('context.ATTRIBUTES is empty', function () {
            const params = makeParameters([]);
            const entity = new CameraEntity(params);

            expect(entity.context.ATTRIBUTES).to.be.empty;
        });

        it('attributes.access_token is undefined', function () {
            const params = makeParameters([]);
            const entity = new CameraEntity(params);

            expect(entity.attributes.access_token).to.be.undefined;
        });

        it('context.STATE.getId === null', function () {
            const params = makeParameters([]);
            const entity = new CameraEntity(params);

            expect(entity.context.STATE.getId).to.be.null;
        });
    });
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const entityData = require('../../../lib/dataSingleton');

/**
 * One state object of the test camera
 *
 * @param id - the state id
 * @param common - what the object says about the state
 */
function stateObj(id: string, common: Record<string, unknown> = {}): ioBroker.Object {
    return {
        _id: id,
        type: 'state',
        common: { name: id.split('.').pop(), role: '', read: true, write: true, type: 'boolean', ...common },
        native: {},
    } as unknown as ioBroker.Object;
}

/**
 * Parameters of a `camera` device with the given states besides the url
 *
 * @param states - name of the state in the device, and what its object says about it
 */
function makeCamera(states: Record<string, Record<string, unknown>>): ConverterParameters {
    const list: { id: string; name: string }[] = [{ id: URL_ID, name: 'URL' }];
    const objects: Record<string, ioBroker.Object> = {};
    for (const [key, common] of Object.entries(states)) {
        // `ZONE#driveway` is the state ZONE with the id `<device>.driveway`: a camera has several zones
        const [name, segment] = key.split('#');
        const id = `${DEVICE_ID}.${segment ?? name.toLowerCase()}`;
        list.push({ id, name });
        objects[id] = stateObj(id, common);
    }
    const params = makeParameters(list, Types.camera);
    Object.assign(params.objects, objects);
    return params;
}

describe('converters/camera device type camera', function () {
    const number = { type: 'number' };

    let setForeignStateAsync: unknown;

    beforeEach(function () {
        entityData.lang = 'en';
        setForeignStateAsync = entityData.adapter.setForeignStateAsync;
    });

    afterEach(function () {
        entityData.adapter.setForeignStateAsync = setForeignStateAsync;
    });

    it('is registered for image and camera devices', function () {
        expect(Converter.converters[Types.image]).to.equal(CameraConverter);
        expect(Converter.converters[Types.camera]).to.equal(CameraConverter);
    });

    it('an image device stays a single camera entity', function () {
        const entities = CameraConverter.convertEntities(makeParameters([{ id: URL_ID, name: 'URL' }]));
        expect(entities.map(e => e.entity_id)).to.deep.equal(['camera.Some_Camera']);
    });

    it('a camera with nothing but the url is a single camera entity', function () {
        const entities = CameraConverter.convertEntities(makeCamera({}));
        expect(entities.map(e => e.entity_id)).to.deep.equal(['camera.Some_Camera']);
        expect(entities[0].context.STATE.getId).to.equal(URL_ID);
    });

    it('makes a switch of everything that is on or off', function () {
        const entities = CameraConverter.convertEntities(makeCamera({ PRIVACY: {}, HDR: {}, MICROPHONE_MUTE: {} }));
        expect(entities.map(e => e.entity_id)).to.deep.equal([
            'camera.Some_Camera',
            'switch.Some_Camera_privacy',
            'switch.Some_Camera_hdr',
            'switch.Some_Camera_microphone_mute',
        ]);
        const privacy = entities[1];
        expect(privacy.attributes.friendly_name).to.equal('Some Camera Privacy');
        expect(privacy.attributes.icon).to.equal('mdi:eye-off');
        expect(privacy.context.STATE.setId).to.equal(`${DEVICE_ID}.privacy`);
        expect(privacy.context.STATE.getId).to.equal(`${DEVICE_ID}.privacy`);
    });

    describe('what a camera is set to', function () {
        it('is a number with the range, step and unit of the object', function () {
            const [, pan] = CameraConverter.convertEntities(
                makeCamera({ PAN: { ...number, min: -170, max: 170, step: 5, unit: '°' } }),
            );
            expect(pan.entity_id).to.equal('number.Some_Camera_pan');
            expect(pan.attributes).to.include({
                friendly_name: 'Some Camera Pan',
                min: -170,
                max: 170,
                step: 5,
                mode: 'auto',
                unit_of_measurement: '°',
            });
            expect(pan.context.stateType).to.equal('number');
        });

        it('asks for the number to be typed when the range is a guess', function () {
            const [, pan, zoom] = CameraConverter.convertEntities(makeCamera({ PAN: number, ZOOM: number }));
            expect(pan.attributes).to.include({ min: -180, max: 180, step: 1, mode: 'box' });
            expect(zoom.attributes).to.include({ min: 0, max: 100, step: 1, mode: 'box' });
        });

        it('writes the number on set_value and refuses anything else', async function () {
            const written: unknown[][] = [];
            entityData.adapter.setForeignStateAsync = (...args: unknown[]) => {
                written.push(args);
                return Promise.resolve();
            };
            const [, zoom] = CameraConverter.convertEntities(makeCamera({ ZOOM: number }));
            const command = zoom.context.COMMANDS.find(c => c.service === 'set_value')!;
            const call = (value: unknown): Promise<unknown> =>
                command.parseCommand!(zoom, command, { id: 1, service: 'set_value', service_data: { value } }, 'user');

            await call('4');
            expect(written).to.deep.equal([[`${DEVICE_ID}.zoom`, 4, false, { user: 'user' }]]);

            let error: unknown;
            await call('far').catch(e => (error = e));
            expect(error).to.be.instanceOf(Error);
            expect(written).to.have.lengthOf(1);
        });

        it('is a select when the object lists the values', function () {
            const [, preset] = CameraConverter.convertEntities(
                makeCamera({ PRESET: { ...number, states: { 1: 'Door', 2: 'Gate' } } }),
            );
            expect(preset.entity_id).to.equal('select.Some_Camera_preset');
            expect(preset.attributes.options).to.deep.equal(['Door', 'Gate']);
            expect(preset.attributes.friendly_name).to.equal('Some Camera Preset');
        });

        it('is a select with the values of the type-detector when the object lists none', function () {
            const [, nightvision] = CameraConverter.convertEntities(makeCamera({ NIGHTVISION: number }));
            expect(nightvision.entity_id).to.equal('select.Some_Camera_nightvision');
            expect(nightvision.attributes.options).to.deep.equal(['Off', 'On', 'Auto']);
        });

        it('stays a number when the object names a wider range than those values', function () {
            // the brightness of the LED is one of four steps on one camera and a percentage on the next
            const [, steps] = CameraConverter.convertEntities(makeCamera({ LED_BRIGHTNESS: { ...number, max: 3 } }));
            expect(steps.entity_id).to.equal('select.Some_Camera_led_brightness');

            const [, percent] = CameraConverter.convertEntities(
                makeCamera({ LED_BRIGHTNESS: { ...number, min: 0, max: 100, unit: '%' } }),
            );
            expect(percent.entity_id).to.equal('number.Some_Camera_led_brightness');
            expect(percent.attributes).to.include({ min: 0, max: 100, unit_of_measurement: '%' });
        });
    });

    it('sorts settings and diagnostics apart from what the camera does', function () {
        const entities = CameraConverter.convertEntities(
            makeCamera({
                PRIVACY: {},
                RECORDING_VIDEO: {},
                HDR: {},
                MICROPHONE_MUTE: {},
                PAN: number,
                ZOOM: number,
                NIGHTVISION: number,
                SPEAKER_VOLUME: number,
                FRAMERATE: { ...number, write: false },
                DOORBELL: {},
                SNAPSHOT: {},
            }),
        );
        const category = Object.fromEntries(entities.map(e => [e.entity_id, e.context.entityCategory]));
        expect(category).to.deep.equal({
            'camera.Some_Camera': undefined,
            'switch.Some_Camera_privacy': undefined,
            'switch.Some_Camera_recording_video': undefined,
            'switch.Some_Camera_hdr': 'config',
            'switch.Some_Camera_microphone_mute': 'config',
            'number.Some_Camera_pan': undefined,
            'number.Some_Camera_zoom': undefined,
            'select.Some_Camera_nightvision': 'config',
            'number.Some_Camera_speaker_volume': 'config',
            'sensor.Some_Camera_framerate': 'diagnostic',
            'binary_sensor.Some_Camera_doorbell': undefined,
            'button.Some_Camera_snapshot': undefined,
        });
    });

    it('reports the frame rate as a sensor without a device class', function () {
        const [, framerate] = CameraConverter.convertEntities(makeCamera({ FRAMERATE: { ...number, write: false } }));
        expect(framerate.entity_id).to.equal('sensor.Some_Camera_framerate');
        expect(framerate.attributes).to.include({
            friendly_name: 'Some Camera Frame rate',
            unit_of_measurement: 'fps',
            state_class: 'measurement',
        });
        expect(framerate.attributes).to.not.have.property('device_class');
        expect(framerate.context.STATE.getId).to.equal(`${DEVICE_ID}.framerate`);
    });

    it('makes binary sensors of the doorbell and the privacy shutter', function () {
        const [, shutter, doorbell] = CameraConverter.convertEntities(makeCamera({ PRIVACY_HARD: {}, DOORBELL: {} }));
        expect(shutter.entity_id).to.equal('binary_sensor.Some_Camera_privacy_hard');
        expect(shutter.attributes.friendly_name).to.equal('Some Camera Privacy shutter');
        expect(doorbell.entity_id).to.equal('binary_sensor.Some_Camera_doorbell');
        expect(doorbell.attributes.friendly_name).to.equal('Some Camera Doorbell');
        // unlike a doorbell that is a device of its own, this one has a state to show
        expect(doorbell.context.STATE.getId).to.equal(`${DEVICE_ID}.doorbell`);
    });

    it('makes a motion sensor of every zone, named after the state', function () {
        const zones = CameraConverter.convertEntities(
            makeCamera({
                'ZONE#zone1': { name: 'Driveway' },
                'ZONE#zone_garden': { name: { en: 'Some Camera Garden', de: 'Garten' } },
                'ZONE#Porch': { name: '' },
            }),
        ).slice(1);
        expect(zones.map(e => e.entity_id)).to.deep.equal([
            'binary_sensor.Some_Camera_zone_1',
            'binary_sensor.Some_Camera_zone_garden',
            'binary_sensor.Some_Camera_zone_porch',
        ]);
        expect(zones.map(e => e.attributes.friendly_name)).to.deep.equal([
            'Some Camera Driveway',
            // the adapter repeated the name of the camera: not twice
            'Some Camera Garden',
            'Some Camera Zone 3',
        ]);
        expect(zones.every(e => e.attributes.device_class === 'motion')).to.be.true;
        expect(zones[0].context.STATE.getId).to.equal(`${DEVICE_ID}.zone1`);
    });

    it('offers the snapshot as a button that writes true', async function () {
        const written: unknown[][] = [];
        entityData.adapter.setForeignStateAsync = (...args: unknown[]) => {
            written.push(args);
            return Promise.resolve();
        };
        const [, snapshot] = CameraConverter.convertEntities(makeCamera({ SNAPSHOT: {} }));
        expect(snapshot.entity_id).to.equal('button.Some_Camera_snapshot');
        expect(snapshot.attributes.friendly_name).to.equal('Some Camera Snapshot');
        const command = snapshot.context.COMMANDS.find(c => c.service === 'press')!;
        await command.parseCommand!(snapshot, command, { id: 1, service: 'press', service_data: {} }, 'user');
        expect(written).to.deep.equal([[`${DEVICE_ID}.snapshot`, true, false, { user: 'user' }]]);
    });

    it('leaves the motion sensor to the motion device the type-detector reports as well', function () {
        const entities = CameraConverter.convertEntities(makeCamera({ MOTION: {} }));
        expect(entities).to.have.lengthOf(1);
    });

    it('keeps every entity of a camera in one device, and after a restart', function () {
        const store = new Map<string, string>();
        const runs: string[][] = [];
        for (let run = 0; run < 2; run++) {
            const params = makeCamera({
                PRIVACY: {},
                ZOOM: number,
                NIGHTVISION: number,
                FRAMERATE: number,
                DOORBELL: {},
                'ZONE#zone1': {},
                'ZONE#zone2': {},
                SNAPSHOT: {},
            });
            params.entityRegistry = {
                getReservedEntityId: key => store.get(key),
                reserveEntityId: (key, entityId) => void store.set(key, entityId),
            };
            CameraConverter.convert(params);
            runs.push(params.existingEntities.map(e => e.entity_id));
            expect(params.existingEntities.every(e => e.context.deviceId === DEVICE_ID)).to.be.true;
        }
        expect(runs[0]).to.deep.equal([
            'camera.Some_Camera',
            'switch.Some_Camera_privacy',
            'number.Some_Camera_zoom',
            'select.Some_Camera_nightvision',
            'sensor.Some_Camera_framerate',
            'binary_sensor.Some_Camera_doorbell',
            'binary_sensor.Some_Camera_zone_1',
            'binary_sensor.Some_Camera_zone_2',
            'button.Some_Camera_snapshot',
        ]);
        expect(runs[1]).to.deep.equal(runs[0]);
    });
});
