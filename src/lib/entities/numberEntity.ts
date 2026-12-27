import { BaseEntity, type ServiceCallData } from './baseEntity';
import type { ConverterParameters } from '../converters/converter';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const adapterData = require('../../../lib/dataSingleton') as {
    adapter: ioBroker.Adapter;
    log: ioBroker.Logger;
};

/** How a {@link NumberEntity} is built */
export interface NumberEntityOptions {
    /** The ioBroker state id the value is written to */
    setId: string;
    /** The ioBroker state id the value is read from; `setId` if there is no other */
    getId?: string;
    /** Friendly name, e.g. `Front door camera Zoom`; without it the name of the device is used */
    name?: string;
    /** The entity_id to use, e.g. `number.front_door_camera_zoom`; without it one is built from the device */
    entityId?: string;
    /** The mdi icon */
    icon?: string;
    /** The range to use if the object names none, `0` to `100` without it */
    range?: { min: number; max: number };
}

/**
 * NumberEntity - a number a device can be set to (zoom of a camera, volume of its speaker) as a
 * `number` entity. Range, step and unit come from the ioBroker object.
 */
export class NumberEntity extends BaseEntity {
    /**
     * @param params - converter parameters of the device
     * @param options - the states and the look of the entity
     */
    constructor(params: ConverterParameters, options: NumberEntityOptions) {
        super(
            options.name,
            params.room,
            params.func,
            params.objects[params.id],
            'number',
            options.entityId ?? params.forcedEntityId,
        );
        const { setId } = options;
        const getId = options.getId || setId;
        const common = (params.objects[setId]?.common ?? {}) as Partial<ioBroker.StateCommon>;
        const fallback = options.range ?? { min: 0, max: 100 };
        const hasRange = typeof common.min === 'number' && typeof common.max === 'number';

        this.attributes.min = typeof common.min === 'number' ? common.min : fallback.min;
        this.attributes.max = typeof common.max === 'number' ? common.max : fallback.max;
        this.attributes.step = typeof common.step === 'number' && common.step > 0 ? common.step : 1;
        // A slider needs the range of the device. With a guessed one the user types the number.
        this.attributes.mode = hasRange ? 'auto' : 'box';
        if (common.unit) {
            this.attributes.unit_of_measurement = common.unit;
        }
        if (options.icon) {
            this.attributes.icon = options.icon;
        }
        this.context.stateType = 'number';
        this.context.STATE.getId = getId;
        this.context.STATE.setId = setId;
        this.context.COMMANDS = [
            {
                service: 'set_value',
                setId,
                parseCommand: (_entity, command, data: ServiceCallData, user) => {
                    const value = Number(data.service_data.value);
                    if (isNaN(value)) {
                        return Promise.reject(new Error(`Not a number: ${String(data.service_data.value)}`));
                    }
                    return adapterData.adapter.setForeignStateAsync(command.setId!, value, false, { user });
                },
            },
        ];
        this.addID2entity(getId);
        this.addID2entity(setId);
    }
}
