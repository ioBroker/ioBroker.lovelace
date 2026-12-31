/**
 * What the adapter reports to the system health of admin ("Mio") - the answer to the message `getHealth`, which
 * admin sends during its deep check to every running instance with `common.supportedMessages.health`.
 *
 * A finding is a condition, not an event: it is reported as long as it is true and gone when it is not reported
 * any more. Reported is what only this adapter knows:
 * - a dashboard shows an entity that does not exist (the card says "Entity not found")
 * - the instance selected for the history does not exist or is disabled
 *
 * An entity whose state is missing is no finding: it is "unknown" for the frontend, which is fine. An instance of
 * the history that is enabled but does not run is reported by admin itself.
 *
 * The contract is `AdapterHealthFinding` in admin (src/lib/health/adapters.ts): `check` of letters, digits, `_`
 * and `-`, a title of at most 120 and a message of at most 500 characters, at most 20 findings, and a `link` that
 * starts with `#`, `http(s)://` or a placeholder of `common.localLinks`.
 */

/** One finding as admin reads it */
export interface HealthFinding {
    /** The kind of finding; findings of one kind are shown together */
    check: string;
    severity: 'error' | 'warning' | 'info';
    /** The area of the score */
    lens: 'running' | 'config' | 'devices' | 'security' | 'recovery' | 'tidy';
    /** What it is about; two findings of one kind need different subjects */
    subject: string;
    /** The heading of the findings of this kind, in all languages */
    title: Record<string, string>;
    /** What is wrong, in all languages */
    message: Record<string, string>;
    /** Where it is repaired; the settings of the instance if not set */
    link?: string;
}

/** A dashboard with its stored configuration */
export interface HealthDashboard {
    /** The url_path, `lovelace` for the main dashboard */
    id: string;
    /** The name to show */
    name: string;
    /** The stored config, `{views: [...]}` */
    config: unknown;
}

/** What `collectHealth` needs from the running adapter */
export interface HealthSources {
    /** false while the entities are not read: nothing can be said about the dashboards then */
    ready: boolean;
    /** The entity_ids the adapter serves */
    entityIds: Iterable<string>;
    /** The dashboards the frontend shows */
    dashboards: HealthDashboard[];
    /** The instance selected for the history (setting `history`), e.g. `history.0` */
    history?: string;
    /** Reads an object, undefined or null if it does not exist */
    getObject: (id: string) => Promise<{ common?: { enabled?: boolean } } | null | undefined>;
}

/** admin takes no more findings of one instance */
const MAX_FINDINGS = 20;
/** admin cuts a message at 500 characters; the list of entities ends before that */
const MAX_LIST_LENGTH = 330;

const TEXTS = {
    unknownEntitiesTitle: {
        en: 'Dashboards that show entities which do not exist',
        de: 'Dashboards, die Entitäten zeigen, die es nicht gibt',
        ru: 'Панели, показывающие несуществующие объекты',
        pt: 'Painéis que mostram entidades que não existem',
        nl: 'Dashboards die entiteiten tonen die niet bestaan',
        fr: "Tableaux de bord affichant des entités qui n'existent pas",
        it: 'Dashboard che mostrano entità inesistenti',
        es: 'Paneles que muestran entidades que no existen',
        pl: 'Pulpity pokazujące encje, które nie istnieją',
        uk: 'Панелі, що показують сутності, яких не існує',
        'zh-cn': '显示了不存在的实体的仪表板',
    },
    unknownEntities: {
        en: 'Dashboard "%name" shows entities that do not exist (%count): %list',
        de: 'Das Dashboard "%name" zeigt Entitäten, die es nicht gibt (%count): %list',
        ru: 'Панель "%name" показывает несуществующие объекты (%count): %list',
        pt: 'O painel "%name" mostra entidades que não existem (%count): %list',
        nl: 'Dashboard "%name" toont entiteiten die niet bestaan (%count): %list',
        fr: 'Le tableau de bord "%name" affiche des entités qui n\'existent pas (%count) : %list',
        it: 'La dashboard "%name" mostra entità inesistenti (%count): %list',
        es: 'El panel "%name" muestra entidades que no existen (%count): %list',
        pl: 'Pulpit "%name" pokazuje encje, które nie istnieją (%count): %list',
        uk: 'Панель "%name" показує сутності, яких не існує (%count): %list',
        'zh-cn': '仪表板"%name"显示了不存在的实体（%count）：%list',
    },
    historyTitle: {
        en: 'Instance for the history is missing or disabled',
        de: 'Instanz für den Verlauf fehlt oder ist deaktiviert',
        ru: 'Экземпляр для истории отсутствует или отключён',
        pt: 'A instância do histórico está em falta ou desativada',
        nl: 'Instantie voor de geschiedenis ontbreekt of is uitgeschakeld',
        fr: "L'instance de l'historique est absente ou désactivée",
        it: "L'istanza per la cronologia manca o è disattivata",
        es: 'La instancia del historial falta o está desactivada',
        pl: 'Instancja historii nie istnieje lub jest wyłączona',
        uk: 'Екземпляр для історії відсутній або вимкнений',
        'zh-cn': '历史记录实例不存在或已停用',
    },
    historyMissing: {
        en: 'The instance %name is selected for the history, but it does not exist.',
        de: 'Für den Verlauf ist die Instanz %name gewählt, aber es gibt sie nicht.',
        ru: 'Для истории выбран экземпляр %name, но его не существует.',
        pt: 'A instância %name está selecionada para o histórico, mas não existe.',
        nl: 'Voor de geschiedenis is de instantie %name gekozen, maar die bestaat niet.',
        fr: "L'instance %name est sélectionnée pour l'historique, mais elle n'existe pas.",
        it: "Per la cronologia è selezionata l'istanza %name, ma non esiste.",
        es: 'La instancia %name está seleccionada para el historial, pero no existe.',
        pl: 'Dla historii wybrano instancję %name, ale ona nie istnieje.',
        uk: 'Для історії вибрано екземпляр %name, але його не існує.',
        'zh-cn': '历史记录选择了实例 %name，但该实例不存在。',
    },
    historyDisabled: {
        en: 'The instance %name is selected for the history, but it is disabled.',
        de: 'Für den Verlauf ist die Instanz %name gewählt, aber sie ist deaktiviert.',
        ru: 'Для истории выбран экземпляр %name, но он отключён.',
        pt: 'A instância %name está selecionada para o histórico, mas está desativada.',
        nl: 'Voor de geschiedenis is de instantie %name gekozen, maar die is uitgeschakeld.',
        fr: "L'instance %name est sélectionnée pour l'historique, mais elle est désactivée.",
        it: "Per la cronologia è selezionata l'istanza %name, ma è disattivata.",
        es: 'La instancia %name está seleccionada para el historial, pero está desactivada.',
        pl: 'Dla historii wybrano instancję %name, ale jest ona wyłączona.',
        uk: 'Для історії вибрано екземпляр %name, але його вимкнено.',
        'zh-cn': '历史记录选择了实例 %name，但该实例已停用。',
    },
    historyEffect: {
        en: 'History graphs, the logbook, statistics and the energy dashboard stay empty.',
        de: 'Verlaufsdiagramme, Logbuch, Statistiken und das Energie-Dashboard bleiben leer.',
        ru: 'Графики истории, журнал, статистика и панель энергии остаются пустыми.',
        pt: 'Os gráficos de histórico, o diário, as estatísticas e o painel de energia ficam vazios.',
        nl: 'Geschiedenisgrafieken, het logboek, statistieken en het energiedashboard blijven leeg.',
        fr: "Les graphiques d'historique, le journal, les statistiques et le tableau de bord énergie restent vides.",
        it: 'I grafici della cronologia, il registro, le statistiche e la dashboard energia restano vuoti.',
        es: 'Los gráficos del historial, el registro, las estadísticas y el panel de energía quedan vacíos.',
        pl: 'Wykresy historii, dziennik, statystyki i pulpit energii pozostają puste.',
        uk: 'Графіки історії, журнал, статистика та панель енергії залишаються порожніми.',
        'zh-cn': '历史图表、日志、统计和能源仪表板将保持为空。',
    },
} satisfies Record<string, Record<string, string>>;

/**
 * A text in all languages with its placeholders filled.
 *
 * @param texts the text in all languages
 * @param values what replaces `%<key>`
 */
function fill(texts: Record<string, string>, values: Record<string, string | number>): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [lang, text] of Object.entries(texts)) {
        // a function, so that a `$` in a name is not read as a pattern of replace()
        result[lang] = text.replace(/%([a-z]+)/g, (match, key: string) =>
            key in values ? String(values[key]) : match,
        );
    }
    return result;
}

/** The fields of a card that name an entity */
const ENTITY_KEYS = new Set(['entity', 'entity_id', 'camera_image', 'image_entity']);
/** `<domain>.<name>` and nothing else: no template, no pattern with `*`, no path */
const ENTITY_ID_REG_EX = /^[a-z][a-z0-9_]*\.[\p{L}\p{N}_]+$/u;

/**
 * Adds what a field that names entities holds: one id, several separated by commas, or a list of ids.
 *
 * @param value the value of the field
 * @param found collects the ids
 */
function addEntityIds(value: unknown, found: Set<string>): void {
    if (typeof value === 'string') {
        for (const part of value.split(',')) {
            const id = part.trim();
            if (ENTITY_ID_REG_EX.test(id)) {
                found.add(id);
            }
        }
    } else if (Array.isArray(value)) {
        for (const item of value) {
            if (typeof item === 'string') {
                addEntityIds(item, found);
            }
        }
    }
}

/**
 * Collects the entity_ids a part of a dashboard names: in `entity`, in a list `entities`, in the `entity_id` of
 * an action or a condition. Only the fields that are meant for an entity are read - a text, a template, the
 * name of a service (`light.turn_on`) or of a file (`image.png`) looks like an entity_id as well, and a finding
 * that is wrong would stay on the page of the system health for good.
 *
 * @param node a view, a card or one of its values
 * @param found collects the ids
 */
export function collectNamedEntityIds(node: unknown, found: Set<string>): void {
    if (Array.isArray(node)) {
        for (const value of node) {
            collectNamedEntityIds(value, found);
        }
        return;
    }
    if (!node || typeof node !== 'object') {
        return;
    }
    const object = node as Record<string, unknown>;
    for (const [key, value] of Object.entries(object)) {
        // The filter of auto-entities names patterns, and what it does not find is no mistake.
        if (key === 'filter' && object.type === 'custom:auto-entities') {
            continue;
        }
        if (ENTITY_KEYS.has(key) || key === 'entities') {
            addEntityIds(value, found);
        }
        collectNamedEntityIds(value, found);
    }
}

/**
 * The name of a view: its title, else its path, else its position.
 *
 * @param view the view
 * @param index its position
 */
function viewLabel(view: Record<string, unknown>, index: number): string {
    for (const key of ['title', 'path']) {
        const value = view[key];
        if (typeof value === 'string' && value) {
            return value;
        }
    }
    return `#${index + 1}`;
}

/**
 * What the address of a view ends with, as the frontend reads it: the `path` of the view, else its position. A
 * path with a character that means something in an address (`/`, `?`, `#`, ...) would not be found, so the
 * position stands for it as well.
 *
 * @param view the view
 * @param index its position
 */
function viewAddress(view: Record<string, unknown>, index: number): string {
    const path = view.path;
    return typeof path === 'string' && path && encodeURI(path) === encodeURIComponent(path)
        ? encodeURIComponent(path)
        : String(index);
}

/** The view an entity is named in */
export interface ViewOfEntity {
    /** The name to show, empty for what is not in a view */
    label: string;
    /** What the address of the view ends with, empty for what is not in a view */
    address: string;
}

/**
 * The entities a dashboard names that do not exist, each with the view it is in first.
 *
 * @param config the stored config of the dashboard
 * @param known the entity_ids the adapter serves
 */
export function unknownEntitiesOf(config: unknown, known: Set<string>): Map<string, ViewOfEntity> {
    const result = new Map<string, ViewOfEntity>();
    const root = (config && typeof config === 'object' && !Array.isArray(config) ? config : {}) as Record<
        string,
        unknown
    >;
    const add = (node: unknown, where: ViewOfEntity): void => {
        const found = new Set<string>();
        collectNamedEntityIds(node, found);
        for (const id of found) {
            if (!known.has(id) && !result.has(id)) {
                result.set(id, where);
            }
        }
    };
    const views = Array.isArray(root.views) ? root.views : [];
    views.forEach((view, index) => {
        if (view && typeof view === 'object') {
            const object = view as Record<string, unknown>;
            add(view, { label: viewLabel(object, index), address: viewAddress(object, index) });
        }
    });
    // what is not in a view
    const rest: Record<string, unknown> = { ...root };
    delete rest.views;
    add(rest, { label: '', address: '' });
    return result;
}

/**
 * One finding per dashboard that shows entities which do not exist, the one with the most first.
 *
 * @param dashboards the dashboards the frontend shows
 * @param known the entity_ids the adapter serves
 */
export function dashboardFindings(dashboards: HealthDashboard[], known: Set<string>): HealthFinding[] {
    const findings: { count: number; finding: HealthFinding }[] = [];
    for (const dashboard of dashboards) {
        const unknown = unknownEntitiesOf(dashboard?.config, known);
        if (!unknown.size) {
            continue;
        }
        // as many as fit into the message, the rest as a number
        const parts: string[] = [];
        let length = 0;
        for (const [id, view] of unknown) {
            const part = view.label ? `${id} (${view.label})` : id;
            if (parts.length && length + part.length > MAX_LIST_LENGTH) {
                break;
            }
            parts.push(part);
            length += part.length + 2;
        }
        const first = [...unknown.values()].find(view => view.address)?.address;
        const left = unknown.size - parts.length;
        const list = parts.join(', ') + (left > 0 ? `, … (+${left})` : '');
        findings.push({
            count: unknown.size,
            finding: {
                check: 'unknownEntities',
                severity: 'warning',
                lens: 'config',
                subject: dashboard.id,
                title: TEXTS.unknownEntitiesTitle,
                message: fill(TEXTS.unknownEntities, { name: dashboard.name, count: unknown.size, list }),
                // the placeholders of common.localLinks: admin opens the dashboard, at the first view that shows
                // such an entity (the one the message names first)
                link: `%protocol%://%ip%:%port%/${[encodeURI(dashboard.id), first].filter(Boolean).join('/')}`,
            },
        });
    }
    return findings.sort((a, b) => b.count - a.count).map(entry => entry.finding);
}

/**
 * The finding for a history instance that cannot answer because it is gone or switched off.
 *
 * @param history the instance selected in the settings
 * @param getObject reads an object
 */
export async function historyFinding(
    history: string | undefined,
    getObject: HealthSources['getObject'],
): Promise<HealthFinding | undefined> {
    if (!history || typeof history !== 'string') {
        // nothing selected: the frontend does not offer the history then
        return undefined;
    }
    let instance: { common?: { enabled?: boolean } } | null | undefined;
    try {
        instance = await getObject(`system.adapter.${history}`);
    } catch {
        // not allowed to read it or the database is busy: nothing is known, so nothing is said
        return undefined;
    }
    let problem: Record<string, string>;
    if (!instance) {
        problem = TEXTS.historyMissing;
    } else if (instance.common?.enabled === false) {
        problem = TEXTS.historyDisabled;
    } else {
        // enabled: if it does not run, admin reports the instance itself
        return undefined;
    }
    const message: Record<string, string> = {};
    for (const [lang, text] of Object.entries(fill(problem, { name: history }))) {
        message[lang] = `${text} ${(TEXTS.historyEffect as Record<string, string>)[lang]}`;
    }
    return {
        check: 'historyInstance',
        severity: 'warning',
        lens: 'config',
        subject: history,
        title: TEXTS.historyTitle,
        message,
    };
}

/**
 * The answer to `getHealth`.
 *
 * @param sources the entities, the dashboards and the settings of the running adapter
 */
export async function collectHealth(sources: HealthSources): Promise<HealthFinding[]> {
    const findings: HealthFinding[] = [];
    const history = await historyFinding(sources.history, sources.getObject);
    if (history) {
        findings.push(history);
    }
    const known = new Set(sources.entityIds);
    // While the entities are read (start, or after the format of the ids was changed) every entity would be missing.
    if (sources.ready && known.size) {
        findings.push(...dashboardFindings(sources.dashboards, known));
    }
    return findings.slice(0, MAX_FINDINGS);
}
