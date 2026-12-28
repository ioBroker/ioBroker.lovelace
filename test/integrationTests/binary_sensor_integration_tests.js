/* global it before describe */
const tools = require('./testTools');
const expect = require('chai').expect;

function expectBinarySensor(entity, id, name, getId) {
    tools.expectEntity(entity, 'binary_sensor', id, name, { getId });
}

function expectMotion(entity, id, name, getId) {
    expect(entity).to.have.nested.property('attributes.device_class', 'motion');
    expectBinarySensor(entity, id, name, getId);
}

function expectBattery(entity, id, name, getId) {
    expect(entity).to.have.nested.property('attributes.device_class', 'battery');
    expectBinarySensor(entity, id, name, getId);
}

exports.runTests = function (suite) {
    suite('binary_sensors', getHarness => {
        //adapter will keep running for all test. harness and initial entities will be initialized once in before.
        let harness;
        let entities;
        let objects;

        //load all test objects here:
        const jsonFiles = [
            //motion sensors
            '../testData/binary_sensor_motion_zigbee.json',
            '../testData/binary_sensor_motion_with_battery_warning.json',
            '../testData/binary_sensor_motion_with_id_clash.json',
            //presence sensors
            '../testData/binary_sensor_presence_radar.json',
            //fire alarm
            '../testData/binary_sensor_fireAlarm_Homematic.json',
        ];

        //start adapter and get initial entities.
        const idsWithEnums = [
            //motion sensors
            'adapter.0.binary_sensor.motions.zigbee',
            'adapter.0.binary_sensor.motions.WithBatteryWarning',
            'adapter.0.binary_sensor.motions.withIdClash',
            //presence sensors
            'adapter.0.binary_sensor.presence.radar',
            //fire alarm
            'adapter.0.binary_sensor.firealarms.homematic',
        ];
        const initialStates = [];
        before(async () => {
            tools.clearClient();
            //get harness && entities here.
            harness = getHarness();
            objects = await tools.loadMultipleObjects(jsonFiles);
            entities = await tools.startAndGetEntities(harness, objects, idsWithEnums, initialStates);
        });

        describe('motion sensors', () => {
            it('detects zigbee motion detector', async () => {
                const deviceId = 'adapter.0.binary_sensor.motions.zigbee';
                const binarySensor = entities.find(e => e.context.deviceId === deviceId);
                expect(binarySensor).to.be.ok;
                expectMotion(binarySensor, deviceId, objects[deviceId].common.name, `${deviceId}.occupancy`);
            });

            it('detects Motion Sensor with battery', async () => {
                const deviceId = 'adapter.0.binary_sensor.motions.WithBatteryWarning';

                const binarySensor = entities.find(e => e.context.deviceId === deviceId);
                const battery = entities.find(e => e.context.id === `${deviceId}.batteryWarning`);
                expect(binarySensor).to.be.ok;
                expect(battery).to.be.ok;
                expectMotion(binarySensor, deviceId, objects[deviceId].common.name, `${deviceId}.motion`);
                //the indicator is named after its device, not after the state (which is called "batteryWarning")
                expectBattery(
                    battery,
                    `${deviceId}.batteryWarning`,
                    `${objects[deviceId].common.name} Battery warning`,
                );
            });

            it('creates a battery level sensor from the numeric BATTERY state', async () => {
                // value.battery (the charge level) is separate from indicator.lowbat (the warning):
                // the level needs its own sensor entity so it is visible and can be graphed.
                const deviceId = 'adapter.0.binary_sensor.motions.WithBatteryWarning';
                const batteryLevel = entities.find(e => e.context.id === `${deviceId}.battery`);
                expect(batteryLevel).to.be.ok;
                expect(batteryLevel.entity_id).to.match(/^sensor\..*_battery$/);
                expect(batteryLevel).to.have.nested.property('attributes.device_class', 'battery');
                expect(batteryLevel).to.have.nested.property('attributes.state_class', 'measurement');
                expect(batteryLevel).to.have.nested.property('attributes.unit_of_measurement', '%');
                expect(batteryLevel.context.deviceId).to.equal(deviceId);
            });

            it('detects Motion Sensor with battery and prevents id clash', async () => {
                const deviceId = 'adapter.0.binary_sensor.motions.withIdClash';
                const binarySensor = entities.find(e => e.context.deviceId === deviceId);
                const battery = entities.find(e => e.context.id === `${deviceId}.LOW_BAT`);
                expect(binarySensor).to.be.ok;
                expect(battery).to.be.ok;
                expectMotion(binarySensor, deviceId, objects[deviceId].common.name, `${deviceId}.MOTION`);
                expectBattery(
                    battery,
                    `${deviceId}.LOW_BAT`,
                    `${objects[deviceId].common.name} Battery warning`,
                    `${deviceId}.LOW_BAT`,
                );
            });
        });

        describe('brightness of motion and presence sensors', () => {
            // The type-detector makes the brightness part of the motion / presence device (state SECOND),
            // so it needs a sensor of its own next to the binary_sensor.
            function expectIlluminance(deviceId) {
                const illuminance = entities.find(e => e.context.id === `${deviceId}.illuminance`);
                expect(illuminance).to.be.ok;
                expect(illuminance.entity_id).to.match(/^sensor\..*_illuminance$/);
                expect(illuminance).to.have.nested.property('attributes.device_class', 'illuminance');
                expect(illuminance).to.have.nested.property('attributes.state_class', 'measurement');
                expect(illuminance).to.have.nested.property('attributes.unit_of_measurement', 'lux');
                // named after the device, and part of it
                expect(illuminance).to.have.nested.property(
                    'attributes.friendly_name',
                    `${objects[deviceId].common.name} Illuminance`,
                );
                expect(illuminance.context.deviceId).to.equal(deviceId);
                return illuminance;
            }

            it('creates an illuminance sensor for a motion sensor', async () => {
                expectIlluminance('adapter.0.binary_sensor.motions.zigbee');
            });

            it('detects a presence sensor as occupancy, with an illuminance sensor', async () => {
                const deviceId = 'adapter.0.binary_sensor.presence.radar';
                const presence = tools.findMain(entities, deviceId);
                expect(presence).to.have.nested.property('attributes.device_class', 'occupancy');
                expectBinarySensor(presence, deviceId, objects[deviceId].common.name, `${deviceId}.presence`);
                expectIlluminance(deviceId);
            });

            it('shows the brightness in the frontend', async () => {
                const deviceId = 'adapter.0.binary_sensor.presence.radar';
                const illuminance = expectIlluminance(deviceId);
                await tools.validateStateChange(
                    harness,
                    illuminance.entity_id,
                    async () => await harness.states.setStateAsync(`${deviceId}.illuminance`, 321, true),
                    e => expect(String(e.state)).to.equal('321'),
                );
            });
        });

        describe('fire alarm', () => {
            it('detect fire alarm with battery', async () => {
                const deviceId = 'adapter.0.binary_sensor.firealarms.homematic';
                const alarmId = 'adapter.0.binary_sensor.firealarms.homematic.1.STATE';
                const batteryId = 'adapter.0.binary_sensor.firealarms.homematic.1.LOWBAT';
                const binarySensor = entities.find(e => e.context.deviceId === deviceId);
                const battery = entities.find(e => e.context.id === batteryId);
                expect(binarySensor).to.be.ok;
                expect(battery).to.be.ok;
                expectBattery(battery, batteryId, `${objects[deviceId].common.name} Battery warning`, batteryId);
                expect(binarySensor).to.have.nested.property('attributes.device_class', 'smoke');
                expectBinarySensor(binarySensor, deviceId, objects[deviceId].common.name, alarmId);
            });

            it('reports how well the fire alarm is received as a diagnostic sensor', async () => {
                const deviceId = 'adapter.0.binary_sensor.firealarms.homematic';
                const signal = entities.find(
                    e => e.context.deviceId === deviceId && e.attributes.device_class === 'signal_strength',
                );
                expect(signal).to.be.ok;
                expect(signal.entity_id).to.match(/^sensor\..*_signal_strength$/);
                expect(signal.context.id).to.match(/\.0\.RSSI_(DEVICE|PEER)$/);
                expect(signal).to.have.nested.property('attributes.unit_of_measurement', 'dBm');
                expect(signal).to.have.nested.property('attributes.state_class', 'measurement');
                // HomeMatic calls the state "<device>:0.RSSI_PEER", which is no name to show
                expect(signal).to.have.nested.property(
                    'attributes.friendly_name',
                    `${objects[deviceId].common.name} Signal strength`,
                );
                expect(signal.context.entityCategory).to.equal('diagnostic');
            });
        });
    });
};
