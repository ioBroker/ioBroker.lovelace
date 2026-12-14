/* global describe it before */
const tools = require('./testTools');
const expect = require('chai').expect;

exports.runTests = function (suite) {
    suite('tv', getHarness => {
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

        describe('tv with remote keys, input, app and art mode', () => {
            jsonFiles.push('../testData/tv_full.json');
            idsWithEnums.push('adapter.0.tv.LivingRoom');
            const deviceId = 'adapter.0.tv.LivingRoom';

            it('becomes a media_player with device_class tv', async () => {
                const deviceObj = objects[deviceId];
                const entity = tools.findMain(entities, deviceId);
                tools.expectEntity(entity, 'media_player', deviceId, deviceObj.common.name);
                expect(entity.attributes.device_class).to.equal('tv');
                expect(entity.attributes.source_list).to.deep.equal(['TV', 'HDMI 1', 'HDMI 2']);
                // power, volume, mute and select source
                expect(entity.attributes.supported_features & 128).to.equal(128);
                expect(entity.attributes.supported_features & 256).to.equal(256);
                expect(entity.attributes.supported_features & 8).to.equal(8);
                expect(entity.attributes.supported_features & 2048).to.equal(2048);
            });

            it('creates a button per navigation key, an app select and an art mode switch', async () => {
                const ofDevice = entities.filter(e => e.context.deviceId === deviceId);
                const buttons = ofDevice.filter(e => e.entity_id.startsWith('button.')).map(e => e.entity_id);
                // the key state lists 12 keys, 9 of them are navigation keys (the digit and
                // play/pause are not, they are services of the media player)
                expect(buttons).to.have.lengthOf(9);
                expect(buttons).to.include('button.Living_Room_TV_channel_up');

                const select = ofDevice.find(e => e.entity_id.startsWith('select.'));
                expect(select, 'app select').to.be.ok;
                expect(select.attributes.options).to.deep.equal(['Netflix', 'YouTube']);

                const artSwitch = ofDevice.find(e => e.entity_id.startsWith('switch.'));
                expect(artSwitch, 'art mode switch').to.be.ok;
                expect(artSwitch.attributes.friendly_name).to.equal('Living Room TV Art mode');
            });

            it('shows the running app and the input on the media player', async () => {
                const entity = tools.findMain(entities, deviceId);
                await tools.validateStateChange(
                    harness,
                    entity.entity_id,
                    async () => await harness.states.setStateAsync(`${deviceId}.app`, 'YOUTUBE', true),
                    e => expect(e.attributes.app_name).to.equal('YouTube'),
                );
                await tools.validateStateChange(
                    harness,
                    entity.entity_id,
                    async () => await harness.states.setStateAsync(`${deviceId}.input`, 'HDMI1', true),
                    e => expect(e.attributes.source).to.equal('HDMI 1'),
                );
            });

            it('sends the key of a button to media.key', async () => {
                const button = entities.find(e => e.entity_id === 'button.Living_Room_TV_home');
                expect(button).to.be.ok;
                await tools.validateUIInput(
                    harness,
                    button,
                    message => {
                        message.domain = 'button';
                        message.service = 'press';
                        message.service_data = {};
                    },
                    `${deviceId}.key`,
                    state => expect(state.val).to.equal('HOME'),
                );
            });

            it('writes the value of the input, not its label, on select_source', async () => {
                const entity = tools.findMain(entities, deviceId);
                await tools.validateUIInput(
                    harness,
                    entity,
                    message => {
                        message.domain = 'media_player';
                        message.service = 'select_source';
                        message.service_data = { source: 'HDMI 2' };
                    },
                    `${deviceId}.input`,
                    state => expect(state.val).to.equal('HDMI2'),
                );
            });

            it('starts an app through the select entity', async () => {
                const select = entities.find(e => e.entity_id.startsWith('select.') && e.context.deviceId === deviceId);
                await tools.validateUIInput(
                    harness,
                    select,
                    message => {
                        message.domain = 'select';
                        message.service = 'select_option';
                        message.service_data = { option: 'Netflix' };
                    },
                    `${deviceId}.app`,
                    state => expect(state.val).to.equal('NETFLIX'),
                );
            });

            it('switches the TV off and on through the media player', async () => {
                const entity = tools.findMain(entities, deviceId);
                await tools.validateUIInput(
                    harness,
                    entity,
                    message => {
                        message.domain = 'media_player';
                        message.service = 'turn_on';
                        message.service_data = {};
                    },
                    `${deviceId}.power`,
                    state => expect(state.val).to.be.true,
                );
                await tools.validateUIInput(
                    harness,
                    entity,
                    message => {
                        message.domain = 'media_player';
                        message.service = 'turn_off';
                        message.service_data = {};
                    },
                    `${deviceId}.power`,
                    state => expect(state.val).to.be.false,
                );
            });
        });
    });
};
