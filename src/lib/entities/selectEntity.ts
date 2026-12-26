import { BaseEntity, type ServiceCallData } from './baseEntity';
import { normalizeStates } from '../statesMap';
import type { ConverterParameters } from '../converters/converter';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const adapterData = require('../../../lib/dataSingleton') as {
    adapter: ioBroker.Adapter;
    log: ioBroker.Logger;
};

/**
 * The value / text pairs of a state that holds one of a fixed set of values (`INPUT`, `APP`), so the
 * frontend can show the texts while ioBroker gets the values.
 *
 * @param obj - the ioBroker object of the state
 * @param fallback - the fixed list of the type-detector, used when the object has no `common.states`
 */
export function optionsOfState(
    obj: ioBroker.Object | undefined,
    fallback: Record<string, string> = {},
): { labels: string[]; label2value: Record<string, string>; value2label: Record<string, string> } {
    const common = (obj?.common ?? {}) as Record<string, unknown>;
    const states = normalizeStates(common.states);
    const value2label: Record<string, string> = {};
    if (Array.isArray(states)) {
        for (const value of states) {
            value2label[String(value)] = fallback[String(value)] || String(value);
        }
    } else if (states) {
        for (const value of Object.keys(states)) {
            value2label[value] = String(states[value] ?? fallback[value] ?? value);
        }
    } else {
        // no list in the object: the device accepts the values of the type-detector
        for (const value of Object.keys(fallback)) {
            value2label[value] = fallback[value];
        }
    }
    const label2value: Record<string, string> = {};
    for (const [value, label] of Object.entries(value2label)) {
        label2value[label] = value;
    }
    return { labels: Object.values(value2label), label2value, value2label };
}

/** How a {@link SelectEntity} is built */
export interface SelectEntityOptions {
    /** The ioBroker state id the choice is written to */
    setId: string;
    /** The ioBroker state id the current choice is read from; `setId` if there is no other */
    getId?: string;
    /** Friendly name, e.g. `Living room TV App`; without it the name of the device is used */
    name?: string;
    /** The entity_id to use, e.g. `select.living_room_tv_app`; without it one is built from the device */
    entityId?: string;
    /** The mdi icon */
    icon?: string;
    /** The options if the object has no `common.states` */
    fallback?: Record<string, string>;
}

/**
 * SelectEntity - a state that holds one of a fixed set of values as a `select` entity: the frontend
 * shows the texts of `common.states` while ioBroker gets the values.
 */
export class SelectEntity extends BaseEntity {
    /**
     * @param params - converter parameters of the device
     * @param options - the states and the look of the entity
     */
    constructor(params: ConverterParameters, options: SelectEntityOptions) {
        super(
            options.name,
            params.room,
            params.func,
            params.objects[params.id],
            'select',
            options.entityId ?? params.forcedEntityId,
        );
        const { setId } = options;
        const getId = options.getId || setId;
        const { labels, label2value, value2label } = optionsOfState(params.objects[setId], options.fallback);
        const isNumber = params.objects[setId]?.common?.type === 'number';

        this.attributes.icon = options.icon ?? 'mdi:form-dropdown';
        this.attributes.options = labels;
        this.context.STATE.getId = getId;
        this.context.STATE.setId = setId;
        const toLabel = (value: ioBroker.StateValue | undefined): string =>
            value === null || value === undefined ? 'unknown' : value2label[String(value)] || String(value);
        this.context.STATE.getParser = (entity, _attribute, state): void => {
            entity.state = toLabel(state?.val);
        };
        this.context.STATE.historyParser = (_id, value) => toLabel(value);
        this.context.COMMANDS = [
            {
                service: 'select_option',
                setId,
                parseCommand: (_entity, command, data: ServiceCallData, user) => {
                    const asked = data.service_data.option;
                    const wanted = typeof asked === 'string' ? asked : '';
                    const value = label2value[wanted] ?? wanted;
                    return adapterData.adapter.setForeignStateAsync(
                        command.setId!,
                        isNumber && value !== '' && !isNaN(Number(value)) ? Number(value) : value,
                        false,
                        { user },
                    );
                },
            },
        ];
        this.addID2entity(getId);
        this.addID2entity(setId);
    }
}
