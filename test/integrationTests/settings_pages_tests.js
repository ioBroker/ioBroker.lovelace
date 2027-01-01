/* global it before after */
const tools = require('./testTools');
const expect = require('chai').expect;

const sensorId = 'adapter.0.sensor.zigbee_with_temp_and_humidity_clash_first';
const otherSensorId = 'adapter.0.sensor.zigbee_with_temp_and_humidity_clash_second';
const loggedStateId = `${sensorId}.temperature`;
const aliasId = 'alias.0.AliasSensor';

exports.runTests = function (suite) {
    // what the pages of the settings ask for: About, Repairs -> System information, Tools -> Statistics, a device
    suite('requests of the settings pages', getHarness => {
        let ws;
        let entities;

        before(async () => {
            tools.clearClient();
            const harness = getHarness();
            const objects = await tools.loadMultipleObjects(['../testData/sensor_zigbee_temp_and_hum_with_clash.json']);
            // one state is logged by the history instance of the settings
            objects[loggedStateId].common.custom = { 'history.0': { enabled: true } };
            // an alias of that state as a device of its own: the same hardware twice
            objects[aliasId] = { type: 'device', common: { name: 'Alias Sensor' }, native: {}, _id: aliasId };
            objects[`${aliasId}.temperature`] = {
                type: 'state',
                common: {
                    name: 'Alias Sensor Temperature',
                    read: true,
                    write: false,
                    role: 'value.temperature',
                    type: 'number',
                    unit: '°C',
                    alias: { id: loggedStateId },
                },
                native: {},
                _id: `${aliasId}.temperature`,
            };
            // what an admin adapter that checks the health of the system writes
            for (const [name, val] of Object.entries({
                score: 87,
                problems: 2,
                errors: 0,
                warnings: 2,
                lastCheck: 1798617600000,
            })) {
                await harness.objects.setObjectAsync(`admin.0.health.${name}`, {
                    type: 'state',
                    common: { name, type: 'number', role: 'value', read: true, write: false },
                    native: {},
                });
                await harness.states.setStateAsync(`admin.0.health.${name}`, { val, ack: true });
            }
            const instance = await harness.objects.getObjectAsync('system.adapter.lovelace.0');
            instance.native.history = 'history.0';
            await harness.objects.setObjectAsync('system.adapter.lovelace.0', instance);

            entities = await tools.startAndGetEntities(harness, objects, [sensorId, otherSensorId, aliasId], []);
            ws = await tools.connect();
        });

        after(() => ws && ws.close());

        const isResult = m => m.type === 'result';
        const entityOf = stateId => entities.find(e => e.context.STATE.getId === stateId);

        it('tells the system information: the installation and what admin found about its health', async () => {
            const messages = await tools.request(
                ws,
                { id: 1, type: 'system_health/info' },
                m => m.type === 'event' && m.event.type === 'finish',
            );
            expect(messages[0]).to.include({ type: 'result', success: true });
            const initial = messages.find(m => m.type === 'event' && m.event.type === 'initial');
            const info = initial.event.data.homeassistant.info;
            expect(info.installation_type).to.match(/^ioBroker \(.+\)$/);
            expect(info.version).to.equal(require('../../package.json').version);
            expect(info.nodejs).to.equal(process.version);
            expect(info.entities).to.equal(entities.length);
            expect(initial.event.data.iobroker_health.info).to.deep.equal({
                score: '87 / 100',
                problems: 2,
                errors: 0,
                warnings: 2,
                last_check: { type: 'date', value: '2026-12-30T08:00:00.000Z' },
            });
        });

        it('names the rows of the system information in the language of the frontend', async () => {
            const [answer] = await tools.request(
                ws,
                { id: 2, type: 'frontend/get_translations', language: 'de', category: 'system_health' },
                isResult,
            );
            expect(answer.result.resources).to.include({
                'component.homeassistant.system_health.info.installation_type': 'Installationsart',
                'component.iobroker_health.title': 'Systemgesundheit (ioBroker Admin)',
            });
        });

        it('reports the statistics whose state the history instance does not log', async () => {
            const logged = entityOf(loggedStateId);
            const notLogged = entityOf(`${sensorId}.humidity`);
            expect(logged, 'entity of the logged state').to.be.ok;
            expect(notLogged, 'entity of a state that is not logged').to.be.ok;

            const [answer] = await tools.request(ws, { id: 3, type: 'recorder/validate_statistics' }, isResult);
            expect(answer.success).to.be.true;
            expect(answer.result).to.not.have.property(logged.entity_id);
            expect(answer.result[notLogged.entity_id]).to.deep.equal([
                { type: 'entity_not_recorded', data: { statistic_id: notLogged.entity_id } },
            ]);
        });

        it('links an alias device with the device behind it', async () => {
            const ask = async (id, deviceId) => {
                const [answer] = await tools.request(
                    ws,
                    { id, type: 'config/device_registry/list_linked_devices', device_id: deviceId },
                    isResult,
                );
                expect(answer.success).to.be.true;
                return answer.result.linked_devices;
            };
            expect(await ask(4, aliasId)).to.deep.equal([sensorId]);
            expect(await ask(5, sensorId)).to.deep.equal([aliasId]);
            expect(await ask(6, otherSensorId)).to.deep.equal([]);
        });
    });
};
