import { expect } from 'chai';
import {
    SHOPPING_LIST_NAMES,
    isListError,
    listAddItem,
    listCompleteItem,
    listGetItems,
    listGetLists,
    listItem,
    listRemoveItem,
    listUpdateItem,
    parseDue,
    pickItem,
    pickList,
    type ListContext,
    type ListError,
    type ListInfo,
    type StoredItem,
} from './listApi';

const SHOPPING = 'todo.shoppinglist';

const LISTS: ListInfo[] = [
    { id: SHOPPING, name: 'Shopping List', open: 2 },
    { id: 'todo.house', name: 'House', open: 0 },
    { id: 'todo.house_garden', name: 'House and garden', open: 1 },
];

/**
 * Lists in memory that behave like the todo module.
 *
 * @param stored the items per list
 */
function fakeContext(stored: Record<string, StoredItem[]>): ListContext & { stored: Record<string, StoredItem[]> } {
    let next = 1;
    return {
        stored,
        lists: () => LISTS.filter(list => stored[list.id]),
        defaultList: SHOPPING,
        items: list => Promise.resolve(stored[list]),
        add: (list, item) => {
            if (!stored[list]) {
                return Promise.resolve(undefined);
            }
            const added: StoredItem = {
                summary: item.summary,
                uid: `new-${next++}`,
                status: 'needs_action',
                due: item.due ?? null,
                description: item.description ?? null,
            };
            stored[list].push(added);
            return Promise.resolve(added);
        },
        update: (list, uid, changes) => {
            const item = stored[list]?.find(candidate => candidate.uid === uid);
            if (!item) {
                return Promise.resolve(undefined);
            }
            Object.assign(item, changes);
            return Promise.resolve(item);
        },
        remove: (list, uids) => {
            if (!stored[list]) {
                return Promise.resolve(undefined);
            }
            const before = stored[list].length;
            stored[list] = stored[list].filter(item => !uids.includes(item.uid || ''));
            return Promise.resolve(before - stored[list].length);
        },
    };
}

/** A shopping list with two open items and one that is done, and an empty second list. */
function filled(): ReturnType<typeof fakeContext> {
    return fakeContext({
        [SHOPPING]: [
            { summary: 'Milk', uid: 'a', status: 'needs_action', due: null, description: null },
            { summary: 'Oat milk', uid: 'b', status: 'needs_action', due: null, description: null },
            { summary: 'Bread', uid: 'c', status: 'completed', due: null, description: null },
        ],
        'todo.house': [],
    });
}

describe('listApi', () => {
    describe('pickList', () => {
        it('takes the shopping list without a name', () => {
            expect(pickList({}, LISTS, SHOPPING)).to.deep.equal(LISTS[0]);
            expect(pickList(undefined, LISTS, SHOPPING)).to.deep.equal(LISTS[0]);
        });

        it('takes the only list when the shopping list is not there', () => {
            expect(pickList({}, [LISTS[1]], SHOPPING)).to.deep.equal(LISTS[1]);
            const answer = pickList({}, LISTS.slice(1), SHOPPING) as ListError;
            expect(answer.reason).to.equal('BAD_REQUEST');
            expect(answer.candidates).to.deep.equal(['House', 'House and garden']);
        });

        it('finds a list by its id and by its name, without case', () => {
            expect(pickList({ list: 'todo.house' }, LISTS, SHOPPING)).to.deep.equal(LISTS[1]);
            expect(pickList({ list: 'TODO.House' }, LISTS, SHOPPING)).to.deep.equal(LISTS[1]);
            expect(pickList({ list: 'shopping list' }, LISTS, SHOPPING)).to.deep.equal(LISTS[0]);
        });

        it('takes an exact name before a partial one', () => {
            // "House" is also a part of "House and garden"
            expect(pickList({ list: 'house' }, LISTS, SHOPPING)).to.deep.equal(LISTS[1]);
            expect(pickList({ list: 'garden' }, LISTS, SHOPPING)).to.deep.equal(LISTS[2]);
        });

        it('answers AMBIGUOUS with the names when a part fits several lists', () => {
            const answer = pickList({ list: 'hou' }, LISTS, SHOPPING) as ListError;
            expect(answer.reason).to.equal('AMBIGUOUS');
            expect(answer.candidates).to.deep.equal(['House', 'House and garden']);
        });

        it('knows the shopping list by its name in other languages', () => {
            expect(pickList({ list: 'Einkaufsliste' }, LISTS, SHOPPING)).to.deep.equal(LISTS[0]);
            expect(pickList({ list: 'die Einkaufsliste' }, LISTS, SHOPPING)).to.deep.equal(LISTS[0]);
            expect(pickList({ list: 'liste de courses' }, LISTS, SHOPPING)).to.deep.equal(LISTS[0]);
            for (const name of SHOPPING_LIST_NAMES) {
                expect(pickList({ list: name }, LISTS, SHOPPING), name).to.deep.equal(LISTS[0]);
            }
        });

        it('takes a list of the user that is called like that before the shopping list', () => {
            const lists = [...LISTS, { id: 'todo.einkauf', name: 'Einkaufsliste' }];
            expect(pickList({ list: 'einkaufsliste' }, lists, SHOPPING)).to.deep.equal(lists[3]);
        });

        it('answers NOT_FOUND with the names of the lists', () => {
            const answer = pickList({ list: 'garage' }, LISTS, SHOPPING) as ListError;
            expect(answer.reason).to.equal('NOT_FOUND');
            expect(answer.candidates).to.deep.equal(['Shopping List', 'House', 'House and garden']);
        });
    });

    describe('parseDue', () => {
        it('says nothing without a due date and removes it with null or an empty text', () => {
            expect(parseDue(undefined)).to.equal(undefined);
            expect(parseDue(null)).to.equal(null);
            expect(parseDue('')).to.equal(null);
        });

        it('keeps a day as a day', () => {
            expect(parseDue('2026-12-31')).to.equal('2026-12-31');
        });

        it('takes ms since 1970, as a number or as a text', () => {
            const time = Date.UTC(2026, 11, 31, 17, 30);
            expect(parseDue(time)).to.equal('2026-12-31T17:30:00.000Z');
            expect(parseDue(String(time))).to.equal('2026-12-31T17:30:00.000Z');
        });

        it('takes ISO 8601 text, without a zone as the time of the host', () => {
            expect(parseDue('2026-12-31T17:30:00Z')).to.equal('2026-12-31T17:30:00.000Z');
            expect(parseDue('2026-12-31T17:30:00')).to.equal(new Date(2026, 11, 31, 17, 30).toISOString());
        });

        it('answers BAD_REQUEST for something that is no time', () => {
            for (const value of ['tomorrow', {}, true, -5, NaN]) {
                expect((parseDue(value) as ListError).reason, JSON.stringify(value)).to.equal('BAD_REQUEST');
            }
        });
    });

    describe('listItem', () => {
        it('answers id, text and done', () => {
            expect(listItem({ summary: 'Milk', uid: 'a', status: 'needs_action', due: null })).to.deep.equal({
                id: 'a',
                text: 'Milk',
                done: false,
            });
            expect(listItem({ summary: 'Milk', uid: 'a', status: 'completed' }).done).to.be.true;
        });

        it('answers the due date in ms, the start of the day of the host for a day', () => {
            const day = listItem({ summary: 'Tax', uid: 'a', due: '2026-12-31' });
            expect(day.due).to.equal(new Date(2026, 11, 31).getTime());
            expect(day.allDay).to.be.true;

            const time = listItem({ summary: 'Tax', uid: 'a', due: '2026-12-31T17:30:00.000Z' });
            expect(time.due).to.equal(Date.UTC(2026, 11, 31, 17, 30));
            expect(time).to.not.have.property('allDay');
        });

        it('leaves out a due date it cannot read, and an empty description', () => {
            const item = listItem({ summary: 'Tax', uid: 'a', due: 'soon', description: '' });
            expect(item).to.deep.equal({ id: 'a', text: 'Tax', done: false });
            expect(listItem({ summary: 'Tax', uid: 'a', description: 'for 2025' }).description).to.equal('for 2025');
        });
    });

    describe('pickItem', () => {
        const items = filled().stored[SHOPPING];

        it('finds an item by its id', () => {
            expect(pickItem({ id: 'b' }, items)).to.equal(items[1]);
            expect((pickItem({ id: 'zzz' }, items) as ListError).reason).to.equal('NOT_FOUND');
        });

        it('takes the exact text before a partial one, without case', () => {
            // "milk" is also a part of "Oat milk"
            expect(pickItem({ text: 'milk' }, items)).to.equal(items[0]);
            expect(pickItem({ text: 'OAT' }, items)).to.equal(items[1]);
        });

        it('answers AMBIGUOUS with the texts when a part fits several items', () => {
            const answer = pickItem({ text: 'mil' }, items) as ListError;
            expect(answer.reason).to.equal('AMBIGUOUS');
            expect(answer.candidates).to.deep.equal(['Milk', 'Oat milk']);
        });

        it('takes the first of two items with the same text', () => {
            const twice = [
                { summary: 'Eggs', uid: 'x', status: 'needs_action' },
                { summary: 'Eggs', uid: 'y', status: 'needs_action' },
            ];
            expect(pickItem({ text: 'eggs' }, twice)).to.equal(twice[0]);
            expect(pickItem({ text: 'egg' }, twice)).to.equal(twice[0]);
        });

        it('takes an item that is not done before one that is', () => {
            const both = [
                { summary: 'Bread', uid: 'old', status: 'completed' },
                { summary: 'Bread rolls', uid: 'new', status: 'needs_action' },
            ];
            expect(pickItem({ text: 'bread' }, both)).to.equal(both[1]);
            expect(pickItem({ text: 'bread' }, [both[0]])).to.equal(both[0]);
        });

        it('answers NOT_FOUND with the open items, and BAD_REQUEST without id and text', () => {
            const answer = pickItem({ text: 'butter' }, items) as ListError;
            expect(answer.reason).to.equal('NOT_FOUND');
            expect(answer.candidates).to.deep.equal(['Milk', 'Oat milk']);
            expect((pickItem({}, items) as ListError).reason).to.equal('BAD_REQUEST');
        });
    });

    describe('getLists', () => {
        it('answers every list and marks the shopping list', () => {
            expect(listGetLists(filled())).to.deep.equal({
                lists: [
                    { id: SHOPPING, name: 'Shopping List', open: 2, default: true },
                    { id: 'todo.house', name: 'House', open: 0 },
                ],
            });
        });
    });

    describe('getItems', () => {
        it('answers the items of the shopping list without a list', async () => {
            const answer = await listGetItems({}, filled());
            expect(answer).to.deep.equal({
                list: { id: SHOPPING, name: 'Shopping List' },
                items: [
                    { id: 'a', text: 'Milk', done: false },
                    { id: 'b', text: 'Oat milk', done: false },
                    { id: 'c', text: 'Bread', done: true },
                ],
                open: 2,
                done: 1,
            });
        });

        it('answers only the open or only the done items when asked', async () => {
            const open = (await listGetItems({ done: false }, filled())) as { items: { id: string }[]; done: number };
            expect(open.items.map(item => item.id)).to.deep.equal(['a', 'b']);
            expect(open.done).to.equal(1);
            const done = (await listGetItems({ done: true }, filled())) as { items: { id: string }[] };
            expect(done.items.map(item => item.id)).to.deep.equal(['c']);
        });

        it('answers the error of the list', async () => {
            expect(isListError(await listGetItems({ list: 'garage' }, filled()))).to.be.true;
        });
    });

    describe('addItem', () => {
        it('puts the item on the shopping list', async () => {
            const context = filled();
            const answer = await listAddItem({ text: '  Butter ' }, context);
            expect(answer).to.deep.equal({
                ok: true,
                list: { id: SHOPPING, name: 'Shopping List' },
                item: { id: 'new-1', text: 'Butter', done: false },
            });
            expect(context.stored[SHOPPING].map(item => item.summary)).to.include('Butter');
        });

        it('takes a plain text as the item', async () => {
            const context = filled();
            await listAddItem('Butter', context);
            expect(context.stored[SHOPPING].at(-1)?.summary).to.equal('Butter');
        });

        it('puts it on the list that is named, with due date and description', async () => {
            const context = filled();
            const answer = (await listAddItem(
                { list: 'House', text: 'Tax return', due: '2026-12-31', description: 'for 2025' },
                context,
            )) as unknown as { item: Record<string, unknown> };
            expect(context.stored['todo.house']).to.deep.equal([
                {
                    summary: 'Tax return',
                    uid: 'new-1',
                    status: 'needs_action',
                    due: '2026-12-31',
                    description: 'for 2025',
                },
            ]);
            expect(answer.item.allDay).to.be.true;
            expect(answer.item.description).to.equal('for 2025');
        });

        it('does not add a text twice that is on the list and not done', async () => {
            const context = filled();
            const answer = (await listAddItem({ text: 'milk' }, context)) as {
                existed?: boolean;
                item: { id: string };
            };
            expect(answer.existed).to.be.true;
            expect(answer.item.id).to.equal('a');
            expect(context.stored[SHOPPING]).to.have.length(3);
        });

        it('adds a text again that is done', async () => {
            const context = filled();
            const answer = (await listAddItem({ text: 'Bread' }, context)) as { existed?: boolean };
            expect(answer).to.not.have.property('existed');
            expect(context.stored[SHOPPING]).to.have.length(4);
        });

        it('answers BAD_REQUEST without a text or with a due date it cannot read, and adds nothing', async () => {
            const context = filled();
            expect(((await listAddItem({}, context)) as ListError).reason).to.equal('BAD_REQUEST');
            expect(((await listAddItem({ text: ' ' }, context)) as ListError).reason).to.equal('BAD_REQUEST');
            expect(((await listAddItem({ text: 'Tax', due: 'soon' }, context)) as ListError).reason).to.equal(
                'BAD_REQUEST',
            );
            expect(((await listAddItem({ text: 'Tax', list: 'garage' }, context)) as ListError).reason).to.equal(
                'NOT_FOUND',
            );
            expect(context.stored[SHOPPING]).to.have.length(3);
        });
    });

    describe('updateItem', () => {
        it('changes the text of the item with the id', async () => {
            const context = filled();
            const answer = await listUpdateItem({ id: 'a', text: '2 l milk' }, context);
            expect(answer).to.deep.equal({
                ok: true,
                list: { id: SHOPPING, name: 'Shopping List' },
                item: { id: 'a', text: '2 l milk', done: false },
            });
            expect(context.stored[SHOPPING][0].summary).to.equal('2 l milk');
        });

        it('sets and removes the due date and the description', async () => {
            const context = filled();
            await listUpdateItem({ id: 'a', due: '2026-12-31', description: 'the fresh one' }, context);
            expect(context.stored[SHOPPING][0]).to.include({ due: '2026-12-31', description: 'the fresh one' });
            await listUpdateItem({ id: 'a', due: null, description: '' }, context);
            expect(context.stored[SHOPPING][0]).to.include({ due: null, description: null });
            expect(context.stored[SHOPPING][0].summary).to.equal('Milk');
        });

        it('puts a done item back on the list and ticks an open one off', async () => {
            const context = filled();
            await listUpdateItem({ id: 'c', done: false }, context);
            expect(context.stored[SHOPPING][2].status).to.equal('needs_action');
            await listUpdateItem({ id: 'a', done: true }, context);
            expect(context.stored[SHOPPING][0].status).to.equal('completed');
        });

        it('answers BAD_REQUEST without an id or without a change, NOT_FOUND for an unknown id', async () => {
            const context = filled();
            expect(((await listUpdateItem({ text: 'x' }, context)) as ListError).reason).to.equal('BAD_REQUEST');
            expect(((await listUpdateItem({ id: 'a' }, context)) as ListError).reason).to.equal('BAD_REQUEST');
            expect(((await listUpdateItem({ id: 'a', due: 'soon' }, context)) as ListError).reason).to.equal(
                'BAD_REQUEST',
            );
            expect(((await listUpdateItem({ id: 'zzz', text: 'x' }, context)) as ListError).reason).to.equal(
                'NOT_FOUND',
            );
        });
    });

    describe('completeItem', () => {
        it('ticks an item off by its text and keeps it on the list', async () => {
            const context = filled();
            const answer = (await listCompleteItem({ text: 'oat' }, context)) as unknown as {
                item: Record<string, unknown>;
            };
            expect(answer.item).to.deep.equal({ id: 'b', text: 'Oat milk', done: true });
            expect(context.stored[SHOPPING]).to.have.length(3);
            expect(context.stored[SHOPPING][1].status).to.equal('completed');
        });

        it('ticks an item off by its id', async () => {
            const context = filled();
            await listCompleteItem({ id: 'a' }, context);
            expect(context.stored[SHOPPING][0].status).to.equal('completed');
        });

        it('says so when the item was done already', async () => {
            const answer = (await listCompleteItem({ text: 'bread' }, filled())) as { alreadyDone?: boolean };
            expect(answer.alreadyDone).to.be.true;
        });

        it('answers the error of the item and changes nothing', async () => {
            const context = filled();
            expect(((await listCompleteItem({ text: 'mil' }, context)) as ListError).reason).to.equal('AMBIGUOUS');
            expect(((await listCompleteItem({ text: 'butter' }, context)) as ListError).reason).to.equal('NOT_FOUND');
            expect(context.stored[SHOPPING].filter(item => item.status === 'completed')).to.have.length(1);
        });
    });

    describe('removeItem', () => {
        it('takes an item off the list by its text', async () => {
            const context = filled();
            const answer = (await listRemoveItem({ text: 'Milk' }, context)) as {
                removed: number;
                item: { id: string };
            };
            expect(answer.removed).to.equal(1);
            expect(answer.item.id).to.equal('a');
            expect(context.stored[SHOPPING].map(item => item.uid)).to.deep.equal(['b', 'c']);
        });

        it('takes off every item that is done', async () => {
            const context = filled();
            const answer = await listRemoveItem({ done: true }, context);
            expect(answer).to.deep.equal({ ok: true, list: { id: SHOPPING, name: 'Shopping List' }, removed: 1 });
            expect(context.stored[SHOPPING].map(item => item.uid)).to.deep.equal(['a', 'b']);
            // nothing done is left: still fine
            expect(((await listRemoveItem({ done: true }, context)) as { removed: number }).removed).to.equal(0);
        });

        it('answers the error of the item and removes nothing', async () => {
            const context = filled();
            expect(((await listRemoveItem({}, context)) as ListError).reason).to.equal('BAD_REQUEST');
            expect(((await listRemoveItem({ text: 'butter' }, context)) as ListError).reason).to.equal('NOT_FOUND');
            expect(((await listRemoveItem({ list: 'garage', text: 'Milk' }, context)) as ListError).reason).to.equal(
                'NOT_FOUND',
            );
            expect(context.stored[SHOPPING]).to.have.length(3);
        });
    });
});
