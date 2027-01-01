const WS_OPEN = 1; // WebSocket.OPEN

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

interface EntityAttribute {
    attribute: string;
    getId?: string;
    setId?: string;
    historyParser?: (id: string, val: unknown) => unknown;
}

interface EntityLike {
    entity_id: string;
    state?: unknown;
    attributes: Record<string, unknown>;
    context: {
        STATE: {
            getId?: string;
            setId?: string;
            historyParser?: (id: string, val: unknown) => unknown;
        };
        ATTRIBUTES?: EntityAttribute[];
    };
}

interface EntityData {
    entityId2Entity: Record<string, EntityLike>;
    iobID2entity: Record<string, EntityLike[]>;
}

interface HistoryParameters {
    entityIds: string[];
    startTime: number;
    minimalResponse?: boolean;
    significantChangesOnly?: boolean;
    noAttributes?: boolean;
    id: number;
}

interface HistoryEntry {
    s?: unknown;
    a?: Record<string, unknown>;
    lc?: number;
    lu?: number;
}

interface WsClient {
    send(data: string): void;
    readyState: number;
    _subscribes: Record<string, unknown>;
    __auth?: { username?: string };
}

interface WsServer {
    clients: Set<WsClient>;
}

type AdapterWithConfig = ioBroker.Adapter & {
    config: {
        history?: string;
        historyMaxCount?: number;
    };
};

type PersonModuleInterface = {
    getUserIDFromName(name: string | undefined): string;
};

function applyHistoryTimestamps(entry: HistoryEntry, state: { ts?: number; lc?: number }): void {
    let lu = state.ts ?? Date.now();
    let lc = state.lc ?? state.ts ?? Date.now();
    if (isNaN(new Date(lc).getTime())) {
        lc = Date.now();
    }
    if (isNaN(new Date(lu).getTime())) {
        lu = Date.now();
    }
    const entryLc = entry.lc ?? 0;
    const entryLu = entry.lu ?? 0;
    if (lc / 1000 > entryLc || isNaN(entryLc) || new Date(entryLc * 1000).toString() === 'Invalid Date') {
        entry.lc = lc / 1000;
    }
    if (lu / 1000 > entryLu || isNaN(entryLu) || new Date(entryLu * 1000).toString() === 'Invalid Date') {
        entry.lu = lu / 1000;
    }
}

/**
 * Get history from history instances.
 *
 * @param adapter - ioBroker adapter instance
 * @param entities - list of entities or entity ids to get history for
 * @param start - start timestamp in milliseconds
 * @param end - end timestamp in milliseconds
 * @param noAttributes - whether to omit attributes from the result
 * @param user - ioBroker user id for access control
 */
async function getHistory(
    adapter: AdapterWithConfig,
    entities: (EntityLike | string)[],
    start: number,
    end: number,
    noAttributes: boolean | undefined,
    user: string,
): Promise<Record<string, HistoryEntry[]>> {
    const totalResult: Record<string, HistoryEntry[]> = {};
    if (!adapter.config.history) {
        adapter.log.warn(`History instance is not selected in the settings`);
    } else {
        for (const entity of entities) {
            if (typeof entity === 'object') {
                const id = entity.context.STATE.getId || entity.context.STATE.setId;
                try {
                    let stateResult: { result: ioBroker.State[] };
                    const options = {
                        start,
                        end,
                        count: boundHistoryCount(adapter.config.historyMaxCount),
                        aggregate: 'onchange',
                        user,
                    };
                    if (id) {
                        stateResult = (await getHistoryGated(adapter, adapter.config.history, {
                            id,
                            options,
                        })) as { result: ioBroker.State[] };
                    } else {
                        stateResult = { result: [] };
                    }

                    const attributesResult: Record<string, { result: (ioBroker.State & { used?: boolean })[] }> = {};
                    if (!noAttributes && entity.context.ATTRIBUTES) {
                        for (const attribute of entity.context.ATTRIBUTES) {
                            const attrId = attribute.getId || attribute.setId;
                            if (attrId) {
                                attributesResult[attribute.attribute] = (await getHistoryGated(
                                    adapter,
                                    adapter.config.history,
                                    { id: attrId, options },
                                )) as { result: (ioBroker.State & { used?: boolean })[] };
                            } else {
                                attributesResult[attribute.attribute] = { result: [] };
                            }
                        }
                    }

                    const getAttributeValues = (
                        state: ioBroker.State,
                        attrResult: typeof attributesResult,
                        attributesUsed: string[] = [],
                        attributeValues: Record<string, unknown> = {},
                    ): Record<string, unknown> => {
                        const ts = state.ts;
                        if (entity.context.ATTRIBUTES) {
                            for (const attribute of entity.context.ATTRIBUTES) {
                                if (attributesUsed.indexOf(attribute.attribute) >= 0) {
                                    continue;
                                }
                                let found = false;
                                let best: (ioBroker.State & { used?: boolean }) | null = null;
                                let bestDiff = 10000;
                                const results = attrResult[attribute.attribute]?.result || [];
                                for (const result of results) {
                                    if (result.val !== null) {
                                        const diff = Math.abs(result.ts - ts);
                                        if (diff < bestDiff) {
                                            best = result;
                                            bestDiff = diff;
                                            found = true;
                                        }
                                    }
                                }
                                if (found && best) {
                                    attributeValues[attribute.attribute] =
                                        typeof attribute.historyParser === 'function'
                                            ? attribute.historyParser(id!, best.val)
                                            : best.val;
                                    best.used = true;
                                }
                            }
                        }
                        for (const key of Object.keys(entity.attributes)) {
                            if (
                                !entity.context.ATTRIBUTES ||
                                !entity.context.ATTRIBUTES.find(a => a.attribute === key)
                            ) {
                                attributeValues[key] = entity.attributes[key];
                            }
                        }
                        return attributeValues;
                    };

                    const historyPerEntity: HistoryEntry[] = [];
                    const attributesUsed: string[] = [];
                    for (const e of stateResult.result) {
                        const result: HistoryEntry = {
                            s:
                                typeof entity.context.STATE.historyParser === 'function'
                                    ? String(entity.context.STATE.historyParser(id!, e.val))
                                    : iobState2EntityState(entity, e.val),
                            a: noAttributes ? {} : getAttributeValues(e, attributesResult, attributesUsed),
                            lc: 1,
                            lu: 1,
                        };
                        applyHistoryTimestamps(result, e);
                        // Drop adjacent duplicate points (same state and attributes). Some history backends
                        // (e.g. InfluxDB with "still record the same values") re-log unchanged values at a
                        // fixed interval; those flat duplicates only clutter the graph. Keeping the first of
                        // a run is enough - its state extends to the next real change / end of the range.
                        const prev = historyPerEntity[historyPerEntity.length - 1];
                        if (prev && prev.s === result.s && JSON.stringify(prev.a) === JSON.stringify(result.a)) {
                            continue;
                        }
                        historyPerEntity.push(result);
                    }

                    if (!noAttributes && entity.context.ATTRIBUTES) {
                        for (const attribute of entity.context.ATTRIBUTES) {
                            attributesUsed.push(attribute.attribute);
                            const results = attributesResult[attribute.attribute]?.result || [];
                            for (const result of results) {
                                if (!result.used) {
                                    const attributeValues: Record<string, unknown> = {};
                                    attributeValues[attribute.attribute] =
                                        typeof attribute.historyParser === 'function'
                                            ? attribute.historyParser(id!, result.val)
                                            : result.val;
                                    result.used = true;
                                    const data: HistoryEntry = {
                                        lc: 1,
                                        lu: 1,
                                        a: noAttributes
                                            ? {}
                                            : getAttributeValues(
                                                  result,
                                                  attributesResult,
                                                  attributesUsed,
                                                  attributeValues,
                                              ),
                                    };
                                    applyHistoryTimestamps(data, result);
                                    historyPerEntity.push(data);
                                }
                            }
                        }
                    }

                    if (historyPerEntity.length === 0) {
                        historyPerEntity.push({
                            s: entity.state,
                            a: {},
                            lu: start / 1000,
                        });
                    }
                    totalResult[entity.entity_id] = historyPerEntity;
                } catch (e) {
                    adapter.log.warn(`Could not get history for ${entity.entity_id} - Error in request: ${String(e)}`);
                }
            } else {
                adapter.log.warn(`Cannot get history - Unknown entity: ${entity}`);
            }
        }
    }
    return totalResult;
}

/**
 * Send history response to the client that requested them.
 *
 * The wire format depends on how the frontend asked:
 * - `history/stream` is a subscription (`subscribeMessage`), so updates are pushed as
 *   `type: 'event'` messages carrying `{ states: ... }`.
 * - `history/history_during_period` is a one-shot command (`hass.callWS`), which expects a
 *   `type: 'result'` reply whose `result` is the bare `HistoryStates` map.
 *
 * Answering a one-shot command with an `event` makes home-assistant-js-websocket look up
 * `info.callback` on a command that only has `resolve`/`reject`, throwing
 * "TypeError: t.callback is not a function" in the frontend (see #722).
 *
 * @param ws - websocket client to send the response to
 * @param id - message id to include in the response
 * @param historyData - history data to send, or null to send empty arrays
 * @param parameters - the original history request parameters
 * @param asResult - true for a one-shot command reply, false for a subscription event
 */
function sendHistoryResponse(
    ws: WsClient,
    id: unknown,
    historyData: Record<string, HistoryEntry[]> | null,
    parameters: HistoryParameters,
    asResult = false,
): void {
    if (!historyData) {
        historyData = {};
        for (const entityId of parameters.entityIds) {
            historyData[entityId] = [];
        }
    }

    let startTime = parameters.startTime / 1000;
    let endTime = startTime;
    for (const stateArray of Object.values(historyData)) {
        for (const state of stateArray) {
            if (state.lu! < startTime) {
                startTime = state.lu!;
            }
            if (state.lu! > endTime) {
                endTime = state.lu!;
            }
            if (state.s === null || state.s === undefined) {
                state.s = 'unknown';
            }
            // The map widget reads `a.latitude`/`a.longitude` from every point and crashes on an
            // entry without `a` ("t.a is undefined"). Guarantee the field is always present.
            if (state.a === undefined) {
                state.a = {};
            }
        }
    }

    const response = asResult
        ? { id: Number(id), type: 'result', success: true, result: historyData }
        : {
              id: Number(id),
              type: 'event',
              event: { states: historyData },
              start_time: startTime,
              end_time: endTime,
          };
    ws.send(JSON.stringify(response));
}

/**
 * Convert state timestamp to ISOString.
 *
 * @param e - state object with timestamp fields
 * @param e.lu - last updated timestamp in seconds
 * @param e.lc - last changed timestamp in seconds
 */
function _convertStateTStoISOString(e: { lu?: number; lc?: number }): string {
    try {
        return new Date(((e.lu || e.lc) ?? 0) * 1000).toISOString();
    } catch {
        return new Date().toISOString();
    }
}

/**
 * History module to handle history requests.
 */
class HistoryModule {
    private adapter: AdapterWithConfig;
    private entityData: EntityData;
    private personModule: PersonModuleInterface;

    /**
     * Create a new history module.
     *
     * @param options - constructor options
     * @param options.adapter - ioBroker adapter instance
     * @param options.entityData - shared entity data singleton
     * @param options.personModule - person module for user id resolution
     */
    constructor(options: { adapter: AdapterWithConfig; entityData: EntityData; personModule: PersonModuleInterface }) {
        this.adapter = options.adapter;
        this.entityData = options.entityData;
        this.personModule = options.personModule;
    }

    /**
     * Process a request to the history api (legacy HTTP endpoint).
     *
     * @param req - HTTP request object
     * @param req.query - query parameters
     * @param req.params - route parameters (start date)
     * @param req._user - authenticated user name
     * @param res - HTTP response object
     * @param res.json - function to send JSON response
     */
    async processRequest(
        req: { query: Record<string, string | string[] | undefined>; params: Record<string, string>; _user?: string },
        res: { json(data: unknown): void; status(code: number): { json(data: unknown): void } },
    ): Promise<void> {
        // The parameter can be missing or given several times. Home Assistant refuses a request without
        // it the same way; here it used to end the adapter with an unhandled error.
        const filter = [req.query.filter_entity_id].flat().filter(Boolean).join(',');
        if (!filter) {
            res.status(400).json({ message: 'filter_entity_id is missing' });
            return;
        }
        const entityIDs = filter.split(',').map(id => id.trim());
        const entities: (EntityLike | string)[] = [];
        for (const id of entityIDs) {
            const entity = this.entityData.entityId2Entity[id];
            entities.push(entity || id);
        }

        const newResult = await getHistory(
            this.adapter,
            entities,
            new Date(req.params.start).getTime(),
            new Date(String(req.query.end_time)).getTime(),
            !!req.query.noAttributes,
            this.personModule.getUserIDFromName(req._user),
        );
        const oldResult = [];
        for (const [entity_id, states] of Object.entries(newResult)) {
            const entityResult = [];
            for (const state of states) {
                const ts = _convertStateTStoISOString(state);
                entityResult.push({
                    entity_id,
                    state: String(state.s),
                    last_changed: ts,
                    last_updated: ts,
                    attributes: state.a,
                });
            }
            oldResult.push(entityResult);
        }
        res.json(oldResult);
    }

    /**
     * Process a history message from the frontend.
     *
     * @param ws - websocket connection to the client
     * @param message - the message from the frontend
     */
    async processMessage(ws: WsClient, message: Record<string, unknown>): Promise<boolean> {
        if (message.type && (message.type as string).startsWith('history/')) {
            let parameters: HistoryParameters | undefined;
            // history_during_period is a one-shot hass.callWS command and must be answered with a
            // 'result', not with a subscription 'event' (see sendHistoryResponse / #722).
            const asResult = message.type === 'history/history_during_period';
            if (message.type === 'history/stream') {
                ws.send(JSON.stringify({ id: Number(message.id), type: 'result', success: true, result: null }));
                parameters = {
                    entityIds: message.entity_ids as string[],
                    startTime: new Date(message.start_time as string).getTime(),
                    minimalResponse: message.minimal_response as boolean,
                    significantChangesOnly: message.significant_changes_only as boolean,
                    noAttributes: message.no_attributes as boolean,
                    id: Number(message.id),
                };
                const historySubs = ws._subscribes as Record<string, HistoryParameters[]>;
                historySubs.history = historySubs.history || [];
                historySubs.history.push(parameters);
            } else if (message.type === 'history/history_during_period') {
                parameters = {
                    entityIds: message.entity_ids as string[],
                    startTime: new Date(message.start_time as string).getTime(),
                    minimalResponse: message.minimal_response as boolean,
                    significantChangesOnly: message.significant_changes_only as boolean,
                    noAttributes: message.no_attributes as boolean,
                    id: Number(message.id),
                };
            } else {
                this.adapter.log.warn(`Unknown history message type: ${message.type as string}`);
            }

            if (!parameters) {
                return true;
            }

            if (!this.adapter.config.history) {
                this.adapter.log.warn(`History instance is not selected in the settings -> history won't work`);
                sendHistoryResponse(ws, message.id, null, parameters, asResult);
                return true;
            }

            const entities: (EntityLike | string)[] = [];
            for (const id of parameters.entityIds) {
                const entity = this.entityData.entityId2Entity[id];
                entities.push(entity || id);
            }

            const historyData = await getHistory(
                this.adapter,
                entities,
                parameters.startTime,
                Date.now(),
                parameters.noAttributes,
                this.personModule.getUserIDFromName(ws.__auth?.username),
            );
            sendHistoryResponse(ws, message.id, historyData, parameters, asResult);
            return true;
        }
        return false;
    }

    /**
     * Process a state change and send it to subscribed history clients.
     *
     * @param id - ioBroker state id that changed
     * @param state - the new state value
     * @param websocketServer - websocket server to iterate connected clients
     */
    onStateChange(id: string, state: ioBroker.State | null | undefined, websocketServer: WsServer): void {
        if (state) {
            if (websocketServer) {
                for (const client of websocketServer.clients) {
                    const historySubs = client._subscribes as Record<string, HistoryParameters[]>;
                    if (historySubs.history && client.readyState === WS_OPEN) {
                        for (const parameters of historySubs.history) {
                            const states: Record<string, HistoryEntry[]> = {};
                            const entityIdsAffected = this.entityData.iobID2entity[id] || [];
                            for (const entity of entityIdsAffected) {
                                if (parameters.entityIds.includes(entity.entity_id)) {
                                    this.adapter.log.debug(
                                        `History subscription ${parameters.id} is for right entity, sending update.`,
                                    );
                                    if (id === entity.context.STATE.getId || id === entity.context.STATE.setId) {
                                        states[entity.entity_id] = [
                                            {
                                                s:
                                                    typeof entity.context.STATE.historyParser === 'function'
                                                        ? String(entity.context.STATE.historyParser(id, state?.val))
                                                        : iobState2EntityState(entity, state?.val),
                                                // Always include attributes. The map widget reads a.latitude/a.longitude
                                                // from every history point; an entry without `a` crashes it
                                                // ("t.a is undefined"). Carry the entity's current attributes so the
                                                // point stays usable (lat/lon), instead of just an empty object.
                                                a: parameters.noAttributes ? {} : { ...entity.attributes },
                                                lu: (state?.ts ? state.ts : Date.now()) / 1000,
                                            },
                                        ];
                                    } else if (!parameters.noAttributes && entity.context.ATTRIBUTES) {
                                        for (const attribute of entity.context.ATTRIBUTES) {
                                            if (id === attribute.getId || id === attribute.setId) {
                                                states[entity.entity_id] = states[entity.entity_id] || [
                                                    {
                                                        s: entity.state !== undefined ? entity.state : 'unknown',
                                                        lu: (state?.ts ? state.ts : Date.now()) / 1000,
                                                        a: {},
                                                    },
                                                ];
                                                states[entity.entity_id][0].a = states[entity.entity_id][0].a || {};
                                                states[entity.entity_id][0].a![attribute.attribute] =
                                                    typeof attribute.historyParser === 'function'
                                                        ? attribute.historyParser(id, state?.val)
                                                        : state?.val;
                                            }
                                        }
                                    }
                                }
                            }

                            if (Object.keys(states).length > 0) {
                                sendHistoryResponse(client, parameters.id, states, parameters);
                            }
                        }
                    }
                }
            }
        }
    }
}

export = HistoryModule;
