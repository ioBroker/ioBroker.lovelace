/* global describe it before */
const tools = require('./testTools');
const expect = require('chai').expect;

exports.runTests = function (suite) {
    suite('camera', getHarness => {
        //adapter will keep running for all test. harness and initial entities will be initialized once in before.
        let harness;
        let entities;
        let objects;

        //load all test objects here:
        const jsonFiles = [];

        //start adapter and get initial entities.
        const idsWithEnums = [];
        const initialStates = [];
        before(async () => {
            tools.clearClient();
            //get harness && entities here.
            harness = getHarness();
            objects = await tools.loadMultipleObjects(jsonFiles);
            entities = await tools.startAndGetEntities(harness, objects, idsWithEnums, initialStates);
        });

        describe('camera with privacy, night vision, pan, zones, doorbell and snapshot', () => {
            jsonFiles.push('../testData/camera_full.json');
            idsWithEnums.push('adapter.0.camera.FrontDoor');
            const deviceId = 'adapter.0.camera.FrontDoor';
            const byId = entityId => entities.find(e => e.entity_id === entityId);

            it('becomes a camera that shows the picture behind the url', async () => {
                const entity = tools.findMain(entities, deviceId);
                tools.expectEntity(entity, 'camera', deviceId, objects[deviceId].common.name, {
                    getId: `${deviceId}.url`,
                });
                expect(entity.entity_id).to.equal('camera.Front_Door_Camera');
                expect(entity.attributes.access_token).to.be.a('string');
            });

            it('creates an entity for every other state of the camera, all in one device', async () => {
                // the camera, and what every device gets for its battery
                const own = ['camera.Front_Door_Camera', 'sensor.Front_Door_Camera_battery'];
                const ofDevice = entities
                    .filter(e => e.context.deviceId === deviceId && !own.includes(e.entity_id))
                    .map(e => e.entity_id);
                expect(ofDevice).to.have.members([
                    'switch.Front_Door_Camera_privacy',
                    'switch.Front_Door_Camera_hdr',
                    'select.Front_Door_Camera_nightvision',
                    'number.Front_Door_Camera_led_brightness',
                    'number.Front_Door_Camera_pan',
                    'number.Front_Door_Camera_zoom',
                    'sensor.Front_Door_Camera_framerate',
                    'binary_sensor.Front_Door_Camera_privacy_hard',
                    'binary_sensor.Front_Door_Camera_doorbell',
                    'binary_sensor.Front_Door_Camera_zone_driveway',
                    'binary_sensor.Front_Door_Camera_zone_porch',
                    'button.Front_Door_Camera_snapshot',
                    // the motion sensor: the type-detector reports it as a device of its own
                    'binary_sensor.Front_Door_Camera',
                ]);
            });

            it('names the entities after the camera', async () => {
                expect(byId('switch.Front_Door_Camera_privacy').attributes.friendly_name).to.equal(
                    'Front Door Camera Privacy',
                );
                // a zone is named after its state; the name of the camera is not repeated
                expect(byId('binary_sensor.Front_Door_Camera_zone_driveway').attributes.friendly_name).to.equal(
                    'Front Door Camera Driveway',
                );
                expect(byId('binary_sensor.Front_Door_Camera_zone_porch').attributes.friendly_name).to.equal(
                    'Front Door Camera Porch',
                );
            });

            it('takes the range of a number from the object, and guesses it otherwise', async () => {
                const pan = byId('number.Front_Door_Camera_pan');
                expect(pan.attributes).to.include({ min: -170, max: 170, step: 1, mode: 'auto' });
                expect(pan.attributes.unit_of_measurement).to.equal('°');
                const zoom = byId('number.Front_Door_Camera_zoom');
                expect(zoom.attributes).to.include({ min: 0, max: 100, step: 1, mode: 'box' });
                // a percentage, not the four steps the type-detector knows for the LED
                const led = byId('number.Front_Door_Camera_led_brightness');
                expect(led.attributes).to.include({ min: 0, max: 100 });
            });

            it('shows the doorbell and a motion zone in the frontend', async () => {
                await tools.validateStateChange(
                    harness,
                    'binary_sensor.Front_Door_Camera_doorbell',
                    async () => await harness.states.setStateAsync(`${deviceId}.doorbell`, true, true),
                    e => expect(e.state).to.equal('on'),
                );
                await tools.validateStateChange(
                    harness,
                    'binary_sensor.Front_Door_Camera_zone_driveway',
                    async () => await harness.states.setStateAsync(`${deviceId}.zone_driveway`, true, true),
                    e => expect(e.state).to.equal('on'),
                );
            });

            it('shows the text of the night vision mode, not its value', async () => {
                const select = byId('select.Front_Door_Camera_nightvision');
                expect(select.attributes.options).to.deep.equal(['Off', 'On', 'Auto']);
                await tools.validateStateChange(
                    harness,
                    select.entity_id,
                    async () => await harness.states.setStateAsync(`${deviceId}.nightvision`, 2, true),
                    e => expect(e.state).to.equal('Auto'),
                );
            });

            it('switches the privacy mode on and off', async () => {
                const privacy = byId('switch.Front_Door_Camera_privacy');
                for (const [service, expected] of [
                    ['turn_on', true],
                    ['turn_off', false],
                ]) {
                    await tools.validateUIInput(
                        harness,
                        privacy,
                        message => {
                            message.domain = 'switch';
                            message.service = service;
                            message.service_data = {};
                        },
                        `${deviceId}.privacy`,
                        state => expect(state.val).to.equal(expected),
                    );
                }
            });

            it('writes the value of the night vision mode on select_option', async () => {
                await tools.validateUIInput(
                    harness,
                    byId('select.Front_Door_Camera_nightvision'),
                    message => {
                        message.domain = 'select';
                        message.service = 'select_option';
                        message.service_data = { option: 'On' };
                    },
                    `${deviceId}.nightvision`,
                    state => expect(state.val).to.equal(1),
                );
            });

            it('writes a number on set_value', async () => {
                await tools.validateUIInput(
                    harness,
                    byId('number.Front_Door_Camera_pan'),
                    message => {
                        message.domain = 'number';
                        message.service = 'set_value';
                        message.service_data = { value: -45 };
                    },
                    `${deviceId}.pan`,
                    state => expect(state.val).to.equal(-45),
                );
            });

            it('takes a snapshot when the button is pressed', async () => {
                await tools.validateUIInput(
                    harness,
                    byId('button.Front_Door_Camera_snapshot'),
                    message => {
                        message.domain = 'button';
                        message.service = 'press';
                        message.service_data = {};
                    },
                    `${deviceId}.snapshot`,
                    state => expect(state.val).to.equal(true),
                );
            });
        });
    });
};
