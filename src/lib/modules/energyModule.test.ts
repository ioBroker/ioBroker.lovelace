import { expect } from 'chai';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const EnergyModule = require('../modules/energyModule');

function makeModule(storedPrefs?: unknown): { mod: any; responses: any[]; warnings: string[]; saved: any[] } {
    const responses: any[] = [];
    const warnings: string[] = [];
    const saved: any[] = [];
    const storage: any = { native: { prefs: storedPrefs } };
    const adapter = {
        log: { debug: () => {}, info: () => {}, warn: (m: string) => warnings.push(m), error: () => {} },
        getObjectAsync: () => Promise.resolve(storedPrefs === undefined ? null : storage),
        setObject: (_id: string, obj: any) => {
            saved.push(obj.native.prefs);
            return Promise.resolve();
        },
    };
    const mod = new EnergyModule({
        adapter,
        sendResponse: (_ws: unknown, _id: unknown, result: unknown) => responses.push(result),
    });
    return { mod, responses, warnings, saved };
}

describe('modules/energyModule power_config -> stat_rate', function () {
    it('derives stat_rate from a standard single power sensor when saving', async function () {
        // The energy settings dialog only saves power_config; every power card (summary
        // "Stromquellen" graph, "Jetzt" power flow) reads only the top-level stat_rate.
        const { mod, responses } = makeModule();
        await mod.init();

        mod.processMessage(
            {},
            {
                type: 'energy/save_prefs',
                id: 1,
                energy_sources: [
                    {
                        type: 'grid',
                        stat_energy_from: 'sensor.import',
                        power_config: { stat_rate: 'sensor.power_now' },
                    },
                ],
            },
        );

        expect(responses[0].energy_sources[0].stat_rate).to.equal('sensor.power_now');
        // power_config is kept so the dialog still shows the user's choice.
        expect(responses[0].energy_sources[0].power_config).to.deep.equal({ stat_rate: 'sensor.power_now' });
    });

    it('heals preferences that were stored without stat_rate by an older version', async function () {
        // Without this, an existing installation keeps empty power graphs until the user opens and
        // re-saves the energy settings dialog.
        const { mod, responses } = makeModule({
            energy_sources: [
                { type: 'grid', stat_energy_from: 'sensor.import', power_config: { stat_rate: 'sensor.power_now' } },
            ],
            device_consumption: [],
            device_consumption_water: [],
        });
        await mod.init();

        mod.processMessage({}, { type: 'energy/get_prefs', id: 2 });
        expect(responses[0].energy_sources[0].stat_rate).to.equal('sensor.power_now');
    });

    it('applies to battery sources as well, and leaves other source types untouched', async function () {
        const { mod, responses } = makeModule();
        await mod.init();

        mod.processMessage(
            {},
            {
                type: 'energy/save_prefs',
                id: 3,
                energy_sources: [
                    {
                        type: 'battery',
                        stat_energy_from: 'sensor.bat_out',
                        stat_energy_to: 'sensor.bat_in',
                        power_config: { stat_rate: 'sensor.bat_power' },
                    },
                    // solar keeps its own stat_rate (the dialog saves it directly there)
                    { type: 'solar', stat_energy_from: 'sensor.solar', stat_rate: 'sensor.solar_power' },
                ],
            },
        );

        expect(responses[0].energy_sources[0].stat_rate).to.equal('sensor.bat_power');
        expect(responses[0].energy_sources[1].stat_rate).to.equal('sensor.solar_power');
    });

    it('warns instead of pointing at a non-existent helper for inverted / two-sensor configs', async function () {
        const { mod, responses, warnings } = makeModule();
        await mod.init();

        mod.processMessage(
            {},
            {
                type: 'energy/save_prefs',
                id: 4,
                energy_sources: [
                    { type: 'grid', stat_energy_from: 'sensor.a', power_config: { stat_rate_inverted: 'sensor.inv' } },
                    {
                        type: 'battery',
                        stat_energy_from: 'sensor.b',
                        power_config: { stat_rate_from: 'sensor.dis', stat_rate_to: 'sensor.chg' },
                    },
                ],
            },
        );

        // No stat_rate is invented - HA would use a generated helper entity we do not create.
        expect(responses[0].energy_sources[0].stat_rate).to.equal(undefined);
        expect(responses[0].energy_sources[1].stat_rate).to.equal(undefined);
        expect(warnings).to.have.lengthOf(2);
        expect(warnings[0]).to.contain('inverted');
        expect(warnings[1]).to.contain('from/to');
    });
});

describe('modules/energyModule cost sensors', function () {
    it('announces a cost statistic for a fixed price and describes how to calculate it', async function () {
        const { mod, responses } = makeModule({
            energy_sources: [
                {
                    type: 'grid',
                    stat_energy_from: 'sensor.import',
                    stat_energy_to: 'sensor.export',
                    stat_cost: null,
                    stat_compensation: null,
                    number_energy_price: 0.32,
                    number_energy_price_export: 0.08,
                },
            ],
            device_consumption: [],
            device_consumption_water: [],
        });
        await mod.init();

        mod.processMessage({}, { type: 'energy/info', id: 1 });
        // The dashboard reads the cost statistic of an energy statistic from this map.
        expect(responses[0].cost_sensors).to.deep.equal({
            'sensor.import': 'sensor.import_cost',
            'sensor.export': 'sensor.export_compensation',
        });

        expect(mod.getCostStatistic('sensor.import_cost')).to.deep.equal({
            sourceStatisticId: 'sensor.import',
            price: 0.32,
        });
        expect(mod.getCostStatistic('sensor.export_compensation')).to.deep.equal({
            sourceStatisticId: 'sensor.export',
            price: 0.08,
        });
        expect(mod.getCostStatistic('sensor.something_cost')).to.equal(undefined);
    });

    it('uses a price entity when there is no fixed price', async function () {
        const { mod } = makeModule({
            energy_sources: [
                {
                    type: 'gas',
                    stat_energy_from: 'sensor.gas',
                    stat_cost: null,
                    entity_energy_price: 'sensor.gas_price',
                    number_energy_price: null,
                },
            ],
            device_consumption: [],
            device_consumption_water: [],
        });
        await mod.init();

        expect(mod.getCostStatistic('sensor.gas_cost')).to.deep.equal({
            sourceStatisticId: 'sensor.gas',
            priceEntityId: 'sensor.gas_price',
        });
    });

    it('announces the costs of the configuration reported in the forum', async function () {
        // Grid with a fixed price for import and export, next to solar, a battery and devices -
        // the costs stayed at 0 before the adapter calculated them itself.
        const { mod, responses } = makeModule({
            energy_sources: [
                {
                    type: 'solar',
                    stat_energy_from: 'sensor.pv_energy',
                    config_entry_solar_forecast: null,
                    stat_rate: 'sensor.pv_power',
                },
                {
                    type: 'battery',
                    stat_energy_from: 'sensor.storage_discharge',
                    stat_energy_to: 'sensor.storage_charge',
                    power_config: { stat_rate: 'sensor.storage_power' },
                    stat_soc: 'sensor.storage_soc',
                    stat_rate: 'sensor.storage_power',
                },
                {
                    type: 'grid',
                    stat_energy_from: 'sensor.grid_import',
                    stat_energy_to: 'sensor.grid_export',
                    stat_cost: null,
                    stat_compensation: null,
                    entity_energy_price: null,
                    number_energy_price: 0.2801,
                    entity_energy_price_export: null,
                    number_energy_price_export: 0.0634,
                    cost_adjustment_day: 0,
                    power_config: { stat_rate: 'sensor.grid_power' },
                    stat_rate: 'sensor.grid_power',
                },
            ],
            device_consumption: [
                { stat_consumption: 'sensor.wallbox', stat_rate: 'sensor.wallbox_power', name: 'Wallbox' },
            ],
            device_consumption_water: [],
        });
        await mod.init();

        mod.processMessage({}, { type: 'energy/info', id: 1 });
        // Only the grid has a price; solar and battery carry no costs.
        expect(responses[0].cost_sensors).to.deep.equal({
            'sensor.grid_import': 'sensor.grid_import_cost',
            'sensor.grid_export': 'sensor.grid_export_compensation',
        });
        expect(mod.getCostStatistic('sensor.grid_import_cost')).to.deep.equal({
            sourceStatisticId: 'sensor.grid_import',
            price: 0.2801,
        });
        expect(mod.getCostStatistic('sensor.grid_export_compensation')).to.deep.equal({
            sourceStatisticId: 'sensor.grid_export',
            price: 0.0634,
        });
    });

    it('leaves a configured cost meter alone', async function () {
        const { mod, responses } = makeModule({
            energy_sources: [
                {
                    type: 'grid',
                    stat_energy_from: 'sensor.import',
                    stat_cost: 'sensor.my_cost_meter',
                    number_energy_price: 0.32,
                },
            ],
            device_consumption: [],
            device_consumption_water: [],
        });
        await mod.init();

        mod.processMessage({}, { type: 'energy/info', id: 1 });
        expect(responses[0].cost_sensors).to.deep.equal({ 'sensor.import': 'sensor.my_cost_meter' });
        // Nothing to calculate: the meter counts the costs itself.
        expect(mod.getCostStatistic('sensor.import_cost')).to.equal(undefined);
    });

    it('announces nothing without a price', async function () {
        const { mod, responses } = makeModule({
            energy_sources: [{ type: 'solar', stat_energy_from: 'sensor.solar' }],
            device_consumption: [],
            device_consumption_water: [],
        });
        await mod.init();

        mod.processMessage({}, { type: 'energy/info', id: 1 });
        expect(responses[0].cost_sensors).to.deep.equal({});
    });
});

describe('modules/energyModule lists of the preferences', function () {
    const LISTS = ['energy_sources', 'device_consumption', 'device_consumption_water', 'device_consumption_gas'];

    it('answers with every list the frontend maps over when nothing is stored', async function () {
        const { mod, responses } = makeModule();
        await mod.init();
        mod.processMessage({}, { type: 'energy/get_prefs', id: 1 });
        mod.processMessage({}, { type: 'energy/validate', id: 2 });
        for (const reply of responses) {
            expect(reply).to.have.all.keys(LISTS);
            LISTS.forEach(list => expect(reply[list], list).to.deep.equal([]));
        }
    });

    it('adds the lists that preferences of an older version do not have', async function () {
        // stored before the frontend knew gas devices: without the list the energy dashboard dies
        const { mod, responses } = makeModule({
            energy_sources: [{ type: 'gas', stat_energy_from: 'sensor.gas' }],
            device_consumption: [{ stat_consumption: 'sensor.plug' }],
        });
        await mod.init();
        mod.processMessage({}, { type: 'energy/get_prefs', id: 1 });
        mod.processMessage({}, { type: 'energy/validate', id: 2 });
        expect(responses[0].device_consumption).to.deep.equal([{ stat_consumption: 'sensor.plug' }]);
        expect(responses[0].device_consumption_water).to.deep.equal([]);
        expect(responses[0].device_consumption_gas).to.deep.equal([]);
        // one (empty) list of issues per entry
        expect(responses[1]).to.deep.equal({
            energy_sources: [[]],
            device_consumption: [[]],
            device_consumption_water: [],
            device_consumption_gas: [],
        });
    });

    it('stores gas devices and keeps them when something else is saved', async function () {
        const { mod, responses, saved } = makeModule({});
        await mod.init();
        mod.processMessage(
            {},
            { type: 'energy/save_prefs', id: 1, device_consumption_gas: [{ stat_consumption: 'sensor.boiler' }] },
        );
        mod.processMessage({}, { type: 'energy/save_prefs', id: 2, device_consumption: [] });
        await new Promise(resolve => setImmediate(resolve));
        expect(responses[1].device_consumption_gas).to.deep.equal([{ stat_consumption: 'sensor.boiler' }]);
        expect(saved[saved.length - 1].device_consumption_gas).to.deep.equal([{ stat_consumption: 'sensor.boiler' }]);
        mod.processMessage({}, { type: 'energy/validate', id: 3 });
        expect(responses[2].device_consumption_gas).to.deep.equal([[]]);
    });
});
