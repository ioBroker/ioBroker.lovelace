import { expect } from 'chai';
import * as sinon from 'sinon';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const StatisticsRecorder = require('../modules/statisticsRecorder');

function makeModule(entities: any[]): { mod: any; responses: any[] } {
    const responses: any[] = [];
    const entityId2Entity: Record<string, any> = {};
    for (const e of entities) {
        entityId2Entity[e.entity_id] = e;
    }
    const mod = new StatisticsRecorder({
        server: { _sendResponse: (_ws: unknown, _id: unknown, result: unknown) => responses.push(result) },
        adapter: { config: {} },
        log: { debug: () => {}, warn: () => {} },
        personModule: { getUserIDFromName: () => 'system.user.admin' },
        dataSingleton: { entities, entityId2Entity },
    });
    return { mod, responses };
}

const ENTITIES = [
    { entity_id: 'sensor.energy', attributes: { unit_of_measurement: 'kWh', device_class: 'energy' } },
    { entity_id: 'sensor.temp', attributes: { unit_of_measurement: '°C', device_class: 'temperature' } },
    { entity_id: 'sensor.no_unit', attributes: {} },
];

describe('modules/statisticsRecorder recorder/list_statistic_ids', function () {
    it('lists entities with a unit and skips those without', async function () {
        const { mod, responses } = makeModule(ENTITIES);
        const handled = await mod.processMessage({}, { type: 'recorder/list_statistic_ids', id: 1 });
        expect(handled).to.equal(true);
        const ids = responses[0].map((s: any) => s.statistic_id);
        expect(ids).to.have.members(['sensor.energy', 'sensor.temp']);
    });

    it('reports energy as a sum statistic with unit_class energy', async function () {
        const { mod, responses } = makeModule(ENTITIES);
        await mod.processMessage({}, { type: 'recorder/list_statistic_ids', id: 1 });
        const energy = responses[0].find((s: any) => s.statistic_id === 'sensor.energy');
        expect(energy.unit_class).to.equal('energy');
        expect(energy.has_sum).to.equal(true);
        expect(energy.mean_type).to.equal(0);
        expect(energy.statistics_unit_of_measurement).to.equal('kWh');
    });

    it('reports temperature as an arithmetic-mean statistic', async function () {
        const { mod, responses } = makeModule(ENTITIES);
        await mod.processMessage({}, { type: 'recorder/list_statistic_ids', id: 1 });
        const temp = responses[0].find((s: any) => s.statistic_id === 'sensor.temp');
        expect(temp.unit_class).to.equal(null);
        expect(temp.has_sum).to.equal(false);
        expect(temp.mean_type).to.equal(1);
    });

    it('honours the statistic_type=sum filter', async function () {
        const { mod, responses } = makeModule(ENTITIES);
        await mod.processMessage({}, { type: 'recorder/list_statistic_ids', statistic_type: 'sum', id: 1 });
        const ids = responses[0].map((s: any) => s.statistic_id);
        expect(ids).to.deep.equal(['sensor.energy']);
    });
});

describe('modules/statisticsRecorder recorder/statistics_during_period', function () {
    const STEP = 3600000; // hour
    const T0 = Date.parse('2026-06-15T00:00:00.000Z');

    function makeEnergyModule(series: { ts: number; val: number | null }[]): { mod: any; responses: any[] } {
        const responses: any[] = [];
        const entity = {
            entity_id: 'sensor.energy',
            attributes: { unit_of_measurement: 'kWh', device_class: 'energy' },
            context: { STATE: { getId: 'src.0.energy' } },
        };
        const mod = new StatisticsRecorder({
            server: { _sendResponse: (_ws: unknown, _id: unknown, result: unknown) => responses.push(result) },
            adapter: {
                config: { history: 'history.0' },
                sendToAsync: () => Promise.resolve({ result: series }),
            },
            log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
            personModule: { getUserIDFromName: () => 'system.user.admin' },
            dataSingleton: { entities: [entity], entityId2Entity: { 'sensor.energy': entity } },
        });
        return { mod, responses };
    }

    it('returns per-bucket change derived from the cumulative counter', async function () {
        // cumulative kWh; one extra bucket before the window (T0 - STEP) for the first delta.
        const { mod, responses } = makeEnergyModule([
            { ts: T0 - STEP, val: 10 },
            { ts: T0, val: 12 },
            { ts: T0 + STEP, val: 15 },
        ]);
        await mod.processMessage(
            { __auth: { username: 'admin' } },
            {
                type: 'recorder/statistics_during_period',
                id: 5,
                start_time: new Date(T0).toISOString(),
                end_time: new Date(T0 + 2 * STEP).toISOString(),
                period: 'hour',
                statistic_ids: ['sensor.energy'],
                types: ['change'],
            },
        );

        // The result must be keyed by entity id (the bug was an always-empty {}).
        expect(responses[0]).to.have.property('sensor.energy');
        const buckets = responses[0]['sensor.energy'];
        expect(buckets).to.have.lengthOf(2);
        expect(buckets[0]).to.include({ start: T0, change: 2 });
        expect(buckets[1]).to.include({ start: T0 + STEP, change: 3 });
    });

    it('never emits a bucket past now, even if the backend carries values into the future', async function () {
        const NOW = T0 + 3 * STEP;
        const clock = sinon.useFakeTimers({ now: NOW });
        try {
            // The backend (e.g. InfluxDB carry-forward) returns points up to the requested end_time,
            // which lies in the future (NOW + 4*STEP). None of those future points may become a bucket.
            const { mod, responses } = makeEnergyModule([
                { ts: T0 - STEP, val: 10 },
                { ts: T0, val: 12 },
                { ts: T0 + STEP, val: 15 },
                { ts: T0 + 2 * STEP, val: 18 },
                { ts: NOW + STEP, val: 18 },
                { ts: NOW + 2 * STEP, val: 18 },
            ]);
            await mod.processMessage(
                { __auth: { username: 'admin' } },
                {
                    type: 'recorder/statistics_during_period',
                    id: 6,
                    start_time: new Date(T0).toISOString(),
                    end_time: new Date(NOW + 4 * STEP).toISOString(),
                    period: 'hour',
                    statistic_ids: ['sensor.energy'],
                    types: ['change'],
                },
            );

            const buckets = responses[0]['sensor.energy'];
            for (const b of buckets) {
                expect(b.start, 'bucket start in the future').to.be.at.most(NOW);
                expect(b.end, 'bucket end in the future').to.be.at.most(NOW);
            }
        } finally {
            clock.restore();
        }
    });
});

describe('modules/statisticsRecorder statistics null-gap handling', function () {
    const STEP = 3600000;
    const T0 = Date.parse('2026-06-15T00:00:00.000Z');

    function makeMeanModule(series: { ts: number; val: number | null }[]): { mod: any; responses: any[] } {
        const responses: any[] = [];
        const entity = {
            entity_id: 'sensor.temp',
            attributes: { unit_of_measurement: '°C', device_class: 'temperature' },
            context: { STATE: { getId: 'src.0.temp' } },
        };
        const mod = new StatisticsRecorder({
            server: { _sendResponse: (_ws: unknown, _id: unknown, result: unknown) => responses.push(result) },
            adapter: { config: { history: 'history.0' }, sendToAsync: () => Promise.resolve({ result: series }) },
            log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
            personModule: { getUserIDFromName: () => 'system.user.admin' },
            dataSingleton: { entities: [entity], entityId2Entity: { 'sensor.temp': entity } },
        });
        return { mod, responses };
    }

    it('never emits a bucket with null mean/state (would crash the frontend converter)', async function () {
        const { mod, responses } = makeMeanModule([
            { ts: T0, val: 5 },
            { ts: T0 + STEP, val: null }, // empty hour
            { ts: T0 + 2 * STEP, val: 7 },
        ]);
        await mod.processMessage(
            { __auth: { username: 'admin' } },
            {
                type: 'recorder/statistics_during_period',
                id: 7,
                start_time: new Date(T0).toISOString(),
                end_time: new Date(T0 + 3 * STEP).toISOString(),
                period: 'hour',
                statistic_ids: ['sensor.temp'],
                types: ['mean', 'state'],
            },
        );
        const buckets = responses[0]['sensor.temp'];
        for (const b of buckets) {
            // every bucket must have a usable numeric mean or state, never null
            expect(typeof b.mean === 'number' || typeof b.state === 'number').to.equal(true);
            expect(b.mean === null || b.state === null).to.equal(false);
        }
    });
});

describe('modules/statisticsRecorder getHistory pagination', function () {
    const STEP = 3600000; // hour

    it('splits a large range into pages so no single getHistory response is huge', async function () {
        const calls: { start: number; end: number; count: number }[] = [];
        const mod = new StatisticsRecorder({
            server: { _sendResponse: () => {} },
            adapter: {
                config: { history: 'history.0' },
                sendToAsync: (_inst: string, _cmd: string, msg: any) => {
                    calls.push({ start: msg.options.start, end: msg.options.end, count: msg.options.count });
                    // one point per call (content irrelevant for this test)
                    return Promise.resolve({ result: [{ ts: msg.options.start, val: 1 }] });
                },
            },
            log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
            personModule: { getUserIDFromName: () => 'system.user.admin' },
            dataSingleton: { entities: [], entityId2Entity: {} },
        });

        const start = 0;
        const end = 2500 * STEP; // 2500 buckets > 1000 per page -> 3 pages
        const res = await mod.getHistory('some.id', start, end, STEP, 'max', 'system.user.admin');

        expect(calls).to.have.lengthOf(3);
        // each page covers at most 1000 buckets
        for (const c of calls) {
            expect(c.count).to.be.at.most(1000);
        }
        // pages are contiguous and cover the whole range
        expect(calls[0].start).to.equal(start);
        expect(calls[calls.length - 1].end).to.equal(end);
        expect(res).to.have.lengthOf(3);
    });

    it('does not paginate a small range (single call)', async function () {
        let n = 0;
        const mod = new StatisticsRecorder({
            server: { _sendResponse: () => {} },
            adapter: {
                config: { history: 'history.0' },
                sendToAsync: () => {
                    n++;
                    return Promise.resolve({ result: [] });
                },
            },
            log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
            personModule: { getUserIDFromName: () => 'system.user.admin' },
            dataSingleton: { entities: [], entityId2Entity: {} },
        });
        await mod.getHistory('some.id', 0, 24 * STEP, STEP, 'max', 'system.user.admin');
        expect(n).to.equal(1);
    });
});

describe('modules/statisticsRecorder period step sizes', function () {
    it('uses a 5-minute (not 30-second) bucket width for the "5minute" period', async function () {
        // The energy dashboard requests period "5minute" for "today". A wrong (10x too fine) step
        // multiplies the number of buckets/requests needlessly and can push slower history backends
        // (e.g. SQL) into pagination/timeouts, producing an empty "no data" result for the whole day.
        const calls: { start: number; end: number; step: number; count: number }[] = [];
        const entity = {
            entity_id: 'sensor.power',
            attributes: { unit_of_measurement: 'W', device_class: 'power' },
            context: { STATE: { getId: 'src.0.power' } },
        };
        const mod = new StatisticsRecorder({
            server: { _sendResponse: () => {} },
            adapter: {
                config: { history: 'history.0' },
                sendToAsync: (_instance: string, _command: string, message: { options: (typeof calls)[0] }) => {
                    calls.push(message.options);
                    return Promise.resolve({ result: [] });
                },
            },
            log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
            personModule: { getUserIDFromName: () => 'system.user.admin' },
            dataSingleton: { entities: [entity], entityId2Entity: { 'sensor.power': entity } },
        });

        const start = Date.parse('2026-07-24T00:00:00.000Z');
        const end = Date.parse('2026-07-25T00:00:00.000Z');
        await mod.processMessage(
            { __auth: { username: 'admin' } },
            {
                type: 'recorder/statistics_during_period',
                id: 1,
                start_time: new Date(start).toISOString(),
                end_time: new Date(end).toISOString(),
                period: '5minute',
                statistic_ids: ['sensor.power'],
                types: ['mean'],
            },
        );

        expect(calls.length).to.be.greaterThan(0);
        for (const c of calls) {
            expect(c.step).to.equal(300000);
        }
    });
});

describe('modules/statisticsRecorder request without types', function () {
    const STEP = 86400000; // day
    const T0 = Date.parse('2026-10-20T00:00:00.000Z');

    function makeTypedModule(entity: any): { mod: any; responses: any[]; aggregates: string[] } {
        const responses: any[] = [];
        const aggregates: string[] = [];
        const mod = new StatisticsRecorder({
            server: { _sendResponse: (_ws: unknown, _id: unknown, result: unknown) => responses.push(result) },
            adapter: {
                config: { history: 'history.0' },
                sendToAsync: (
                    _instance: string,
                    _command: string,
                    message: { options: { aggregate: string; start: number } },
                ) => {
                    aggregates.push(message.options.aggregate);
                    const series = [
                        { ts: T0 - STEP, val: 4 },
                        { ts: T0, val: 6 },
                        { ts: T0 + STEP, val: 9 },
                    ];
                    return Promise.resolve({ result: series.filter(p => p.ts >= message.options.start) });
                },
            },
            log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
            personModule: { getUserIDFromName: () => 'system.user.admin' },
            dataSingleton: { entities: [entity], entityId2Entity: { [entity.entity_id]: entity } },
        });
        return { mod, responses, aggregates };
    }

    function request(statisticId: string, types?: string[]): Record<string, unknown> {
        // Like apexcharts-card: no `types` in the request.
        return {
            type: 'recorder/statistics_during_period',
            id: 1,
            start_time: new Date(T0).toISOString(),
            end_time: new Date(T0 + 2 * STEP).toISOString(),
            period: 'day',
            statistic_ids: [statisticId],
            ...(types ? { types } : {}),
        };
    }

    it('returns mean, min and max for a measurement when no types are requested', async function () {
        const entity = {
            entity_id: 'sensor.gas_today',
            attributes: { unit_of_measurement: 'm³' },
            context: { STATE: { getId: 'src.0.gas' } },
        };
        const { mod, responses, aggregates } = makeTypedModule(entity);
        await mod.processMessage({ __auth: { username: 'admin' } }, request('sensor.gas_today'));

        expect(aggregates).to.have.members(['average', 'min', 'max']);
        const buckets = responses[0]['sensor.gas_today'];
        expect(buckets).to.have.lengthOf(2);
        expect(buckets[0]).to.include({ start: T0, max: 6, mean: 6, min: 6 });
    });

    it('treats an empty type list like a missing one', async function () {
        const entity = {
            entity_id: 'sensor.gas_today',
            attributes: { unit_of_measurement: 'm³' },
            context: { STATE: { getId: 'src.0.gas' } },
        };
        const { mod, responses, aggregates } = makeTypedModule(entity);
        await mod.processMessage({ __auth: { username: 'admin' } }, request('sensor.gas_today', []));

        expect(aggregates).to.have.members(['average', 'min', 'max']);
        expect(responses[0]['sensor.gas_today'][0]).to.include({ start: T0, max: 6, mean: 6, min: 6 });
    });

    it('returns change, state and sum for a meter when no types are requested', async function () {
        const entity = {
            entity_id: 'sensor.energy',
            attributes: { unit_of_measurement: 'kWh', device_class: 'energy' },
            context: { STATE: { getId: 'src.0.energy' } },
        };
        const { mod, responses } = makeTypedModule(entity);
        await mod.processMessage({ __auth: { username: 'admin' } }, request('sensor.energy'));

        const buckets = responses[0]['sensor.energy'];
        expect(buckets).to.have.lengthOf(2);
        expect(buckets[0]).to.include({ start: T0, change: 2, state: 6, sum: 6 });
        expect(buckets[1]).to.include({ start: T0 + STEP, change: 3, state: 9, sum: 9 });
    });
});

describe('modules/statisticsRecorder non-numeric states (#791)', function () {
    const STEP = 3600000; // hour
    const T0 = Date.parse('2026-06-15T00:00:00.000Z');

    function makeTypedStateModule(): { mod: any; responses: any[]; historyIds: string[]; objectReads: string[] } {
        const responses: any[] = [];
        const historyIds: string[] = [];
        const objectReads: string[] = [];
        const types: Record<string, string> = {
            'src.0.pump': 'boolean',
            'src.0.mode': 'string',
            'src.0.temp': 'number',
        };
        const entities = [
            { entity_id: 'binary_sensor.pump', attributes: {}, context: { STATE: { getId: 'src.0.pump' } } },
            { entity_id: 'sensor.mode', attributes: {}, context: { STATE: { getId: 'src.0.mode' } } },
            {
                entity_id: 'sensor.temp',
                attributes: { unit_of_measurement: '°C', device_class: 'temperature' },
                context: { STATE: { getId: 'src.0.temp' } },
            },
        ];
        const entityId2Entity: Record<string, any> = {};
        for (const e of entities) {
            entityId2Entity[e.entity_id] = e;
        }
        const mod = new StatisticsRecorder({
            server: { _sendResponse: (_ws: unknown, _id: unknown, result: unknown) => responses.push(result) },
            adapter: {
                config: { history: 'history.0' },
                getForeignObjectAsync: (id: string) => {
                    objectReads.push(id);
                    return Promise.resolve({ _id: id, common: { type: types[id] } });
                },
                sendToAsync: (_instance: string, _command: string, message: { id: string }) => {
                    historyIds.push(message.id);
                    return Promise.resolve({ result: [{ ts: T0, val: 5 }] });
                },
            },
            log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
            personModule: { getUserIDFromName: () => 'system.user.admin' },
            dataSingleton: { entities, entityId2Entity },
        });
        return { mod, responses, historyIds, objectReads };
    }

    function request(): Record<string, unknown> {
        return {
            type: 'recorder/statistics_during_period',
            id: 1,
            start_time: new Date(T0).toISOString(),
            end_time: new Date(T0 + STEP).toISOString(),
            period: 'hour',
            statistic_ids: ['binary_sensor.pump', 'sensor.mode', 'sensor.temp'],
            types: ['mean', 'min', 'max'],
        };
    }

    it('requests no history for boolean and string states and leaves them out of the result', async function () {
        const { mod, responses, historyIds } = makeTypedStateModule();
        await mod.processMessage({ __auth: { username: 'admin' } }, request());

        expect(historyIds).to.not.include('src.0.pump');
        expect(historyIds).to.not.include('src.0.mode');
        expect(responses[0]).to.not.have.property('binary_sensor.pump');
        expect(responses[0]).to.not.have.property('sensor.mode');
    });

    it('still returns statistics for a number state', async function () {
        const { mod, responses, historyIds } = makeTypedStateModule();
        await mod.processMessage({ __auth: { username: 'admin' } }, request());

        expect(historyIds.filter(id => id === 'src.0.temp')).to.have.lengthOf(3);
        expect(responses[0]['sensor.temp'][0]).to.include({ start: T0, mean: 5, min: 5, max: 5 });
    });

    it('reads the object only once for repeated requests', async function () {
        const { mod, objectReads } = makeTypedStateModule();
        await mod.processMessage({ __auth: { username: 'admin' } }, request());
        await mod.processMessage({ __auth: { username: 'admin' } }, request());

        expect(objectReads.filter(id => id === 'src.0.pump')).to.have.lengthOf(1);
    });

    it('leaves non-numeric states out of the metadata', async function () {
        const { mod, responses } = makeTypedStateModule();
        await mod.processMessage(
            {},
            {
                type: 'recorder/get_statistics_metadata',
                statistic_ids: ['binary_sensor.pump', 'sensor.mode', 'sensor.temp'],
                id: 2,
            },
        );

        expect(responses[0].map((m: any) => m.statistic_id)).to.deep.equal(['sensor.temp']);
    });
});

describe('modules/statisticsRecorder energy costs', function () {
    const STEP = 3600000; // hour
    const T0 = Date.parse('2026-06-15T00:00:00.000Z');

    function makeCostModule(
        cost: { sourceStatisticId: string; price?: number; priceEntityId?: string },
        series: Record<string, { ts: number; val: number | null }[]>,
        energyUnit = 'kWh',
        priceUnit = 'EUR/kWh',
        currentPrice: number | null = null,
    ): { mod: any; responses: any[] } {
        const responses: any[] = [];
        const energy = {
            entity_id: 'sensor.energy',
            attributes: { unit_of_measurement: energyUnit, device_class: 'energy' },
            context: { STATE: { getId: 'src.0.energy' } },
        };
        const price = {
            entity_id: 'sensor.price',
            attributes: { unit_of_measurement: priceUnit },
            context: { STATE: { getId: 'src.0.price' } },
        };
        const mod = new StatisticsRecorder({
            server: { _sendResponse: (_ws: unknown, _id: unknown, result: unknown) => responses.push(result) },
            adapter: {
                config: { history: 'history.0' },
                sendToAsync: (_instance: string, _command: string, message: any) =>
                    Promise.resolve({ result: series[message.id] || [] }),
                getForeignStateAsync: (id: string) =>
                    Promise.resolve(id === 'src.0.price' && currentPrice !== null ? { val: currentPrice } : null),
            },
            log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
            personModule: { getUserIDFromName: () => 'system.user.admin' },
            dataSingleton: {
                entities: [energy, price],
                entityId2Entity: { 'sensor.energy': energy, 'sensor.price': price },
            },
            getCostStatistic: (id: string) => (id === 'sensor.energy_cost' ? cost : undefined),
            getCurrency: () => 'EUR',
        });
        return { mod, responses };
    }

    async function ask(mod: any, types: string[]): Promise<any[]> {
        await mod.processMessage(
            {},
            {
                type: 'recorder/statistics_during_period',
                statistic_ids: ['sensor.energy_cost'],
                start_time: new Date(T0).toISOString(),
                end_time: new Date(T0 + 3 * STEP).toISOString(),
                period: 'hour',
                types,
                id: 1,
            },
        );
        return mod;
    }

    it('multiplies the energy of each bucket with the fixed price', async function () {
        // counter: 10 -> 11 -> 13.5 kWh, i.e. 1 kWh and 2.5 kWh consumed
        const { mod, responses } = makeCostModule(
            { sourceStatisticId: 'sensor.energy', price: 0.3 },
            {
                'src.0.energy': [
                    { ts: T0 - STEP, val: 10 },
                    { ts: T0, val: 11 },
                    { ts: T0 + STEP, val: 13.5 },
                ],
            },
        );

        await ask(mod, ['change', 'sum']);

        const buckets = responses[0]['sensor.energy_cost'];
        expect(buckets.map((b: any) => b.change)).to.deep.equal([0.3, 0.75]);
        // the sum is the running total over the requested range
        expect(buckets.map((b: any) => Number(b.sum.toFixed(4)))).to.deep.equal([0.3, 1.05]);
    });

    it('uses the price entity of the bucket when there is no fixed price', async function () {
        const { mod, responses } = makeCostModule(
            { sourceStatisticId: 'sensor.energy', priceEntityId: 'sensor.price' },
            {
                'src.0.energy': [
                    { ts: T0 - STEP, val: 10 },
                    { ts: T0, val: 11 },
                    { ts: T0 + STEP, val: 12 },
                ],
                // second bucket has no price -> the last known one is kept, like a cost sensor does
                'src.0.price': [{ ts: T0, val: 0.4 }],
            },
        );

        await ask(mod, ['change']);

        expect(responses[0]['sensor.energy_cost'].map((b: any) => b.change)).to.deep.equal([0.4, 0.4]);
    });

    it('finds the price although its timestamps are not those of the meter (#749)', async function () {
        // The meter and the price are logged independently and aggregated separately, so their
        // timestamps never line up. Matching them exactly left every bucket without a price - and
        // the costs at 0.00.
        const { mod, responses } = makeCostModule(
            { sourceStatisticId: 'sensor.energy', priceEntityId: 'sensor.price' },
            {
                'src.0.energy': [
                    { ts: T0 - STEP, val: 10 },
                    { ts: T0, val: 11 },
                    { ts: T0 + STEP, val: 12 },
                ],
                'src.0.price': [
                    { ts: T0 + 123, val: 0.4 },
                    { ts: T0 + STEP + 456, val: 0.5 },
                ],
            },
        );

        await ask(mod, ['change']);

        expect(responses[0]['sensor.energy_cost'].map((b: any) => b.change)).to.deep.equal([0.4, 0.5]);
    });

    it('uses the oldest known price for the time before it (#749)', async function () {
        // A price that is only logged in the middle of the range (because it changed then, or
        // because logging started then) must not leave the buckets before it at 0.00.
        const { mod, responses } = makeCostModule(
            { sourceStatisticId: 'sensor.energy', priceEntityId: 'sensor.price' },
            {
                'src.0.energy': [
                    { ts: T0 - STEP, val: 10 },
                    { ts: T0, val: 11 },
                    { ts: T0 + STEP, val: 12 },
                ],
                'src.0.price': [{ ts: T0 + STEP + 10, val: 0.3 }],
            },
        );

        await ask(mod, ['change']);

        expect(responses[0]['sensor.energy_cost'].map((b: any) => b.change)).to.deep.equal([0.3, 0.3]);
    });

    it('calculates with the current price when the price has no history (#749)', async function () {
        // A fixed tariff is written once and never logged again, and many price states are not
        // logged at all. Its current value is then the only price there is.
        const { mod, responses } = makeCostModule(
            { sourceStatisticId: 'sensor.energy', priceEntityId: 'sensor.price' },
            {
                'src.0.energy': [
                    { ts: T0 - STEP, val: 10 },
                    { ts: T0, val: 11 },
                ],
            },
            'kWh',
            'EUR/kWh',
            0.314,
        );

        await ask(mod, ['change']);

        expect(responses[0]['sensor.energy_cost'].map((b: any) => b.change)).to.deep.equal([0.314]);
    });

    it('reports no costs when the price has neither history nor a value', async function () {
        const { mod, responses } = makeCostModule(
            { sourceStatisticId: 'sensor.energy', priceEntityId: 'sensor.price' },
            {
                'src.0.energy': [
                    { ts: T0 - STEP, val: 10 },
                    { ts: T0, val: 11 },
                ],
            },
        );

        await ask(mod, ['change']);

        expect(responses[0]['sensor.energy_cost']).to.deep.equal([]);
    });

    it('converts a meter counting Wh into kWh before applying the fixed price', async function () {
        // The fixed price is per kWh. Without the conversion 1000 Wh would cost 1000 * 0.3.
        const { mod, responses } = makeCostModule(
            { sourceStatisticId: 'sensor.energy', price: 0.3 },
            {
                'src.0.energy': [
                    { ts: T0 - STEP, val: 10000 },
                    { ts: T0, val: 11000 },
                ],
            },
            'Wh',
        );

        await ask(mod, ['change']);

        expect(responses[0]['sensor.energy_cost'].map((b: any) => b.change)).to.deep.equal([0.3]);
    });

    it('takes the unit of a price entity from behind its slash', async function () {
        // EUR/Wh on a Wh meter: nothing to convert.
        const { mod, responses } = makeCostModule(
            { sourceStatisticId: 'sensor.energy', priceEntityId: 'sensor.price' },
            {
                'src.0.energy': [
                    { ts: T0 - STEP, val: 10000 },
                    { ts: T0, val: 11000 },
                ],
                'src.0.price': [{ ts: T0 + 500, val: 0.0003 }],
            },
            'Wh',
            'EUR/Wh',
        );

        await ask(mod, ['change']);

        expect(responses[0]['sensor.energy_cost'].map((b: any) => Number(b.change.toFixed(6)))).to.deep.equal([0.3]);
    });

    it('reports the cost statistic as money in the metadata', async function () {
        const { mod, responses } = makeCostModule({ sourceStatisticId: 'sensor.energy', price: 0.3 }, {});

        await mod.processMessage(
            {},
            { type: 'recorder/get_statistics_metadata', statistic_ids: ['sensor.energy_cost'], id: 2 },
        );

        expect(responses[0][0]).to.include({
            statistic_id: 'sensor.energy_cost',
            statistics_unit_of_measurement: 'EUR',
            has_sum: true,
            has_mean: false,
            // no unit class: nothing must try to convert money
            unit_class: null,
        });
    });
});

describe('modules/statisticsRecorder unit conversion (#741)', function () {
    const STEP = 3600000; // hour
    const T0 = Date.parse('2026-06-15T00:00:00.000Z');

    function makeModule(unit: string, deviceClass: string, series: { ts: number; val: number }[]): any {
        const responses: any[] = [];
        const entity = {
            entity_id: 'sensor.meter',
            attributes: { unit_of_measurement: unit, device_class: deviceClass },
            context: { STATE: { getId: 'src.0.meter' } },
        };
        const mod = new StatisticsRecorder({
            server: { _sendResponse: (_ws: unknown, _id: unknown, result: unknown) => responses.push(result) },
            adapter: { config: { history: 'history.0' }, sendToAsync: () => Promise.resolve({ result: series }) },
            log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
            personModule: { getUserIDFromName: () => 'system.user.admin' },
            dataSingleton: { entities: [entity], entityId2Entity: { 'sensor.meter': entity } },
        });
        return { mod, responses };
    }

    async function ask(mod: any, units: Record<string, string> | undefined, types: string[]): Promise<void> {
        await mod.processMessage(
            {},
            {
                type: 'recorder/statistics_during_period',
                statistic_ids: ['sensor.meter'],
                start_time: new Date(T0).toISOString(),
                end_time: new Date(T0 + 2 * STEP).toISOString(),
                period: 'hour',
                units,
                types,
                id: 1,
            },
        );
    }

    it('converts a meter counting in Wh into the kWh the dashboard asks for', async function () {
        // 55 Wh consumed in the bucket - it used to be drawn as 55 kWh.
        const { mod, responses } = makeModule('Wh', 'energy', [
            { ts: T0 - STEP, val: 1000 },
            { ts: T0, val: 1055 },
        ]);

        await ask(mod, { energy: 'kWh' }, ['change']);

        expect(responses[0]['sensor.meter'][0].change).to.be.closeTo(0.055, 1e-9);
    });

    it('converts a power sensor in W into kW', async function () {
        const { mod, responses } = makeModule('W', 'power', [{ ts: T0, val: 107 }]);

        await ask(mod, { power: 'kW' }, ['mean']);

        expect(responses[0]['sensor.meter'][0].mean).to.be.closeTo(0.107, 1e-9);
    });

    it('leaves the values alone when the unit already matches', async function () {
        const { mod, responses } = makeModule('kWh', 'energy', [
            { ts: T0 - STEP, val: 10 },
            { ts: T0, val: 12 },
        ]);

        await ask(mod, { energy: 'kWh' }, ['change']);

        expect(responses[0]['sensor.meter'][0].change).to.equal(2);
    });

    it('leaves the values alone for a unit it does not know', async function () {
        const { mod, responses } = makeModule('Smoots', 'energy', [
            { ts: T0 - STEP, val: 10 },
            { ts: T0, val: 12 },
        ]);

        await ask(mod, { energy: 'kWh' }, ['change']);

        // A wrong factor would be worse than an unconverted value.
        expect(responses[0]['sensor.meter'][0].change).to.equal(2);
    });

    it('leaves the values alone when the frontend asks for no unit', async function () {
        const { mod, responses } = makeModule('Wh', 'energy', [
            { ts: T0 - STEP, val: 1000 },
            { ts: T0, val: 1055 },
        ]);

        await ask(mod, undefined, ['change']);

        expect(responses[0]['sensor.meter'][0].change).to.equal(55);
    });
});

describe('modules/statisticsRecorder recorder/validate_statistics', function () {
    function makeValidatedModule(history?: string): { mod: any; responses: any[]; objects: Record<string, any> } {
        const responses: any[] = [];
        const objects: Record<string, any> = {
            'src.0.logged': { common: { type: 'number', custom: { 'history.0': { enabled: true } } } },
            'src.0.unlogged': { common: { type: 'number' } },
            'src.0.switchedOff': { common: { type: 'number', custom: { 'history.0': { enabled: false } } } },
            'src.0.elsewhere': { common: { type: 'number', custom: { 'sql.0': { enabled: true } } } },
            'src.0.text': { common: { type: 'string' } },
            'src.0.noUnit': { common: { type: 'number' } },
        };
        const entity = (name: string, unit?: string): any => ({
            entity_id: `sensor.${name}`,
            attributes: unit ? { unit_of_measurement: unit } : {},
            context: { STATE: { getId: `src.0.${name}` } },
        });
        const entities = [
            entity('logged', 'W'),
            entity('unlogged', 'W'),
            entity('switchedOff', 'W'),
            entity('elsewhere', 'W'),
            entity('text', 'W'),
            entity('noUnit'),
            entity('unreadable', 'W'),
        ];
        const entityId2Entity: Record<string, any> = {};
        for (const e of entities) {
            entityId2Entity[e.entity_id] = e;
        }
        const mod = new StatisticsRecorder({
            server: { _sendResponse: (_ws: unknown, _id: unknown, result: unknown) => responses.push(result) },
            adapter: {
                config: { history },
                getForeignObjectAsync: (id: string) =>
                    id === 'src.0.unreadable' ? Promise.reject(new Error('no access')) : Promise.resolve(objects[id]),
            },
            log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
            personModule: { getUserIDFromName: () => 'system.user.admin' },
            dataSingleton: { entities, entityId2Entity },
        });
        return { mod, responses, objects };
    }

    it('names the entities whose state the history instance does not log', async function () {
        const { mod, responses } = makeValidatedModule('history.0');
        const handled = await mod.processMessage({}, { type: 'recorder/validate_statistics', id: 1 });

        expect(handled).to.equal(true);
        expect(responses[0]).to.have.all.keys('sensor.unlogged', 'sensor.switchedOff', 'sensor.elsewhere');
        expect(responses[0]['sensor.unlogged']).to.deep.equal([
            { type: 'entity_not_recorded', data: { statistic_id: 'sensor.unlogged' } },
        ]);
    });

    it('names every statistic when no history instance is selected', async function () {
        const { mod, responses } = makeValidatedModule();
        await mod.processMessage({}, { type: 'recorder/validate_statistics', id: 1 });

        expect(responses[0]).to.have.all.keys(
            'sensor.logged',
            'sensor.unlogged',
            'sensor.switchedOff',
            'sensor.elsewhere',
        );
    });

    it('sees at once that logging was switched on', async function () {
        const { mod, responses, objects } = makeValidatedModule('history.0');
        await mod.processMessage({}, { type: 'recorder/validate_statistics', id: 1 });
        objects['src.0.unlogged'].common.custom = { 'history.0': { enabled: true } };
        await mod.processMessage({}, { type: 'recorder/validate_statistics', id: 2 });

        expect(responses[0]).to.have.property('sensor.unlogged');
        expect(responses[1]).to.not.have.property('sensor.unlogged');
    });
});
