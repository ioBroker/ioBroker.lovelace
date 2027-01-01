// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getHistoryGated } = require('../historyGate') as {
    getHistoryGated: (
        adapter: { sendToAsync(instance: string, command: string, message: unknown): Promise<unknown> },
        instance: string,
        message: unknown,
    ) => Promise<unknown>;
};

interface EntityData {
    entities: EntityLike[];
    entityId2Entity: Record<string, EntityLike>;
}

interface EntityLike {
    entity_id?: string;
    context: {
        STATE: {
            getId?: string;
            setId?: string;
        };
    };
    attributes: {
        unit_of_measurement?: string;
        device_class?: string;
    };
}

/**
 * Map an ioBroker/HA device_class to a statistics unit_class (used for unit grouping/conversion in
 * the energy dashboard). Energy/volume classes are "sum" statistics; everything else has no class.
 *
 * @param deviceClass - HA device_class (e.g. 'energy', 'power')
 * @returns the unit_class or null
 */
function unitClassForDeviceClass(deviceClass: string | undefined): string | null {
    switch (deviceClass) {
        case 'energy':
        case 'energy_storage':
            return 'energy';
        case 'power':
            return 'power';
        case 'gas':
        case 'water':
        case 'volume':
        case 'volume_storage':
            return 'volume';
        default:
            return null;
    }
}

/**
 * Whether a statistic counts up (a meter in an energy or volume unit) instead of being measured. It decides
 * `has_sum`/`has_mean` in the metadata, which statistics a `statistic_type` filter keeps, and which types a
 * request that names none gets - so all three must agree.
 *
 * @param deviceClass - HA device_class of the entity behind the statistic
 * @returns true for a meter, false for a measurement
 */
function isSumStatistic(deviceClass: string | undefined): boolean {
    const unitClass = unitClassForDeviceClass(deviceClass);
    return unitClass === 'energy' || unitClass === 'volume';
}

/** Statistic types Home Assistant returns when a request names none, by kind of statistic. */
const SUM_STATISTIC_TYPES = ['change', 'state', 'sum'];
const MEAN_STATISTIC_TYPES = ['mean', 'min', 'max'];

/**
 * How much of the base unit one of these units is. The frontend asks for its statistics in a unit of
 * its choice (the energy dashboard wants kWh and kW) and expects the backend to convert - Home
 * Assistant's recorder does that from the statistic's own unit. Without it a meter in Wh is drawn as
 * if it counted kWh (#741).
 */
const UNIT_FACTORS: Record<string, Record<string, number>> = {
    // base: Wh
    energy: {
        Wh: 1,
        kWh: 1000,
        MWh: 1e6,
        GWh: 1e9,
        TWh: 1e12,
        mWh: 0.001,
        J: 1 / 3600,
        kJ: 1000 / 3600,
        MJ: 1e6 / 3600,
        GJ: 1e9 / 3600,
        cal: 4.184 / 3600,
        kcal: 4184 / 3600,
        Mcal: 4.184e6 / 3600,
        Gcal: 4.184e9 / 3600,
    },
    // base: W
    power: { mW: 0.001, W: 1, kW: 1000, MW: 1e6, GW: 1e9, TW: 1e12 },
    // base: L
    volume: {
        mL: 0.001,
        L: 1,
        'm³': 1000,
        'ft³': 28.316846592,
        CCF: 2831.6846592,
        gal: 3.785411784,
        'fl. oz.': 0.0295735295625,
    },
};

/**
 * Factor to get from one unit into another, or null when the pair is unknown (then nothing is
 * converted - a wrong factor would be worse than an unconverted value).
 *
 * @param unitClass - the unit class both units belong to
 * @param from - the unit of the statistic
 * @param to - the unit the frontend asked for
 */
function conversionFactor(unitClass: string | null, from: string | undefined, to: string | undefined): number | null {
    if (!unitClass || !from || !to || from === to) {
        return null;
    }
    const factors = UNIT_FACTORS[unitClass];
    const fromFactor = factors?.[from];
    const toFactor = factors?.[to];
    if (!fromFactor || !toFactor) {
        return null;
    }
    return fromFactor / toFactor;
}

/** One value of a price entity, as the costs are calculated with it. */
interface PricePoint {
    ts: number;
    val: number;
}

/** A single statistics bucket in the shape Home Assistant's recorder/statistics_during_period returns. */
interface StatValue {
    start: number;
    end: number;
    [field: string]: number | null;
}

interface ServerWithSendResponse {
    _sendResponse(ws: unknown, id: unknown, result?: unknown): void;
}

interface PersonModuleInterface {
    getUserIDFromName(name: string | undefined): string;
}

/** What the object of a state says about its statistics; undefined is "could not be read". */
interface StateInfo {
    type: string | undefined;
    recorded: boolean | undefined;
}

/** One problem of a statistic, as Home Assistant's recorder/validate_statistics tells it. */
interface StatisticsIssue {
    type: 'entity_not_recorded';
    data: { statistic_id: string };
}

/** How a cost statistic is calculated, as the energy module describes it. */
interface CostStatistic {
    sourceStatisticId: string;
    price?: number;
    priceEntityId?: string;
}

/**
 * Create statistics in the backend and send them to the frontend.
 */
class StatisticsRecorder {
    private server: ServerWithSendResponse;
    private adapter: ioBroker.Adapter & { config: Record<string, unknown> };
    private log: ioBroker.Logger;
    private personModule: PersonModuleInterface;
    private dataSingleton: EntityData;
    private getCostStatistic: (statisticId: string) => CostStatistic | undefined;
    private getCurrency: () => string;
    /** What the object of the state behind an entity says, cached for a short time (a dashboard reload asks again). */
    private stateInfos = new Map<string, StateInfo & { ts: number }>();

    /**
     * Constructor
     *
     * @param options - options
     * @param options.server - server for sending responses to clients
     * @param options.adapter - ioBroker adapter instance
     * @param options.log - ioBroker logger
     * @param options.personModule - person module for user id resolution
     * @param options.dataSingleton - shared entity data singleton
     * @param options.getCostStatistic - describes a cost statistic of the energy dashboard
     * @param options.getCurrency - the currency of the ioBroker installation
     */
    constructor(options: {
        server: ServerWithSendResponse;
        adapter: ioBroker.Adapter & { config: Record<string, unknown> };
        log: ioBroker.Logger;
        personModule: PersonModuleInterface;
        dataSingleton: EntityData;
        getCostStatistic?: (statisticId: string) => CostStatistic | undefined;
        getCurrency?: () => string;
    }) {
        this.server = options.server;
        this.adapter = options.adapter;
        this.log = options.log;
        this.personModule = options.personModule;
        this.dataSingleton = options.dataSingleton;
        this.getCostStatistic = options.getCostStatistic || ((): undefined => undefined);
        this.getCurrency = options.getCurrency || ((): string => 'EUR');
    }

    /**
     * Get history for entity.
     *
     * @param id - ioBroker state id to get history for
     * @param start - start timestamp in milliseconds
     * @param end - end timestamp in milliseconds
     * @param step - aggregation step size in milliseconds
     * @param aggregate - aggregation function (min, max, average, total, onchange)
     * @param user - ioBroker user id for access control
     */
    async getHistory(
        id: string,
        start: number,
        end: number,
        step: number,
        aggregate: string | undefined,
        user: string,
    ): Promise<unknown[]> {
        if (!this.adapter.config.history) {
            this.log.warn(`History instance is not selected in the settings`);
            return [];
        }
        if (!id) {
            return [];
        }
        const history = this.adapter.config.history as string;

        // Fetch one page [pageStart, pageEnd] of history.
        const fetchPage = async (pageStart: number, pageEnd: number): Promise<unknown[]> => {
            const count = Math.max(1, Math.ceil((pageEnd - pageStart) / step));
            const result = (await getHistoryGated(this.adapter, history, {
                id,
                options: { start: pageStart, end: pageEnd, step, count, aggregate, user },
            })) as Record<string, unknown> | undefined;
            if (result?.error) {
                const errText = typeof result.error === 'string' ? result.error : JSON.stringify(result.error);
                this.log.error(`Error getting history for ${id}: ${errText}`);
            }
            return (result?.result as unknown[]) || [];
        };

        // Page the request by time so a single getHistory response can never grow large enough to
        // blow the redis output buffer (ioBroker transfers a big sendTo reply via a state read with
        // GET; a multi-hundred-MB reply makes redis close the states connection -> "write ECONNRESET").
        const MAX_BUCKETS_PER_PAGE = 1000;
        const totalBuckets = Math.max(1, Math.ceil((end - start) / step));
        if (totalBuckets <= MAX_BUCKETS_PER_PAGE) {
            return fetchPage(start, end);
        }
        const out: unknown[] = [];
        const pageSpan = MAX_BUCKETS_PER_PAGE * step;
        for (let pageStart = start; pageStart < end; pageStart += pageSpan) {
            out.push(...(await fetchPage(pageStart, Math.min(end, pageStart + pageSpan))));
        }
        return out;
    }

    /**
     * Reads what the object of a state says about its statistics.
     *
     * @param id - ioBroker state id
     * @param fresh - read the object again instead of taking the cached answer
     * @returns the type of the state and whether the history instance logs it
     */
    private async _stateInfo(id: string, fresh = false): Promise<StateInfo> {
        const STATE_INFO_CACHE_MS = 60000;
        let cached = this.stateInfos.get(id);
        if (fresh || !cached || Date.now() - cached.ts > STATE_INFO_CACHE_MS) {
            let type: string | undefined;
            let recorded: boolean | undefined;
            try {
                const obj = await this.adapter.getForeignObjectAsync(id);
                type = obj?.common?.type;
                const history = this.adapter.config.history as string | undefined;
                recorded = !!history && obj?.common?.custom?.[history]?.enabled === true;
            } catch {
                // Unknown: do not hide the statistics, and do not call the state unrecorded.
            }
            cached = { type, recorded, ts: Date.now() };
            this.stateInfos.set(id, cached);
        }
        return cached;
    }

    /**
     * Whether statistics (mean/min/max/...) can be built for a state. Only numeric states have them;
     * InfluxDB, for example, rejects a mean over boolean or string values. Like Home Assistant, an
     * entity without statistics is simply left out of the result.
     *
     * @param id - ioBroker state id
     * @returns false when the object says the state is not a number
     */
    private async _hasStatistics(id: string): Promise<boolean> {
        const { type } = await this._stateInfo(id);
        return !type || type === 'number';
    }

    /**
     * What is wrong with the statistics (Tools -> Statistics). A statistic is offered for every entity
     * with a unit, but it only has data when the history instance logs the state of the entity. That
     * is the one problem to tell here: Home Assistant's "this entity is not recorded".
     *
     * @returns the problems by statistic id, in the shape of recorder/validate_statistics
     */
    private async _validateStatistics(): Promise<Record<string, StatisticsIssue[]>> {
        const issues: Record<string, StatisticsIssue[]> = {};
        await Promise.all(
            this.dataSingleton.entities.map(async entity => {
                const entityId = entity.entity_id;
                const id = entity.context?.STATE?.getId || entity.context?.STATE?.setId;
                if (!entityId || !id || !entity.attributes?.unit_of_measurement) {
                    return;
                }
                // The page is opened to see what changed: no cached answer here.
                const { type, recorded } = await this._stateInfo(id, true);
                if (recorded === false && (!type || type === 'number')) {
                    issues[entityId] = [{ type: 'entity_not_recorded', data: { statistic_id: entityId } }];
                }
            }),
        );
        return issues;
    }

    /**
     * Process message from the frontend.
     *
     * @param ws - websocket connection to the client
     * @param message - the message from the frontend
     */
    /**
     * The unit a price refers to.
     *
     * @param unitClass - unit class of the meter (energy or volume)
     * @param priceEntityId - entity holding the price, if the price is not a fixed one
     * @returns the unit, e.g. "kWh"; undefined when the meter is neither energy nor volume
     */
    private _priceUnit(unitClass: string | null, priceEntityId: string | undefined): string | undefined {
        const fallback = unitClass === 'energy' ? 'kWh' : unitClass === 'volume' ? 'm³' : undefined;
        if (!unitClass || !priceEntityId) {
            return fallback;
        }
        const priceUnit = String(
            this.dataSingleton.entityId2Entity[priceEntityId]?.attributes.unit_of_measurement ?? '',
        )
            .split('/')
            .pop();
        return priceUnit && UNIT_FACTORS[unitClass]?.[priceUnit] ? priceUnit : fallback;
    }

    /**
     * The values of a price entity over the requested range, oldest first.
     *
     * A price is rarely written often: a fixed tariff is logged once and never again, and plenty of
     * price states are not logged at all. In both cases the range holds no value, and the current
     * one is the only price there is - the one the user sees in the object and expects the costs to
     * be calculated with.
     *
     * @param priceEntityId - the entity holding the price
     * @param start - start of the requested range in milliseconds
     * @param end - end of the requested range in milliseconds
     * @param step - bucket size in milliseconds
     * @param user - ioBroker user id for access control
     * @returns the prices over time, undefined when there is no price at all
     */
    private async _priceTimeline(
        priceEntityId: string,
        start: number,
        end: number,
        step: number,
        user: string,
    ): Promise<PricePoint[] | undefined> {
        const priceEntity = this.dataSingleton.entityId2Entity[priceEntityId];
        const priceId = priceEntity?.context.STATE.getId || priceEntity?.context.STATE.setId || '';
        if (!priceId) {
            this.log.warn(`Cannot calculate costs: the price entity ${priceEntityId} has no state to read.`);
            return undefined;
        }
        // "max" rather than "average": the average of a bucket is rounded to two decimals by the
        // history adapters, which turns a price of 0.314 per kWh into 0.31 and a price per Wh into
        // nothing at all. The min/max aggregation hands out the values themselves, with their own
        // timestamps - which is exactly what a timeline needs.
        const series = (await this.getHistory(priceId, start, end, step, 'max', user)) as {
            ts: number;
            val: unknown;
        }[];
        const prices: PricePoint[] = [];
        for (const point of series) {
            const value = Number(point?.val);
            if (point?.val != null && !isNaN(value)) {
                prices.push({ ts: point.ts, val: value });
            }
        }
        if (prices.length) {
            return prices.sort((a, b) => a.ts - b.ts);
        }

        const state = await this.adapter.getForeignStateAsync(priceId);
        const current = Number(state?.val);
        if (state?.val == null || isNaN(current)) {
            this.log.warn(
                `Cannot calculate costs: the price entity ${priceEntityId} has no value in the requested range and no current value either.`,
            );
            return undefined;
        }
        this.log.debug(
            `${priceId} has no history in the requested range, calculating the costs with its current value ${current}.`,
        );
        return [{ ts: 0, val: current }];
    }

    /**
     * Build the statistics of a cost that Home Assistant would record with a cost sensor: the energy
     * consumed in each bucket, multiplied by the price of that bucket.
     *
     * @param cost - what the cost follows and at which price
     * @param start - start of the requested range in milliseconds
     * @param end - end of the requested range in milliseconds
     * @param step - bucket size in milliseconds
     * @param user - ioBroker user id for access control
     * @param types - the fields the frontend asked for
     * @returns the buckets, empty when the energy meter has no history
     */
    private async _costStatistics(
        cost: CostStatistic,
        start: number,
        end: number,
        step: number,
        user: string,
        types: string[] | undefined,
    ): Promise<StatValue[]> {
        const source = this.dataSingleton.entityId2Entity[cost.sourceStatisticId];
        const sourceId = source?.context.STATE.getId || source?.context.STATE.setId || '';
        if (!sourceId) {
            this.log.warn(`Cannot calculate the costs of ${cost.sourceStatisticId}: the entity has no state to read.`);
            return [];
        }

        // When the price comes from an entity: its values over time, to look the price of a bucket up
        // by time.
        let prices: PricePoint[] | undefined;
        if (cost.priceEntityId) {
            prices = await this._priceTimeline(cost.priceEntityId, start, end, step, user);
            if (!prices) {
                return [];
            }
        }

        // The price is per kWh (per m³ for gas and water), or per whatever unit a price entity names
        // behind its slash ("EUR/Wh"). Home Assistant's cost sensor converts the meter into that unit
        // first; without it a meter counting Wh would cost a thousand times too much.
        const unitClass = unitClassForDeviceClass(source.attributes.device_class);
        const priceUnit = this._priceUnit(unitClass, cost.priceEntityId);
        const factor = conversionFactor(unitClass, source.attributes.unit_of_measurement, priceUnit) ?? 1;

        // The counter value per bucket, one bucket before the range so the first one gets a delta too.
        const series = (await this.getHistory(sourceId, start - step, end, step, 'max', user)) as {
            ts: number;
            val: unknown;
        }[];

        const wantState = types?.includes('state');
        const wantSum = types?.includes('sum');
        const wantChange = types?.includes('change');
        const buckets: StatValue[] = [];
        let previous: number | undefined;
        let priceIndex = -1;
        let total = 0;
        for (let i = 0; i < series.length; i++) {
            const value = Number(series[i].val);
            if (series[i].val == null || isNaN(value)) {
                continue; // gap: keep the previous reading so the next one still gets a delta
            }
            if (series[i].ts >= start && series[i].ts <= end) {
                const bucketEnd = Math.min(series[i + 1]?.ts ?? end, end);
                // The price in force in this bucket: the newest one up to its end, the way a cost
                // sensor uses the price at the moment of consumption. The price is looked up by
                // time, not by timestamp: the meter and the price are aggregated separately, so
                // their timestamps are those of their own values and never match (#749). Before the
                // first known price the earliest one is used, rather than no cost at all.
                if (prices) {
                    while (priceIndex + 1 < prices.length && prices[priceIndex + 1].ts <= bucketEnd) {
                        priceIndex++;
                    }
                }
                const price = prices ? prices[Math.max(priceIndex, 0)]?.val : cost.price;
                const bucket: StatValue = { start: series[i].ts, end: bucketEnd };
                const consumed = previous !== undefined && value >= previous ? value - previous : null;
                const change = consumed !== null && price !== undefined ? consumed * factor * price : null;
                if (change !== null) {
                    total += change;
                }
                if (wantChange) {
                    bucket.change = change;
                }
                if (wantSum) {
                    bucket.sum = total;
                }
                if (wantState) {
                    bucket.state = total;
                }
                buckets.push(bucket);
            }
            previous = value;
        }
        return buckets;
    }

    async processMessage(ws: unknown, message: Record<string, unknown>): Promise<boolean | undefined> {
        const msgType = message.type as string | undefined;
        if (msgType?.startsWith('recorder/')) {
            if (msgType === 'recorder/info') {
                const result = {
                    backlog: 0,
                    db_in_default_location: true,
                    max_backlog: 65000,
                    migration_in_progress: false,
                    migration_is_live: false,
                    recording: true,
                    thread_running: true,
                };
                this.server._sendResponse(ws, message.id, result);
                return true;
            } else if (msgType === 'recorder/get_statistics_metadata') {
                const result = [];
                for (const entityId of message.statistic_ids as string[]) {
                    if (this.getCostStatistic(entityId)) {
                        // Money: a sum without a unit class, so nothing tries to convert it.
                        const currency = this.getCurrency();
                        result.push({
                            statistic_id: entityId,
                            display_unit_of_measurement: currency,
                            has_mean: false,
                            has_sum: true,
                            name: null,
                            source: 'recorder',
                            statistics_unit_of_measurement: currency,
                            unit_class: null,
                        });
                        continue;
                    }
                    const entity = this.dataSingleton.entityId2Entity[entityId];
                    if (!entity) {
                        this.log.warn(`Entity ${entityId} not found`);
                        continue;
                    }
                    const stateId = entity.context.STATE.getId || entity.context.STATE.setId || '';
                    if (stateId && !(await this._hasStatistics(stateId))) {
                        this.log.debug(`No statistics for ${entityId}: ${stateId} is not a number`);
                        continue;
                    }
                    this.log.debug(`Getting metadata for ${entityId}`);
                    const unitClass = unitClassForDeviceClass(entity.attributes.device_class);
                    const isSum = isSumStatistic(entity.attributes.device_class);
                    result.push({
                        statistic_id: entityId,
                        display_unit_of_measurement: entity.attributes.unit_of_measurement,
                        has_mean: !isSum,
                        has_sum: isSum,
                        name: null,
                        source: 'recorder',
                        statistics_unit_of_measurement: entity.attributes.unit_of_measurement,
                        unit_class: unitClass,
                    });
                }
                this.server._sendResponse(ws, message.id, result);
                return true;
            } else if (msgType === 'recorder/list_statistic_ids') {
                // List the statistics the frontend can pick from (used e.g. by the energy dashboard).
                // Every entity that has a unit is offered; energy/volume device classes are reported as
                // "sum" statistics, everything else as arithmetic-mean statistics.
                const filter = message.statistic_type as string | undefined; // 'sum' | 'mean' | undefined
                const result = [];
                for (const entity of this.dataSingleton.entities) {
                    const unit = entity.attributes?.unit_of_measurement;
                    if (!unit) {
                        continue;
                    }
                    const unitClass = unitClassForDeviceClass(entity.attributes?.device_class);
                    const isSum = isSumStatistic(entity.attributes?.device_class);
                    if (filter === 'sum' && !isSum) {
                        continue;
                    }
                    if (filter === 'mean' && isSum) {
                        continue;
                    }
                    result.push({
                        statistic_id: entity.entity_id,
                        display_unit_of_measurement: unit,
                        has_sum: isSum,
                        mean_type: isSum ? 0 : 1, // StatisticMeanType: NONE / ARITHMETIC
                        name: null,
                        source: 'recorder',
                        statistics_unit_of_measurement: unit,
                        unit_class: unitClass,
                    });
                }
                this.server._sendResponse(ws, message.id, result);
                return true;
            } else if (msgType === 'recorder/validate_statistics') {
                this.server._sendResponse(ws, message.id, await this._validateStatistics());
                return true;
            } else if (msgType === 'recorder/statistics_during_period') {
                this.log.debug(`Getting statistics for period ${JSON.stringify(message)}`);
                const result: Record<string, StatValue[]> = {};
                const wsWithAuth = ws as { __auth?: { username?: string } };
                const user = this.personModule.getUserIDFromName(wsWithAuth.__auth?.username);
                const start = new Date(message.start_time as string).getTime();
                // Clamp the end to "now". The energy dashboard requests the end of the current period
                // (the rest of today, i.e. the future). Some history backends (e.g. InfluxDB with
                // carry-forward / "still record the same values" fill) then return the last value for
                // buckets past now, which the frontend draws as a phantom line running into the future.
                // Never build buckets beyond the present.
                const requestedEnd = message.end_time ? new Date(message.end_time as string).getTime() : Date.now();
                const end = Math.min(requestedEnd, Date.now());
                let step: number;
                switch (message.period as string) {
                    case '5minute':
                        step = 300000;
                        break;
                    case 'hour':
                        step = 3600000;
                        break;
                    case 'day':
                        step = 86400000;
                        break;
                    case 'week':
                        step = 604800000;
                        break;
                    case 'month':
                        step = 2628000000;
                        break;
                    default:
                        this.log.warn(`Unknown period ${String(message.period)}, default to hour`);
                        step = 3600000;
                        break;
                }
                // `types` is optional in Home Assistant: without it the recorder returns every type the
                // statistic has. Custom cards rely on that (e.g. apexcharts-card sends no `types`). An empty
                // list says no more than a missing one, so it is treated the same way.
                const askedTypes = message.types as string[] | undefined;
                const requestedTypes = askedTypes?.length ? askedTypes : undefined;

                for (const entityId of message.statistic_ids as string[]) {
                    // The energy dashboard asks for cost statistics that no entity stands behind:
                    // they follow an energy meter at the price configured for it.
                    const cost = this.getCostStatistic(entityId);
                    if (cost) {
                        result[entityId] = await this._costStatistics(
                            cost,
                            start,
                            end,
                            step,
                            user,
                            requestedTypes ?? SUM_STATISTIC_TYPES,
                        );
                        continue;
                    }
                    const entity = this.dataSingleton.entityId2Entity[entityId];
                    if (!entity) {
                        this.log.warn(`Entity ${entityId} not found`);
                        continue;
                    }
                    const id = entity.context.STATE.getId || entity.context.STATE.setId || '';
                    if (!id) {
                        continue;
                    }
                    if (!(await this._hasStatistics(id))) {
                        this.log.debug(`No statistics for ${entityId}: ${id} is not a number`);
                        continue;
                    }
                    // The frontend asks for a unit (the energy dashboard wants kWh and kW) and
                    // expects the values in it.
                    const units = message.units as Record<string, string> | undefined;
                    const unitClass = unitClassForDeviceClass(entity.attributes.device_class);
                    const isSum = isSumStatistic(entity.attributes.device_class);
                    const types = requestedTypes ?? (isSum ? SUM_STATISTIC_TYPES : MEAN_STATISTIC_TYPES);
                    const wantMean = types.includes('mean');
                    const wantMin = types.includes('min');
                    const wantMax = types.includes('max');
                    const wantState = types.includes('state');
                    const wantSum = types.includes('sum');
                    const wantChange = types.includes('change');
                    const factor = conversionFactor(
                        unitClass,
                        entity.attributes.unit_of_measurement,
                        unitClass ? units?.[unitClass] : undefined,
                    );
                    this.log.debug(`Getting statistics for ${entityId}`);

                    const buckets = new Map<number, StatValue>();
                    const bucketAt = (bucketStart: number, bucketEnd: number): StatValue => {
                        let bucket = buckets.get(bucketStart);
                        if (!bucket) {
                            bucket = { start: bucketStart, end: bucketEnd };
                            buckets.set(bucketStart, bucket);
                        }
                        return bucket;
                    };

                    // mean / min / max: direct ioBroker aggregations per bucket -> the matching HA field.
                    const meanLike: [boolean | undefined, string, string][] = [
                        [wantMean, 'average', 'mean'],
                        [wantMin, 'min', 'min'],
                        [wantMax, 'max', 'max'],
                    ];
                    for (const [wanted, iobAggregate, field] of meanLike) {
                        if (!wanted) {
                            continue;
                        }
                        const series = (await this.getHistory(id, start, end, step, iobAggregate, user)) as {
                            ts: number;
                            val: unknown;
                        }[];
                        for (let i = 0; i < series.length; i++) {
                            // Skip empty buckets (ioBroker returns null for an hour without data). A
                            // null field would crash the frontend's statistics-to-history converter,
                            // which does `(value.mean ?? value.state).toString()`.
                            if (series[i].val == null) {
                                continue;
                            }
                            const value = Number(series[i].val);
                            // Ignore points past the (clamped) end so a backend that carries the last
                            // value forward cannot create a future-dated bucket.
                            if (!isNaN(value) && series[i].ts <= end) {
                                bucketAt(series[i].ts, Math.min(series[i + 1]?.ts ?? end, end))[field] = value;
                            }
                        }
                    }

                    // sum / state / change: the energy dashboard requests `change` (energy consumed per
                    // bucket). Derive it from the per-bucket counter value (max-in-bucket ~ value at the
                    // end of the bucket); change = delta vs. the previous bucket. We fetch one extra
                    // bucket before `start` so the first in-range bucket also gets a delta.
                    if (wantSum || wantState || wantChange) {
                        const series = (await this.getHistory(id, start - step, end, step, 'max', user)) as {
                            ts: number;
                            val: unknown;
                        }[];
                        let previous: number | undefined;
                        for (let i = 0; i < series.length; i++) {
                            if (series[i].val == null) {
                                continue; // gap: keep previous so the next real reading still gets a delta
                            }
                            const value = Number(series[i].val);
                            if (series[i].ts >= start && series[i].ts <= end && !isNaN(value)) {
                                const bucket = bucketAt(series[i].ts, Math.min(series[i + 1]?.ts ?? end, end));
                                if (wantSum) {
                                    bucket.sum = value;
                                }
                                if (wantState) {
                                    bucket.state = value;
                                }
                                if (wantChange) {
                                    // null on the first bucket / a counter reset -> the dashboard skips nulls.
                                    bucket.change =
                                        previous !== undefined && value >= previous ? value - previous : null;
                                }
                            }
                            if (!isNaN(value)) {
                                previous = value;
                            }
                        }
                    }

                    const values = [...buckets.values()].sort((a, b) => a.start - b.start);
                    if (factor !== null) {
                        this.log.debug(
                            `Converting ${entityId} from ${entity.attributes.unit_of_measurement} to ${
                                units?.[unitClass!]
                            }`,
                        );
                        for (const bucket of values) {
                            for (const field of ['mean', 'min', 'max', 'state', 'sum', 'change']) {
                                const value = bucket[field];
                                if (typeof value === 'number') {
                                    bucket[field] = value * factor;
                                }
                            }
                        }
                    }
                    result[entityId] = values;
                    if (result[entityId].length === 0) {
                        this.log.info(
                            `No history for statistic ${entityId} (state ${id}). The energy/statistics graphs stay empty - make sure a history/SQL/InfluxDB instance is selected in the adapter settings AND logging is enabled for that state.`,
                        );
                    }
                }
                this.server._sendResponse(ws, message.id, result);
                return true;
            }
        }
        return undefined;
    }
}

export = StatisticsRecorder;
