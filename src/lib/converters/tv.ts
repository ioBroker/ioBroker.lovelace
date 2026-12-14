import { Types } from '@iobroker/type-detector';
import Converter, { type ConverterParameters, type ioBrokerEntity } from './converter';
import { SwitchEntity } from '../entities/switchEntity';
import { TvAppEntity, TvEntity, TvKeyEntity, keysOfTv } from '../entities/tvEntity';
import { getEntityId } from '../entities/entity_id';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const adapterData = require('../../../lib/dataSingleton') as {
    adapter: ioBroker.Adapter;
    log: ioBroker.Logger;
    services: Record<string, unknown>;
};

/**
 * The keys that are worth a button in the frontend: what one presses while watching. The digits, the
 * colour keys and the transport keys are left out - the transport keys are services of the media
 * player anyway, and 32 buttons per TV would bury every other entity of the installation.
 */
const NAVIGATION_KEYS = [
    'UP',
    'DOWN',
    'LEFT',
    'RIGHT',
    'SELECT',
    'BACK',
    'EXIT',
    'HOME',
    'MENU',
    'INFO',
    'GUIDE',
    'CHANNEL_UP',
    'CHANNEL_DOWN',
];

/** What the instance setting `tvKeyButtons` can be */
export type TvKeyButtonsSetting = 'none' | 'navigation' | 'all';

/**
 * The keys that become a button, out of those the TV supports.
 *
 * @param setting - the instance setting `tvKeyButtons` ('none' | 'navigation' | 'all')
 * @param supported - the keys of the device
 */
export function keysToCreate(
    setting: TvKeyButtonsSetting | undefined,
    supported: { key: string; label: string }[],
): { key: string; label: string }[] {
    if (setting === 'none') {
        return [];
    }
    if (setting === 'all') {
        return supported;
    }
    return supported.filter(entry => NAVIGATION_KEYS.includes(entry.key));
}

/**
 * The local part of the entity_id the extra entities of a TV are built from, e.g. `living_room_tv`
 *
 * @param params - converter parameters
 */
function tvBaseName(params: ConverterParameters): string {
    return (
        params.forcedEntityId ||
        getEntityId('media_player', null, params.objects?.[params.id], params.room?._id, params.func?._id)
    ).split('.')[1];
}

/**
 * The entity_id part of a key, e.g. `CHANNEL_UP` -> `channel_up`
 *
 * @param key - the key of the remote control
 */
function keySuffix(key: string): string {
    return key.toLowerCase().replace(/[^a-z0-9]+/g, '_');
}

/**
 * Converter for the `tv` device type (type-detector 6.2.0).
 *
 * A TV becomes a `media_player` with `device_class: tv` plus the entities Home Assistant has no
 * media-player service for: the keys of the remote as `button`s, the app as a `select` and the art
 * mode as a `switch`. Every one of them carries the name of the TV, so they stay together in the
 * entity list, in the device card and in the search.
 */
export class TvConverter extends Converter {
    /** @inheritdoc */
    static convertEntities(params: ConverterParameters): ioBrokerEntity[] {
        const { controls, objects, friendlyName } = params;
        const tv = new TvEntity(params);
        const entities: ioBrokerEntity[] = [tv];
        const baseName = tvBaseName(params);
        // the name the user sees for the TV: the entity built it from the object, the room and the
        // function, so it reads better than the local part of the entity_id
        const name = (tv.attributes.friendly_name as string) || friendlyName || baseName;

        // the app as a select, so it can be started (the media player only shows it)
        const app = controls.states.find(s => s.id && s.name === 'APP');
        if (app?.id) {
            entities.push(new TvAppEntity(params, app.id, `${name} App`, `select.${baseName}_app`));
        }

        // art mode of a picture frame TV: a switch like any other
        const artMode = controls.states.find(s => s.id && s.name === 'ART_MODE');
        if (artMode?.id) {
            entities.push(
                new SwitchEntity({
                    ...params,
                    friendlyName: `${name} Art mode`,
                    forcedEntityId: `switch.${baseName}_art_mode`,
                    controls: {
                        ...controls,
                        states: [{ ...artMode, name: 'SET' }],
                    },
                }),
            );
        }

        // the keys of the remote control, as far as the instance setting wants them
        const key = controls.states.find(s => s.id && s.name === 'KEY');
        if (key?.id) {
            const setting = (adapterData.adapter?.config as Record<string, unknown> | undefined)?.tvKeyButtons as
                | TvKeyButtonsSetting
                | undefined;
            const keys = keysToCreate(setting ?? 'navigation', keysOfTv(objects[key.id]));
            for (const entry of keys) {
                entities.push(
                    new TvKeyEntity(
                        params,
                        key.id,
                        entry.key,
                        `${name} ${entry.label}`,
                        `button.${baseName}_${keySuffix(entry.key)}`,
                    ),
                );
            }
        }

        return entities;
    }
}

Converter.converters[Types.tv] = TvConverter;

adapterData.services.button = {
    press: {
        name: 'Press',
        description: 'Presses the button, e.g. sends the key to the TV.',
        fields: {},
        target: { entity: [{ domain: ['button'] }] },
    },
};
