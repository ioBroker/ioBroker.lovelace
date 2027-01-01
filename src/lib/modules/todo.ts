import crypto from 'node:crypto';
import type { BaseEntity } from '../entities/baseEntity';
import { countOpenItems, TodoEntity } from '../entities/todoEntity';

const WS_OPEN = 1; // WebSocket.OPEN

const TodoItemStatus = {
    NeedsAction: 'needs_action',
    Completed: 'completed',
} as const;

/** One item of a list, as it is stored in the ioBroker state and sent to the frontend. */
interface TodoItem {
    /** The text of the item. */
    summary?: string;
    /** Its ID, which the frontend and the `list` commands address it with. */
    uid?: string;
    /** `needs_action` or `completed`. */
    status?: string;
    /** `YYYY-MM-DD` for a day or an ISO 8601 time, null without a due date. */
    due: string | null;
    /** More text about the item, null without one. */
    description: string | null;
}

/** What can change on an item: `undefined` keeps a value, `null` removes a due date or a description. */
interface ItemChanges {
    summary?: string;
    status?: string;
    due?: string | null;
    description?: string | null;
}

interface TodoList {
    ioBrokerId: string;
    items: TodoItem[];
    entity: EntityLike;
    timeout?: ioBroker.Timeout | undefined;
}

interface EntityLike {
    entity_id: string;
    state?: unknown;
    context: {
        id: string;
        type?: string;
        STATE: {
            getId?: string;
            setId?: string;
            getParser?: (entity: EntityLike, attr: unknown, state: ioBroker.State | null) => void;
            historyParser?: (id: string, value: unknown) => unknown;
        };
    };
    attributes: Record<string, unknown>;
}

interface EntityData {
    entities: EntityLike[];
    entityId2Entity: Record<string, EntityLike>;
    iobID2entity: Record<string, EntityLike[]>;
}

interface WsClient {
    send(data: string): void;
    readyState: number;
    _subscribes: Record<string, unknown>;
}

interface WsServer {
    clients: Set<WsClient>;
}

interface ServerWithRespond {
    _sendResponse(ws: unknown, id: unknown, result?: unknown): void;
}

/**
 * The items of a list as this module keeps them, from whatever the ioBroker state holds: the list of this
 * adapter, the one an older shopping list card stored (`name`, `id`, `complete`) or plain texts a script wrote.
 * An item without an ID gets one, because nothing can address it otherwise.
 *
 * @param raw the parsed content of the ioBroker state
 */
function normalizeItems(raw: unknown): TodoItem[] {
    if (!Array.isArray(raw)) {
        return [];
    }
    const items: TodoItem[] = [];
    for (const entry of raw) {
        if (typeof entry === 'string') {
            if (entry.trim()) {
                items.push({
                    summary: entry.trim(),
                    uid: crypto.randomUUID(),
                    status: TodoItemStatus.NeedsAction,
                    due: null,
                    description: null,
                });
            }
            continue;
        }
        if (!entry || typeof entry !== 'object') {
            continue;
        }
        const item = entry as TodoItem & { name?: string; id?: string | number; complete?: boolean };
        if (item.name && !item.summary) {
            item.summary = item.name;
            delete item.name;
        }
        if (item.id !== undefined && item.id !== null && !item.uid) {
            item.uid = String(item.id);
            delete item.id;
        }
        if (item.complete !== undefined && !item.status) {
            item.status = item.complete ? TodoItemStatus.Completed : TodoItemStatus.NeedsAction;
            delete item.complete;
        }
        item.uid = item.uid || crypto.randomUUID();
        item.status = item.status || TodoItemStatus.NeedsAction;
        item.due = item.due || null;
        item.description = item.description || null;
        items.push(item);
    }
    return items;
}

/**
 * The due date of a service call of the frontend, which sends a day as `due_date` and a time as `due_datetime`:
 * the value, null to remove it, undefined when the call says nothing about it.
 *
 * @param data the `service_data` of the call
 */
function dueOf(data: Record<string, unknown>): string | null | undefined {
    const keys = ['due_datetime', 'due_date', 'due'];
    for (const key of keys) {
        const value = data[key];
        if (typeof value === 'string' && value) {
            return value;
        }
    }
    return keys.some(key => key in data) ? null : undefined;
}

/**
 * Todo module: the to-do lists of the frontend (domain `todo`). A list is one ioBroker state with the items as
 * JSON; the shopping list `todo.shoppinglist` (`control.shopping_list`) is always there, more lists are manual
 * entities of the type `todo`. The `list` commands of the agent API (`src/lib/listApi.ts`) use the same methods
 * as the service calls of the frontend.
 */
class TodoModule {
    /** The entity_id of the shopping list every instance has. */
    static readonly SHOPPING_LIST = 'todo.shoppinglist';

    private adapter: ioBroker.Adapter;
    private entityData: EntityData;
    private getWebsocketServer: () => WsServer | undefined;
    private todoListCache: Record<string, TodoList>;
    private server: ServerWithRespond;

    /**
     * Create the todo module.
     *
     * @param options - options
     * @param options.adapter - ioBroker adapter instance
     * @param options.entityData - shared entity data singleton
     * @param options.getWebsocketServer - function returning the websocket server
     * @param options.server - server object for sending responses and updates
     */
    constructor(options: {
        adapter: ioBroker.Adapter;
        entityData: EntityData;
        getWebsocketServer: () => WsServer | undefined;
        server: ServerWithRespond;
    }) {
        this.adapter = options.adapter;
        this.entityData = options.entityData;
        this.getWebsocketServer = options.getWebsocketServer;
        this.todoListCache = {};
        this.server = options.server;
    }

    /**
     * Store todo list in ioBroker state, a moment later: a change in the frontend is often followed by the next.
     *
     * @param todoList - the todo list to persist
     */
    private _storeTodolist(todoList: TodoList): void {
        todoList.timeout && this.adapter.clearTimeout(todoList.timeout);
        todoList.timeout = this.adapter.setTimeout(async () => {
            todoList.timeout = undefined;
            await this.adapter.setForeignStateAsync(todoList.ioBrokerId, JSON.stringify(todoList.items), true);
        }, 500);
    }

    /**
     * A list changed: the entity counts its open items again, the open browsers get the items and the ioBroker
     * state is written.
     *
     * @param todoList - the list that changed
     * @param now - write the state before returning, for a caller that answers "done" (the `list` commands)
     */
    private async _changed(todoList: TodoList, now = false): Promise<void> {
        todoList.entity.state = String(countOpenItems(todoList.items));
        this._publishUpdate(todoList);
        if (now) {
            todoList.timeout && this.adapter.clearTimeout(todoList.timeout);
            todoList.timeout = undefined;
            await this.adapter.setForeignStateAsync(todoList.ioBrokerId, JSON.stringify(todoList.items), true);
        } else {
            this._storeTodolist(todoList);
        }
    }

    /**
     * Publish update to all subscribed clients.
     *
     * @param todoList - the updated todo list to publish
     */
    private _publishUpdate(todoList: TodoList): void {
        const websocketServer = this.getWebsocketServer();
        if (websocketServer) {
            for (const client of websocketServer.clients) {
                if (client._subscribes.todo && client.readyState === WS_OPEN) {
                    for (const parameters of client._subscribes.todo as {
                        entityId: string;
                        id: number;
                    }[]) {
                        if (parameters.entityId === todoList.entity.entity_id) {
                            const event = {
                                event: { items: todoList.items },
                                type: 'event',
                                id: Number(parameters.id),
                            };
                            client.send(JSON.stringify(event));
                        }
                    }
                }
            }
        }
    }

    /**
     * The entity of a list, undefined for an entity_id that is no list of this instance.
     *
     * @param entityId - the entity_id, e.g. `todo.shoppinglist`
     */
    private _listEntity(entityId: unknown): EntityLike | undefined {
        if (typeof entityId !== 'string' || !entityId.startsWith('todo.')) {
            return undefined;
        }
        return this.entityData.entityId2Entity[entityId];
    }

    /**
     * Every list of this instance, with the number of items that are not done.
     */
    listLists(): { id: string; name: string; open: number }[] {
        return this.entityData.entities
            .filter(entity => typeof entity.entity_id === 'string' && entity.entity_id.startsWith('todo.'))
            .map(entity => ({
                id: entity.entity_id,
                name:
                    typeof entity.attributes?.friendly_name === 'string' && entity.attributes.friendly_name
                        ? entity.attributes.friendly_name
                        : entity.entity_id,
                open: Number(entity.state) || 0,
            }));
    }

    /**
     * The items of a list, undefined when there is no such list.
     *
     * @param entityId - the entity_id of the list
     */
    async getItems(entityId: string): Promise<TodoItem[] | undefined> {
        const entity = this._listEntity(entityId);
        return entity ? (await this._getTodoList(entity)).items : undefined;
    }

    /**
     * Puts a new item on a list; undefined when there is no such list.
     *
     * @param entityId - the entity_id of the list
     * @param item - the text of the item, and optionally its due date and description
     * @param item.summary - the text
     * @param item.due - `YYYY-MM-DD` or an ISO 8601 time
     * @param item.description - more text about the item
     * @param now - write the ioBroker state before returning
     */
    async addItem(
        entityId: string,
        item: { summary: string; due?: string | null; description?: string | null },
        now = false,
    ): Promise<TodoItem | undefined> {
        const entity = this._listEntity(entityId);
        if (!entity) {
            return undefined;
        }
        const todoList = await this._getTodoList(entity);
        const added: TodoItem = {
            summary: item.summary,
            uid: crypto.randomUUID(),
            status: TodoItemStatus.NeedsAction,
            due: item.due || null,
            description: item.description || null,
        };
        todoList.items.push(added);
        await this._changed(todoList, now);
        return added;
    }

    /**
     * Changes an item; undefined when there is no such list or item.
     *
     * @param entityId - the entity_id of the list
     * @param uid - the ID of the item
     * @param changes - what changes
     * @param now - write the ioBroker state before returning
     */
    async updateItem(entityId: string, uid: string, changes: ItemChanges, now = false): Promise<TodoItem | undefined> {
        const entity = this._listEntity(entityId);
        if (!entity) {
            return undefined;
        }
        const todoList = await this._getTodoList(entity);
        const item = todoList.items.find(candidate => candidate.uid === uid);
        if (!item) {
            return undefined;
        }
        if (changes.summary) {
            item.summary = changes.summary;
        }
        if (changes.status === TodoItemStatus.Completed || changes.status === TodoItemStatus.NeedsAction) {
            item.status = changes.status;
        }
        if (changes.due !== undefined) {
            item.due = changes.due || null;
        }
        if (changes.description !== undefined) {
            item.description = changes.description || null;
        }
        await this._changed(todoList, now);
        return item;
    }

    /**
     * Takes items off a list. Answers how many were removed, undefined when there is no such list.
     *
     * @param entityId - the entity_id of the list
     * @param uids - the IDs of the items
     * @param now - write the ioBroker state before returning
     */
    async removeItems(entityId: string, uids: string[], now = false): Promise<number | undefined> {
        const entity = this._listEntity(entityId);
        if (!entity) {
            return undefined;
        }
        const todoList = await this._getTodoList(entity);
        const before = todoList.items.length;
        todoList.items = todoList.items.filter(item => !uids.includes(item.uid!));
        const removed = before - todoList.items.length;
        if (removed) {
            await this._changed(todoList, now);
        }
        return removed;
    }

    /**
     * Process message for todo module.
     *
     * @param ws - websocket connection to the client
     * @param message - the message from the frontend
     */
    async processMessage(ws: WsClient, message: Record<string, unknown>): Promise<boolean> {
        const msgType = message.type as string;
        if (msgType?.startsWith('todo/')) {
            const entity = this._listEntity(message.entity_id);
            if (!entity) {
                this.adapter.log.warn(`Unknown todo entity: ${String(message.entity_id)}`);
            }
            if (msgType === 'todo/item/subscribe') {
                ws._subscribes.todo = ws._subscribes.todo || [];
                (ws._subscribes.todo as unknown[]).push({
                    entityId: message.entity_id as string,
                    id: Number(message.id),
                });
                const items = entity ? (await this._getTodoList(entity)).items : [];
                ws.send(
                    JSON.stringify([
                        { id: message.id, type: 'result', success: true, result: null },
                        { id: message.id, type: 'event', event: { items } },
                    ]),
                );
            } else if (msgType === 'todo/item/list') {
                const items = entity ? (await this._getTodoList(entity)).items : [];
                this.server._sendResponse(ws, message.id, { items });
            } else if (msgType === 'todo/item/move') {
                if (entity) {
                    const todoList = await this._getTodoList(entity);
                    const item = todoList.items.find(candidate => candidate.uid === message.uid);
                    if (item) {
                        todoList.items = todoList.items.filter(candidate => candidate !== item);
                        const previousItem = todoList.items.find(candidate => candidate.uid === message.previous_uid);
                        if (previousItem) {
                            todoList.items.splice(todoList.items.indexOf(previousItem) + 1, 0, item);
                        } else {
                            todoList.items.unshift(item);
                        }
                        await this._changed(todoList);
                    }
                }
                this.server._sendResponse(ws, message.id);
            }
            return true;
        }
        return false;
    }

    /**
     * Remove subscription for todo list from client.
     *
     * @param ws - websocket connection to the client
     * @param msgId - the subscription message id to remove
     */
    removeSubscription(ws: WsClient, msgId: number): void {
        if (ws._subscribes && ws._subscribes.todo) {
            ws._subscribes.todo = (ws._subscribes.todo as { id: number }[]).filter(
                parameters => parameters.id !== msgId,
            );
        }
    }

    /**
     * Get the todo list for an entity.
     *
     * @param entity - the entity whose todo list to retrieve
     */
    private async _getTodoList(entity: EntityLike): Promise<TodoList> {
        let todoList = this.todoListCache[entity.entity_id];
        if (!todoList) {
            const ioBrokerId = entity.context.STATE.getId || entity.context.STATE.setId!;
            todoList = { ioBrokerId, items: [], entity };
            const state = await this.adapter.getForeignStateAsync(ioBrokerId);
            if (state && state.val) {
                try {
                    todoList.items = normalizeItems(JSON.parse(state.val as string));
                    (entity as unknown as BaseEntity).updateTimestamp(state, true);
                } catch (e) {
                    this.adapter.log.warn(
                        `Cannot parse todo items of ${ioBrokerId}: ${String(state.val)}, ${String(e)}`,
                    );
                }
            }
            this.todoListCache[entity.entity_id] = todoList;
        }
        return todoList;
    }

    /**
     * The IDs of the items a service call names: the frontend sends IDs, an automation may send the texts.
     *
     * @param todoList - the list
     * @param named - one ID or text, or several
     */
    private _uidsOf(todoList: TodoList, named: unknown): string[] {
        const names = (Array.isArray(named) ? named : [named]).filter(name => typeof name === 'string');
        const uids: string[] = [];
        for (const name of names) {
            const item =
                todoList.items.find(candidate => candidate.uid === name) ||
                todoList.items.find(candidate => candidate.summary === name);
            if (item?.uid) {
                uids.push(item.uid);
            }
        }
        return uids;
    }

    /**
     * Process service call for todo module.
     *
     * @param ws - websocket connection (passed to server._sendResponse)
     * @param data - service call data from the frontend
     */
    async processServiceCall(ws: unknown, data: Record<string, unknown>): Promise<boolean> {
        if (data.domain === 'todo') {
            const serviceData = (data.service_data || {}) as Record<string, unknown>;
            const target = (data.target || {}) as Record<string, unknown>;
            const named = target.entity_id ?? serviceData.entity_id;
            const entityId = Array.isArray(named) ? named[0] : named;
            const services = ['add_item', 'update_item', 'remove_item', 'remove_completed_items', 'get_items'];
            if (!services.includes(data.service as string)) {
                this.adapter.log.warn(`Unknown todo service: ${String(data.service)}`);
                return false;
            }
            const entity = this._listEntity(entityId);
            if (!entity) {
                this.adapter.log.warn(`Unknown todo entity: ${String(entityId)}`);
                return true;
            }
            const todoList = await this._getTodoList(entity);

            if (data.service === 'add_item') {
                await this.addItem(entity.entity_id, {
                    summary: typeof serviceData.item === 'string' ? serviceData.item : '',
                    due: dueOf(serviceData),
                    description: typeof serviceData.description === 'string' ? serviceData.description : null,
                });
                this.server._sendResponse(ws, data.id);
            } else if (data.service === 'update_item') {
                const [uid] = this._uidsOf(todoList, serviceData.item);
                if (uid) {
                    await this.updateItem(entity.entity_id, uid, {
                        summary: typeof serviceData.rename === 'string' ? serviceData.rename : undefined,
                        status: typeof serviceData.status === 'string' ? serviceData.status : undefined,
                        due: dueOf(serviceData),
                        description:
                            'description' in serviceData
                                ? ((serviceData.description as string | null) ?? null)
                                : undefined,
                    });
                    this.server._sendResponse(ws, data.id);
                } else {
                    this.adapter.log.warn(`Unknown todo item: ${String(serviceData.item)}`);
                }
            } else if (data.service === 'remove_item') {
                await this.removeItems(entity.entity_id, this._uidsOf(todoList, serviceData.item));
                this.server._sendResponse(ws, data.id);
            } else if (data.service === 'remove_completed_items') {
                const done = todoList.items.filter(item => item.status === TodoItemStatus.Completed);
                await this.removeItems(
                    entity.entity_id,
                    done.map(item => item.uid!),
                );
                this.server._sendResponse(ws, data.id);
            } else {
                const filterStati = (serviceData.status as string[]) || [TodoItemStatus.NeedsAction];
                const filteredItems = todoList.items.filter(item => filterStati.includes(item.status!));
                this.server._sendResponse(ws, data.id, filteredItems);
            }
            return true;
        }
        return false;
    }

    /**
     * Handle state change, i.e., update the todo list.
     *
     * @param id - ioBroker state id that changed
     * @param state - the new state value
     */
    onStateChange(id: string, state: ioBroker.State | null | undefined): void {
        const entities = this.entityData.iobID2entity[id];
        if (entities) {
            for (const entity of entities) {
                if (entity.context.type === 'todo') {
                    if (id === entity.context.STATE.getId || id === entity.context.STATE.setId) {
                        // only what somebody else wrote: this module acknowledges what it stores
                        if (!state || !state.ack) {
                            let items: TodoItem[] = [];
                            try {
                                if (state && state.val) {
                                    items = normalizeItems(JSON.parse(state.val as string));
                                }
                            } catch (e) {
                                this.adapter.log.warn(
                                    `Cannot parse todo items of ${id}: ${String(state?.val)}, ${String(e)}`,
                                );
                            }
                            let todoList = this.todoListCache[entity.entity_id];
                            if (!todoList) {
                                todoList = { ioBrokerId: id, items, entity };
                                this.todoListCache[entity.entity_id] = todoList;
                            }
                            todoList.items = items;
                            void this._changed(todoList);
                        }
                    }
                }
            }
        }
    }

    /**
     * Create a todo-list entity.
     *
     * @param iobId - ioBroker state id (the main object)
     * @param iobObj - ioBroker object definition
     * @param entity - already created entity to augment
     * @param _objects - ioBroker objects cache (unused)
     * @param _customPart - custom settings (unused)
     */
    async processManualEntity(
        iobId: string,
        iobObj: ioBroker.Object,
        entity: EntityLike,
        _objects: unknown,
        _customPart: unknown,
    ): Promise<EntityLike[]> {
        TodoEntity.augment(entity as unknown as BaseEntity);

        const todoList = await this._getTodoList(entity);
        entity.state = String(countOpenItems(todoList.items));

        return [entity];
    }

    /**
     * Initialize the module.
     */
    async init(): Promise<void> {
        const entityShoppingList = this.entityData.entityId2Entity[TodoModule.SHOPPING_LIST];
        if (!entityShoppingList) {
            const iobObj = await this.adapter.getObjectAsync('control.shopping_list');
            const entity = new TodoEntity('Shopping List', iobObj, TodoModule.SHOPPING_LIST);
            const todoList = await this._getTodoList(entity as unknown as EntityLike);
            entity.state = String(countOpenItems(todoList.items));
            this.entityData.entities.push(entity as unknown as EntityLike);
            this.entityData.entityId2Entity[entity.entity_id] = entity as unknown as EntityLike;
            this.entityData.iobID2entity[iobObj!._id] = [entity as unknown as EntityLike];
        }
        this.adapter.log.debug('modules/todo: init done.');
    }

    /**
     * End tasks of the module.
     */
    cleanup(): void {
        for (const todoList of Object.values(this.todoListCache)) {
            todoList.timeout && this.adapter.clearTimeout(todoList.timeout);
        }
    }

    /**
     * Add the todo service to the services object.
     *
     * @param services services to report to frontend as available.
     */
    augmentServices(services: Record<string, unknown>): void {
        services.todo = {
            add_item: {
                name: 'Add to-do list item',
                description: 'Add a new to-do list item.',
                fields: {
                    item: {
                        required: true,
                        example: 'Submit income tax return',
                        selector: { text: null },
                        name: 'Item name',
                        description: 'The name that represents the to-do item.',
                    },
                    due_date: {
                        example: '2023-11-17',
                        selector: { date: null },
                        name: 'Due date',
                        description: 'The date the to-do item is expected to be completed.',
                    },
                    due_datetime: {
                        example: '2023-11-17 13:30:00',
                        selector: { datetime: null },
                        name: 'Due date and time',
                        description: 'The date and time the to-do item is expected to be completed.',
                    },
                    description: {
                        example: 'A more complete description of the to-do item than that provided by the summary.',
                        selector: { text: null },
                        name: 'Description',
                        description: 'A more complete description of the to-do item than provided by the item name.',
                    },
                },
                target: { entity: [{ domain: ['todo'], supported_features: [1] }] },
            },
            update_item: {
                name: 'Update to-do list item',
                description: 'Update an existing to-do list item based on its name.',
                fields: {
                    item: {
                        required: true,
                        example: 'Submit income tax return',
                        selector: { text: null },
                        name: 'Item name',
                        description: 'The name for the to-do list item.',
                    },
                    rename: {
                        example: 'Something else',
                        selector: { text: null },
                        name: 'Rename item',
                        description: 'The new name of the to-do item',
                    },
                    status: {
                        example: 'needs_action',
                        selector: {
                            select: {
                                translation_key: 'status',
                                options: ['needs_action', 'completed'],
                            },
                        },
                        name: 'Set status',
                        description: 'A status or confirmation of the to-do item.',
                    },
                    due_date: {
                        example: '2023-11-17',
                        selector: { date: null },
                        name: 'Due date',
                        description: 'The date the to-do item is expected to be completed.',
                    },
                    due_datetime: {
                        example: '2023-11-17 13:30:00',
                        selector: { datetime: null },
                        name: 'Due date and time',
                        description: 'The date and time the to-do item is expected to be completed.',
                    },
                    description: {
                        example: 'A more complete description of the to-do item than that provided by the summary.',
                        selector: { text: null },
                        name: 'Description',
                        description: 'A more complete description of the to-do item than provided by the item name.',
                    },
                },
                target: { entity: [{ domain: ['todo'], supported_features: [4] }] },
            },
            remove_item: {
                name: 'Remove a to-do list item',
                description: 'Remove an existing to-do list item by its name.',
                fields: {
                    item: {
                        required: true,
                        selector: { text: null },
                        name: 'Item name',
                        description: 'The name for the to-do list items.',
                    },
                },
                target: { entity: [{ domain: ['todo'], supported_features: [2] }] },
            },
            get_items: {
                name: 'Get to-do list items',
                description: 'Get items on a to-do list.',
                fields: {
                    status: {
                        example: 'needs_action',
                        default: 'needs_action',
                        selector: {
                            select: {
                                translation_key: 'status',
                                options: ['needs_action', 'completed'],
                                multiple: true,
                            },
                        },
                        name: 'Status',
                        description:
                            'Only return to-do items with the specified statuses. Returns not completed actions by default.',
                    },
                },
                target: { entity: [{ domain: ['todo'] }] },
                response: { optional: false },
            },
            remove_completed_items: {
                name: 'Remove all completed to-do list items',
                description: 'Remove all to-do list items that have been completed.',
                fields: {},
                target: { entity: [{ domain: ['todo'], supported_features: [2] }] },
            },
        };
    }
}

export = TodoModule;
