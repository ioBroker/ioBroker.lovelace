import { expect } from 'chai';
import {
    connectivityIndicator,
    generateBatterySensor,
    generateElectricitySensors,
    generateSignalSensor,
    processBattery,
    processError,
    processMaintenance,
    processWorking,
} from './indicators';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const entityData = require('../../../lib/dataSingleton');
entityData.adapter.namespace = 'lovelace.0';
entityData.lang = 'en';
entityData.log = { warn: () => {}, error: () => {} };

function makeParams(states: { id: string; name: string }[], objects: Record<string, any>, friendlyName?: string): any {
    return { controls: { states }, objects, friendlyName, room: undefined, func: undefined };
}

describe('converters/indicators generateElectricitySensors', function () {
    it('creates power and energy sensors with device_class/unit/state_class', function () {
        const objects = {
            'sock.0.power': { _id: 'sock.0.power', common: { name: 'P', unit: 'W' } },
            'sock.0.energy': { _id: 'sock.0.energy', common: { name: 'E', unit: 'kWh' } },
        };
        const states = [
            { id: 'sock.0.power', name: 'ELECTRIC_POWER' },
            { id: 'sock.0.energy', name: 'CONSUMPTION' },
        ];
        const res = generateElectricitySensors(makeParams(states, objects, 'Socket'), 'socket');
        expect(res).to.have.lengthOf(2);

        const power = res.find(e => e.entity_id === 'sensor.socket_power')!;
        expect(power.attributes.device_class).to.equal('power');
        expect(power.attributes.unit_of_measurement).to.equal('W');
        expect(power.attributes.state_class).to.equal('measurement');
        expect(power.context.STATE.getId).to.equal('sock.0.power');

        const energy = res.find(e => e.entity_id === 'sensor.socket_energy')!;
        expect(energy.attributes.device_class).to.equal('energy');
        expect(energy.attributes.unit_of_measurement).to.equal('kWh');
        expect(energy.attributes.state_class).to.equal('total_increasing');
    });

    it('returns empty when no electricity states are present', function () {
        const res = generateElectricitySensors(makeParams([{ id: 'x', name: 'SET' }], {}, 'X'), 'x');
        expect(res).to.have.lengthOf(0);
    });

    it('falls back to the default unit when the object has none', function () {
        const objects = { 'a.power': { _id: 'a.power', common: { name: 'P' } } };
        const res = generateElectricitySensors(
            makeParams([{ id: 'a.power', name: 'ELECTRIC_POWER' }], objects, 'A'),
            'a',
        );
        expect(res[0].attributes.unit_of_measurement).to.equal('W');
    });
});

describe('converters/indicators generateBatterySensor', function () {
    it('creates a battery sensor from the BATTERY state (value.battery, %)', function () {
        const objects = { 'zig.0.bat': { _id: 'zig.0.bat', common: { name: 'Bat', unit: '%' } } };
        const sensor = generateBatterySensor(
            makeParams([{ id: 'zig.0.bat', name: 'BATTERY' }], objects, 'Thermostat'),
            'thermostat',
        )!;

        expect(sensor).to.not.equal(null);
        expect(sensor.entity_id).to.equal('sensor.thermostat_battery');
        expect(sensor.attributes.device_class).to.equal('battery');
        expect(sensor.attributes.unit_of_measurement).to.equal('%');
        expect(sensor.attributes.state_class).to.equal('measurement');
        expect(sensor.context.STATE.getId).to.equal('zig.0.bat');
    });

    it('falls back to % when the object has no unit', function () {
        const objects = { 'a.bat': { _id: 'a.bat', common: { name: 'B' } } };
        const sensor = generateBatterySensor(makeParams([{ id: 'a.bat', name: 'BATTERY' }], objects, 'A'), 'a')!;
        expect(sensor.attributes.unit_of_measurement).to.equal('%');
    });

    it('returns null without a BATTERY state (LOWBAT alone is the separate warning indicator)', function () {
        const res = generateBatterySensor(makeParams([{ id: 'x.lowbat', name: 'LOWBAT' }], {}, 'X'), 'x');
        expect(res).to.equal(null);
    });
});

describe('converters/indicators generateSignalSensor', function () {
    it('creates a diagnostic signal strength sensor from the RSSI state (value.rssi, dBm)', function () {
        const objects = {
            'hm.0.dev.0.RSSI_DEVICE': {
                _id: 'hm.0.dev.0.RSSI_DEVICE',
                common: { name: 'Dev:0.RSSI_DEVICE', unit: 'dBm' },
            },
        };
        const sensor = generateSignalSensor(
            makeParams([{ id: 'hm.0.dev.0.RSSI_DEVICE', name: 'RSSI' }], objects, 'Fire alarm'),
            'fire_alarm',
        )!;

        expect(sensor.entity_id).to.equal('sensor.fire_alarm_signal_strength');
        expect(sensor.attributes.friendly_name).to.equal('Fire alarm Signal strength');
        expect(sensor.attributes.device_class).to.equal('signal_strength');
        expect(sensor.attributes.unit_of_measurement).to.equal('dBm');
        expect(sensor.attributes.state_class).to.equal('measurement');
        expect(sensor.context.STATE.getId).to.equal('hm.0.dev.0.RSSI_DEVICE');
        expect(sensor.context.entityCategory).to.equal('diagnostic');
    });

    it('assumes dBm when the object has no unit', function () {
        const objects = { 'a.rssi': { _id: 'a.rssi', common: { name: 'rssi' } } };
        const sensor = generateSignalSensor(makeParams([{ id: 'a.rssi', name: 'RSSI' }], objects, 'A'), 'a')!;
        expect(sensor.attributes.unit_of_measurement).to.equal('dBm');
        expect(sensor.attributes.device_class).to.equal('signal_strength');
    });

    it('keeps a unit Home Assistant has no signal strength for, without the device class', function () {
        const objects = { 'a.rssi': { _id: 'a.rssi', common: { name: 'rssi', unit: '%' } } };
        const sensor = generateSignalSensor(makeParams([{ id: 'a.rssi', name: 'RSSI' }], objects, 'A'), 'a')!;
        expect(sensor.attributes.unit_of_measurement).to.equal('%');
        expect(sensor.attributes.device_class).to.be.undefined;
        expect(sensor.attributes.icon).to.equal('mdi:wifi');
        expect(sensor.context.entityCategory).to.equal('diagnostic');
    });

    it('keeps a name the user gave the state', function () {
        const objects = { 'a.rssi': { _id: 'a.rssi', common: { name: 'Empfang Keller', unit: 'dBm' } } };
        const sensor = generateSignalSensor(makeParams([{ id: 'a.rssi', name: 'RSSI' }], objects, 'A'), 'a')!;
        expect(sensor.attributes.friendly_name).to.equal('Empfang Keller');
    });

    it('returns null without an RSSI state', function () {
        expect(generateSignalSensor(makeParams([{ id: 'x.bat', name: 'BATTERY' }], {}, 'X'), 'x')).to.equal(null);
    });
});

describe('converters/indicators entity category', function () {
    it('says how the device is doing, so every indicator and the battery sensor is diagnostic', function () {
        const states = ['LOWBAT', 'UNREACH', 'ERROR', 'MAINTAIN', 'WORKING', 'BATTERY'].map(name => ({
            id: `dev.0.${name}`,
            name,
        }));
        const objects = Object.fromEntries(
            states.map(s => [s.id, { _id: s.id, common: { name: s.name, type: 'boolean' } }]),
        );
        const params = makeParams(states, objects, 'Device');
        const entities = [
            processBattery(params),
            connectivityIndicator(params),
            processError(params),
            processMaintenance(params),
            processWorking(params),
            generateBatterySensor(params, 'device'),
        ];
        for (const entity of entities) {
            expect(entity!.context.entityCategory, entity!.entity_id).to.equal('diagnostic');
        }
    });

    it('is diagnostic for a device that reports CONNECTED instead of UNREACH, too', function () {
        const objects = { 'dev.0.connected': { _id: 'dev.0.connected', common: { name: 'Connected' } } };
        const entity = connectivityIndicator(makeParams([{ id: 'dev.0.connected', name: 'CONNECTED' }], objects, 'D'))!;
        expect(entity.context.entityCategory).to.equal('diagnostic');
    });
});

describe('converters/indicators naming', function () {
    it('names an indicator after its device, not after the state', function () {
        //most adapters call the state itself UNREACH, which is what the user used to see
        const objects = {
            'hue.0.lamp.unreach': { _id: 'hue.0.lamp.unreach', common: { name: 'UNREACH', type: 'boolean' } },
        };
        const entity = connectivityIndicator(
            makeParams([{ id: 'hue.0.lamp.unreach', name: 'UNREACH' }], objects, 'Kitchen lamp'),
            'Connectivity',
        )!;
        expect(entity.attributes.friendly_name).to.equal('Kitchen lamp Connectivity');
        //and it still is the inverted connectivity sensor
        expect(entity.attributes.device_class).to.equal('connectivity');
        expect(entity.context.STATE.getParser).to.be.a('function');
    });

    it('keeps a smart name the user put on the indicator state', function () {
        const objects = {
            'hue.0.lamp.lowbat': {
                _id: 'hue.0.lamp.lowbat',
                common: { name: 'LOWBAT', smartName: 'Lamp battery', type: 'boolean' },
            },
        };
        const entity = processBattery(
            makeParams([{ id: 'hue.0.lamp.lowbat', name: 'LOWBAT' }], objects, 'Kitchen lamp'),
            'Battery warning',
        )!;
        expect(entity.attributes.friendly_name).to.equal('Lamp battery');
    });

    it('keeps a name the user wrote on the indicator object', function () {
        //an object renamed by hand must not be overwritten by "<device> Connectivity"
        const objects = {
            'hue.0.lamp.unreach': {
                _id: 'hue.0.lamp.unreach',
                common: { name: 'Lampe Kueche erreichbar', type: 'boolean' },
            },
        };
        const entity = connectivityIndicator(
            makeParams([{ id: 'hue.0.lamp.unreach', name: 'UNREACH' }], objects, 'Kitchen lamp'),
            'Connectivity',
        )!;
        expect(entity.attributes.friendly_name).to.equal('Lampe Kueche erreichbar');
    });

    it('overwrites the names adapters generate, however they build them', function () {
        //the last word decides: everything an adapter appends to the device name is a known one
        const generated = ['UNREACH', 'FireAlarm - HomeMatic.LOWBAT', 'Motion With Battery batteryWarning'];
        for (const name of generated) {
            const objects = { 'a.0.unreach': { _id: 'a.0.unreach', common: { name, type: 'boolean' } } };
            const entity = connectivityIndicator(
                makeParams([{ id: 'a.0.unreach', name: 'UNREACH' }], objects, 'Fridge'),
                'Connectivity',
            )!;
            expect(entity.attributes.friendly_name, name).to.equal('Fridge Connectivity');
        }
    });

    it('labels a state named exactly like its device', function () {
        //ioBroker.devices names every state of a device after the device, which says nothing
        const objects = {
            'dev.0.m.LOW_BAT': { _id: 'dev.0.m.LOW_BAT', common: { name: 'Room Motion', type: 'boolean' } },
        };
        const entity = processBattery(
            makeParams([{ id: 'dev.0.m.LOW_BAT', name: 'LOWBAT' }], objects, 'Room Motion'),
            'Battery warning',
        )!;
        expect(entity.attributes.friendly_name).to.equal('Room Motion Battery warning');
    });

    it('translates the label into the admin language', function () {
        const objects = { 'a.0.unreach': { _id: 'a.0.unreach', common: { name: 'UNREACH', type: 'boolean' } } };
        const words = entityData.words;
        entityData.lang = 'de';
        entityData.words = { Connectivity: { en: 'Connectivity', de: 'Verbindung' } };
        try {
            const entity = connectivityIndicator(
                makeParams([{ id: 'a.0.unreach', name: 'UNREACH' }], objects, 'Kuehlschrank'),
                'Connectivity',
            )!;
            expect(entity.attributes.friendly_name).to.equal('Kuehlschrank Verbindung');
        } finally {
            entityData.lang = 'en';
            entityData.words = words;
        }
    });

    it('without a label the name is resolved as before', function () {
        const objects = { 'hue.0.lamp.lowbat': { _id: 'hue.0.lamp.lowbat', common: { name: 'LOWBAT' } } };
        const entity = processBattery(makeParams([{ id: 'hue.0.lamp.lowbat', name: 'LOWBAT' }], objects, 'Lamp'))!;
        expect(entity.attributes.friendly_name).to.equal('Lamp');
    });
});
