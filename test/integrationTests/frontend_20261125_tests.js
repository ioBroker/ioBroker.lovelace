/* global it before after */
const tools = require('./testTools');
const expect = require('chai').expect;

exports.runTests = function (suite) {
    // what the frontend asks for since 20261125: the action history of the tools, gas devices in the energy settings
    suite('requests of frontend 20261125', getHarness => {
        let ws;
        let entity;
        const deviceId = 'adapter.0.light.BrightnessWithState';

        before(async () => {
            tools.clearClient();
            const harness = getHarness();
            const objects = await tools.loadMultipleObjects(['../testData/light_brightness.json']);
            const entities = await tools.startAndGetEntities(harness, objects, [deviceId], []);
            entity = entities.find(e => e.context.deviceId === deviceId || e.context.id === deviceId);
            ws = await tools.connect();
        });

        after(() => ws && ws.close());

        const isResult = m => m.type === 'result';
        const range = () => ({
            start_time: new Date(Date.now() - 3600000).toISOString(),
            end_time: new Date(Date.now() + 3600000).toISOString(),
        });

        it('lists nothing before an action was called', async () => {
            const [answer] = await tools.request(ws, { id: 1, type: 'logbook/get_action_calls', ...range() }, isResult);
            expect(answer.success).to.be.true;
            expect(answer.result).to.deep.equal([]);
        });

        it('lists an action the frontend called, with its target and the user', async () => {
            expect(entity, 'the light of the test data').to.be.ok;
            const [called] = await tools.request(
                ws,
                {
                    id: 2,
                    type: 'call_service',
                    domain: 'light',
                    service: 'turn_on',
                    service_data: { brightness: 100 },
                    target: { entity_id: entity.entity_id },
                },
                isResult,
            );
            expect(called.success).to.be.true;

            const [answer] = await tools.request(ws, { id: 3, type: 'logbook/get_action_calls', ...range() }, isResult);
            expect(answer.result).to.have.lengthOf(1);
            const [call] = answer.result;
            expect(call).to.include({ domain: 'light', service: 'turn_on' });
            expect(call.service_data).to.deep.equal({ brightness: 100, entity_id: entity.entity_id });
            expect(call.when).to.be.closeTo(Date.now() / 1000, 60);
            // the id the user list of the frontend (config/auth/list) knows the user by
            const [users] = await tools.request(ws, { id: 4, type: 'config/auth/list' }, isResult);
            expect(users.result.map(u => u.id)).to.include(call.context_user_id);
        });

        it('lists only the actions of the time that was asked for', async () => {
            const [answer] = await tools.request(
                ws,
                {
                    id: 5,
                    type: 'logbook/get_action_calls',
                    start_time: '2020-01-01T00:00:00.000Z',
                    end_time: '2020-01-02T00:00:00.000Z',
                },
                isResult,
            );
            expect(answer.result).to.deep.equal([]);
        });

        it('answers the energy preferences with every list the frontend maps over', async () => {
            const [prefs] = await tools.request(ws, { id: 6, type: 'energy/get_prefs' }, isResult);
            const [issues] = await tools.request(ws, { id: 7, type: 'energy/validate' }, isResult);
            for (const answer of [prefs, issues]) {
                expect(answer.success).to.be.true;
                for (const list of [
                    'energy_sources',
                    'device_consumption',
                    'device_consumption_water',
                    'device_consumption_gas',
                ]) {
                    expect(answer.result[list], list).to.be.an('array');
                }
            }
        });
    });
};
