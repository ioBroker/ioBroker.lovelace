import { expect } from 'chai';
import { TodoEntity, countOpenItems } from './todoEntity';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const entityData = require('../../../lib/dataSingleton');
entityData.log = { warn: () => {}, error: () => {} };
entityData.adapter = entityData.adapter || {};
entityData.adapter.namespace = 'lovelace.0';

describe('entities/todo', function () {
    describe('countOpenItems', function () {
        it('counts the items that are not done', function () {
            expect(
                countOpenItems([
                    { summary: 'milk', status: 'needs_action' },
                    { summary: 'eggs', status: 'completed' },
                    { summary: 'bread' },
                ]),
            ).to.equal(2);
        });

        it('knows the done items of a list an older card stored', function () {
            expect(
                countOpenItems([
                    { name: 'milk', complete: true },
                    { name: 'eggs', complete: false },
                ]),
            ).to.equal(1);
        });

        it('counts plain texts and answers 0 for something that is no list', function () {
            expect(countOpenItems(['milk', 'eggs'])).to.equal(2);
            expect(countOpenItems(null)).to.equal(0);
            expect(countOpenItems({ a: 1 })).to.equal(0);
            expect(countOpenItems(5)).to.equal(0);
        });
    });

    describe('getParser', function () {
        it('sets the state to the number of items that are not done', function () {
            const entity = new TodoEntity('Shopping', null, 'todo.shopping');
            const state = { val: JSON.stringify([{ status: 'completed' }, { status: 'needs_action' }]) };
            entity.context.STATE.getParser!(entity, 'state', state as ioBroker.State);
            expect(entity.state).to.equal('1');
        });
    });

    describe('historyParser', function () {
        it('returns item count for valid JSON array', function () {
            const entity = new TodoEntity('Shopping', null, 'todo.shopping');
            const hp = entity.context.STATE.historyParser!;
            expect(hp('', JSON.stringify([1, 2, 3]))).to.equal('3');
        });

        it('returns "0" for empty array', function () {
            const entity = new TodoEntity('Shopping', null, 'todo.shopping');
            const hp = entity.context.STATE.historyParser!;
            expect(hp('', '[]')).to.equal('0');
        });

        it('returns "unknown" for invalid JSON', function () {
            const entity = new TodoEntity('Shopping', null, 'todo.shopping');
            const hp = entity.context.STATE.historyParser!;
            expect(hp('', 'not-json')).to.equal('unknown');
        });

        it('returns count for array of objects', function () {
            const entity = new TodoEntity('Shopping', null, 'todo.shopping');
            const hp = entity.context.STATE.historyParser!;
            expect(hp('', JSON.stringify([{ text: 'milk' }, { text: 'eggs' }]))).to.equal('2');
        });
    });
});
