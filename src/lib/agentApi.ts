/**
 * The `help` message and the commands an AI agent or a script needs to work with this adapter.
 *
 * Every instance with `common.supportedMessages.help` answers `help` with `{help, commands}`, so an agent
 * (ioBroker.assistant, pi-agent, the MCP server) can find out what the adapter can do without knowing it.
 * A command that follows the shared catalog of sendTo commands (HELP.md of ioBroker.assistant) carries
 * `standard: "<family>.<command>"` in that list, so a client can find every adapter of a kind by the
 * standard name instead of by the adapter.
 *
 * The commands here answer what the Lovelace UI knows and ioBroker objects do not: which entity_id belongs
 * to which ioBroker state, and what the dashboards show. An agent that is asked to "build a dashboard with
 * the living room lights" needs exactly that - the entity_ids, because a card is written with them.
 */

import { collectNamedEntityIds } from './health';
import { DEFAULT_ASK_SECONDS, DEFAULT_SHOW_SECONDS, MAX_ASK_ANSWERS } from './screenApi';

/** One command, as the `commands` list of a `help` answer describes it. */
export interface AgentCommand {
    /** The name to send. */
    command: string;
    /** True for a command that changes something. */
    write: boolean;
    /** `<family>.<command>` of the shared catalog, for a command that follows it. */
    standard?: string;
}

/** What `getEntities` answers per entity. */
export interface AgentEntityInfo {
    /** The entity_id, e.g. `light.living_room_lamp` - what a card needs. */
    id: string;
    /** The friendly name shown in the UI. */
    name: string;
    /** The part before the dot: `light`, `sensor`, `climate`, ... */
    domain: string;
    /** The current state, as the frontend sees it. */
    state: unknown;
    /** The ioBroker room the entity was detected in. */
    room?: string;
    /** The ioBroker function (`enum.functions.*`) the entity was detected in. */
    function?: string;
    /** `device_class` of the entity, which decides the icon and the unit in many cards. */
    deviceClass?: string;
    /** `unit_of_measurement`, for a card that shows a number. */
    unit?: string;
    /** The ioBroker state behind the entity (`getId / setId` when they differ). */
    iobId?: string;
    /** The ioBroker device the entity belongs to; entities of one device share it. */
    device?: string;
    /** The type the type-detector found (`light`, `dimmer`, `thermostat`, ...). */
    iobType?: string;
    /** True for an entity a user configured by hand, false for an automatically detected one. */
    manual: boolean;
    /** The attributes of the entity and the ioBroker state behind each, only with `attributes: true`. */
    attributes?: Record<string, string>;
}

/** The internal entity as the server keeps it; only the fields this file reads. */
interface InternalEntity {
    entity_id: string;
    state?: unknown;
    isManual?: boolean;
    attributes?: Record<string, unknown>;
    context?: {
        id?: string;
        iobType?: string;
        room?: string | null;
        func?: string | null;
        deviceId?: string;
        STATE?: { getId?: string; setId?: string };
        ATTRIBUTES?: { attribute: string; getId?: string; setId?: string }[];
    };
}

/** One dashboard with its stored configuration. */
export interface AgentDashboard {
    /** The `url_path` of the dashboard, which every dashboard command takes as `dashboard`. */
    id: string;
    /** The name the user sees in the sidebar. */
    name: string;
    /** True for the main dashboard (`lovelace`), the one a browser opens by default. */
    main: boolean;
    /** Its stored configuration. */
    config: unknown;
}

/** What this file needs from the server to answer. */
export interface AgentContext {
    /** Every live entity, as `getHassStates()` returns them. */
    entities: () => unknown[];
    /** Every dashboard with its stored configuration, the main one first. */
    dashboards: () => AgentDashboard[];
    /** Stores the configuration of a dashboard and tells the open browsers about it. */
    setDashboardConfig: (config: unknown, urlPath?: string) => Promise<void>;
    /** The custom cards installed in the `cards` folder of the instance. */
    listCards: () => Promise<{ file: string; isDir: boolean; version?: string }[]>;
}

/** The commands this adapter offers, as `help` lists them. */
export const AGENT_COMMANDS: AgentCommand[] = [
    { command: 'help', write: false },
    { command: 'getEntities', write: false },
    { command: 'getDashboards', write: false },
    { command: 'getDashboardConfig', write: false },
    { command: 'setDashboardConfig', write: true },
    { command: 'getCardTypes', write: false },
    { command: 'getStateUsages', write: false },
    { command: 'getHealth', write: false },
    { command: 'getScreens', write: false, standard: 'screen.getScreens' },
    { command: 'show', write: true, standard: 'screen.show' },
    { command: 'hide', write: true, standard: 'screen.hide' },
    { command: 'ask', write: true, standard: 'screen.ask' },
    { command: 'getLists', write: false, standard: 'list.getLists' },
    { command: 'getItems', write: false, standard: 'list.getItems' },
    { command: 'addItem', write: true, standard: 'list.addItem' },
    { command: 'updateItem', write: true, standard: 'list.updateItem' },
    { command: 'completeItem', write: true, standard: 'list.completeItem' },
    { command: 'removeItem', write: true, standard: 'list.removeItem' },
    { command: 'send', write: true },
];

/** At most this many entities in one answer, so the reply stays small enough for the message bus. */
export const MAX_ENTITIES = 500;
/** The number of entities `getEntities` answers without a `limit`. */
export const DEFAULT_ENTITIES = 100;

export const HELP = `ioBroker.lovelace shows ioBroker devices in the Home Assistant Lovelace UI: it converts
ioBroker objects into Home Assistant entities (${'`light.living_room_lamp`'}, ${'`sensor.outside_temperature`'}, ...),
serves the frontend on its own web server and writes a service call of the UI back into the ioBroker states. The
dashboards (views, cards, badges) are stored in this instance, not in a file.

An entity is the name the UI uses for one ioBroker device; a card is written with its ${'`entity_id`'}, never with an
ioBroker state ID. An agent that should change the UI therefore reads the entity_ids with ${'`getEntities`'} first.

Commands (sendTo lovelace.0):
- help {}: this text and the list of all commands.
- getEntities {search?, domain?, room?, function?, id?, attributes?, limit?, offset?}: the entities of the UI:
  {entities: [{id, name, domain, state, room?, function?, deviceClass?, unit?, iobId?, device?, iobType?, manual}],
  total, returned, offset, domains: {<domain>: <number>}}. id = the entity_id a card needs, name = the friendly
  name. search: matches the entity_id, the name and the ioBroker ID, without case. domain: only this domain
  (light, switch, sensor, climate, media_player, cover, ...). room / function: the ioBroker room or function the
  entity was detected in, by name without case. id: an ioBroker state ID - answers the entities built from it
  ("which entity is this datapoint?"). attributes: true adds the attributes of each entity and the ioBroker state
  behind each. limit: ${DEFAULT_ENTITIES} by default, at most ${MAX_ENTITIES}; offset: skip this many. domains
  counts all entities that match the other filters, so one call shows what the house has.
- getDashboards {}: every dashboard: {dashboards: [{id, name, main, views: [{path?, title?, cards, badges}]}]}.
  id is the url_path and is what the other dashboard commands take; main: true marks the dashboard a browser
  opens by default.
- getDashboardConfig {dashboard?}: the stored configuration of a dashboard as the frontend uses it:
  {dashboard, name, config: {views: [{title?, path?, cards: [...]}]}}. Without ${'`dashboard`'} the main one.
- setDashboardConfig {dashboard?, config} (changes the UI): stores the configuration and shows it in every open
  browser at once: {ok: true, views, cards, unknownEntities: [ids]}. config must be the whole configuration
  ({views: [...]}), so read it with getDashboardConfig, change it and send it back. unknownEntities names the
  entity_ids in the configuration that this adapter does not serve - a card with one of them stays empty.
  Errors: {error, reason} (BAD_REQUEST for a configuration that is not {views: [...]}).
- getCardTypes {}: the custom cards installed in this instance (type ${'`custom:<name>`'} in a card):
  {cards: [{type, file, version?}]}. The cards of the Home Assistant frontend itself are always there and are
  not listed.
- getStateUsages {ids?}: where the given ioBroker states are used, for the object browser of the admin.
- getHealth {}: what is wrong right now, for the system health of the admin: dashboards that show entities
  which do not exist, a history instance that is gone or disabled.
- send {message, title?} (reaches the user): a notification in the drawer of the frontend.

Every open browser is a screen (family ${'`screen`'} of the catalog): something can be shown on it for a while and
a question can be asked on it. A browser is a screen only while it is open.
- getScreens {} (screen.getScreens): the browsers: {screens: [{id, name, room?, online, kinds, views}]}. name is
  the name of its ioBroker object, which the user can change; kinds are the kinds of ${'`show`'} it can do, views
  the names ${'`show {kind: "view"}`'} takes.
- show {screen?, room?, kind, ..., seconds?, title?} (changes what the user sees, screen.show): shows something
  over what the browser shows: {ok: true, kind, screens: [names]}. kind and what it needs: text {text} (a
  notification at the bottom), view {view} (the browser goes to that view and stays there), image {image} (a data
  URL, an http(s) URL or {data, contentType}), url {url} (a web page in a frame), camera {camera} (the live
  picture of a camera entity of this instance). seconds: how long, ${DEFAULT_SHOW_SECONDS} by default, 0 = until
  hide. Without screen and room every open browser. Errors: NOT_CONNECTED (no browser open), NOT_FOUND,
  AMBIGUOUS (with candidates), NOT_SUPPORTED (this kind, e.g. a camera of another adapter - send its picture as
  image instead), BAD_REQUEST.
- hide {screen?} (screen.hide): closes what show put over the browser. A notification goes away by itself and a
  view the browser went to stays, there is nothing to hide there.
- ask {text, answers, screen?, title?, timeoutSec?} (asks the user, screen.ask): a question with a button per
  answer, and waits for the tap: {answer, index} or {timeout: true}. answers: ${MAX_ASK_ANSWERS} at most, the
  first one is the button the user is expected to take. timeoutSec: ${DEFAULT_ASK_SECONDS} by default. The
  question is asked on one browser - with several open ones name it in screen, otherwise the answer is
  AMBIGUOUS with their names.

The to-do lists of the UI are shopping and to-do lists (family ${'`list`'} of the catalog). The shopping list
(${'`todo.shoppinglist`'}) is always there and is the one meant without ${'`list`'}; ${'`list`'} takes the id or the name
of a list. A change shows in every open browser at once.
- getLists {} (list.getLists): {lists: [{id, name, open, default?}]}. open counts the items that are not done.
- getItems {list?, done?} (list.getItems): {list: {id, name}, items: [{id, text, done, due?, allDay?,
  description?}], open, done}. due in ms since 1970, allDay for a day without a time. done: true or false answers
  only those items.
- addItem {list?, text, due?, description?} (changes the list, list.addItem): {ok: true, list, item}. One item
  per call. A text that is on the list and not done is not added twice: the answer then carries existed: true.
  due: ms since 1970 or ISO 8601 text, YYYY-MM-DD for a day.
- updateItem {list?, id, text?, due?, description?, done?} (changes the list, list.updateItem): changes the item
  with this id (from getItems). text is the new text. due: null removes the due date, done: false puts a done
  item back on the list.
- completeItem {list?, id | text} (changes the list, list.completeItem): ticks the item off; it stays on the
  list as done. text names the item without case, and a part of it is enough when only one item fits.
- removeItem {list?, id | text} (deletes, list.removeItem): takes the item off the list for good. {list?, done:
  true} takes off every item that is done.
  Errors of these commands: NOT_FOUND (no such list or item, with candidates), AMBIGUOUS (several items fit, with
  candidates), BAD_REQUEST.

Writing a card:
- The cards are the ones of the Home Assistant Lovelace UI (type: entities, tile, thermostat, light, gauge,
  history-graph, picture-elements, grid, vertical-stack, ...), written as JSON here, as YAML in the UI.
- Take the entity_ids from getEntities and nothing else: an ID that this adapter does not serve stays an empty
  card. setDashboardConfig answers unknownEntities for exactly that.
- A view needs no path; a card needs at least its ${'`type`'}. ${'`title`'} of a view is the name of its tab.

How to talk to the user:
- Name entities by their friendly name and say which room they are in, not by their entity_id.
- The UI of the user is theirs: setDashboardConfig, show, hide, ask and send change what they see. Only on their explicit
  request, and for setDashboardConfig show what the dashboard will look like (views and cards) first. The
  configuration that was stored before is gone - read it with getDashboardConfig and keep it, so a change can be
  taken back.
- "I bought the milk" is completeItem, not removeItem: removeItem deletes, so only when the user asks to
  delete or to tidy up the list. Say which list an item went to when there are several.
- A device that is missing in getEntities is usually not detected by the type-detector or not enabled for this
  instance: that is a question for the settings of the instance, not for a card.`;

/**
 * The answer of the `help` message.
 */
export function agentHelp(): { help: string; commands: AgentCommand[] } {
    return { help: HELP, commands: AGENT_COMMANDS };
}

/**
 * The answer for a message this adapter does not know. Rule 4 of the shared catalog: every message with a
 * callback gets an answer, also an unknown one - without it the caller waits for its whole timeout.
 *
 * @param command the command that was sent
 */
export function unknownCommand(command: string): { error: string; reason: string; commands: string[] } {
    return {
        error: `Unknown command: ${command}`,
        reason: 'NOT_SUPPORTED',
        commands: AGENT_COMMANDS.map(c => c.command),
    };
}

/**
 * A text of the message as a trimmed string, '' for anything else.
 *
 * @param value the value from the message
 */
function textOf(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

/**
 * Whether a name fits what was asked for: the same without case, or contained in it.
 *
 * @param value the name of the thing
 * @param wanted what was asked for, already lower case
 */
function nameFits(value: string | undefined | null, wanted: string): boolean {
    return !!value && value.toLowerCase().includes(wanted);
}

/**
 * The ioBroker state behind a STATE or ATTRIBUTE: one ID, or `getId / setId` when they differ.
 *
 * @param ids the descriptor with its optional getId / setId
 */
function idsOf(ids: { getId?: string; setId?: string } | undefined): string {
    if (!ids) {
        return '';
    }
    if (ids.getId && ids.setId && ids.getId !== ids.setId) {
        return `${ids.getId} / ${ids.setId}`;
    }
    return ids.getId || ids.setId || '';
}

/**
 * One entity as `getEntities` reports it.
 *
 * @param entity the internal entity
 * @param withAttributes whether the attributes and their ioBroker states are included
 */
function entityInfo(entity: InternalEntity, withAttributes: boolean): AgentEntityInfo {
    const context = entity.context || {};
    const attributes = entity.attributes || {};
    const info: AgentEntityInfo = {
        id: entity.entity_id,
        name: typeof attributes.friendly_name === 'string' ? attributes.friendly_name : entity.entity_id,
        domain: entity.entity_id.split('.')[0],
        state: entity.state,
        manual: !!entity.isManual,
    };
    if (context.room) {
        info.room = context.room;
    }
    if (context.func) {
        info.function = context.func;
    }
    if (typeof attributes.device_class === 'string') {
        info.deviceClass = attributes.device_class;
    }
    if (typeof attributes.unit_of_measurement === 'string') {
        info.unit = attributes.unit_of_measurement;
    }
    const stateIds = idsOf(context.STATE);
    if (stateIds) {
        info.iobId = stateIds;
    }
    if (context.deviceId) {
        info.device = context.deviceId;
    }
    if (context.iobType) {
        info.iobType = context.iobType;
    }
    if (withAttributes) {
        const list: Record<string, string> = {};
        for (const attribute of context.ATTRIBUTES || []) {
            list[attribute.attribute] = idsOf(attribute);
        }
        for (const [key, value] of Object.entries(attributes)) {
            if (!(key in list)) {
                list[key] = typeof value === 'string' ? value : JSON.stringify(value);
            }
        }
        info.attributes = list;
    }
    return info;
}

/**
 * Whether an entity is built from the given ioBroker state: its main state, one of its attributes or the
 * object it belongs to. So an agent can ask "which entity is this datapoint?" with an ID from the objects.
 *
 * @param entity the internal entity
 * @param iobId the ioBroker state ID that was asked for
 */
function usesIobId(entity: InternalEntity, iobId: string): boolean {
    const context = entity.context || {};
    if (context.id === iobId || context.deviceId === iobId) {
        return true;
    }
    if (context.STATE?.getId === iobId || context.STATE?.setId === iobId) {
        return true;
    }
    return (context.ATTRIBUTES || []).some(a => a.getId === iobId || a.setId === iobId);
}

/**
 * The entities of the UI, filtered as the message asks. `domains` counts every entity that passed the
 * filters, also the ones `limit` cut away, so one call tells an agent what the house has.
 *
 * @param message the message of the sendTo
 * @param entities every live entity, as the server keeps them
 */
export function agentGetEntities(
    message: unknown,
    entities: unknown[],
): {
    entities: AgentEntityInfo[];
    total: number;
    returned: number;
    offset: number;
    domains: Record<string, number>;
} {
    const params = (message && typeof message === 'object' ? message : {}) as Record<string, unknown>;
    const search = textOf(params.search).toLowerCase();
    const domain = textOf(params.domain).toLowerCase();
    const room = textOf(params.room).toLowerCase();
    const func = textOf(params.function).toLowerCase();
    const iobId = textOf(params.id);
    const withAttributes = params.attributes === true;
    const limit = Math.min(
        MAX_ENTITIES,
        Math.max(1, typeof params.limit === 'number' && params.limit > 0 ? Math.floor(params.limit) : DEFAULT_ENTITIES),
    );
    const offset = Math.max(0, typeof params.offset === 'number' ? Math.floor(params.offset) : 0);

    const matching: InternalEntity[] = [];
    const domains: Record<string, number> = {};
    for (const candidate of entities as InternalEntity[]) {
        if (!candidate?.entity_id) {
            continue;
        }
        const entityDomain = candidate.entity_id.split('.')[0];
        if (domain && entityDomain !== domain) {
            continue;
        }
        if (room && !nameFits(candidate.context?.room, room)) {
            continue;
        }
        if (func && !nameFits(candidate.context?.func, func)) {
            continue;
        }
        if (iobId && !usesIobId(candidate, iobId)) {
            continue;
        }
        if (search) {
            const name =
                typeof candidate.attributes?.friendly_name === 'string' ? candidate.attributes.friendly_name : '';
            const haystack = `${candidate.entity_id} ${name} ${candidate.context?.id || ''}`.toLowerCase();
            if (!haystack.includes(search)) {
                continue;
            }
        }
        matching.push(candidate);
        domains[entityDomain] = (domains[entityDomain] || 0) + 1;
    }
    matching.sort((a, b) => a.entity_id.localeCompare(b.entity_id));
    const page = matching.slice(offset, offset + limit);
    return {
        entities: page.map(entity => entityInfo(entity, withAttributes)),
        total: matching.length,
        returned: page.length,
        offset,
        domains,
    };
}

/** The keys of a card that hold nested cards, so the count below reaches them. */
const NESTED_CARD_KEYS = ['cards', 'sections', 'elements', 'card'];

/**
 * How many cards a view has, nested ones (stacks, sections, picture elements) included.
 *
 * @param node a view, a card or one of their values
 */
function countCards(node: unknown): number {
    if (Array.isArray(node)) {
        return node.reduce<number>((sum, value) => sum + countCards(value), 0);
    }
    if (!node || typeof node !== 'object') {
        return 0;
    }
    const card = node as Record<string, unknown>;
    let count = card.type !== undefined ? 1 : 0;
    for (const key of NESTED_CARD_KEYS) {
        count += countCards(card[key]);
    }
    return count;
}

/**
 * Every dashboard with its views, so an agent can pick the one to change.
 *
 * @param dashboards the dashboards with their stored configurations
 */
export function agentGetDashboards(dashboards: AgentDashboard[]): {
    dashboards: {
        id: string;
        name: string;
        main: boolean;
        views: { path?: string; title?: string; cards: number; badges: number }[];
    }[];
} {
    return {
        dashboards: dashboards.map(dashboard => {
            const config = (dashboard.config || {}) as { views?: unknown };
            const views = Array.isArray(config.views) ? config.views : [];
            return {
                id: dashboard.id,
                name: dashboard.name,
                main: dashboard.main,
                views: views.map(raw => {
                    const view = (raw || {}) as Record<string, unknown>;
                    const info: { path?: string; title?: string; cards: number; badges: number } = {
                        cards: countCards(view.cards) + countCards(view.sections),
                        badges: Array.isArray(view.badges) ? view.badges.length : 0,
                    };
                    if (typeof view.path === 'string') {
                        info.path = view.path;
                    }
                    if (typeof view.title === 'string') {
                        info.title = view.title;
                    }
                    return info;
                }),
            };
        }),
    };
}

/**
 * The dashboard a message asks for, the main one without a `dashboard`.
 *
 * @param message the message of the sendTo
 * @param dashboards the dashboards with their stored configurations
 */
function dashboardOf(message: unknown, dashboards: AgentDashboard[]): AgentDashboard | undefined {
    const params = (message && typeof message === 'object' ? message : {}) as Record<string, unknown>;
    const wanted = textOf(params.dashboard);
    if (!wanted) {
        return dashboards.find(d => d.main) || dashboards[0];
    }
    const lower = wanted.toLowerCase();
    return (
        dashboards.find(d => d.id === wanted) ||
        dashboards.find(d => d.id.toLowerCase() === lower || d.name.toLowerCase() === lower)
    );
}

/**
 * The stored configuration of one dashboard.
 *
 * @param message the message of the sendTo
 * @param dashboards the dashboards with their stored configurations
 */
export function agentGetDashboardConfig(
    message: unknown,
    dashboards: AgentDashboard[],
): { dashboard: string; name: string; config: unknown } | { error: string; reason: string; candidates: string[] } {
    const dashboard = dashboardOf(message, dashboards);
    if (!dashboard) {
        return {
            error: 'No such dashboard',
            reason: 'NOT_FOUND',
            candidates: dashboards.map(d => d.id),
        };
    }
    return { dashboard: dashboard.id, name: dashboard.name, config: dashboard.config || { views: [] } };
}

/**
 * Stores the configuration of a dashboard, after checking that it is one. Answers how many views and cards
 * were stored and which entity_ids of the configuration the adapter does not serve - a card with one of those
 * stays empty, and an agent that wrote it can correct itself.
 *
 * @param message the message of the sendTo
 * @param context what the server offers
 */
export async function agentSetDashboardConfig(
    message: unknown,
    context: AgentContext,
): Promise<
    | { ok: true; dashboard: string; views: number; cards: number; unknownEntities: string[] }
    | { error: string; reason: string; candidates?: string[] }
> {
    const params = (message && typeof message === 'object' ? message : {}) as Record<string, unknown>;
    const config = params.config;
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
        return { error: 'config must be the whole dashboard configuration, {views: [...]}', reason: 'BAD_REQUEST' };
    }
    const views = (config as { views?: unknown }).views;
    if (!Array.isArray(views)) {
        return { error: 'config.views must be an array of views', reason: 'BAD_REQUEST' };
    }
    if (views.some(view => !view || typeof view !== 'object' || Array.isArray(view))) {
        return { error: 'every view must be an object', reason: 'BAD_REQUEST' };
    }
    const dashboards = context.dashboards();
    const dashboard = dashboardOf(message, dashboards);
    if (!dashboard) {
        return { error: 'No such dashboard', reason: 'NOT_FOUND', candidates: dashboards.map(d => d.id) };
    }

    const known = new Set<string>();
    for (const entity of context.entities() as InternalEntity[]) {
        if (entity?.entity_id) {
            known.add(entity.entity_id);
        }
    }
    // Only what a field for an entity names, as the system health reads a dashboard: the name of a service
    // (`light.turn_on`) or of a file (`light.png`) is no entity an agent has to correct.
    const named = new Set<string>();
    collectNamedEntityIds(config, named);
    const missing = [...named].filter(id => !known.has(id));

    await context.setDashboardConfig(config, dashboard.id);
    return {
        ok: true,
        dashboard: dashboard.id,
        views: views.length,
        cards: countCards(views),
        unknownEntities: missing.sort(),
    };
}

/**
 * The custom cards installed in this instance. Their `type` in a card is `custom:<name>`; the name is the one
 * the card registers itself under, which is usually the file name without `.js`.
 *
 * @param context what the server offers
 */
export async function agentGetCardTypes(
    context: AgentContext,
): Promise<{ cards: { type: string; file: string; version?: string }[] }> {
    const entries = await context.listCards();
    return {
        cards: entries
            .filter(entry => !entry.isDir && entry.file.endsWith('.js'))
            .map(entry => ({
                type: `custom:${entry.file.replace(/\.js$/, '')}`,
                file: entry.file,
                ...(entry.version ? { version: entry.version } : {}),
            }))
            .sort((a, b) => a.type.localeCompare(b.type)),
    };
}
