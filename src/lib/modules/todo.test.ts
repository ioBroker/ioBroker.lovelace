import { expect } from 'chai';
import TodoModule from './todo';
import { TodoEntity } from '../entities/todoEntity';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const dataSingleton = require('../../../lib/dataSingleton');
dataSingleton.log = { warn: () => {}, error: () => {}, debug: () => {} };
dataSingleton.adapter = dataSingleton.adapter || {};
dataSingleton.adapter.namespace = 'lovelace.0';

const SHOPPING_STATE = 'lovelace.0.control.shopping_list';
const HOUSE_STATE = 'adapter.0.house';

interface Item {
    summary?: string;
    uid?: string;
    status?: string;
    due: string | null;
    description: string | null;
}

/**
 * A todo module on states in memory, with one open browser that subscribed the shopping list.
 *
 * @param states the content of the ioBroker states
 */
async function setup(states: Record<string, unknown> = {}): Promise<{
    module: InstanceType<typeof TodoModule>;
    entityData: { entities: any[]; entityId2Entity: Record<string, any>; iobID2entity: Record<string, any[]> };
    written: { id: string; val: string; ack: boolean }[];
    events: any[];
    responses: { id: unknown; result: unknown }[];
    timers: (() => unknown)[];
    client: any;
    stored: (id: string) => Item[];
}> {
    const values: Record<string, unknown> = { ...states };
    const written: { id: string; val: string; ack: boolean }[] = [];
    const timers: (() => unknown)[] = [];
    const adapter = {
        log: { warn: () => {}, debug: () => {}, error: () => {} },
        getObjectAsync: (id: string) =>
            Promise.resolve({ _id: `lovelace.0.${id}`, type: 'state', common: { name: 'Shopping list' }, native: {} }),
        getForeignStateAsync: (id: string) =>
            Promise.resolve(id in values ? { val: values[id], ack: true, ts: 1, lc: 1 } : null),
        setForeignStateAsync: (id: string, val: string, ack: boolean) => {
            values[id] = val;
            written.push({ id, val, ack });
            return Promise.resolve();
        },
        setTimeout: (callback: () => unknown) => {
            timers.push(callback);
            return timers.length;
        },
        clearTimeout: (handle: number) => {
            timers[handle - 1] = () => undefined;
        },
    };
    const entityData = { entities: [] as any[], entityId2Entity: {} as Record<string, any>, iobID2entity: {} as any };
    const events: any[] = [];
    const responses: { id: unknown; result: unknown }[] = [];
    const client = {
        readyState: 1,
        _subscribes: {} as Record<string, unknown>,
        send: (data: string) => events.push(JSON.parse(data)),
    };
    const module = new TodoModule({
        adapter: adapter as unknown as ioBroker.Adapter,
        entityData,
        getWebsocketServer: () => ({ clients: new Set([client]) }),
        server: { _sendResponse: (_ws: unknown, id: unknown, result?: unknown) => responses.push({ id, result }) },
    });

    // a second list, as a manual entity of the type todo brings it
    const house = new TodoEntity(
        'House',
        { _id: HOUSE_STATE, type: 'state', common: { name: 'House' }, native: {} } as unknown as ioBroker.Object,
        'todo.house',
    );
    await module.processManualEntity(HOUSE_STATE, {} as ioBroker.Object, house as any, {}, {});
    entityData.entities.push(house);
    entityData.entityId2Entity[house.entity_id] = house;
    entityData.iobID2entity[HOUSE_STATE] = [house];
    // and something that is no list
    entityData.entities.push({ entity_id: 'light.lamp', attributes: { friendly_name: 'Lamp' }, context: {} });
    entityData.entityId2Entity['light.lamp'] = entityData.entities[1];

    await module.init();
    return {
        module,
        entityData,
        written,
        events,
        responses,
        timers,
        client,
        stored: (id: string) => JSON.parse(values[id] as string),
    };
}

const THREE = JSON.stringify([
    { summary: 'Milk', uid: 'a', status: 'needs_action', due: null, description: null },
    { summary: 'Eggs', uid: 'b', status: 'needs_action', due: null, description: null },
    { summary: 'Bread', uid: 'c', status: 'completed', due: null, description: null },
]);

describe('modules/todo', () => {
    describe('the lists', () => {
        it('always has the shopping list, whose state counts the items that are not done', async () => {
            const { entityData } = await setup({ [SHOPPING_STATE]: THREE });
            const entity = entityData.entityId2Entity['todo.shoppinglist'];
            expect(entity).to.be.ok;
            expect(entity.state).to.equal('2');
            expect(entity.attributes.supported_features & (16 | 32 | 64), 'due date and description').to.equal(112);
        });

        it('lists every todo entity with its name and its open items, and nothing else', async () => {
            const { module } = await setup({ [SHOPPING_STATE]: THREE });
            expect(module.listLists()).to.deep.equal([
                { id: 'todo.house', name: 'House', open: 0 },
                { id: 'todo.shoppinglist', name: 'Shopping List', open: 2 },
            ]);
        });

        it('answers no items for an entity that is no list', async () => {
            const { module } = await setup();
            expect(await module.getItems('todo.garage')).to.equal(undefined);
            expect(await module.getItems('light.lamp')).to.equal(undefined);
            expect(await module.addItem('light.lamp', { summary: 'x' })).to.equal(undefined);
            expect(await module.removeItems('light.lamp', ['a'])).to.equal(undefined);
            expect(await module.getItems('todo.house')).to.deep.equal([]);
        });

        it('reads the list an older card or a script stored', async () => {
            const { module } = await setup({
                [SHOPPING_STATE]: JSON.stringify([{ name: 'Milk', id: 5, complete: true }, 'Eggs', ' ', null, 7]),
            });
            const items = (await module.getItems('todo.shoppinglist')) as Item[];
            expect(items).to.have.length(2);
            expect(items[0]).to.deep.equal({
                summary: 'Milk',
                uid: '5',
                status: 'completed',
                due: null,
                description: null,
            });
            expect(items[1]).to.include({ summary: 'Eggs', status: 'needs_action' });
            expect(items[1].uid).to.be.a('string').and.not.empty;
        });

        it('survives a state that holds no list', async () => {
            for (const content of ['not json', '{"a":1}', '5']) {
                const { module } = await setup({ [SHOPPING_STATE]: content });
                expect(await module.getItems('todo.shoppinglist'), content).to.deep.equal([]);
            }
        });
    });

    describe('changes for the list commands', () => {
        it('stores a new item before it answers and tells the open browsers', async () => {
            const { module, written, events, client, entityData, stored } = await setup({ [SHOPPING_STATE]: THREE });
            await module.processMessage(client, { type: 'todo/item/subscribe', id: 7, entity_id: 'todo.shoppinglist' });
            events.length = 0;

            const added = await module.addItem('todo.shoppinglist', { summary: 'Butter' }, true);

            expect(added).to.include({ summary: 'Butter', status: 'needs_action', due: null, description: null });
            expect(written).to.have.length(1);
            expect(written[0]).to.include({ id: SHOPPING_STATE, ack: true });
            expect(stored(SHOPPING_STATE).map(item => item.summary)).to.deep.equal(['Milk', 'Eggs', 'Bread', 'Butter']);
            expect(entityData.entityId2Entity['todo.shoppinglist'].state).to.equal('3');
            expect(events).to.have.length(1);
            expect(events[0]).to.include({ type: 'event', id: 7 });
            expect(events[0].event.items).to.have.length(4);
        });

        it('changes an item and keeps what is not named', async () => {
            const { module, stored, entityData } = await setup({ [SHOPPING_STATE]: THREE });
            await module.updateItem('todo.shoppinglist', 'a', { due: '2026-12-31', description: 'fresh' }, true);
            await module.updateItem('todo.shoppinglist', 'a', { summary: '2 l milk', status: 'completed' }, true);
            expect(stored(SHOPPING_STATE)[0]).to.deep.equal({
                summary: '2 l milk',
                uid: 'a',
                status: 'completed',
                due: '2026-12-31',
                description: 'fresh',
            });
            expect(entityData.entityId2Entity['todo.shoppinglist'].state).to.equal('1');

            await module.updateItem(
                'todo.shoppinglist',
                'a',
                { due: null, description: null, status: 'nonsense' },
                true,
            );
            expect(stored(SHOPPING_STATE)[0]).to.include({ due: null, description: null, status: 'completed' });
            expect(await module.updateItem('todo.shoppinglist', 'zzz', { summary: 'x' }, true)).to.equal(undefined);
        });

        it('removes items and writes nothing when none was there', async () => {
            const { module, written, stored } = await setup({ [SHOPPING_STATE]: THREE });
            expect(await module.removeItems('todo.shoppinglist', ['zzz'], true)).to.equal(0);
            expect(written).to.have.length(0);
            expect(await module.removeItems('todo.shoppinglist', ['a', 'c'], true)).to.equal(2);
            expect(stored(SHOPPING_STATE).map(item => item.uid)).to.deep.equal(['b']);
        });
    });

    describe('service calls of the frontend', () => {
        const call = (service: string, service_data: Record<string, unknown>, entity = 'todo.shoppinglist'): any => ({
            id: 3,
            domain: 'todo',
            service,
            service_data,
            target: { entity_id: entity },
        });

        it('adds an item with the due date and the description of the dialog, and stores a moment later', async () => {
            const { module, written, timers, responses, stored } = await setup();
            const handled = await module.processServiceCall(
                {},
                call('add_item', { item: 'Tax return', due_date: '2026-12-31', description: 'for 2025' }),
            );
            expect(handled).to.be.true;
            expect(responses).to.deep.equal([{ id: 3, result: undefined }]);
            expect(written, 'not written yet').to.have.length(0);
            await timers[0]();
            expect(stored(SHOPPING_STATE)[0]).to.include({
                summary: 'Tax return',
                due: '2026-12-31',
                description: 'for 2025',
                status: 'needs_action',
            });
        });

        it('updates an item as the frontend sends it: rename, status, a time, and null to remove the day', async () => {
            const { module, timers, stored } = await setup({ [SHOPPING_STATE]: THREE });
            await module.processServiceCall(
                {},
                call('update_item', {
                    item: 'a',
                    rename: 'Oat milk',
                    status: 'completed',
                    due_datetime: '2026-12-31T17:30:00+01:00',
                }),
            );
            await timers.at(-1)!();
            expect(stored(SHOPPING_STATE)[0]).to.include({
                summary: 'Oat milk',
                status: 'completed',
                due: '2026-12-31T17:30:00+01:00',
            });

            await module.processServiceCall(
                {},
                call('update_item', { item: 'a', status: 'needs_action', due_date: null }),
            );
            await timers.at(-1)!();
            expect(stored(SHOPPING_STATE)[0]).to.include({ summary: 'Oat milk', status: 'needs_action', due: null });
        });

        it('finds an item by its text, as an automation names it', async () => {
            const { module, timers, stored } = await setup({ [SHOPPING_STATE]: THREE });
            await module.processServiceCall({}, call('update_item', { item: 'Eggs', status: 'completed' }));
            await module.processServiceCall({}, call('remove_item', { item: 'Milk' }));
            await timers.at(-1)!();
            expect(stored(SHOPPING_STATE)).to.deep.equal([
                { summary: 'Eggs', uid: 'b', status: 'completed', due: null, description: null },
                { summary: 'Bread', uid: 'c', status: 'completed', due: null, description: null },
            ]);
        });

        it('removes the items of the frontend and all that are done', async () => {
            const { module, timers, stored, entityData } = await setup({ [SHOPPING_STATE]: THREE });
            await module.processServiceCall({}, call('remove_item', { item: ['a'] }));
            await module.processServiceCall({}, call('remove_completed_items', {}));
            await timers.at(-1)!();
            expect(stored(SHOPPING_STATE).map(item => item.uid)).to.deep.equal(['b']);
            expect(entityData.entityId2Entity['todo.shoppinglist'].state).to.equal('1');
        });

        it('answers get_items with the open items, or with the ones asked for', async () => {
            const { module, responses } = await setup({ [SHOPPING_STATE]: THREE });
            await module.processServiceCall({}, call('get_items', {}));
            await module.processServiceCall({}, call('get_items', { status: ['completed'] }));
            expect((responses[0].result as Item[]).map(item => item.uid)).to.deep.equal(['a', 'b']);
            expect((responses[1].result as Item[]).map(item => item.uid)).to.deep.equal(['c']);
        });

        it('leaves a service it does not know and a call for another domain to others', async () => {
            const { module } = await setup();
            expect(await module.processServiceCall({}, call('nonsense', {}))).to.be.false;
            expect(await module.processServiceCall({}, { domain: 'light', service: 'turn_on' })).to.be.false;
            // a list that is not there is not answered, but nothing breaks either
            expect(await module.processServiceCall({}, call('add_item', { item: 'x' }, 'todo.garage'))).to.be.true;
            expect(await module.processServiceCall({}, { domain: 'todo', service: 'add_item' })).to.be.true;
        });
    });

    describe('messages of the frontend', () => {
        it('answers a subscription with the items', async () => {
            const { module, client, events } = await setup({ [SHOPPING_STATE]: THREE });
            await module.processMessage(client, { type: 'todo/item/subscribe', id: 7, entity_id: 'todo.shoppinglist' });
            expect(events[0][0]).to.deep.equal({ id: 7, type: 'result', success: true, result: null });
            expect(events[0][1].event.items.map((item: Item) => item.summary)).to.deep.equal(['Milk', 'Eggs', 'Bread']);
        });

        it('answers todo/item/list', async () => {
            const { module, client, responses } = await setup({ [SHOPPING_STATE]: THREE });
            await module.processMessage(client, { type: 'todo/item/list', id: 8, entity_id: 'todo.shoppinglist' });
            expect(responses[0].id).to.equal(8);
            expect((responses[0].result as { items: Item[] }).items).to.have.length(3);
        });

        it('moves an item behind another one or to the top', async () => {
            const { module, client, timers, stored } = await setup({ [SHOPPING_STATE]: THREE });
            const move = (uid: string, previous_uid?: string): Promise<boolean> =>
                module.processMessage(client, {
                    type: 'todo/item/move',
                    id: 9,
                    entity_id: 'todo.shoppinglist',
                    uid,
                    previous_uid,
                });
            await move('a', 'b');
            await timers.at(-1)!();
            expect(stored(SHOPPING_STATE).map(item => item.uid)).to.deep.equal(['b', 'a', 'c']);
            await move('c');
            await timers.at(-1)!();
            expect(stored(SHOPPING_STATE).map(item => item.uid)).to.deep.equal(['c', 'b', 'a']);
            // an item or a list that is not there: nothing breaks
            await move('zzz');
            await module.processMessage(client, { type: 'todo/item/move', id: 9, entity_id: 'todo.garage', uid: 'a' });
        });

        it('leaves other messages to others', async () => {
            const { module, client } = await setup();
            expect(await module.processMessage(client, { type: 'lovelace/config', id: 1 })).to.be.false;
        });
    });

    describe('a list somebody else writes', () => {
        it('takes over what a script wrote, also when nobody read the list before', async () => {
            const { module, client, events, entityData, timers, stored } = await setup();
            // a list the module has not read yet
            const GARDEN_STATE = 'adapter.0.garden';
            const garden = new TodoEntity(
                'Garden',
                {
                    _id: GARDEN_STATE,
                    type: 'state',
                    common: { name: 'Garden' },
                    native: {},
                } as unknown as ioBroker.Object,
                'todo.garden',
            );
            entityData.entities.push(garden);
            entityData.entityId2Entity[garden.entity_id] = garden;
            entityData.iobID2entity[GARDEN_STATE] = [garden];
            client._subscribes.todo = [{ entityId: 'todo.garden', id: 7 }];

            module.onStateChange(GARDEN_STATE, {
                val: JSON.stringify([{ name: 'Mow the lawn', complete: false }, 'Fix the door']),
                ack: false,
                ts: 1,
                lc: 1,
                from: 'system.adapter.javascript.0',
            });

            expect(garden.state).to.equal('2');
            expect(events[0].event.items.map((item: Item) => item.summary)).to.deep.equal([
                'Mow the lawn',
                'Fix the door',
            ]);
            // stored again in the form of the module, acknowledged
            await timers.at(-1)!();
            expect(stored(GARDEN_STATE).every(item => item.uid && item.status === 'needs_action')).to.be.true;
            expect((await module.getItems('todo.garden'))!.map(item => item.summary)).to.deep.equal([
                'Mow the lawn',
                'Fix the door',
            ]);
        });

        it('ignores what it acknowledged itself', async () => {
            const { module, entityData, timers } = await setup({ [HOUSE_STATE]: '[]' });
            const before = timers.length;
            module.onStateChange(HOUSE_STATE, { val: THREE, ack: true, ts: 1, lc: 1, from: 'x' });
            expect(timers.length).to.equal(before);
            expect(entityData.entityId2Entity['todo.house'].state).to.equal('0');
        });
    });
});
