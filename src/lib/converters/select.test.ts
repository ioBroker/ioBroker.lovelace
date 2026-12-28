import { expect } from 'chai';
import { Types, type PatternControl } from '@iobroker/type-detector';
import { Converter, type ConverterParameters } from './converter';
import './select';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const entityData = require('../../../lib/dataSingleton');

const DEVICE_ID = 'test.washer';
const SET_ID = `${DEVICE_ID}.mode`;
const ACTUAL_ID = `${DEVICE_ID}.modeActual`;

/**
 * Converter parameters for a mode selection
 *
 * @param withActual whether the device reports the mode in a state of its own
 * @param type the ioBroker type of the mode
 */
function makeParameters(withActual: boolean, type: 'number' | 'string' = 'number'): ConverterParameters {
    const states = type === 'number' ? { 0: 'Eco', 1: 'Quick' } : { ECO: 'Eco', QUICK: 'Quick' };
    const objects = Object.fromEntries(
        [DEVICE_ID, SET_ID, ACTUAL_ID].map(id => [
            id,
            {
                _id: id,
                type: id === DEVICE_ID ? 'device' : 'state',
                common: { name: id === DEVICE_ID ? 'Washer' : id, role: 'level.mode.custom', type, states },
                native: {},
            } as unknown as ioBroker.Object,
        ]),
    );
    return {
        id: DEVICE_ID,
        controls: {
            type: Types.modeSelect,
            states: [
                { id: SET_ID, name: 'SET' },
                { id: withActual ? ACTUAL_ID : undefined, name: 'ACTUAL' },
            ],
        } as unknown as PatternControl,
        friendlyName: 'Washer',
        room: undefined,
        func: undefined,
        objects,
        existingEntities: [],
        adapter: { log: { debug: () => {}, warn: () => {} } } as unknown as ioBroker.Adapter,
        entityRegistry: { getReservedEntityId: () => undefined, reserveEntityId: () => {} },
    };
}

describe('converters/select', function () {
    const convert = (params: ConverterParameters): ReturnType<typeof Converter.convertEntities> =>
        Converter.converters[Types.modeSelect]!.convertEntities(params);

    it('offers the modes of the device by their names', function () {
        const [entity, ...others] = convert(makeParameters(true));
        expect(others).to.have.lengthOf(0);
        expect(entity.entity_id).to.equal('select.Washer');
        expect(entity.attributes.options).to.deep.equal(['Eco', 'Quick']);
        expect(entity.context.STATE.getId).to.equal(ACTUAL_ID);
        expect(entity.context.STATE.setId).to.equal(SET_ID);

        entity.context.STATE.getParser!(entity, 'state', { val: 1 } as ioBroker.State);
        expect(entity.state).to.equal('Quick');
        expect(entity.context.STATE.historyParser!('', 0)).to.equal('Eco');
    });

    it('reads the state it writes if there is no other', function () {
        expect(convert(makeParameters(false))[0].context.STATE.getId).to.equal(SET_ID);
    });

    for (const [type, expected] of [
        ['number', 1],
        ['string', 'QUICK'],
    ] as const) {
        it(`writes the value of the chosen mode as ${type}`, async function () {
            const [entity] = convert(makeParameters(true, type));
            const [command] = entity.context.COMMANDS;
            const original = entityData.adapter.setForeignStateAsync;
            const written: unknown[] = [];
            entityData.adapter.setForeignStateAsync = (id: string, value: unknown): Promise<void> => {
                written.push(id, value);
                return Promise.resolve();
            };
            try {
                await command.parseCommand!(
                    entity,
                    command,
                    { id: 1, service: 'select_option', service_data: { option: 'Quick' } },
                    'system.user.admin',
                );
            } finally {
                entityData.adapter.setForeignStateAsync = original;
            }
            expect(command.service).to.equal('select_option');
            expect(written).to.deep.equal([SET_ID, expected]);
        });
    }
});
