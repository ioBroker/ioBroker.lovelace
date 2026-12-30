/* global it before */
const tools = require('./testTools');
const expect = require('chai').expect;

/**
 * Asks for the findings until they are as expected. The main dashboard is stored as an object and the adapter
 * takes it over when the change of the object arrives, which can be a moment after setDashboardConfig answered
 * (and the change of an earlier write can arrive after a later one).
 *
 * @param {object} harness the test harness
 * @param {(findings: object[]) => boolean} settled true once the answer is the expected one
 * @returns {Promise<object[]>} the last answer
 */
async function findingsOnce(harness, settled) {
    let findings;
    for (let i = 0; i < 30; i++) {
        findings = await tools.sendToAsync(harness, 'lovelace.0', 'getHealth', { lang: 'en' });
        if (settled(findings)) {
            break;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    return findings;
}

exports.runTests = function (suite) {
    // what the adapter reports to the system health of admin (message getHealth)
    suite('system health', getHarness => {
        let harness;
        let entity;

        const deviceId = 'adapter.0.light.BrightnessWithState';

        before(async () => {
            tools.clearClient();
            harness = getHarness();
            const objects = await tools.loadMultipleObjects(['../testData/light_brightness.json']);
            const entities = await tools.startAndGetEntities(harness, objects, [deviceId], []);
            entity = entities.find(e => e.context.deviceId === deviceId);
        });

        it('reports nothing for a dashboard whose entities exist', async () => {
            const config = { views: [{ title: 'Fine', cards: [{ type: 'tile', entity: entity.entity_id }] }] };
            await tools.sendToAsync(harness, 'lovelace.0', 'setDashboardConfig', { config });
            expect(await findingsOnce(harness, findings => !findings.length)).to.deep.equal([]);
        });

        it('reports a dashboard that shows an entity which does not exist', async () => {
            const config = {
                views: [
                    {
                        title: 'Living room',
                        cards: [
                            { type: 'entities', entities: [entity.entity_id, 'light.long_gone'] },
                            // the name of a service is no entity
                            {
                                type: 'button',
                                tap_action: { action: 'perform-action', perform_action: 'light.turn_on' },
                            },
                        ],
                    },
                ],
            };
            await tools.sendToAsync(harness, 'lovelace.0', 'setDashboardConfig', { config });
            const findings = await findingsOnce(harness, list => list.length === 1);
            expect(findings).to.be.an('array').with.lengthOf(1);
            const [finding] = findings;
            expect(finding.check).to.equal('unknownEntities');
            expect(finding.severity).to.equal('warning');
            expect(finding.subject).to.equal('lovelace');
            expect(finding.message.en).to.include('light.long_gone (Living room)');
            expect(finding.message.en).to.not.include('turn_on');
            expect(finding.message.de).to.include('light.long_gone');
            expect(finding.link).to.equal('%protocol%://%ip%:%port%/lovelace');
        });

        it('drops the finding once the dashboard is repaired', async () => {
            const config = { views: [{ title: 'Fine', cards: [{ type: 'tile', entity: entity.entity_id }] }] };
            await tools.sendToAsync(harness, 'lovelace.0', 'setDashboardConfig', { config });
            expect(await findingsOnce(harness, findings => !findings.length)).to.deep.equal([]);
        });
    });
};
