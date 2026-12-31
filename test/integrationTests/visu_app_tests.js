/* global it before */
const tools = require('./testTools');
const expect = require('chai').expect;

/**
 * Sends a message the way another instance does, and waits for the answer.
 *
 * @param {object} harness the test harness
 * @param {string} from id of the sender, e.g. system.adapter.admin.0
 * @param {string} command the command
 * @param {object} message what to send along
 * @returns {Promise<unknown>} the answer of the adapter
 */
function sendAs(harness, from, command, message) {
    return new Promise(resolve => {
        harness.dbConnection.subscribeMessage(from);
        const onState = (id, state) => {
            if (id === `messagebox.${from}`) {
                harness.removeListener('stateChange', onState);
                resolve(state.message);
            }
        };
        harness.addListener('stateChange', onState);
        harness.dbConnection.pushMessage(
            'system.adapter.lovelace.0',
            { command, message, from, callback: { message, id: 4711, ack: false, time: Date.now() } },
            () => {},
        );
    });
}

exports.runTests = function (suite) {
    // the QR code of the instance settings (tab "App") for the ioBroker Visu app
    suite('qr code for the ioBroker Visu app', getHarness => {
        let harness;

        before(async () => {
            tools.clearClient();
            harness = getHarness();
            const deviceId = 'adapter.0.light.BrightnessWithState';
            const objects = await tools.loadMultipleObjects(['../testData/light_brightness.json']);
            await tools.startAndGetEntities(harness, objects, [deviceId], []);
        });

        it('gives admin the line the app scans, with the port of this instance', async () => {
            const answer = await sendAs(harness, 'system.adapter.admin.0', 'qrCode', {});
            expect(answer).to.be.a('string');
            const text = Buffer.from(answer, 'base64').toString('utf8');
            // no cloud instance in the test database: no ioBroker.pro account in the code
            expect(text).to.match(
                new RegExp(
                    `^iotConfig\\|port:${tools.lovelacePort}\\|ips:[^|]*\\|cu:\\|cp:\\|https:false\\|auth:false$`,
                ),
            );
        });

        it('tells admin what the code carries: the address and why there is no account', async () => {
            const answer = await sendAs(harness, 'system.adapter.admin.0', 'qrCodeInfo', {});
            expect(answer.style).to.deep.equal({ whiteSpace: 'pre-line' });
            const lines = answer.text.split('\n');
            expect(lines).to.have.lengthOf(2);
            // the first line names the addresses; the test database has no host object, so there is none
            expect(lines[0]).to.match(/: (-|http:\/\/.+:\d+)$/);
            // no cloud instance in the test database
            expect(lines[1]).to.contain('ioBroker.pro').and.to.contain('cloud');
        });

        it('gives both to nobody else: the code can carry a password, the text a login', async () => {
            for (const command of ['qrCode', 'qrCodeInfo']) {
                const answer = await tools.sendToAsync(harness, 'lovelace.0', command, {});
                expect(answer, command).to.deep.equal({ error: 'only for admin' });
            }
        });
    });
};
