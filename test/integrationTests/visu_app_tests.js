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

        it('gives it to nobody else: it can carry a password', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'qrCode', {});
            expect(answer).to.deep.equal({ error: 'only for admin' });
        });
    });
};
