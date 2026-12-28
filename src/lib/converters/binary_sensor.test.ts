import { expect } from 'chai';
import {
    processMotion,
    processPresence,
    processDoor,
    processWindow,
    processFireAlarm,
    processBattery,
    connectivityIndicator,
    processError,
    processMaintenance,
    processWorking,
    processContact,
    processCoAlarm,
    processManualEntity,
} from './binary_sensor';
import { Converter, type ConverterParameters, type ioBrokerEntity } from './converter';
import { Types, type PatternControl } from '@iobroker/type-detector';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const entityData = require('../../../lib/dataSingleton');
entityData.adapter.namespace = 'lovelace.0';

const DEVICE_ID = 'device.0.test';
const STATE_ID = `${DEVICE_ID}.actual`;
const LUX_ID = `${DEVICE_ID}.illuminance`;

function makeObj(id: string, name = 'Test Device'): ioBroker.Object {
    return { _id: id, type: 'device', common: { name, role: '' }, native: {} };
}

function makeParameters(
    states: Array<{ id?: string; name: string }>,
    overrides: Partial<ConverterParameters> = {},
): ConverterParameters {
    const objects: Record<string, ioBroker.Object> = { [DEVICE_ID]: makeObj(DEVICE_ID) };
    for (const s of states) {
        if (s.id) {
            objects[s.id] = makeObj(s.id, s.name);
        }
    }
    return {
        id: DEVICE_ID,
        controls: { states, type: 0 } as unknown as PatternControl,
        friendlyName: 'Test Device',
        room: undefined,
        func: undefined,
        objects,
        existingEntities: [],
        adapter: { log: { debug: () => {}, warn: () => {} } } as unknown as ioBroker.Adapter,
        entityRegistry: { getReservedEntityId: () => undefined, reserveEntityId: () => {} },
        ...overrides,
    };
}

/**
 * Parameters of a sensor that measures the brightness as well, as the type-detector reports it
 *
 * @param common - what the object of the brightness state says about it
 */
function makeParametersWithIlluminance(common: Record<string, unknown> = { unit: 'lux' }): ConverterParameters {
    const params = makeParameters([
        { id: STATE_ID, name: 'ACTUAL' },
        { id: LUX_ID, name: 'SECOND' },
    ]);
    params.objects[LUX_ID] = {
        _id: LUX_ID,
        type: 'state',
        common: { name: 'Test Device Illuminance', role: 'value.brightness', type: 'number', ...common },
        native: {},
    } as unknown as ioBroker.Object;
    return params;
}

describe('binary_sensor converter', function () {
    beforeEach(function () {
        entityData.lang = 'en';
    });

    describe('processMotion', function () {
        it('returns one entity with motion device_class and icon', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            const entities = processMotion(params);
            expect(entities).to.have.lengthOf(1);
            expect(entities[0].entity_id).to.match(/^binary_sensor\./);
            expect(entities[0].attributes.device_class).to.equal('motion');
            expect(entities[0].attributes.icon).to.equal('mdi:motion-sensor');
        });

        it('sets STATE.getId from ACTUAL state', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            const entities = processMotion(params);
            expect(entities[0].context.STATE?.getId).to.equal(STATE_ID);
        });

        it('leaves STATE.getId empty when ACTUAL state has no id', function () {
            const params = makeParameters([{ name: 'ACTUAL' }]);
            const entities = processMotion(params);
            expect(entities[0].context.STATE?.getId).to.equal('');
        });

        it('adds a sensor for the brightness the device measures', function () {
            const [motion, illuminance, ...more] = processMotion(makeParametersWithIlluminance());
            expect(more).to.be.empty;
            expect(motion.attributes.device_class).to.equal('motion');
            expect(illuminance.entity_id).to.equal('sensor.Test_Device_illuminance');
            expect(illuminance.attributes.friendly_name).to.equal('Test Device Illuminance');
            expect(illuminance.attributes.device_class).to.equal('illuminance');
            expect(illuminance.attributes.state_class).to.equal('measurement');
            // the unit of the object is kept
            expect(illuminance.attributes.unit_of_measurement).to.equal('lux');
            expect(illuminance.context.STATE.getId).to.equal(LUX_ID);
            // both belong to one device
            expect(illuminance.context.deviceId).to.equal(DEVICE_ID);
            expect(motion.context.deviceId).to.equal(DEVICE_ID);
        });

        it('uses lx when the brightness has no unit', function () {
            const [, illuminance] = processMotion(makeParametersWithIlluminance({ unit: undefined }));
            expect(illuminance.attributes.unit_of_measurement).to.equal('lx');
        });

        it('keeps a name the user gave to the brightness', function () {
            const [, illuminance] = processMotion(makeParametersWithIlluminance({ name: 'Hallway daylight' }));
            expect(illuminance.attributes.friendly_name).to.equal('Hallway daylight');
        });

        it('keeps the entity_id the brightness had as a device of its own', function () {
            // type-detector 6.4 makes the brightness part of a presence sensor; before, it was an
            // illuminance device, and its entity_id is in dashboards. The registry knows it by its state.
            const params = makeParametersWithIlluminance();
            params.controls.type = Types.motion;
            params.entityRegistry = {
                getReservedEntityId: key => (key === `sensor.${LUX_ID}` ? 'sensor.Hallway' : undefined),
                reserveEntityId: () => {},
            };
            Converter.converters[Types.motion]!.convert(params);
            expect(params.existingEntities.map(e => e.entity_id)).to.deep.equal([
                'binary_sensor.Test_Device',
                'sensor.Hallway',
            ]);
        });
    });

    describe('processPresence', function () {
        it('returns one entity with occupancy device_class and its own icon', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            const entities = processPresence(params);
            expect(entities).to.have.lengthOf(1);
            expect(entities[0].entity_id).to.match(/^binary_sensor\./);
            expect(entities[0].attributes.device_class).to.equal('occupancy');
            expect(entities[0].attributes.icon).to.equal('mdi:account-eye');
            expect(entities[0].context.STATE?.getId).to.equal(STATE_ID);
        });

        it('is registered for the device type', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            params.controls.type = Types.presence;
            const entities = Converter.converters[Types.presence]!.convertEntities(params);
            expect(entities[0].attributes.device_class).to.equal('occupancy');
        });

        it('adds a sensor for the brightness the device measures', function () {
            const [presence, illuminance, ...more] = processPresence(makeParametersWithIlluminance());
            expect(more).to.be.empty;
            expect(presence.attributes.device_class).to.equal('occupancy');
            expect(illuminance.entity_id).to.equal('sensor.Test_Device_illuminance');
            expect(illuminance.attributes.device_class).to.equal('illuminance');
            expect(illuminance.context.STATE.getId).to.equal(LUX_ID);
            expect(illuminance.context.deviceId).to.equal(DEVICE_ID);
        });
    });

    describe('processDoor', function () {
        it('returns one entity with door device_class and icon', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            const entities = processDoor(params);
            expect(entities).to.have.lengthOf(1);
            expect(entities[0].attributes.device_class).to.equal('door');
            expect(entities[0].attributes.icon).to.equal('mdi:door');
        });

        it('sets STATE.getId from ACTUAL state', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            expect(processDoor(params)[0].context.STATE?.getId).to.equal(STATE_ID);
        });
    });

    describe('processWindow', function () {
        it('returns one entity with window device_class and icon', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            const entities = processWindow(params);
            expect(entities).to.have.lengthOf(1);
            expect(entities[0].attributes.device_class).to.equal('window');
            expect(entities[0].attributes.icon).to.equal('mdi:window-maximize');
        });

        it('sets STATE.getId from ACTUAL state', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            expect(processWindow(params)[0].context.STATE?.getId).to.equal(STATE_ID);
        });
    });

    describe('processFireAlarm', function () {
        it('returns one entity with smoke device_class', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            const entities = processFireAlarm(params);
            expect(entities).to.have.lengthOf(1);
            expect(entities[0].attributes.device_class).to.equal('smoke');
        });

        it('sets STATE.getId from ACTUAL state', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            expect(processFireAlarm(params)[0].context.STATE?.getId).to.equal(STATE_ID);
        });
    });

    describe('processBattery', function () {
        it('returns null when no LOWBAT state exists', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            expect(processBattery(params)).to.be.null;
        });

        it('returns entity with battery device_class when LOWBAT state exists', function () {
            const lowbatId = `${DEVICE_ID}.lowbat`;
            const params = makeParameters([{ id: lowbatId, name: 'LOWBAT' }]);
            const entity = processBattery(params);
            expect(entity).to.not.be.null;
            expect(entity!.attributes.device_class).to.equal('battery');
            expect(entity!.context.iobType).to.equal('LOWBAT');
            expect(entity!.context.STATE?.getId).to.equal(lowbatId);
        });

        it('uses the battery state object (not the main device object) for entity creation', function () {
            const lowbatId = `${DEVICE_ID}.lowbat`;
            const params = makeParameters([{ id: lowbatId, name: 'LOWBAT' }]);
            const entity = processBattery(params);
            // entity_id is derived from the lowbat state object's name, not the device id
            expect(entity!.entity_id).to.match(/^binary_sensor\./);
        });
    });

    describe('connectivityIndicator', function () {
        it('returns null when no connectivity state exists', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            expect(connectivityIndicator(params)).to.be.null;
        });

        it('returns inverted entity for UNREACH state', function () {
            const unreachId = `${DEVICE_ID}.unreach`;
            const params = makeParameters([{ id: unreachId, name: 'UNREACH' }]);
            const entity = connectivityIndicator(params);
            expect(entity).to.not.be.null;
            expect(entity!.attributes.device_class).to.equal('connectivity');
            expect(entity!.context.iobType).to.equal('OFFLINE');
            expect(entity!.context.STATE?.getId).to.equal(unreachId);
            // getParser inverts: val=true (offline) → state='off'
            const mockEntity = { state: '' } as ioBrokerEntity;
            entity!.context.STATE.getParser!(mockEntity, '', { val: true } as ioBroker.State);
            expect(mockEntity.state).to.equal('off');
            entity!.context.STATE.getParser!(mockEntity, '', { val: false } as ioBroker.State);
            expect(mockEntity.state).to.equal('on');
        });

        it('returns inverted entity for OFFLINE state', function () {
            const offlineId = `${DEVICE_ID}.offline`;
            const params = makeParameters([{ id: offlineId, name: 'OFFLINE' }]);
            const entity = connectivityIndicator(params);
            expect(entity).to.not.be.null;
            expect(entity!.context.iobType).to.equal('OFFLINE');
        });

        it('returns non-inverted entity for CONNECTED state', function () {
            const connectedId = `${DEVICE_ID}.connected`;
            const params = makeParameters([{ id: connectedId, name: 'CONNECTED' }]);
            const entity = connectivityIndicator(params);
            expect(entity).to.not.be.null;
            expect(entity!.attributes.device_class).to.equal('connectivity');
            expect(entity!.context.iobType).to.equal('CONNECTED');
            expect(entity!.context.STATE?.getParser).to.be.undefined;
        });

        it('historyParser inverts value for UNREACH state', function () {
            const unreachId = `${DEVICE_ID}.unreach`;
            const params = makeParameters([{ id: unreachId, name: 'UNREACH' }]);
            const entity = connectivityIndicator(params)!;
            expect(entity.context.STATE.historyParser!('', true)).to.equal('off');
            expect(entity.context.STATE.historyParser!('', false)).to.equal('on');
        });
    });

    describe('processError', function () {
        it('returns null when no ERROR state exists', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            expect(processError(params)).to.be.null;
        });

        it('returns entity with problem device_class when ERROR state exists', function () {
            const errorId = `${DEVICE_ID}.error`;
            const params = makeParameters([{ id: errorId, name: 'ERROR' }]);
            const entity = processError(params);
            expect(entity).to.not.be.null;
            expect(entity!.attributes.device_class).to.equal('problem');
            expect(entity!.context.iobType).to.equal('ERROR');
            expect(entity!.context.STATE?.getId).to.equal(errorId);
        });
    });

    describe('processMaintenance', function () {
        it('returns null when no MAINTAIN state exists', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            expect(processMaintenance(params)).to.be.null;
        });

        it('returns entity with update device_class when MAINTAIN state exists', function () {
            const maintainId = `${DEVICE_ID}.maintain`;
            const params = makeParameters([{ id: maintainId, name: 'MAINTAIN' }]);
            const entity = processMaintenance(params);
            expect(entity).to.not.be.null;
            expect(entity!.attributes.device_class).to.equal('update');
            expect(entity!.context.iobType).to.equal('MAINTAIN');
        });
    });

    describe('processWorking', function () {
        it('returns null when no WORKING state exists', function () {
            const params = makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]);
            expect(processWorking(params)).to.be.null;
        });

        it('returns entity with running device_class when WORKING state exists', function () {
            const workingId = `${DEVICE_ID}.working`;
            const params = makeParameters([{ id: workingId, name: 'WORKING' }]);
            const entity = processWorking(params);
            expect(entity).to.not.be.null;
            expect(entity!.attributes.device_class).to.equal('running');
            expect(entity!.context.iobType).to.equal('WORKING');
        });
    });

    describe('processManualEntity', function () {
        it('sets device_class from custom settings', function () {
            const entity = { attributes: {}, context: { STATE: { getId: STATE_ID } } } as unknown as ioBrokerEntity;
            const obj = { _id: DEVICE_ID, type: 'state', common: { role: 'sensor' }, native: {} } as ioBroker.Object;
            const result = processManualEntity(DEVICE_ID, obj, entity, {}, { attr_device_class: 'motion' });
            expect(result).to.have.lengthOf(1);
            expect(result[0].attributes.device_class).to.equal('motion');
        });

        const makeEntity = (): ioBrokerEntity =>
            ({ attributes: {}, context: { STATE: { getId: STATE_ID } } }) as unknown as ioBrokerEntity;
        const makeObj = (role: string): ioBroker.Object =>
            ({ _id: DEVICE_ID, type: 'state', common: { role, name: '' }, native: {} }) as ioBroker.Object;
        const readState = (entity: ioBrokerEntity, val: boolean): unknown => {
            entity.context.STATE.getParser!(entity, 'state', { val } as ioBroker.State);
            return entity.state;
        };

        it('adds connectivity inversion for unreach indicator', function () {
            const entity = { attributes: {}, context: { STATE: { getId: STATE_ID } } } as unknown as ioBrokerEntity;
            const obj = {
                _id: DEVICE_ID,
                type: 'state',
                common: { role: 'indicator.unreach', name: '' },
                native: {},
            } as ioBroker.Object;
            const result = processManualEntity(DEVICE_ID, obj, entity, {}, { attr_device_class: 'connectivity' });
            expect(result[0].context.STATE?.getParser).to.be.a('function');
            expect(result[0].context.STATE?.historyParser).to.be.a('function');
        });

        it('inverts for every role that ends in unreach, whatever its prefix is', function () {
            //ioBroker renamed the role to indicator.maintenance.unreach
            for (const role of ['indicator.unreach', 'indicator.maintenance.unreach', 'Indicator.UNREACH']) {
                const result = processManualEntity(
                    DEVICE_ID,
                    makeObj(role),
                    makeEntity(),
                    {},
                    {
                        attr_device_class: 'connectivity',
                    },
                );
                expect(readState(result[0], true), role).to.equal('off');
            }
        });

        it('does not invert an online/reachable indicator', function () {
            for (const role of ['indicator.online', 'indicator.reachable', 'indicator.maintenance.unreachable']) {
                const result = processManualEntity(
                    DEVICE_ID,
                    makeObj(role),
                    makeEntity(),
                    {},
                    {
                        attr_device_class: 'connectivity',
                    },
                );
                expect(result[0].context.STATE?.getParser, role).to.equal(undefined);
            }
        });

        it('inverts when the checkbox is set, whatever the role and device class are', function () {
            const entity = makeEntity();
            const result = processManualEntity(
                DEVICE_ID,
                makeObj('state'),
                entity,
                {},
                {
                    attr_device_class: 'window',
                    invert_state: true,
                },
            );
            //an ioBroker window contact that is true while the window is closed
            expect(readState(result[0], true)).to.equal('off');
            expect(readState(result[0], false)).to.equal('on');
            expect(result[0].attributes.device_class).to.equal('window');
        });

        it('does not invert when the checkbox is cleared, even for an unreach indicator', function () {
            const entity = makeEntity();
            const result = processManualEntity(
                DEVICE_ID,
                makeObj('indicator.unreach'),
                entity,
                {},
                {
                    attr_device_class: 'connectivity',
                    invert_state: false,
                },
            );
            expect(result[0].context.STATE?.getParser).to.equal(undefined);
        });
    });
});

describe('converters/binary_sensor device types of type-detector 6', function () {
    it('a contact sensor is an opening', function () {
        const entities = processContact(makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]));
        expect(entities[0].entity_id.startsWith('binary_sensor.')).to.equal(true);
        expect(entities[0].attributes.device_class).to.equal('opening');
        expect(entities[0].context.STATE.getId).to.equal(STATE_ID);
    });

    it('a CO alarm carries the carbon monoxide device class', function () {
        const entities = processCoAlarm(makeParameters([{ id: STATE_ID, name: 'ACTUAL' }]));
        expect(entities[0].attributes.device_class).to.equal('carbon_monoxide');
    });
});
