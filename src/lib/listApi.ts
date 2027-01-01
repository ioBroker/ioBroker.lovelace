/**
 * The `list` family of the shared catalog of sendTo commands (HELP.md of ioBroker.assistant): the to-do lists
 * of the frontend (domain `todo`) as shopping and to-do lists an agent can read and fill - "put milk on the
 * shopping list".
 *
 * This file picks the list and the item a message means and builds the answers; the lists themselves are kept
 * by the todo module, which the frontend uses too, so a change shows in every open browser at once.
 */

/** One list. */
export interface ListInfo {
    /** The entity_id, e.g. `todo.shoppinglist`. */
    id: string;
    /** The friendly name of the entity. */
    name: string;
    /** The number of items that are not done. */
    open?: number;
}

/** One item as the todo module stores it. */
export interface StoredItem {
    /** The text. */
    summary?: string;
    /** The ID of the item. */
    uid?: string;
    /** `needs_action` or `completed`. */
    status?: string;
    /** `YYYY-MM-DD` for a day or an ISO 8601 time. */
    due?: string | null;
    /** More text about the item. */
    description?: string | null;
}

/** One item as the commands answer it. */
export interface ListItem {
    /** The ID, which `updateItem`, `completeItem` and `removeItem` take. */
    id: string;
    /** The text. */
    text: string;
    /** Whether it is done. */
    done: boolean;
    /** When it is due, in ms since 1970; the start of the day for a due date without a time. */
    due?: number;
    /** True for a due date without a time. */
    allDay?: boolean;
    /** More text about the item. */
    description?: string;
}

/** An answer that failed, as rule 4 of the catalog describes it. */
export interface ListError {
    /** What went wrong, as a text for a human. */
    error: string;
    /** The code of the catalog: NOT_FOUND, AMBIGUOUS, BAD_REQUEST. */
    reason: string;
    /** The names that would fit, for NOT_FOUND and AMBIGUOUS. */
    candidates?: string[];
}

/** What this file needs from the todo module. */
export interface ListContext {
    /** Every list of the instance. */
    lists: () => ListInfo[];
    /** The entity_id of the list that is meant when a message names none. */
    defaultList: string;
    /** The items of a list, undefined when there is no such list. */
    items: (list: string) => Promise<StoredItem[] | undefined>;
    /** Puts an item on a list and stores it. */
    add: (
        list: string,
        item: { summary: string; due?: string | null; description?: string | null },
    ) => Promise<StoredItem | undefined>;
    /** Changes an item and stores it. `null` removes a due date or a description. */
    update: (
        list: string,
        uid: string,
        changes: { summary?: string; status?: string; due?: string | null; description?: string | null },
    ) => Promise<StoredItem | undefined>;
    /** Takes items off a list and stores it; answers how many. */
    remove: (list: string, uids: string[]) => Promise<number | undefined>;
}

const COMPLETED = 'completed';
const NEEDS_ACTION = 'needs_action';

/** At most this many names in `candidates`, so an answer stays small. */
const MAX_CANDIDATES = 20;

/**
 * "Shopping list" in the languages of ioBroker. The shopping list of the instance is called "Shopping List"
 * unless the user renamed it, and somebody who speaks German asks for the "Einkaufsliste".
 */
export const SHOPPING_LIST_NAMES = [
    'shopping list',
    'shoppinglist',
    'einkaufsliste',
    'einkaufszettel',
    'список покупок',
    'lista de compras',
    'boodschappenlijst',
    'liste de courses',
    'lista della spesa',
    'lista de la compra',
    'lista zakupów',
    '购物清单',
];

/**
 * Whether an answer is an error.
 *
 * @param answer the answer to check
 */
export function isListError(answer: unknown): answer is ListError {
    return !!answer && typeof answer === 'object' && typeof (answer as ListError).error === 'string';
}

/**
 * The message of a sendTo as an object; a plain text is the `text`.
 *
 * @param message the message
 */
function paramsOf(message: unknown): Record<string, unknown> {
    if (typeof message === 'string') {
        return { text: message };
    }
    return (message && typeof message === 'object' ? message : {}) as Record<string, unknown>;
}

/**
 * A text of the message as a trimmed string, '' for anything else.
 *
 * @param value the value from the message
 */
function textOf(value: unknown): string {
    return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

/**
 * The list a message means: its entity_id or its name, compared without case, an exact name before a partial
 * one (rule 5 of the catalog). Without `list` the default list, which is the shopping list.
 *
 * @param message the message of the sendTo
 * @param lists every list of the instance
 * @param defaultList the entity_id of the list a message without `list` means
 */
export function pickList(message: unknown, lists: ListInfo[], defaultList: string): ListInfo | ListError {
    const wanted = textOf(paramsOf(message).list);
    if (!wanted) {
        const list = lists.find(candidate => candidate.id === defaultList) || (lists.length === 1 ? lists[0] : null);
        return list || { error: 'Name the list', reason: 'BAD_REQUEST', candidates: lists.map(l => l.name) };
    }
    const lower = wanted.toLowerCase();
    const exact = lists.filter(l => l.id.toLowerCase() === lower || l.name.toLowerCase() === lower);
    const partial = exact.length ? exact : lists.filter(l => l.name.toLowerCase().includes(lower));
    if (partial.length === 1) {
        return partial[0];
    }
    if (partial.length > 1) {
        return { error: `"${wanted}" fits several lists`, reason: 'AMBIGUOUS', candidates: partial.map(l => l.name) };
    }
    // "Einkaufsliste" is the shopping list, whatever its entity is called
    const shoppingList = lists.find(candidate => candidate.id === defaultList);
    if (shoppingList && SHOPPING_LIST_NAMES.some(name => lower === name || lower.includes(name))) {
        return shoppingList;
    }
    return { error: `No list "${wanted}"`, reason: 'NOT_FOUND', candidates: lists.map(l => l.name) };
}

/**
 * A due date of a message as the todo module stores it: `YYYY-MM-DD` stays a day, everything else becomes an
 * ISO 8601 time (rule 6 of the catalog: ms since 1970 or ISO 8601 text, without a zone the time of the host).
 * `null` or '' removes the due date, `undefined` says nothing about it.
 *
 * @param value the `due` of the message
 */
export function parseDue(value: unknown): string | null | undefined | ListError {
    if (value === undefined) {
        return undefined;
    }
    if (value === null || value === '') {
        return null;
    }
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
        return value.trim();
    }
    const numeric = typeof value === 'number' ? value : /^\d+$/.test(textOf(value)) ? Number(value) : NaN;
    const time = Number.isFinite(numeric) ? numeric : typeof value === 'string' ? Date.parse(value) : NaN;
    if (!Number.isFinite(time) || time <= 0) {
        return {
            error: `Cannot read the due date ${JSON.stringify(value)}: ms since 1970 or ISO 8601 text`,
            reason: 'BAD_REQUEST',
        };
    }
    return new Date(time).toISOString();
}

/**
 * One stored item as the commands answer it.
 *
 * @param item the item of the todo module
 */
export function listItem(item: StoredItem): ListItem {
    const answer: ListItem = {
        id: item.uid || '',
        text: item.summary || '',
        done: item.status === COMPLETED,
    };
    if (item.due) {
        const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(item.due);
        const time = day
            ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime()
            : Date.parse(item.due);
        if (Number.isFinite(time)) {
            answer.due = time;
            if (day) {
                answer.allDay = true;
            }
        }
    }
    if (item.description) {
        answer.description = item.description;
    }
    return answer;
}

/**
 * The item a message means, by `id` or by `text`. A text is compared without case, an exact one before a
 * partial one; an item that is not done before one that is, because that is the one somebody talks about.
 * The same text twice is no question: the first one is taken.
 *
 * @param message the message of the sendTo
 * @param items the items of the list
 */
export function pickItem(message: unknown, items: StoredItem[]): StoredItem | ListError {
    const params = paramsOf(message);
    const id = textOf(params.id);
    if (id) {
        return (
            items.find(item => item.uid === id) || {
                error: `No item with the ID "${id}"`,
                reason: 'NOT_FOUND',
            }
        );
    }
    const wanted = textOf(params.text);
    if (!wanted) {
        return { error: 'Name the item: id or text', reason: 'BAD_REQUEST' };
    }
    const lower = wanted.toLowerCase();
    const open = items.filter(item => item.status !== COMPLETED);
    const done = items.filter(item => item.status === COMPLETED);
    for (const pool of [open, done]) {
        const exact = pool.find(item => (item.summary || '').toLowerCase() === lower);
        if (exact) {
            return exact;
        }
        const partial = pool.filter(item => (item.summary || '').toLowerCase().includes(lower));
        const texts = [...new Set(partial.map(item => item.summary || ''))];
        if (texts.length === 1) {
            return partial[0];
        }
        if (texts.length > 1) {
            return {
                error: `"${wanted}" fits several items`,
                reason: 'AMBIGUOUS',
                candidates: texts.slice(0, MAX_CANDIDATES),
            };
        }
    }
    return {
        error: `No item "${wanted}" on the list`,
        reason: 'NOT_FOUND',
        candidates: open.map(item => item.summary || '').slice(0, MAX_CANDIDATES),
    };
}

/**
 * The list of a message with its items, or the error to answer.
 *
 * @param message the message of the sendTo
 * @param context the lists of the instance
 */
async function listAndItems(
    message: unknown,
    context: ListContext,
): Promise<{ list: ListInfo; items: StoredItem[] } | ListError> {
    const list = pickList(message, context.lists(), context.defaultList);
    if (isListError(list)) {
        return list;
    }
    const items = await context.items(list.id);
    if (!items) {
        return { error: `No list "${list.name}"`, reason: 'NOT_FOUND' };
    }
    return { list: { id: list.id, name: list.name }, items };
}

/**
 * `list.getLists`: every list of the instance.
 *
 * @param context the lists of the instance
 */
export function listGetLists(context: ListContext): { lists: (ListInfo & { default?: boolean })[] } {
    return {
        lists: context.lists().map(list => (list.id === context.defaultList ? { ...list, default: true } : list)),
    };
}

/**
 * `list.getItems {list?, done?}`: the items of a list, in the order the frontend shows them.
 *
 * @param message the message of the sendTo
 * @param context the lists of the instance
 */
export async function listGetItems(
    message: unknown,
    context: ListContext,
): Promise<{ list: ListInfo; items: ListItem[]; open: number; done: number } | ListError> {
    const found = await listAndItems(message, context);
    if (isListError(found)) {
        return found;
    }
    const all = found.items.map(listItem);
    const only = paramsOf(message).done;
    return {
        list: found.list,
        items: typeof only === 'boolean' ? all.filter(item => item.done === only) : all,
        open: all.filter(item => !item.done).length,
        done: all.filter(item => item.done).length,
    };
}

/**
 * `list.addItem {list?, text, due?, description?}`: puts an item on a list. A text that is already on the list
 * and not done is not added a second time - two people asking for milk mean one bottle.
 *
 * @param message the message of the sendTo
 * @param context the lists of the instance
 */
export async function listAddItem(
    message: unknown,
    context: ListContext,
): Promise<{ ok: true; list: ListInfo; item: ListItem; existed?: true } | ListError> {
    const params = paramsOf(message);
    const text = textOf(params.text);
    if (!text) {
        return { error: 'The text of the item is missing', reason: 'BAD_REQUEST' };
    }
    const due = parseDue(params.due);
    if (isListError(due)) {
        return due;
    }
    const found = await listAndItems(message, context);
    if (isListError(found)) {
        return found;
    }
    const lower = text.toLowerCase();
    const existing = found.items.find(
        item => item.status !== COMPLETED && (item.summary || '').trim().toLowerCase() === lower,
    );
    if (existing) {
        return { ok: true, list: found.list, item: listItem(existing), existed: true };
    }
    const added = await context.add(found.list.id, {
        summary: text,
        due: due ?? null,
        description: textOf(params.description) || null,
    });
    if (!added) {
        return { error: `No list "${found.list.name}"`, reason: 'NOT_FOUND' };
    }
    return { ok: true, list: found.list, item: listItem(added) };
}

/**
 * `list.updateItem {list?, id, text?, due?, description?, done?}`: changes an item. `text` is the new text, so
 * the item is named by its `id`.
 *
 * @param message the message of the sendTo
 * @param context the lists of the instance
 */
export async function listUpdateItem(
    message: unknown,
    context: ListContext,
): Promise<{ ok: true; list: ListInfo; item: ListItem } | ListError> {
    const params = paramsOf(message);
    const id = textOf(params.id);
    if (!id) {
        return { error: 'The id of the item is missing (getItems answers it)', reason: 'BAD_REQUEST' };
    }
    const due = parseDue(params.due);
    if (isListError(due)) {
        return due;
    }
    const changes: { summary?: string; status?: string; due?: string | null; description?: string | null } = {};
    if (textOf(params.text)) {
        changes.summary = textOf(params.text);
    }
    if (due !== undefined) {
        changes.due = due;
    }
    if (params.description !== undefined) {
        changes.description = textOf(params.description) || null;
    }
    if (typeof params.done === 'boolean') {
        changes.status = params.done ? COMPLETED : NEEDS_ACTION;
    }
    if (!Object.keys(changes).length) {
        return { error: 'Nothing to change: text, due, description or done', reason: 'BAD_REQUEST' };
    }
    const found = await listAndItems(message, context);
    if (isListError(found)) {
        return found;
    }
    const item = pickItem({ id }, found.items);
    if (isListError(item)) {
        return item;
    }
    const updated = await context.update(found.list.id, id, changes);
    if (!updated) {
        return { error: `No item with the ID "${id}"`, reason: 'NOT_FOUND' };
    }
    return { ok: true, list: found.list, item: listItem(updated) };
}

/**
 * `list.completeItem {list?, id | text}`: ticks an item off. It stays on the list as done, as in the frontend.
 *
 * @param message the message of the sendTo
 * @param context the lists of the instance
 */
export async function listCompleteItem(
    message: unknown,
    context: ListContext,
): Promise<{ ok: true; list: ListInfo; item: ListItem; alreadyDone?: true } | ListError> {
    const found = await listAndItems(message, context);
    if (isListError(found)) {
        return found;
    }
    const item = pickItem(message, found.items);
    if (isListError(item)) {
        return item;
    }
    if (item.status === COMPLETED) {
        return { ok: true, list: found.list, item: listItem(item), alreadyDone: true };
    }
    const updated = await context.update(found.list.id, item.uid || '', { status: COMPLETED });
    if (!updated) {
        return { error: `No item "${item.summary || ''}" on the list`, reason: 'NOT_FOUND' };
    }
    return { ok: true, list: found.list, item: listItem(updated) };
}

/**
 * `list.removeItem {list?, id | text}` takes one item off a list; `{list?, done: true}` every item that is done
 * ("tidy up the shopping list").
 *
 * @param message the message of the sendTo
 * @param context the lists of the instance
 */
export async function listRemoveItem(
    message: unknown,
    context: ListContext,
): Promise<{ ok: true; list: ListInfo; removed: number; item?: ListItem } | ListError> {
    const params = paramsOf(message);
    const found = await listAndItems(message, context);
    if (isListError(found)) {
        return found;
    }
    if (params.done === true && !textOf(params.id) && !textOf(params.text)) {
        const done = found.items.filter(item => item.status === COMPLETED).map(item => item.uid || '');
        const removed = done.length ? await context.remove(found.list.id, done) : 0;
        return { ok: true, list: found.list, removed: removed || 0 };
    }
    const item = pickItem(message, found.items);
    if (isListError(item)) {
        return item;
    }
    const removed = await context.remove(found.list.id, [item.uid || '']);
    if (!removed) {
        return { error: `No item "${item.summary || ''}" on the list`, reason: 'NOT_FOUND' };
    }
    return { ok: true, list: found.list, removed, item: listItem(item) };
}
