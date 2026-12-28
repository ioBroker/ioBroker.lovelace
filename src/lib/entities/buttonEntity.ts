import { BaseEntity } from './baseEntity';
import type { ConverterParameters } from '../converters/converter';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const adapterData = require('../../../lib/dataSingleton') as {
    adapter: ioBroker.Adapter;
    log: ioBroker.Logger;
};

/**
 * ButtonEntity - a state of a device that is only pressed (rewind of a player, snapshot of a camera)
 * as a `button` entity. Pressing it writes `true`.
 */
export class ButtonEntity extends BaseEntity {
    /**
     * @param params - converter parameters of the device
     * @param stateId - the ioBroker state id of the button
     * @param name - friendly name, e.g. `Living room player Rewind`
     * @param entityId - the entity_id to use, e.g. `button.living_room_player_rewind`
     * @param icon - the mdi icon
     */
    constructor(params: ConverterParameters, stateId: string, name: string, entityId: string, icon: string) {
        super(name, params.room, params.func, params.objects[params.id], 'button', entityId);
        // a button is write-only, so there is nothing to read
        this.context.STATE.getId = null;
        this.context.STATE.setId = stateId;
        // ... and with nothing to read, the registry would know every button of a device by the
        // device alone, see getRegistryKey
        this.context.registryId = stateId;
        this.state = 'unknown';
        this.attributes.icon = icon;
        this.context.COMMANDS = [
            {
                service: 'press',
                setId: stateId,
                parseCommand: (_entity, command, _data, user) =>
                    adapterData.adapter.setForeignStateAsync(command.setId!, true, false, { user }),
            },
        ];
    }
}
