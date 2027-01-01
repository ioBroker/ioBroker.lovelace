import { randomBytes } from 'node:crypto';

const WS_OPEN = 1; // WebSocket.OPEN

/** How many action calls the "Action history" of the tools keeps. They are kept in memory only. */
const MAX_ACTION_CALLS = 500;
/** Service data nobody should read back in a list: the code of an alarm panel or a lock */
const SECRET_SERVICE_DATA = ['code'];

/** An action (service) the frontend called, as `logbook/get_action_calls` reports it */
interface ActionCall {
    /** when it was called, in seconds */
    when: number;
    domain: string;
    service: string;
    /** the data of the call, with its targets (`entity_id`, `device_id`, `area_id`, ...) */
    service_data: Record<string, unknown>;
    context_id: string;
    context_user_id: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const entityDataSingleton = require('../../../lib/dataSingleton') as {
    entityId2Entity: Record<string, EntityLike>;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { iobState2EntityState } = require('../converters/genericConverter') as {
    iobState2EntityState: (entity: EntityLike, val: unknown) => unknown;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getHistoryGated, boundHistoryCount } = require('../historyGate') as {
    getHistoryGated: (
        adapter: { sendToAsync(instance: string, command: string, message: unknown): Promise<unknown> },
        instance: string,
        message: unknown,
    ) => Promise<unknown>;
    boundHistoryCount: (configured: number | undefined) => number;
};

interface EntityLike {
    entity_id: string;
    context: {
        STATE: {
            getId?: string;
            setId?: string;
            historyParser?: (id: string, val: unknown) => unknown;
        };
        ATTRIBUTES?: unknown[];
    };
}

interface WsClient {
    send(data: string): void;
    readyState: number;
    _subscribes: Record<string, unknown>;
    logbook?: LogbookSubscription[];
}

interface WsServer {
    clients: Set<WsClient>;
}

interface LogbookSubscription {
    id: number;
    idsToWatch: { iobStateId: string; entity: EntityLike; lastState?: string }[];
}

type AdapterWithConfig = ioBroker.Adapter & {
    config: {
        history?: string;
        historyMaxCount?: number;
    };
    lang: string;
};

/**
 * The adapter instance behind the `from` of an ioBroker state, e.g. `hm-rpc.0`.
 *
 * @param from - what the state carries as its origin, e.g. `system.adapter.hm-rpc.0`
 * @returns the instance, or undefined when there is none
 */
function adapterOfState(from: string | undefined): string | undefined {
    if (!from) {
        return undefined;
    }
    return from.startsWith('system.adapter.') ? from.substring('system.adapter.'.length) : from;
}

/**
 * Logbook module - kind of "history" for the frontend.
 */
class LogbookModule {
    private adapter: AdapterWithConfig;
    private getUsedEntityIDs: () => string[];
    private resolveUser?: (ws: unknown) => string | undefined;
    /** the actions called since the adapter started, oldest first */
    private actionCalls: ActionCall[] = [];

    /**
     * Create a new logbook module.
     *
     * @param options - options object with adapter and getUsedEntityIDs function
     * @param options.adapter - ioBroker adapter instance
     * @param options.getUsedEntityIDs - function returning all currently used HA entity ids
     * @param options.resolveUser - the id of the user a connection belongs to
     */
    constructor(options: {
        adapter: AdapterWithConfig;
        getUsedEntityIDs: () => string[];
        resolveUser?: (ws: unknown) => string | undefined;
    }) {
        this.adapter = options.adapter;
        this.getUsedEntityIDs = options.getUsedEntityIDs;
        this.resolveUser = options.resolveUser;
    }

    /**
     * Note an action the frontend calls, for the "Action history" of the tools. It is not handled
     * here, so the answer is always false.
     *
     * @param ws - websocket connection the call came in on
     * @param data - the `call_service` message
     */
    processServiceCall(ws: unknown, data: Record<string, unknown>): boolean {
        if (typeof data.domain !== 'string' || typeof data.service !== 'string') {
            return false;
        }
        let serviceData: Record<string, unknown> = {};
        try {
            // A copy, with the targets where Home Assistant puts them: the server changes the message
            // while it handles the call.
            serviceData = JSON.parse(
                JSON.stringify({ ...(data.service_data as object), ...(data.target as object) }),
            ) as Record<string, unknown>;
        } catch {
            // not worth failing the call for: it is listed without its data
        }
        for (const key of SECRET_SERVICE_DATA) {
            if (key in serviceData) {
                serviceData[key] = '***';
            }
        }
        let user: string | undefined;
        try {
            user = this.resolveUser?.(ws);
        } catch {
            // a connection without a known user
        }
        this.actionCalls.push({
            when: Date.now() / 1000,
            domain: data.domain,
            service: data.service,
            service_data: serviceData,
            context_id: randomBytes(16).toString('hex'),
            context_user_id: user ?? null,
        });
        if (this.actionCalls.length > MAX_ACTION_CALLS) {
            this.actionCalls.shift();
        }
        return false;
    }

    /**
     * Render an ioBroker state value to the HA logbook state string for an entity.
     *
     * @param entity - the entity the state belongs to
     * @param val - the ioBroker state value
     */
    private renderState(entity: EntityLike, val: unknown): string {
        return typeof entity.context.STATE.historyParser === 'function'
            ? String(entity.context.STATE.historyParser(entity.context.STATE.getId || '', val))
            : String(iobState2EntityState(entity, val));
    }

    /**
     * Send a logbook response to the frontend.
     *
     * @param ws - websocket client to send to
     * @param id - subscription message id
     * @param startTime - start timestamp in milliseconds
     * @param endTime - end timestamp in milliseconds
     * @param results - array of entity+state pairs to include in the response
     * @param partial - whether this is a partial response (more to follow)
     */
    sendLogbookResponse(
        ws: WsClient,
        id: unknown,
        startTime?: number,
        endTime?: number,
        results: { entity: EntityLike; state: ioBroker.State }[] = [],
        partial = false,
    ): void {
        const message: Record<string, unknown> = {
            id: Number(id),
            type: 'event',
            event: {
                events: [],
            },
        };
        const event = message.event as Record<string, unknown>;
        if (startTime) {
            event.start_time = startTime / 1000;
        }
        if (endTime) {
            event.end_time = endTime / 1000;
        }
        if (partial) {
            event.partial = true;
        }

        const events = event.events as Record<string, unknown>[];
        for (const result of results) {
            const entry: Record<string, unknown> = {
                when: result.state.ts / 1000,
                state: this.renderState(result.entity, result.state.val),
                entity_id: result.entity.entity_id,
            };
            // Both are handed over, and the frontend picks: it resolves a context_user_id through
            // the user list and falls back to the context_name as the integration behind the change.
            // So a change a user made in the dashboard names the user, one an adapter made names the
            // adapter - no setting needed to choose. No context_domain is sent: the frontend would
            // look for a brand logo of it on the Home Assistant servers.
            const user = (result.state as unknown as Record<string, unknown>).user;
            if (user) {
                entry.context_user_id = user;
            }
            const adapter = adapterOfState(result.state.from);
            if (adapter) {
                entry.context_name = adapter;
            }
            events.push(entry);
        }
        events.sort((a, b) => (a.when as number) - (b.when as number));
        // Drop consecutive duplicate states per entity. A history backend may re-log unchanged values
        // (e.g. InfluxDB "still record the same values"), which would otherwise produce a logbook entry
        // for every relog. Tracking the last state per entity over the time-sorted list removes those.
        const lastStatePerEntity: Record<string, unknown> = {};
        event.events = events.filter(ev => {
            const key = ev.entity_id as string;
            if (lastStatePerEntity[key] === ev.state) {
                return false;
            }
            lastStatePerEntity[key] = ev.state;
            return true;
        });
        ws.send(JSON.stringify(message));
    }

    /**
     * Process a message from the frontend.
     *
     * @param ws - websocket connection to the client
     * @param message - the message from the frontend
     */
    async processMessage(ws: WsClient, message: Record<string, unknown>): Promise<boolean> {
        if (message.type === 'logbook/event_stream') {
            try {
                ws.send(JSON.stringify({ id: Number(message.id), type: 'result', success: true, result: null }));
                ws._subscribes.logbook = ws._subscribes.logbook || [];

                const startTime = new Date(message.start_time as string).getTime();
                const endTime = new Date(message.end_time as string).getTime();
                const entityIds = (message.entity_ids as string[]) || this.getUsedEntityIDs();
                this.adapter.log.debug(`Logbook subscription ${String(message.id)} for ${JSON.stringify(entityIds)}`);

                // A request that lies (partly) in the future or has an invalid/empty range has no
                // history to return. Querying getHistory with start >= end can hang the history
                // adapter (no callback), so Promise.all never resolves and the frontend spins
                // forever -> answer with an empty, completed stream right away.
                const queryEnd = Math.min(Date.now(), endTime);
                if (Number.isNaN(startTime) || Number.isNaN(queryEnd) || startTime >= queryEnd) {
                    this.sendLogbookResponse(ws, message.id, startTime, endTime, [], true);
                    this.adapter.setTimeout(
                        () => this.sendLogbookResponse(ws, message.id, startTime, endTime, []),
                        300,
                    );
                    return true;
                }

                if (!this.adapter.config.history) {
                    this.adapter.log.warn(`History instance is not selected in the settings -> logbook won't work`);
                    this.sendLogbookResponse(ws, message.id, startTime, endTime, []);
                    return true;
                }

                const idsToWatch: { iobStateId: string; entity: EntityLike; lastState?: string }[] = [];
                const promises: Promise<void>[] = [];
                const results: { entity: EntityLike; state: ioBroker.State }[] = [];
                const options = {
                    start: startTime,
                    end: queryEnd,
                    count: boundHistoryCount(this.adapter.config.historyMaxCount),
                    aggregate: 'onchange',
                    from: true,
                    returnNewestEntries: true,
                    ack: true,
                    user: true,
                };

                for (const entityId of entityIds) {
                    const entity = entityDataSingleton.entityId2Entity[entityId];
                    if (entity) {
                        if (entity.context && entity.context.STATE) {
                            const id = entity.context.STATE.getId || entity.context.STATE.setId;
                            if (id) {
                                idsToWatch.push({ iobStateId: id, entity });
                                promises.push(
                                    getHistoryGated(this.adapter, this.adapter.config.history, {
                                        id,
                                        options,
                                    }).then(stateResult => {
                                        for (const state of (stateResult as { result: ioBroker.State[] }).result) {
                                            if (state !== null) {
                                                results.push({ entity, state });
                                            }
                                        }
                                    }),
                                );
                            }
                        }
                    } else {
                        this.adapter.log.warn(`Unknown entity id ${entityId}`);
                    }
                }

                await Promise.all(promises);
                // Seed each watched id with the newest state shown, so a following live relog of the
                // same value is recognized as a duplicate and not added to the logbook.
                for (const entry of idsToWatch) {
                    let newest: ioBroker.State | undefined;
                    for (const r of results) {
                        if (r.entity.entity_id === entry.entity.entity_id && (!newest || r.state.ts > newest.ts)) {
                            newest = r.state;
                        }
                    }
                    if (newest) {
                        entry.lastState = this.renderState(entry.entity, newest.val);
                    }
                }
                this.sendLogbookResponse(ws, message.id, startTime, endTime, results, true);
                this.adapter.setTimeout(() => this.sendLogbookResponse(ws, message.id, startTime, endTime, []), 300);

                const logbookSubs = ws._subscribes.logbook as LogbookSubscription[];
                const subscription = logbookSubs.find(entry => entry.id === Number(message.id));
                if (subscription) {
                    subscription.idsToWatch = subscription.idsToWatch.concat(idsToWatch);
                } else {
                    logbookSubs.push({
                        id: Number(message.id),
                        idsToWatch,
                    });
                }
            } catch (e) {
                this.adapter.log.error(`Could not create logbook answer: ${(e as Error).stack}`);
                this.sendLogbookResponse(ws, message.id, undefined, undefined, []);
            }
            return true;
        } else if (message.type === 'logbook/get_action_calls') {
            // Tools -> Action history. An invalid time compares false, so it does not limit the list.
            const start = new Date(message.start_time as string).getTime() / 1000;
            const end = new Date(message.end_time as string).getTime() / 1000;
            const calls = this.actionCalls.filter(call => !(call.when < start) && !(call.when > end));
            ws.send(JSON.stringify({ id: message.id, type: 'result', success: true, result: calls }));
            return true;
        } else if (message.type === 'trace/contexts') {
            ws.send(JSON.stringify({ id: message.id, type: 'result', success: true, result: {} }));
            return true;
        }
        return false;
    }

    /**
     * Handle state changes. Check if they need to be added to the logbook.
     *
     * @param id - ioBroker state id that changed
     * @param state - the new state value
     * @param websocketServer - websocket server to iterate connected clients
     */
    onStateChange(id: string, state: ioBroker.State | null | undefined, websocketServer: WsServer): void {
        if (state) {
            if (websocketServer) {
                for (const client of websocketServer.clients) {
                    if (client._subscribes.logbook && client.readyState === WS_OPEN) {
                        for (const subscription of client._subscribes.logbook as LogbookSubscription[]) {
                            const idAndEntity = subscription.idsToWatch.find(entry => id === entry.iobStateId);
                            if (idAndEntity) {
                                // Skip unchanged repeats (e.g. a backend re-logging the same value) so they
                                // do not pile up as identical logbook entries.
                                const rendered = this.renderState(idAndEntity.entity, state.val);
                                if (idAndEntity.lastState === rendered) {
                                    continue;
                                }
                                idAndEntity.lastState = rendered;
                                this.sendLogbookResponse(client, subscription.id, undefined, undefined, [
                                    { state, entity: idAndEntity.entity },
                                ]);
                            }
                        }
                    }
                }
            }
        }
    }
}

export = LogbookModule;
