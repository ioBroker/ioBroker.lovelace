import { ChannelDetector, Types } from '@iobroker/type-detector';
import Converter, { type ConverterParameters, type ioBrokerEntity } from './converter';
import { BinarySensorEntity } from '../entities/binarySensorEntity';
import { ButtonEntity } from '../entities/buttonEntity';
import { CameraEntity } from '../entities/cameraEntity';
import { NumberEntity } from '../entities/numberEntity';
import { SelectEntity } from '../entities/selectEntity';
import { SensorEntity } from '../entities/sensorEntity';
import { SwitchEntity } from '../entities/switchEntity';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const adapterData: { services: Record<string, unknown>; lang?: string } = require('../../../lib/dataSingleton');

/** A state of a camera that becomes an entity of its own */
interface CameraState {
    /** name of the state in the detected device */
    state: string;
    /** what the entity is, appended to the name of the camera */
    label: string;
    /** the mdi icon */
    icon: string;
    /** the range of a number if the object names none */
    range?: { min: number; max: number };
    /**
     * A setting of the picture, the sound or the LED - something that is set once, as opposed to what
     * the camera is doing or where it looks. Settings get the entity category `config`, which keeps
     * them out of the dashboards the frontend generates.
     */
    setting?: boolean;
}

/** What a camera can be switched to: each is a `switch` */
const SWITCHES: CameraState[] = [
    { state: 'PRIVACY', label: 'Privacy', icon: 'mdi:eye-off' },
    { state: 'PRIVACY_RECORDING', label: 'Recording privacy', icon: 'mdi:video-off' },
    { state: 'RECORDING_VIDEO', label: 'Video recording', icon: 'mdi:record-rec' },
    { state: 'RECORDING_SNAPSHOT', label: 'Snapshot recording', icon: 'mdi:image-multiple' },
    { state: 'NIGHTMODE', label: 'Night mode', icon: 'mdi:weather-night', setting: true },
    { state: 'HDR', label: 'HDR', icon: 'mdi:hdr', setting: true },
    { state: 'AUTOFOCUS', label: 'Autofocus', icon: 'mdi:focus-auto', setting: true },
    { state: 'AUTOWHITEBALANCE', label: 'Auto white balance', icon: 'mdi:white-balance-auto', setting: true },
    { state: 'BRIGHTNESS', label: 'Brightness', icon: 'mdi:brightness-auto', setting: true },
    { state: 'FLIP_HORIZONTAL', label: 'Flip horizontal', icon: 'mdi:flip-horizontal', setting: true },
    { state: 'FLIP_VERTICAL', label: 'Flip vertical', icon: 'mdi:flip-vertical', setting: true },
    { state: 'SPEAKER_MUTE', label: 'Speaker mute', icon: 'mdi:volume-off', setting: true },
    { state: 'MICROPHONE_MUTE', label: 'Microphone mute', icon: 'mdi:microphone-off', setting: true },
    { state: 'MICROPHONE_AGC', label: 'Microphone gain control', icon: 'mdi:microphone-settings', setting: true },
    { state: 'LED', label: 'LED', icon: 'mdi:led-on', setting: true },
];

/**
 * What a camera can be set to: a `select` if the state has a fixed set of values, a `number` otherwise.
 * The ranges are a guess for a device that names none; angles are in degrees.
 */
const LEVELS: CameraState[] = [
    { state: 'PTZ', label: 'Position', icon: 'mdi:rotate-3d-variant' },
    { state: 'PAN', label: 'Pan', icon: 'mdi:pan-horizontal', range: { min: -180, max: 180 } },
    { state: 'TILT', label: 'Tilt', icon: 'mdi:pan-vertical', range: { min: -90, max: 90 } },
    { state: 'ZOOM', label: 'Zoom', icon: 'mdi:magnify-plus-outline' },
    { state: 'PRESET', label: 'Preset', icon: 'mdi:crosshairs-gps' },
    { state: 'ROTATION', label: 'Rotation', icon: 'mdi:rotate-right', range: { min: 0, max: 360 }, setting: true },
    { state: 'NIGHTVISION', label: 'Night vision', icon: 'mdi:weather-night', setting: true },
    { state: 'NIGHTVISION_ILLUMINATION', label: 'Night vision illumination', icon: 'mdi:flashlight', setting: true },
    { state: 'LED_BRIGHTNESS', label: 'LED brightness', icon: 'mdi:brightness-6', setting: true },
    { state: 'SPEAKER_VOLUME', label: 'Speaker volume', icon: 'mdi:volume-high', setting: true },
    { state: 'MICROPHONE_VOLUME', label: 'Microphone volume', icon: 'mdi:microphone', setting: true },
];

let defaultStates: Record<string, Record<string, string>> | undefined;

/**
 * The values the type-detector expects of a camera state that has a fixed set of them (night vision:
 * off, on, auto), for a device whose object lists none.
 *
 * @param state - name of the state in the detected device
 */
function defaultStatesOf(state: string): Record<string, string> | undefined {
    if (!defaultStates) {
        defaultStates = {};
        for (const pattern of ChannelDetector.getPatterns()[Types.camera]?.states ?? []) {
            const states = (pattern as { defaultStates?: Record<string, string> }).defaultStates;
            if (pattern.name && states) {
                defaultStates[pattern.name] = states;
            }
        }
    }
    return defaultStates[state];
}

/**
 * The options of a state that is a choice and not a number, undefined for a number.
 *
 * The object decides: with `common.states` it is a choice. Without, it is one if the type-detector
 * knows the values and the object does not name a wider range - the brightness of an LED is one of
 * four steps on one camera and a percentage on the next.
 *
 * @param obj - the ioBroker object of the state
 * @param defaults - the values the type-detector expects
 * @returns the options to use if the object lists none (possibly empty), or undefined
 */
function optionsOfLevel(
    obj: ioBroker.Object | undefined,
    defaults: Record<string, string> | undefined,
): Record<string, string> | undefined {
    const common = (obj?.common ?? {}) as Partial<ioBroker.StateCommon>;
    if (common.states) {
        return defaults ?? {};
    }
    if (!defaults) {
        return undefined;
    }
    const highest = Math.max(...Object.keys(defaults).map(Number));
    return typeof common.max === 'number' && common.max > highest ? undefined : defaults;
}

/**
 * The name of an ioBroker object in the language of the system
 *
 * @param obj - the ioBroker object
 */
function nameOfObject(obj: ioBroker.Object | undefined): string {
    const name = obj?.common?.name;
    if (name && typeof name === 'object') {
        return (name as Record<string, string>)[adapterData.lang || 'en'] || (name as Record<string, string>).en || '';
    }
    return typeof name === 'string' ? name : '';
}

/**
 * Converter for the `image` and the `camera` device types.
 *
 * Both become a `camera` that shows the picture behind the url. A `camera` device (type-detector 6.4)
 * has much more to it, and Home Assistant has no camera service for any of that, so every state
 * becomes an entity of its own: switches for what is on or off, numbers and selects for what is set,
 * binary sensors for the doorbell and the motion zones, a button for the snapshot. All of them carry
 * the name of the camera, so they stay together in the entity list, in the device card and in the search.
 *
 * The motion sensor of a camera is not among them: the type-detector reports it as a `motion` device
 * of its own as well.
 */
export class CameraConverter extends Converter {
    /** @inheritdoc */
    static convertEntities(params: ConverterParameters): ioBrokerEntity[] {
        const camera = new CameraEntity(params);
        if (params.controls.type !== Types.camera) {
            return [camera];
        }

        const { controls, objects, friendlyName, room, func } = params;
        const baseName = camera.entity_id.split('.')[1];
        const name = (camera.attributes.friendly_name as string) || friendlyName || baseName;
        const idOf = (state: string): string | undefined => controls.states.find(s => s.id && s.name === state)?.id;
        const extras: ioBrokerEntity[] = [];

        for (const { state, label, icon, setting } of SWITCHES) {
            const id = idOf(state);
            if (id) {
                const entity = new SwitchEntity({
                    ...params,
                    friendlyName: `${name} ${label}`,
                    forcedEntityId: `switch.${baseName}_${state.toLowerCase()}`,
                    controls: { ...controls, states: [{ ...controls.states.find(s => s.id === id)!, name: 'SET' }] },
                });
                entity.attributes.icon = icon;
                if (setting) {
                    entity.context.entityCategory = 'config';
                }
                extras.push(entity);
            }
        }

        for (const { state, label, icon, range, setting } of LEVELS) {
            const id = idOf(state);
            if (!id) {
                continue;
            }
            const suffix = state.toLowerCase();
            const fallback = optionsOfLevel(objects[id], defaultStatesOf(state));
            const entity = fallback
                ? new SelectEntity(params, {
                      setId: id,
                      name: `${name} ${label}`,
                      entityId: `select.${baseName}_${suffix}`,
                      icon,
                      fallback,
                  })
                : new NumberEntity(params, {
                      setId: id,
                      name: `${name} ${label}`,
                      entityId: `number.${baseName}_${suffix}`,
                      icon,
                      range,
                  });
            if (setting) {
                entity.context.entityCategory = 'config';
            }
            extras.push(entity);
        }

        const framerate = idOf('FRAMERATE');
        if (framerate) {
            const entity = SensorEntity.electricity(
                framerate,
                `${name} Frame rate`,
                room,
                func,
                objects[framerate],
                `sensor.${baseName}_framerate`,
                '',
                'fps',
                'measurement',
            );
            // Home Assistant has no device class for a frame rate
            delete entity.attributes.device_class;
            entity.attributes.icon = 'mdi:filmstrip';
            entity.context.entityCategory = 'diagnostic';
            extras.push(entity);
        }

        // the lens is covered: the camera says so, it cannot be switched
        const shutter = idOf('PRIVACY_HARD');
        if (shutter) {
            extras.push(
                new BinarySensorEntity(
                    {
                        ...params,
                        friendlyName: `${name} Privacy shutter`,
                        forcedEntityId: `binary_sensor.${baseName}_privacy_hard`,
                    },
                    { stateId: shutter, icon: 'mdi:camera-off' },
                ),
            );
        }

        const doorbell = idOf('DOORBELL');
        if (doorbell) {
            extras.push(
                new BinarySensorEntity(
                    {
                        ...params,
                        friendlyName: `${name} Doorbell`,
                        forcedEntityId: `binary_sensor.${baseName}_doorbell`,
                    },
                    { stateId: doorbell, icon: 'mdi:doorbell' },
                ),
            );
        }

        // A camera has as many motion zones as it likes. Each is named after its state, and its
        // entity_id after the id of that state, so neither changes when a zone is added.
        const zones = controls.states.filter(s => s.id && s.name === 'ZONE');
        zones.forEach((zone, index) => {
            const zoneId = zone.id;
            const segment = zoneId
                .split('.')
                .pop()!
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '_')
                .replace(/^zone_?|^_+|_+$/g, '');
            const zoneName = nameOfObject(objects[zoneId]) || `Zone ${index + 1}`;
            extras.push(
                new BinarySensorEntity(
                    {
                        ...params,
                        // adapters like to repeat the name of the device in the name of a state
                        friendlyName: zoneName.toLowerCase().startsWith(name.toLowerCase())
                            ? zoneName
                            : `${name} ${zoneName}`,
                        forcedEntityId: `binary_sensor.${baseName}_zone_${segment || index + 1}`,
                    },
                    { stateId: zoneId, deviceClass: 'motion', icon: 'mdi:motion-sensor' },
                ),
            );
        });

        const snapshot = idOf('SNAPSHOT');
        if (snapshot) {
            extras.push(
                new ButtonEntity(params, snapshot, `${name} Snapshot`, `button.${baseName}_snapshot`, 'mdi:camera'),
            );
        }

        for (const entity of extras) {
            // one device in the device registry, whatever object an entity was built from
            entity.context.deviceId = camera.context.deviceId;
        }
        return [camera, ...extras];
    }
}

Converter.converters[Types.image] = CameraConverter;
Converter.converters[Types.camera] = CameraConverter;

// Camera services are registered for completeness but not actually supported.
// The delete at the end removes the camera domain so no service calls are routed to it.
adapterData.services.camera = {
    enable_motion_detection: {
        name: 'Enable motion detection',
        description: 'Enables the motion detection.',
        fields: {},
        target: { entity: [{ domain: ['camera'] }] },
    },
    disable_motion_detection: {
        name: 'Disable motion detection',
        description: 'Disables the motion detection.',
        fields: {},
        target: { entity: [{ domain: ['camera'] }] },
    },
    turn_off: {
        name: 'Turn off',
        description: 'Turns off the camera.',
        fields: {},
        target: { entity: [{ domain: ['camera'] }] },
    },
    turn_on: {
        name: 'Turn on',
        description: 'Turns on the camera.',
        fields: {},
        target: { entity: [{ domain: ['camera'] }] },
    },
    snapshot: {
        name: 'Take snapshot',
        description: 'Takes a snapshot from a camera.',
        fields: {
            filename: {
                required: true,
                example: '/tmp/snapshot_{{ entity_id.name }}.jpg',
                selector: { text: null },
                name: 'Filename',
                description: 'Template of a filename. Variable available is `entity_id`.',
            },
        },
        target: { entity: [{ domain: ['camera'] }] },
    },
    play_stream: {
        name: 'Play stream',
        description: 'Plays the camera stream on a supported media player.',
        fields: {
            media_player: {
                required: true,
                selector: { entity: { domain: 'media_player' } },
                name: 'Media player',
                description: 'Media players to stream to.',
            },
            format: {
                default: 'hls',
                selector: { select: { options: ['hls'] } },
                name: 'Format',
                description: 'Stream format supported by the media player.',
            },
        },
        target: { entity: [{ domain: ['camera'] }] },
    },
    record: {
        name: 'Record',
        description: 'Creates a recording of a live camera feed.',
        fields: {
            filename: {
                required: true,
                example: '/tmp/snapshot_{{ entity_id.name }}.mp4',
                selector: { text: null },
                name: 'Filename',
                description: 'Template of a filename. Variable available is `entity_id`.',
            },
            duration: {
                default: 30,
                selector: { number: { min: 1, max: 3600, unit_of_measurement: 'seconds' } },
                name: 'Duration',
                description: 'Planned duration of the recording. The actual duration may vary.',
            },
            lookback: {
                default: 0,
                selector: { number: { min: 0, max: 300, unit_of_measurement: 'seconds' } },
                name: 'Lookback',
                description:
                    'Planned lookback period to include in the recording (in addition to the duration). Only available if there is currently an active HLS stream. The actual length of the lookback period may vary.',
            },
        },
        target: { entity: [{ domain: ['camera'] }] },
    },
};
// Camera services are not actually handled — remove to prevent accidental routing
delete adapterData.services.camera;
