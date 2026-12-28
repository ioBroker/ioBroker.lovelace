//TODO: why are those needed? Let's get rid of them in future...
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pinyin = require('pinyin').default;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const transliterateRussianToEnglish: (str: string) => string = require('translit-rus-eng');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const entityData: { autoEntityIdFormat?: string } = require('../../../lib/dataSingleton');

function maybeEnglishOrUntranslated(hash: ioBroker.StringOrTranslated | undefined): string {
    if (typeof hash === 'object' && hash !== null) {
        if (hash.en) {
            // Entity IDs are always computed from English.
            return hash.en;
        } else {
            const names = Object.values(hash);
            if (names.length === 1) {
                //if only one name, just take that one.
                return names[0];
            }
        }
    }

    return (hash as string) ?? '';
}

function entityIdFromObject(obj: ioBroker.Object | null | undefined): string {
    //common.name, if available.
    if (obj && obj.common) {
        const idPart = maybeEnglishOrUntranslated(obj.common.name);
        if (idPart) {
            return idPart; //else -> fall back to object id.
        }
    }
    // Fallback: ioBroker object ID.
    return obj ? obj._id : 'NO_ID';
}

function transliterateChinese(str: string): string {
    const maybeChinese = pinyin(str, { style: pinyin.STYLE_TONE2 });

    if (typeof maybeChinese === 'object' && maybeChinese.length > 1) {
        // Found Chinese word.
        // "Chinese中文" => [ [ 'Chinese' ], [ 'zhong1' ], [ 'wen2' ] ]

        let transliterated = '';

        for (let i = 0; i < maybeChinese.length; i++) {
            if (typeof maybeChinese[i] === 'object') {
                transliterated += maybeChinese[i][0];
            }
        }
        return transliterated;
    }

    // No Chinese word found, return original string.
    return str;
}

function transliterateGerman(str: string): string {
    return str
        .replace(/Ü/g, 'UE')
        .replace(/Ä/g, 'AE')
        .replace(/Ö/g, 'OE')
        .replace(/ẞ/g, 'SS')
        .replace(/ü/g, 'ue')
        .replace(/ä/g, 'ae')
        .replace(/ö/g, 'oe')
        .replace(/ß/g, 'ss');
}

/**
 * Replaces invalid characters from generated unique part of entity id, i.e. light.idPart
 *
 * @param idPart - unique part of entity Id
 * @returns cleaned entity Id part
 */
function replaceInvalidChars(idPart: string): string {
    idPart = idPart.search(/[А-Яа-я]/g) !== -1 ? transliterateRussianToEnglish(idPart) : idPart;
    idPart = transliterateChinese(idPart);
    idPart = transliterateGerman(idPart);

    return idPart
        .replace(/`/g, '')
        .replace(/[^a-z\d]/gi, '_')
        .replace(/_+/g, '_');
}

function splitEntityId(
    entityType: string,
    entityId: string | null | undefined,
    obj: ioBroker.Object | undefined,
    roomName?: string | null,
    funcName?: string | null,
): [string, string] {
    let idPart: string;

    if (entityId && entityId.includes('.')) {
        const parts = entityId.split('.');
        entityType = parts.shift()!;
        idPart = parts.join('_');
    } else {
        // Configurable auto entity_id format (default: from the object name).
        const format = entityData.autoEntityIdFormat || 'name';
        if (format === 'roomFunction' && roomName && funcName) {
            idPart = `${roomName} ${funcName}`;
        } else if (format === 'iobId' && obj?._id) {
            idPart = obj._id;
        } else {
            idPart = entityIdFromObject(obj);
        }
    }

    const cleaned = replaceInvalidChars(idPart);
    // Never return an empty id part (would produce e.g. "binary_sensor." - a degenerate id that
    // collides with every other entity of the same type and corrupts collision resolution and
    // registry lookups, which key on this exact string). Fall back to the object id, or a fixed
    // placeholder if even that is unavailable.
    if (cleaned) {
        return [entityType, cleaned];
    }
    return [entityType, replaceInvalidChars(obj?._id || 'unnamed')];
}

/**
 * Returns the entity id for the given entity type, entity id and object.
 *
 * @param entityType - The entity type (e.g. 'light', 'sensor')
 * @param entityId - Optional pre-defined entity id (overrides auto-generation when it contains a dot)
 * @param obj - The ioBroker object
 * @param roomName - Optional room name (used by the 'roomFunction' auto-id format)
 * @param funcName - Optional function name (used by the 'roomFunction' auto-id format)
 * @returns The full entity id, e.g. 'light.living_room'
 */
export function getEntityId(
    entityType: string,
    entityId: string | null | undefined,
    obj: ioBroker.Object | undefined,
    roomName?: string | null,
    funcName?: string | null,
): string {
    return splitEntityId(entityType, entityId, obj, roomName, funcName).join('.');
}

/**
 * Returns the entity type for the given entity type, entity id and object.
 *
 * @param entityType - The entity type (e.g. 'light', 'sensor')
 * @param entityId - Optional pre-defined entity id (may override the entity type when it contains a dot)
 * @param obj - The ioBroker object
 * @returns The entity type
 */
export function getEntityType(
    entityType: string,
    entityId: string | null | undefined,
    obj: ioBroker.Object | undefined,
): string {
    return splitEntityId(entityType, entityId, obj)[0];
}

/** What {@link getRegistryKey} needs to know of an entity */
interface EntityWithRegistryKey {
    entity_id: string;
    context?: { registryId?: string; id?: string; STATE?: { getId?: string | null } };
}

/** Separates the ioBroker id in a registry id from what tells apart the entities of that one state. */
export const REGISTRY_ID_SEPARATOR = '?';

/**
 * The key an entity is known by in the registry of reserved entity_ids: `${domain}.${stable id}`. It
 * has to be the same after a restart and must belong to this entity alone, otherwise two entities
 * get the same reserved entity_id and the second one is dropped as a duplicate of the first.
 *
 * The stable id is the state the entity reads, or the ioBroker object it was built from. An entity
 * that has neither to itself sets `context.registryId`: the buttons of a device are write-only and
 * all built from the same device object, the keys of a TV even write to one and the same state.
 *
 * Deliberately `||`, not `??`: an entity without a readable state can hold `''` in `STATE.getId` (see
 * BinarySensorEntity), which must not count as an id.
 *
 * @param entity - the entity
 * @param entityId - the entity_id to take the domain from, if it is not the one the entity has now
 */
export function getRegistryKey(entity: EntityWithRegistryKey, entityId: string = entity.entity_id): string {
    const stableId =
        entity.context?.registryId || entity.context?.STATE?.getId || entity.context?.id || entity.entity_id;
    return `${entityId.split('.')[0]}.${stableId}`;
}

/**
 * The ioBroker id a registry key belongs to, so the reservation can go when that object is gone.
 *
 * @param key - a key built by {@link getRegistryKey}
 * @returns the id, or undefined if the key has none
 */
export function getIobIdOfRegistryKey(key: string): string | undefined {
    const dot = key.indexOf('.');
    return dot < 0 ? undefined : key.substring(dot + 1).split(REGISTRY_ID_SEPARATOR)[0];
}
