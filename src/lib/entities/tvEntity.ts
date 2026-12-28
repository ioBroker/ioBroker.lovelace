import { TV_APPS, TV_INPUTS, TV_KEYS } from '@iobroker/type-detector';
import { BaseEntity, type EntityCommand, type ServiceCallData } from './baseEntity';
import { REGISTRY_ID_SEPARATOR } from './entity_id';
import { MediaPlayerEntity } from './mediaPlayerEntity';
import { SelectEntity, optionsOfState } from './selectEntity';
import { normalizeStates } from '../statesMap';
import type { ConverterParameters } from '../converters/converter';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const adapterData = require('../../../lib/dataSingleton') as {
    adapter: ioBroker.Adapter;
    log: ioBroker.Logger;
};

const SUPPORT_PAUSE = 1;
const SUPPORT_VOLUME_BUTTONS = 1024;
const SUPPORT_SELECT_SOURCE = 2048;
const SUPPORT_STOP = 4096;
const SUPPORT_PLAY = 16384;

/** A key of the remote control: the value to write, and the text to show for it */
export interface TvKey {
    /** The value of `media.key`, e.g. `CHANNEL_UP` */
    key: string;
    /** What the device calls it, else the text of the key list, e.g. `Channel up` */
    label: string;
}

/**
 * The keys a TV supports: those of its `common.states` (a device lists the subset it can do, with
 * its own labels), else every key of the fixed list.
 *
 * @param keyObj - the ioBroker object of the `media.key` state
 */
export function keysOfTv(keyObj: ioBroker.Object | undefined): TvKey[] {
    const common = (keyObj?.common ?? {}) as Record<string, unknown>;
    const states = normalizeStates(common.states);
    const fixed = TV_KEYS as Record<string, string>;
    if (Array.isArray(states)) {
        // a plain list of keys, without own labels
        return states.map(key => ({ key: String(key), label: fixed[String(key)] || String(key) }));
    }
    if (states) {
        return Object.keys(states).map(key => ({ key, label: String(states[key] ?? fixed[key] ?? key) }));
    }
    return Object.keys(fixed).map(key => ({ key, label: fixed[key] }));
}

/** The icon of a key; `mdi:remote` for one we have no better icon for */
const KEY_ICONS: Record<string, string> = {
    UP: 'mdi:chevron-up',
    DOWN: 'mdi:chevron-down',
    LEFT: 'mdi:chevron-left',
    RIGHT: 'mdi:chevron-right',
    SELECT: 'mdi:checkbox-blank-circle-outline',
    BACK: 'mdi:undo-variant',
    EXIT: 'mdi:exit-to-app',
    HOME: 'mdi:home',
    MENU: 'mdi:menu',
    INFO: 'mdi:information-outline',
    GUIDE: 'mdi:television-guide',
    CHANNEL_UP: 'mdi:chevron-double-up',
    CHANNEL_DOWN: 'mdi:chevron-double-down',
    PLAY: 'mdi:play',
    PAUSE: 'mdi:pause',
    STOP: 'mdi:stop',
    REWIND: 'mdi:rewind',
    FAST_FORWARD: 'mdi:fast-forward',
    RED: 'mdi:circle',
    GREEN: 'mdi:circle',
    YELLOW: 'mdi:circle',
    BLUE: 'mdi:circle',
};

/**
 * The icon of a key of the remote control
 *
 * @param key - the key, e.g. `NUMBER_7`
 */
function iconOfKey(key: string): string {
    if (KEY_ICONS[key]) {
        return KEY_ICONS[key];
    }
    const digit = /^NUMBER_(\d)$/.exec(key);
    return digit ? `mdi:numeric-${digit[1]}` : 'mdi:remote';
}

/**
 * Write a fixed value to the state of a command, used by the services that only trigger something
 *
 * @param value - the value to write
 */
function writeValue(value: ioBroker.StateValue): EntityCommand['parseCommand'] {
    return (_entity, command, _data, user) =>
        adapterData.adapter.setForeignStateAsync(command.setId!, value, false, { user });
}

/**
 * TvEntity - the `media_player` of a TV (`device_class: tv`).
 *
 * A TV is a media player with a remote control: power, volume, mute and the transport states are the
 * same as everywhere, so {@link MediaPlayerEntity} builds them. On top of that a TV has the states
 * the pattern adds: the volume buttons, the input (`source` in Home Assistant), the running app and
 * the keys of its remote. Keys, app and art mode become entities of their own (see the converter),
 * because `media_player` has no service for them.
 */
export class TvEntity extends MediaPlayerEntity {
    /** @param params - converter parameters */
    constructor(params: ConverterParameters) {
        super(params);
        const { controls, objects } = params;

        this.attributes.device_class = 'tv';
        this.attributes.icon = 'mdi:television';

        // Volume buttons of the device: better than stepping the volume level ourselves, so they
        // replace the commands the media player built from VOLUME.
        for (const [name, service] of [
            ['VOLUME_UP', 'volume_up'],
            ['VOLUME_DOWN', 'volume_down'],
        ] as const) {
            const state = controls.states.find(s => s.id && s.name === name);
            if (state?.id) {
                this.context.COMMANDS = this.context.COMMANDS.filter(command => command.service !== service);
                this.context.COMMANDS.push({ service, setId: state.id, parseCommand: writeValue(true) });
                this.attributes.supported_features = (this.attributes.supported_features ?? 0) | SUPPORT_VOLUME_BUTTONS;
            }
        }

        // The input of the TV is what Home Assistant calls the source of a media player.
        const input = controls.states.find(s => s.id && s.name === 'INPUT');
        if (input?.id) {
            const inputId = input.id;
            const { labels, label2value, value2label } = optionsOfState(objects[inputId], TV_INPUTS);
            this.attributes.source_list = labels;
            this.context.ATTRIBUTES.push({
                attribute: 'source',
                getId: inputId,
                getParser: (entity, _attribute, state): void => {
                    const value = state?.val;
                    entity.attributes.source =
                        value === null || value === undefined ? undefined : value2label[String(value)] || String(value);
                },
            });
            this.context.COMMANDS.push({
                service: 'select_source',
                setId: inputId,
                parseCommand: (_entity, command, data: ServiceCallData, user) => {
                    const asked = data.service_data.source;
                    const wanted = typeof asked === 'string' ? asked : '';
                    return adapterData.adapter.setForeignStateAsync(
                        command.setId!,
                        label2value[wanted] ?? wanted,
                        false,
                        { user },
                    );
                },
            });
            this.attributes.supported_features = (this.attributes.supported_features ?? 0) | SUPPORT_SELECT_SOURCE;
            this.addID2entity(inputId);
        }

        // The running app is shown on the media player; switching it happens on the select entity,
        // because media_player has only one source and that one belongs to the input.
        const app = controls.states.find(s => s.id && s.name === 'APP');
        if (app?.id) {
            const appId = app.id;
            const { value2label } = optionsOfState(objects[appId], TV_APPS);
            this.context.ATTRIBUTES.push({
                attribute: 'app_name',
                getId: appId,
                getParser: (entity, _attribute, state): void => {
                    const value = state?.val;
                    entity.attributes.app_id = value === null || value === undefined ? undefined : value;
                    entity.attributes.app_name =
                        value === null || value === undefined ? undefined : value2label[String(value)] || String(value);
                },
            });
            this.addID2entity(appId);
        }

        // A TV that has no PLAY / PAUSE / STOP state of its own can still be controlled through the
        // keys of its remote - then the transport buttons of the media card work as well.
        const key = controls.states.find(s => s.id && s.name === 'KEY');
        if (key?.id) {
            const keyId = key.id;
            const keys = new Set(keysOfTv(objects[keyId]).map(entry => entry.key));
            const addFromKey = (service: string, keyName: string, feature: number): void => {
                if (!keys.has(keyName) || this.context.COMMANDS.some(command => command.service === service)) {
                    return;
                }
                this.context.COMMANDS.push({ service, setId: keyId, parseCommand: writeValue(keyName) });
                this.attributes.supported_features = (this.attributes.supported_features ?? 0) | feature;
            };
            addFromKey('media_play', 'PLAY', SUPPORT_PLAY);
            addFromKey('media_pause', 'PAUSE', SUPPORT_PAUSE);
            addFromKey('media_stop', 'STOP', SUPPORT_STOP);
            if (
                keys.has('PLAY') &&
                keys.has('PAUSE') &&
                !this.context.COMMANDS.some(c => c.service === 'media_play_pause')
            ) {
                this.context.COMMANDS.push({
                    service: 'media_play_pause',
                    setId: keyId,
                    parseCommand: (entity, command, _data, user) => {
                        const playing = entity.state === 'playing';
                        entity.state = playing ? 'paused' : 'playing';
                        return adapterData.adapter.setForeignStateAsync(
                            command.setId!,
                            playing ? 'PAUSE' : 'PLAY',
                            false,
                            { user },
                        );
                    },
                });
            }
        }
    }
}

/**
 * TvKeyEntity - one key of the remote control as a `button` entity.
 *
 * `media.key` takes the name of the key, so the press cannot go through the generic handler (which
 * writes `true`); the command writes the key itself.
 */
export class TvKeyEntity extends BaseEntity {
    /**
     * @param params - converter parameters of the TV
     * @param keyId - the ioBroker state id of `media.key`
     * @param key - the key to send, e.g. `CHANNEL_UP`
     * @param name - friendly name, e.g. `Living room TV Channel up`
     * @param entityId - the entity_id to use, e.g. `button.living_room_tv_channel_up`
     */
    constructor(params: ConverterParameters, keyId: string, key: string, name: string, entityId: string) {
        super(name, params.room, params.func, params.objects[params.id], 'button', entityId);
        // a key is write-only (`noSubscribe` in the pattern), so there is nothing to read
        this.context.STATE.getId = null;
        this.context.STATE.setId = keyId;
        // every key writes to the same state, so the key itself has to tell them apart
        this.context.registryId = `${keyId}${REGISTRY_ID_SEPARATOR}${key}`;
        this.state = 'unknown';
        this.attributes.icon = iconOfKey(key);
        this.context.COMMANDS = [{ service: 'press', setId: keyId, val: key, parseCommand: writeValue(key) }];
    }
}

/**
 * TvAppEntity - the app of a TV as a `select` entity, so it can be started from the frontend.
 */
export class TvAppEntity extends SelectEntity {
    /**
     * @param params - converter parameters of the TV
     * @param appId - the ioBroker state id of `media.app`
     * @param name - friendly name, e.g. `Living room TV App`
     * @param entityId - the entity_id to use, e.g. `select.living_room_tv_app`
     */
    constructor(params: ConverterParameters, appId: string, name: string, entityId: string) {
        super(params, { setId: appId, name, entityId, icon: 'mdi:apps', fallback: TV_APPS });
    }
}
