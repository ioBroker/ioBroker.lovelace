import { BaseEntity } from './baseEntity';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const entityData: { log: ioBroker.Logger } = require('../../../lib/dataSingleton');

// CREATE_TODO_ITEM | DELETE_TODO_ITEM | UPDATE_TODO_ITEM | MOVE_TODO_ITEM
// | SET_DUE_DATE_ON_ITEM | SET_DUE_DATETIME_ON_ITEM | SET_DESCRIPTION_ON_ITEM
const SUPPORTED_FEATURES = 1 | 2 | 4 | 8 | 16 | 32 | 64;

/**
 * The number of items of a stored list that are not done yet, which is the state of a `todo` entity.
 * An item is done with `status: 'completed'`, or `complete: true` in lists an older card stored.
 *
 * @param items the parsed content of the ioBroker state
 */
export function countOpenItems(items: unknown): number {
    if (!Array.isArray(items)) {
        return 0;
    }
    return items.filter(item => {
        const stored = item as { status?: unknown; complete?: unknown } | null;
        return !(stored && typeof stored === 'object' && (stored.status === 'completed' || stored.complete === true));
    }).length;
}

/**
 * Entity for the Home Assistant `todo` domain (to-do lists / shopping lists).
 *
 * State is the number of items that are not done, as a string.
 * `context.STATE.getParser` parses the JSON array stored in the ioBroker state.
 */
export class TodoEntity extends BaseEntity {
    /**
     * @param name - friendly name
     * @param obj - ioBroker object
     * @param entityId - forced entity_id
     */
    constructor(name: string | null | undefined, obj: ioBroker.Object | null | undefined, entityId: string) {
        super(name, null, null, obj ?? undefined, 'todo', entityId);
        TodoEntity.augment(this);
    }

    /**
     * Apply todo-domain setup to a pre-created BaseEntity.
     * Used by server.ts when a user manually configures an entity with entity type `todo`.
     *
     * @param entity - entity to configure in-place
     */
    static augment(entity: BaseEntity): void {
        entity.attributes.icon = 'mdi:cart';
        entity.attributes.supported_features = SUPPORTED_FEATURES;
        entity.context.STATE = {
            attribute: 'state',
            getId: entity.context.id || null,
            setId: entity.context.id || null,
            getParser: (ent, _attr, state): void => {
                if (state?.val) {
                    try {
                        ent.state = String(countOpenItems(JSON.parse(state.val as string)));
                    } catch (e) {
                        entityData.log.warn(
                            `Cannot parse todo items of ${ent.context.id}: ${String(state.val)}, ${String(e)}`,
                        );
                        ent.state = 'unknown';
                    }
                } else {
                    ent.state = '0';
                }
            },
            historyParser: (_id, val): string => {
                try {
                    return String(countOpenItems(JSON.parse(val as string)));
                } catch (e) {
                    entityData.log.warn(
                        `Cannot parse todo items of ${entity.context.id}: ${String(val)}, ${String(e)}`,
                    );
                    return 'unknown';
                }
            },
        };
    }
}
