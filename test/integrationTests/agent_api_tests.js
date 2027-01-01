/* global it before */
const tools = require('./testTools');
const expect = require('chai').expect;

exports.runTests = function (suite) {
    suite('agent api', getHarness => {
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

        it('answers help with the command list an agent filters by', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'help', {});
            expect(answer).to.have.property('help').that.is.a('string');
            expect(answer.help).to.include('getEntities');
            expect(answer.commands).to.be.an('array').and.not.empty;
            const names = answer.commands.map(c => c.command);
            expect(names).to.include.members(['help', 'getEntities', 'getDashboards', 'setDashboardConfig']);
            // every command says whether it changes something (rule 11 of the shared catalog)
            for (const command of answer.commands) {
                expect(command.write, command.command).to.be.a('boolean');
            }
            expect(answer.commands.find(c => c.command === 'setDashboardConfig').write).to.be.true;
        });

        it('answers an unknown command instead of letting the caller run into its timeout', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'noSuchCommand', {});
            expect(answer).to.have.property('reason', 'NOT_SUPPORTED');
            expect(answer.error).to.include('noSuchCommand');
            expect(answer.commands).to.include('getEntities');
        });

        it('answers getEntities with the entity_id and the ioBroker state behind it', async () => {
            const entity = entities.find(e => e.context.deviceId === deviceId);
            expect(entity).to.be.ok;

            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'getEntities', {});
            expect(answer.total).to.be.above(0);
            expect(answer.domains).to.be.an('object');

            const found = answer.entities.find(e => e.id === entity.entity_id);
            expect(found, `entity ${entity.entity_id} in the answer`).to.be.ok;
            expect(found.domain).to.equal(entity.entity_id.split('.')[0]);
            expect(found.name).to.equal(entity.attributes.friendly_name);
            expect(found.iobId).to.include(`${deviceId}.state`);
        });

        it('finds the entities of one ioBroker state', async () => {
            const entity = entities.find(e => e.context.deviceId === deviceId);
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'getEntities', {
                id: `${deviceId}.brightness`,
                attributes: true,
            });
            expect(answer.entities.map(e => e.id)).to.include(entity.entity_id);
            const found = answer.entities.find(e => e.id === entity.entity_id);
            expect(found.attributes).to.be.an('object');
            expect(found.attributes.brightness).to.include(`${deviceId}.brightness`);
        });

        it('filters getEntities by domain and search', async () => {
            const entity = entities.find(e => e.context.deviceId === deviceId);
            const domain = entity.entity_id.split('.')[0];
            const byDomain = await tools.sendToAsync(harness, 'lovelace.0', 'getEntities', { domain });
            expect(byDomain.entities.every(e => e.domain === domain)).to.be.true;
            expect(byDomain.entities.map(e => e.id)).to.include(entity.entity_id);

            const bySearch = await tools.sendToAsync(harness, 'lovelace.0', 'getEntities', {
                search: entity.entity_id.split('.')[1],
            });
            expect(bySearch.entities.map(e => e.id)).to.include(entity.entity_id);
        });

        it('answers getDashboards with the main dashboard and its views', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'getDashboards', {});
            expect(answer.dashboards).to.be.an('array').and.not.empty;
            const main = answer.dashboards.find(d => d.main);
            expect(main, 'the main dashboard').to.be.ok;
            expect(main.id).to.equal('lovelace');
            // the harness puts a card for every entity on one view
            expect(main.views).to.be.an('array').and.not.empty;
            expect(main.views[0].cards).to.be.above(0);
        });

        it('answers getCardTypes without the frontend cards', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'getCardTypes', {});
            expect(answer.cards).to.be.an('array');
            for (const card of answer.cards) {
                expect(card.type).to.match(/^custom:/);
            }
        });

        it('marks the commands of the shared catalog with their standard name', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'help', {});
            const standards = {};
            for (const command of answer.commands) {
                if (command.standard) {
                    standards[command.command] = command.standard;
                }
            }
            expect(standards).to.deep.equal({
                getScreens: 'screen.getScreens',
                show: 'screen.show',
                hide: 'screen.hide',
                ask: 'screen.ask',
                getLists: 'list.getLists',
                getItems: 'list.getItems',
                addItem: 'list.addItem',
                updateItem: 'list.updateItem',
                completeItem: 'list.completeItem',
                removeItem: 'list.removeItem',
            });
        });

        it('answers getScreens with the views a browser can be sent to', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'getScreens', {});
            expect(answer.screens).to.be.an('array');
            // no browser is open in the tests, so the list is empty - the views still have to be there
            for (const screen of answer.screens) {
                expect(screen.kinds).to.include.members(['text', 'view']);
                expect(screen.views).to.be.an('array');
            }
        });

        it('answers NOT_CONNECTED for show, hide and ask while no browser is open', async () => {
            const show = await tools.sendToAsync(harness, 'lovelace.0', 'show', {
                kind: 'text',
                text: 'Nobody is looking',
            });
            expect(show).to.have.property('reason', 'NOT_CONNECTED');
            const hide = await tools.sendToAsync(harness, 'lovelace.0', 'hide', {});
            expect(hide).to.have.property('reason', 'NOT_CONNECTED');
            const ask = await tools.sendToAsync(harness, 'lovelace.0', 'ask', {
                text: 'Anyone there?',
                answers: ['Yes', 'No'],
            });
            expect(ask).to.have.property('reason', 'NOT_CONNECTED');
        });

        it('refuses a show it cannot do before it looks for a browser', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'show', { kind: 'qr', text: 'wlan' });
            expect(answer).to.have.property('reason', 'NOT_SUPPORTED');
        });

        it('refuses a configuration that is not a dashboard configuration', async () => {
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'setDashboardConfig', {
                config: { notViews: [] },
            });
            expect(answer).to.have.property('reason', 'BAD_REQUEST');
        });

        it('stores a dashboard configuration and names the entity_ids it does not serve', async () => {
            const entity = entities.find(e => e.context.deviceId === deviceId);
            const before = await tools.sendToAsync(harness, 'lovelace.0', 'getDashboardConfig', {});
            expect(before).to.have.property('dashboard', 'lovelace');
            expect(before.config).to.have.property('views');

            const config = {
                views: [
                    {
                        title: 'Agent view',
                        path: 'agent',
                        cards: [
                            { type: 'entities', entities: [entity.entity_id, 'light.not_served_by_us'] },
                            { type: 'vertical-stack', cards: [{ type: 'tile', entity: entity.entity_id }] },
                        ],
                    },
                ],
            };
            const answer = await tools.sendToAsync(harness, 'lovelace.0', 'setDashboardConfig', { config });
            expect(answer).to.have.property('ok', true);
            expect(answer.views).to.equal(1);
            expect(answer.cards).to.equal(3);
            expect(answer.unknownEntities).to.deep.equal(['light.not_served_by_us']);

            const stored = await tools.sendToAsync(harness, 'lovelace.0', 'getDashboardConfig', {});
            expect(stored.config.views[0].title).to.equal('Agent view');

            // put the dashboard of the harness back, so a later test still finds its cards
            await tools.sendToAsync(harness, 'lovelace.0', 'setDashboardConfig', { config: before.config });
        });

        it('keeps the configuration that was written last, also right after two writes in a row', async () => {
            // The main dashboard is stored as an object, and the change of the object comes back to the adapter
            // a moment later. The change of the first write must not bring its configuration back after the
            // second one was written.
            const before = await tools.sendToAsync(harness, 'lovelace.0', 'getDashboardConfig', {});
            const titleNow = async () =>
                (await tools.sendToAsync(harness, 'lovelace.0', 'getDashboardConfig', {})).config.views[0].title;
            try {
                for (let round = 0; round < 4; round++) {
                    const first = { views: [{ title: `First ${round}`, cards: [] }] };
                    const second = { views: [{ title: `Second ${round}`, cards: [] }] };
                    await tools.sendToAsync(harness, 'lovelace.0', 'setDashboardConfig', { config: first });
                    await tools.sendToAsync(harness, 'lovelace.0', 'setDashboardConfig', { config: second });
                    // at once, and while the changes of the two writes arrive
                    for (let i = 0; i < 12; i++) {
                        expect(await titleNow(), `round ${round}, read ${i}`).to.equal(`Second ${round}`);
                        await new Promise(resolve => setTimeout(resolve, 25));
                    }
                }
                // and it is what is stored
                const stored = await harness.objects.getObjectAsync('lovelace.0.configuration');
                expect(stored.native.views[0].title).to.equal('Second 3');
            } finally {
                await tools.sendToAsync(harness, 'lovelace.0', 'setDashboardConfig', { config: before.config });
            }
        });
    });
};
