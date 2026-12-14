/* global it before */
const tools = require('./testTools');
const expect = require('chai').expect;

exports.runTests = function (suite) {
    suite('state usages', getHarness => {
        let harness;
        let entities;
        let objects;

        const jsonFiles = ['../testData/light_brightness.json'];
        const idsWithEnums = ['adapter.0.light.BrightnessWithState'];
        const initialStates = [];
        const deviceId = 'adapter.0.light.BrightnessWithState';

        before(async () => {
            tools.clearClient();
            harness = getHarness();
            objects = await tools.loadMultipleObjects(jsonFiles);
            entities = await tools.startAndGetEntities(harness, objects, idsWithEnums, initialStates);
        });

        it('answers getStateUsages for a state behind an entity', async () => {
            const entity = entities.find(e => e.context.deviceId === deviceId);
            expect(entity).to.be.ok;

            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'getStateUsages', {
                ids: [`${deviceId}.state`, `${deviceId}.brightness`],
                lang: 'en',
            });
            expect(answer).to.have.property('version', 1);

            const main = answer.usages.find(u => u.id === `${deviceId}.state`);
            expect(main, 'usage of the main state').to.be.ok;
            expect(main.where).to.deep.equal([`Entity "${entity.entity_id}"`, 'State']);
            expect(main.access).to.have.members(['read', 'write']);
            expect(main.objectId).to.equal('system.adapter.lovelace.0');
            expect(main.link).to.equal('#tab-instances/config/system.adapter.lovelace.0');

            const brightness = answer.usages.find(u => u.id === `${deviceId}.brightness`);
            expect(brightness, 'usage of the brightness state').to.be.ok;
            expect(brightness.where[0]).to.equal(`Entity "${entity.entity_id}"`);
            expect(brightness.where[1]).to.match(/^Attribute "brightness"|^Service "/);
        });

        it('answers only the requested ids, in the requested language', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'getStateUsages', {
                ids: [`${deviceId}.state`],
                lang: 'de',
            });
            // the main state is used by the entity (as its state and by the service that switches it) and
            // by the card the test harness put on the dashboard
            expect(answer.usages.every(u => u.id === `${deviceId}.state`)).to.be.true;
            expect(answer.usages.map(u => u.where[1])).to.include('Status');
            expect(answer.usages.map(u => u.where[1])).to.include('Ansicht "Home"');
        });

        it('names the dashboard card that shows the entity', async () => {
            const entity = entities.find(e => e.context.deviceId === deviceId);
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'getStateUsages', {
                ids: [`${deviceId}.brightness`],
                lang: 'en',
            });
            // startAndGetEntities puts an entity card for every entity on the main dashboard
            const onCard = answer.usages.find(u => u.where[0] === 'Dashboard "lovelace"');
            expect(onCard, 'usage on the dashboard').to.be.ok;
            expect(onCard.where).to.deep.equal(['Dashboard "lovelace"', 'View "Home"', `Card "${entity.entity_id}"`]);
            expect(onCard.objectId).to.equal('system.adapter.lovelace.0');
        });

        it('answers every usage when the request names no ids', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'getStateUsages', {});
            expect(answer.usages.length).to.be.above(1);
            // every usage carries an id of an existing state and a place
            for (const usage of answer.usages) {
                expect(usage.id).to.be.a('string').and.not.empty;
                expect(usage.where).to.be.an('array').and.not.empty;
            }
            expect(answer.usages.some(u => u.id === `${deviceId}.state`)).to.be.true;
        });
    });
};
