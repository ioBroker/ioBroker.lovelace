import { BaseEntity } from './baseEntity';
import { getEntityId } from './entity_id';
import type { ConverterParameters } from '../converters/converter';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const adapterData = require('../../../lib/dataSingleton') as {
    adapter: ioBroker.Adapter;
    log: ioBroker.Logger;
};

/** The buttons of a player that `media_player` has no service for */
const MEDIA_BUTTONS = [
    { name: 'REWIND', label: 'Rewind', suffix: 'rewind', icon: 'mdi:rewind' },
    { name: 'FORWARD', label: 'Fast forward', suffix: 'fast_forward', icon: 'mdi:fast-forward' },
] as const;

/**
 * MediaButtonEntity - a button of a player or a TV (e.g. fast forward) as a `button` entity.
 */
export class MediaButtonEntity extends BaseEntity {
    /**
     * @param params - converter parameters of the player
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

/**
 * The local part of the entity_id the extra entities of a player are built from, e.g. `living_room_tv`
 *
 * @param params - converter parameters
 */
export function playerBaseName(params: ConverterParameters): string {
    return (
        params.forcedEntityId ||
        getEntityId('media_player', null, params.objects?.[params.id], params.room?._id, params.func?._id)
    ).split('.')[1];
}

/**
 * The buttons for rewind and fast forward, as far as the device has states for them (type-detector 6.4).
 *
 * @param params - converter parameters of the player
 * @param playerName - the friendly name of the player, so the buttons stay together with it
 */
export function mediaButtons(params: ConverterParameters, playerName: string): MediaButtonEntity[] {
    const result: MediaButtonEntity[] = [];
    for (const { name, label, suffix, icon } of MEDIA_BUTTONS) {
        const stateId = params.controls.states.find(s => s.id && s.name === name)?.id;
        if (stateId) {
            const entityId = `button.${playerBaseName(params)}_${suffix}`;
            result.push(new MediaButtonEntity(params, stateId, `${playerName} ${label}`, entityId, icon));
        }
    }
    return result;
}
