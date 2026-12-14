/**
 * Which states the adapter uses - the answer to the message `getStateUsages`, which admin sends to every instance
 * with `common.supportedMessages.stateUsages`. admin shows it in the object browser (tab "Usage", markers in the
 * tree) and warns with it before an object is deleted.
 *
 * Every entity the adapter serves to the frontend is built from ioBroker states: its main state, the states behind
 * its attributes and the states its service calls write. So one usage is reported per state and place, and its
 * `where` names the entity it belongs to - that is the answer to "what happens if I delete this object?".
 * The dashboards are reported on top of that: every card that shows an entity is a place of the states of that
 * entity, so the answer also tells which card would break.
 *
 * The usages are collected from the entities that are live right now, so an object that is only used by an entity
 * of a stopped instance is not reported (admin asks the running instances).
 */

// The contract of js-controller (`StateUsagesRequest`, `StateUsagesAnswer`, `StateUsage` in objects.d.ts). The
// published @iobroker/types does not have it yet, so it is repeated here.

/** read: the value is read or shown, write: it is written or controlled, trigger: its change starts something */
export type StateUsageAccess = 'read' | 'write' | 'trigger';

/** The request of admin */
export interface StateUsagesRequest {
    /** Only the usages of these IDs, including the patterns that match one of them. Without it: all usages */
    ids?: string[];
    /** Language of the texts in `StateUsage.where` */
    lang?: ioBroker.Languages;
}

/** The answer to `getStateUsages` */
export interface StateUsagesAnswer {
    /** The version of this answer, 1 so far */
    version: 1;
    /** Every usage, or those of the requested IDs */
    usages: StateUsage[];
    /** Set instead of the usages when they could not be collected */
    error?: string;
}

/** One usage of a state: one entry per ID and place */
export interface StateUsage {
    /** ID of the state or object, or a pattern if `pattern` is set */
    id: string;
    /** `*` wildcard (like subscribeForeignStates) or a regular expression as `/.../flags` */
    pattern?: boolean;
    /** What happens with the state here; missing if it is only named somewhere */
    access?: StateUsageAccess[];
    /** The place, coarse to fine, in the requested language, e.g. `['Entity "light.lamp"', 'Attribute "brightness"']` */
    where: string[];
    /** The object that holds the usage: the object of a manual entity, otherwise the instance */
    objectId?: string;
    /** Starting with `#`: a route inside admin; otherwise a URL */
    link?: string;
    /** false if the usage is not active now */
    active?: boolean;
    /** Only seen at runtime */
    runtime?: boolean;
}

/**
 * What a usage needs from an entity. `BaseEntity` has this shape; the structural type keeps this module free of
 * the entity classes (and makes it testable with a handful of literals).
 */
export interface UsageEntity {
    /** The entity_id the adapter serves, e.g. `light.lamp` */
    entity_id: string;
    /** The entity was configured by the user (custom settings of the object), not detected automatically */
    isManual?: boolean;
    /** Every ioBroker state the entity is subscribed to */
    iobIds?: string[];
    /** The ioBroker side of the entity: which state is read, written or behind an attribute */
    context: {
        /** The ioBroker object the entity belongs to */
        id?: string;
        STATE?: { getId?: string | null; setId?: string | null };
        ATTRIBUTES?: { attribute: string; getId?: string | null; setId?: string | null }[];
        COMMANDS?: {
            service: string;
            setId?: string | null;
            /** read before an incremental change (e.g. volume_up) */
            getId?: string;
            playId?: string;
            pauseId?: string;
        }[];
    };
}

const ACCESS_ORDER: StateUsageAccess[] = ['read', 'write', 'trigger'];

const WORDS = {
    'Entity "%s"': {
        en: 'Entity "%s"',
        de: 'Entität "%s"',
        ru: 'Объект "%s"',
        pt: 'Entidade "%s"',
        nl: 'Entiteit "%s"',
        fr: 'Entité "%s"',
        it: 'Entità "%s"',
        es: 'Entidad "%s"',
        pl: 'Encja "%s"',
        uk: 'Сутність "%s"',
        'zh-cn': '实体 "%s"',
    },
    'Manual entity "%s"': {
        en: 'Manual entity "%s"',
        de: 'Manuelle Entität "%s"',
        ru: 'Созданный вручную объект "%s"',
        pt: 'Entidade manual "%s"',
        nl: 'Handmatige entiteit "%s"',
        fr: 'Entité manuelle "%s"',
        it: 'Entità manuale "%s"',
        es: 'Entidad manual "%s"',
        pl: 'Ręczna encja "%s"',
        uk: 'Створена вручну сутність "%s"',
        'zh-cn': '手动实体 "%s"',
    },
    State: {
        en: 'State',
        de: 'Status',
        ru: 'Состояние',
        pt: 'Estado',
        nl: 'Status',
        fr: 'État',
        it: 'Stato',
        es: 'Estado',
        pl: 'Stan',
        uk: 'Стан',
        'zh-cn': '状态',
    },
    'Attribute "%s"': {
        en: 'Attribute "%s"',
        de: 'Attribut "%s"',
        ru: 'Атрибут "%s"',
        pt: 'Atributo "%s"',
        nl: 'Attribuut "%s"',
        fr: 'Attribut "%s"',
        it: 'Attributo "%s"',
        es: 'Atributo "%s"',
        pl: 'Atrybut "%s"',
        uk: 'Атрибут "%s"',
        'zh-cn': '属性 "%s"',
    },
    'Service "%s"': {
        en: 'Service "%s"',
        de: 'Dienst "%s"',
        ru: 'Сервис "%s"',
        pt: 'Serviço "%s"',
        nl: 'Service "%s"',
        fr: 'Service "%s"',
        it: 'Servizio "%s"',
        es: 'Servicio "%s"',
        pl: 'Usługa "%s"',
        uk: 'Сервіс "%s"',
        'zh-cn': '服务 "%s"',
    },
    'Dashboard "%s"': {
        en: 'Dashboard "%s"',
        de: 'Dashboard "%s"',
        ru: 'Панель "%s"',
        pt: 'Painel "%s"',
        nl: 'Dashboard "%s"',
        fr: 'Tableau de bord "%s"',
        it: 'Dashboard "%s"',
        es: 'Panel "%s"',
        pl: 'Pulpit "%s"',
        uk: 'Панель "%s"',
        'zh-cn': '仪表板 "%s"',
    },
    'View "%s"': {
        en: 'View "%s"',
        de: 'Ansicht "%s"',
        ru: 'Вид "%s"',
        pt: 'Vista "%s"',
        nl: 'Weergave "%s"',
        fr: 'Vue "%s"',
        it: 'Vista "%s"',
        es: 'Vista "%s"',
        pl: 'Widok "%s"',
        uk: 'Вигляд "%s"',
        'zh-cn': '视图 "%s"',
    },
    'Card "%s"': {
        en: 'Card "%s"',
        de: 'Karte "%s"',
        ru: 'Карточка "%s"',
        pt: 'Cartão "%s"',
        nl: 'Kaart "%s"',
        fr: 'Carte "%s"',
        it: 'Scheda "%s"',
        es: 'Tarjeta "%s"',
        pl: 'Karta "%s"',
        uk: 'Картка "%s"',
        'zh-cn': '卡片 "%s"',
    },
    'Badge "%s"': {
        en: 'Badge "%s"',
        de: 'Badge "%s"',
        ru: 'Значок "%s"',
        pt: 'Marcador "%s"',
        nl: 'Badge "%s"',
        fr: 'Badge "%s"',
        it: 'Badge "%s"',
        es: 'Insignia "%s"',
        pl: 'Odznaka "%s"',
        uk: 'Бейдж "%s"',
        'zh-cn': '徽章 "%s"',
    },
    'Further state': {
        en: 'Further state',
        de: 'Weiterer Status',
        ru: 'Другое состояние',
        pt: 'Outro estado',
        nl: 'Overige status',
        fr: 'Autre état',
        it: 'Altro stato',
        es: 'Otro estado',
        pl: 'Inny stan',
        uk: 'Інший стан',
        'zh-cn': '其他状态',
    },
} satisfies Record<string, Record<string, string>>;

/**
 * Translates one of the fixed words; English if the language is unknown
 *
 * @param word the key in WORDS
 * @param lang the language
 * @param arg replaces `%s`
 */
function translate(word: keyof typeof WORDS, lang: ioBroker.Languages | undefined, arg?: string): string {
    const texts = WORDS[word] as Record<string, string>;
    const text = (lang && texts[lang]) || texts.en;
    return arg === undefined ? text : text.replace('%s', arg);
}

/** A stored lovelace config with the name of its dashboard */
export interface UsageDashboard {
    /** The name to show: the title of the dashboard, or its url_path */
    name: string;
    /** The stored config, `{views: [...]}` */
    config: unknown;
}

/** What `collectStateUsages` needs */
export interface CollectOptions {
    /** The entities the adapter serves right now */
    entities: UsageEntity[];
    /** The namespace of the instance, e.g. `lovelace.0` */
    namespace: string;
    /** The language of the texts in `where` */
    lang?: ioBroker.Languages;
    /** The dashboards of the frontend, so a usage can name the card that shows the state */
    dashboards?: UsageDashboard[];
    /** The entity_ids a card lists by filter instead of by name (`custom:auto-entities`) */
    resolveCardEntities?: (card: Record<string, unknown>) => string[];
}

/** Entity_ids are `<domain>.<name>`; what matches is kept only if it is one of our entities */
const ENTITY_ID_REG_EX = /[a-zA-Z0-9А-Яа-я_]+\.[a-zA-Z0-9А-Яа-я_]+/g;
/** Where the name of a card is, in the order a user would recognize it */
const CARD_LABEL_KEYS = ['title', 'name', 'heading', 'entity', 'type'];

/**
 * The value as an array, so a config that is missing a list (or has something else there) is skipped
 *
 * @param value the value from the config
 */
function asArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

/**
 * The name of a view, card or badge: the first of `keys` it has, else its position in the config
 *
 * @param node the view, card or badge
 * @param index its position, used when it has no name at all
 * @param keys the fields that can hold a name, most telling first
 */
function nodeLabel(node: unknown, index: number, keys: string[]): string {
    const object = (node && typeof node === 'object' ? node : {}) as Record<string, unknown>;
    for (const key of keys) {
        const value = object[key];
        if (typeof value === 'string' && value) {
            return value;
        }
    }
    return `#${index + 1}`;
}

/**
 * Collects the entity_ids a card uses, however it names them: in `entity`, in a list of entities, in
 * the target of a tap action or inside a template - every string is searched, and only the ids we
 * serve are kept. Nested cards (stacks, picture elements, sections) are part of the card they are in.
 *
 * @param node the card or one of its values
 * @param known the entity_ids the adapter serves
 * @param found collects what was found
 * @param resolve resolves the entity_ids of a card that lists them by filter (`custom:auto-entities`)
 */
function collectCardEntityIds(
    node: unknown,
    known: Set<string>,
    found: Set<string>,
    resolve?: (card: Record<string, unknown>) => string[],
): void {
    if (typeof node === 'string') {
        for (const match of node.match(ENTITY_ID_REG_EX) || []) {
            if (known.has(match)) {
                found.add(match);
            }
        }
        return;
    }
    if (Array.isArray(node)) {
        for (const value of node) {
            collectCardEntityIds(value, known, found, resolve);
        }
        return;
    }
    if (node && typeof node === 'object') {
        if (resolve) {
            for (const id of resolve(node as Record<string, unknown>)) {
                if (known.has(id)) {
                    found.add(id);
                }
            }
        }
        for (const value of Object.values(node)) {
            collectCardEntityIds(value, known, found, resolve);
        }
    }
}

/**
 * Lists every state the live entities use, in the language of the request (one usage per ID and place):
 * - the main state of an entity: read, and written when a service call changes it
 * - the state behind an attribute: read, and written if the attribute can be set
 * - the states a service call writes (`climate.set_temperature`, `media_player.volume_up`, ...): write, plus read
 *   for the ones a command reads before it changes them
 * - every other state the entity is subscribed to, as "Further state"
 *
 * On top of that, every card of every dashboard that shows one of the entities reports the states of that
 * entity again, with the card as the place: `['Dashboard "Home"', 'View "Living room"', 'Card "Lamp"']`.
 *
 * The object of a manual entity holds its configuration (in `common.custom`), so its usages point there; the
 * usages of an automatically detected entity point to the instance, which detected it.
 *
 * @param options the entities, the dashboards and the language
 */
export function collectStateUsages(options: CollectOptions): StateUsage[] {
    const { namespace, lang } = options;
    const instanceObjectId = `system.adapter.${namespace}`;
    const instanceLink = `#tab-instances/config/${instanceObjectId}`;
    const result: StateUsage[] = [];
    const byPlace = new Map<string, StateUsage>();
    /** per entity_id every state it uses and what it does with it - that is what a card of it shows */
    const statesOfEntity = new Map<string, Map<string, StateUsageAccess[]>>();

    const add = (
        id: string | null | undefined,
        access: StateUsageAccess[],
        where: string[],
        objectId: string,
        link: string,
    ): void => {
        if (!id || typeof id !== 'string') {
            return;
        }
        // the same state can be used by several entities, and twice within one entity (e.g. read and written)
        const key = JSON.stringify([id, ...where]);
        const existing = byPlace.get(key);
        if (existing) {
            existing.access = ACCESS_ORDER.filter(item => existing.access?.includes(item) || access.includes(item));
            return;
        }
        const usage: StateUsage = { id, access: [...access], where, objectId, link };
        byPlace.set(key, usage);
        result.push(usage);
    };

    for (const entity of options.entities) {
        if (!entity?.entity_id || !entity.context) {
            continue;
        }
        // a manual entity is configured in the custom settings of its object, so that is where the user has to go
        const objectId = (entity.isManual && entity.context.id) || instanceObjectId;
        const link = entity.isManual && entity.context.id ? `#tab-objects/settings/${entity.context.id}` : instanceLink;
        const entityWhere = [translate(entity.isManual ? 'Manual entity "%s"' : 'Entity "%s"', lang, entity.entity_id)];
        const used = new Set<string>();
        const states = statesOfEntity.get(entity.entity_id) || new Map<string, StateUsageAccess[]>();
        statesOfEntity.set(entity.entity_id, states);
        const addUsed = (id: string | null | undefined, access: StateUsageAccess[], where: string[]): void => {
            if (id) {
                used.add(id);
                const before = states.get(id);
                states.set(
                    id,
                    ACCESS_ORDER.filter(item => before?.includes(item) || access.includes(item)),
                );
            }
            add(id, access, where, objectId, link);
        };

        const state = entity.context.STATE;
        if (state) {
            addUsed(state.getId, ['read'], [...entityWhere, translate('State', lang)]);
            addUsed(state.setId, ['write'], [...entityWhere, translate('State', lang)]);
        }
        for (const attribute of entity.context.ATTRIBUTES || []) {
            const where = [...entityWhere, translate('Attribute "%s"', lang, attribute.attribute)];
            addUsed(attribute.getId, ['read'], where);
            addUsed(attribute.setId, ['write'], where);
        }
        for (const command of entity.context.COMMANDS || []) {
            const where = [...entityWhere, translate('Service "%s"', lang, command.service)];
            addUsed(command.setId, ['write'], where);
            addUsed(command.playId, ['write'], where);
            addUsed(command.pauseId, ['write'], where);
            // volume_up & co. read the current value before they change it
            addUsed(command.getId, ['read'], where);
        }
        // states the entity is subscribed to without being one of the above (a converter can register one directly)
        for (const id of entity.iobIds || []) {
            if (!used.has(id)) {
                addUsed(id, ['read'], [...entityWhere, translate('Further state', lang)]);
            }
        }
    }

    // the cards of the dashboards: a card shows an entity, so it uses every state of that entity
    const knownEntityIds = new Set(statesOfEntity.keys());
    for (const dashboard of options.dashboards || []) {
        const views = asArray((dashboard?.config as { views?: unknown } | undefined)?.views);
        const dashboardWhere = translate('Dashboard "%s"', lang, dashboard.name);
        views.forEach((view, viewIndex) => {
            const viewNode = (view && typeof view === 'object' ? view : {}) as Record<string, unknown>;
            const viewWhere = translate('View "%s"', lang, nodeLabel(viewNode, viewIndex, ['title', 'path']));
            const places: { node: unknown; where: string[] }[] = [];
            // the cards of a classic view and those of the sections of a sections view, counted as one list
            // so that two cards without a name do not end up as the same place
            const cards = [...asArray(viewNode.cards)];
            for (const section of asArray(viewNode.sections)) {
                cards.push(...asArray((section as Record<string, unknown>)?.cards));
            }
            cards.forEach((card, index) =>
                places.push({
                    node: card,
                    where: [
                        dashboardWhere,
                        viewWhere,
                        translate('Card "%s"', lang, nodeLabel(card, index, CARD_LABEL_KEYS)),
                    ],
                }),
            );
            asArray(viewNode.badges).forEach((badge, index) =>
                places.push({
                    node: badge,
                    where: [
                        dashboardWhere,
                        viewWhere,
                        translate('Badge "%s"', lang, nodeLabel(badge, index, CARD_LABEL_KEYS)),
                    ],
                }),
            );
            // the view itself, e.g. the state a `visible` condition of the view looks at
            const viewRest: Record<string, unknown> = { ...viewNode };
            delete viewRest.cards;
            delete viewRest.sections;
            delete viewRest.badges;
            places.push({ node: viewRest, where: [dashboardWhere, viewWhere] });

            for (const place of places) {
                const found = new Set<string>();
                collectCardEntityIds(place.node, knownEntityIds, found, options.resolveCardEntities);
                for (const entityId of found) {
                    for (const [id, access] of statesOfEntity.get(entityId) || []) {
                        add(id, access, place.where, instanceObjectId, instanceLink);
                    }
                }
            }
        });
    }
    return result;
}

/**
 * Keeps only the usages of the requested IDs
 *
 * @param usages the usages
 * @param ids the requested IDs; empty or missing: all
 */
export function filterStateUsages(usages: StateUsage[], ids?: string[]): StateUsage[] {
    if (!ids?.length) {
        return usages;
    }
    const wanted = new Set(ids);
    // we report no patterns, so an ID matches an ID
    return usages.filter(usage => !usage.pattern && wanted.has(usage.id));
}

/** What `getStateUsages` needs from the running adapter */
export interface UsageSources {
    /** The namespace of the instance, e.g. `lovelace.0` */
    namespace: string;
    /** The live entities; missing while they are not read yet */
    entities?: UsageEntity[];
    /** The dashboards of the frontend */
    dashboards?: UsageDashboard[];
    /** The entity_ids a card lists by filter (`custom:auto-entities`) */
    resolveCardEntities?: (card: Record<string, unknown>) => string[];
    /** The language of the adapter, used when the request names none */
    lang?: string;
}

/**
 * The answer to `getStateUsages` for the entities and dashboards the adapter serves right now
 *
 * @param message the request of admin: `{ids?, lang?}`
 * @param sources the entities, the dashboards and the language of the adapter
 */
export function getStateUsages(message: unknown, sources: UsageSources): StateUsagesAnswer {
    const request = (message && typeof message === 'object' ? message : {}) as { ids?: unknown; lang?: unknown };
    const lang = (typeof request.lang === 'string' && request.lang ? request.lang : sources.lang || 'en') as
        | ioBroker.Languages
        | undefined;
    const ids = Array.isArray(request.ids)
        ? (request.ids as unknown[]).filter((id): id is string => typeof id === 'string' && !!id)
        : undefined;
    const usages = collectStateUsages({
        entities: sources.entities || [],
        namespace: sources.namespace,
        lang,
        dashboards: sources.dashboards,
        resolveCardEntities: sources.resolveCardEntities,
    });
    return { version: 1, usages: filterStateUsages(usages, ids) };
}
