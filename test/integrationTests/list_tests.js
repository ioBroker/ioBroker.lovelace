/* global it before */
const tools = require('./testTools');
const expect = require('chai').expect;

const SHOPPING_STATE = 'lovelace.0.control.shopping_list';

exports.runTests = function (suite) {
    suite('list commands', getHarness => {
        let harness;

        /**
         * Sends a command of the `list` family and answers what the adapter says.
         *
         * @param {string} command the command
         * @param {object} [message] what to send along
         */
        const send = (command, message) => tools.sendToAsync(harness, 'lovelace.0', command, message || {});
        /** The items the ioBroker state of the shopping list holds right now. */
        const stored = async () => JSON.parse((await harness.states.getStateAsync(SHOPPING_STATE)).val);

        before(async () => {
            tools.clearClient();
            harness = getHarness();
            const objects = await tools.loadMultipleObjects(['../testData/light_brightness.json']);
            await tools.startAndGetEntities(harness, objects, ['adapter.0.light.BrightnessWithState'], []);
        });

        it('lists the commands with their names of the shared catalog', async () => {
            const answer = await send('help');
            const standards = {};
            for (const command of answer.commands) {
                if (command.standard) {
                    standards[command.standard] = command;
                }
            }
            for (const name of ['getLists', 'getItems', 'addItem', 'updateItem', 'completeItem', 'removeItem']) {
                expect(standards[`list.${name}`], name).to.be.an('object');
                expect(standards[`list.${name}`].command).to.equal(name);
                expect(standards[`list.${name}`].write, name).to.equal(!name.startsWith('get'));
                expect(answer.help).to.include(name);
            }
        });

        it('has the shopping list, which is the one meant without a name', async () => {
            const answer = await send('getLists');
            const list = answer.lists.find(l => l.id === 'todo.shoppinglist');
            expect(list).to.include({ name: 'Shopping List', default: true, open: 0 });

            const items = await send('getItems');
            expect(items.list.id).to.equal('todo.shoppinglist');
            expect(items.items).to.deep.equal([]);

            // a list that was never written is an empty list, not an unknown one
            const entities = await send('getEntities', { domain: 'todo' });
            expect(entities.entities.find(e => e.id === 'todo.shoppinglist').state).to.equal('0');
        });

        it('puts an item on the shopping list and has stored it when it answers', async () => {
            const answer = await send('addItem', { text: 'Milk' });
            expect(answer.ok).to.be.true;
            expect(answer.list).to.deep.equal({ id: 'todo.shoppinglist', name: 'Shopping List' });
            expect(answer.item).to.include({ text: 'Milk', done: false });

            // no waiting: the state is written before the answer
            const state = await harness.states.getStateAsync(SHOPPING_STATE);
            expect(state.ack).to.be.true;
            const items = JSON.parse(state.val);
            expect(items).to.have.length(1);
            expect(items[0]).to.include({ summary: 'Milk', uid: answer.item.id, status: 'needs_action' });
        });

        it('does not put the same thing on the list twice, and knows the list by its German name', async () => {
            const again = await send('addItem', { text: 'milk', list: 'Einkaufsliste' });
            expect(again.existed).to.be.true;
            const eggs = await send('addItem', { list: 'Einkaufsliste', text: 'Eggs' });
            expect(eggs.list.id).to.equal('todo.shoppinglist');
            expect((await stored()).map(item => item.summary)).to.deep.equal(['Milk', 'Eggs']);
        });

        it('shows the open items as the state of the entity', async () => {
            const answer = await send('getEntities', { domain: 'todo' });
            const entity = answer.entities.find(e => e.id === 'todo.shoppinglist');
            expect(entity.state).to.equal('2');
            expect((await send('getLists')).lists.find(l => l.default).open).to.equal(2);
        });

        it('changes an item', async () => {
            const { items } = await send('getItems');
            const milk = items.find(item => item.text === 'Milk');
            const answer = await send('updateItem', { id: milk.id, text: '2 l milk', due: '2026-12-31' });
            expect(answer.item).to.include({ id: milk.id, text: '2 l milk', done: false, allDay: true });
            expect((await stored())[0]).to.include({ summary: '2 l milk', due: '2026-12-31' });
        });

        it('ticks an item off by a part of its text and keeps it on the list', async () => {
            const answer = await send('completeItem', { text: 'egg' });
            expect(answer.item).to.include({ text: 'Eggs', done: true });
            expect((await stored()).map(item => item.status)).to.deep.equal(['needs_action', 'completed']);

            const open = await send('getItems', { done: false });
            expect(open.items.map(item => item.text)).to.deep.equal(['2 l milk']);
            expect(open).to.include({ open: 1, done: 1 });
        });

        it('answers a reason when it cannot do it', async () => {
            expect(await send('addItem', {})).to.include({ reason: 'BAD_REQUEST' });
            const noList = await send('addItem', { list: 'garage', text: 'Oil' });
            expect(noList.reason).to.equal('NOT_FOUND');
            expect(noList.candidates).to.include('Shopping List');
            const noItem = await send('completeItem', { text: 'butter' });
            expect(noItem.reason).to.equal('NOT_FOUND');
            expect(noItem.candidates).to.deep.equal(['2 l milk']);
            expect((await stored()).length).to.equal(2);
        });

        it('takes items off the list: one, and all that are done', async () => {
            const done = await send('removeItem', { done: true });
            expect(done).to.include({ ok: true, removed: 1 });
            const one = await send('removeItem', { text: '2 l milk' });
            expect(one.removed).to.equal(1);
            expect(await stored()).to.deep.equal([]);
            expect((await send('removeItem', { text: '2 l milk' })).reason).to.equal('NOT_FOUND');
        });

        it('reads a list that a script wrote into the state', async () => {
            await harness.states.setStateAsync(SHOPPING_STATE, {
                val: JSON.stringify([{ name: 'Flour', complete: false }, 'Sugar']),
                ack: false,
            });
            let items = [];
            for (let i = 0; i < 40 && items.length !== 2; i++) {
                await new Promise(resolve => setTimeout(resolve, 50));
                items = (await send('getItems')).items;
            }
            expect(items.map(item => item.text)).to.deep.equal(['Flour', 'Sugar']);
            expect(items.every(item => item.id && item.done === false)).to.be.true;
            await send('removeItem', { text: 'Flour' });
            await send('removeItem', { text: 'Sugar' });
        });
    });
};
