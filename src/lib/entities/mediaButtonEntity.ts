import { ButtonEntity } from './buttonEntity';
import { getEntityId } from './entity_id';
import type { ConverterParameters } from '../converters/converter';

/** The buttons of a player that `media_player` has no service for */
const MEDIA_BUTTONS = [
    { name: 'REWIND', label: 'Rewind', suffix: 'rewind', icon: 'mdi:rewind' },
    { name: 'FORWARD', label: 'Fast forward', suffix: 'fast_forward', icon: 'mdi:fast-forward' },
] as const;

/**
 * MediaButtonEntity - a button of a player or a TV (e.g. fast forward) as a `button` entity.
 */
export class MediaButtonEntity extends ButtonEntity {}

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
