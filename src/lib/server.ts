import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { EXIT_CODES } from '@iobroker/adapter-core';
import { handleAutoEntitiesCard } from './modules/autoEntities';
import * as utils from './entities/utils';
import { BaseEntity } from './entities/baseEntity';
import { getRegistryKey } from './entities/entity_id';
import { getFriendlyName } from './entities/friendly_name';
import { applyImageAttributes } from './entities/imageEntity';
import { computeSunState } from './sun';
import { iobState2EntityState } from './converters/genericConverter';
import { Converter } from './converters/converter';
import * as converterSwitch from './converters/switch';
import * as converterTimer from './converters/timer';
import * as converterBinarySensors from './converters/binary_sensor';
import * as converterSensors from './converters/sensor';
import * as converterGeoLocation from './converters/geo_location';
import * as converterDeviceTracker from './converters/deviceTracker';
import * as converterZone from './converters/zone';
import { buildManualViaConverter, syntheticControlStates } from './converters/syntheticControl';
import { applyCustomAttributes, collectCustomAttributes } from './converters/manualStates';
import { cardsVersion, detectCardVersion, extraModuleScript, staticCardUrl, stripCardsVersion } from './cards';
import { stateToResponse } from './stateResponse';
import { toCurrencyCode } from './currency';
import { normalizeStates } from './statesMap';
import * as converterDatetime from './converters/input_datetime';
import * as converterAlarmCP from './converters/alarm_control_panel';
import * as converterInputSelect from './converters/input_select';
import * as convertFan from './converters/fan';
import * as converterClimate from './converters/climate';
import * as converterLight from './converters/light';
import './converters/lock';
import './converters/camera';
import './converters/weather';
import './converters/cover';
import './converters/vacuum';
import './converters/humidifier';
import './converters/water_heater';
import './converters/media_player';
import './converters/tv';
import './converters/select';
import BrowserModModule from './modules/browser_mod';
import HistoryModule from './modules/history';
import ConversationModule from './modules/conversation';
import LogbookModule from './modules/logbook';
import PersistentNotifications from './modules/persistentNotifications';
import TodoModule from './modules/todo';
import PersonModule from './modules/person';
import StatisticsRecorderModule from './modules/statisticsRecorder';
import EntityRegistry from './modules/entityRegistry';
import DashboardModule from './modules/dashboard';
import DeviceRegistryModule from './modules/deviceRegistry';
import AreaRegistryModule from './modules/areaRegistry';
import EnergyModule from './modules/energyModule';
import UserDataModule from './modules/userData';
import MapTilesModule from './modules/mapTiles';
import ThemesModule from './modules/themes';
import PANELS from './panels';
import TemplateModule from './modules/template';
import ConditionModule from './modules/condition';
import CompatModule from './modules/compat';
import SystemHealthModule from './modules/systemHealth';
import {
    type AuthSession,
    type AuthSessions,
    TIMEOUT_PASSWORD_ENTER,
    addAccessToken,
    findSessionByAccessToken,
    findSessionByRefreshToken,
    isSessionAlive,
    passwordFingerprint,
    removeExpiredSessions,
    sessionsToEndForUser,
    touchSession,
} from './authSessions';
import { panelsForUser, requiresAdmin } from './adminCommands';
import { FORGOT_PASSWORD_PATH, forgotPasswordPage } from './forgotPassword';
import { collectHealth, type HealthFinding } from './health';
import type { ListContext } from './listApi';
import { OwnWrites } from './ownWrites';
import MediaSourceModule from './modules/mediaSource';
import SearchModule from './modules/search';
import ImageModule from './modules/image';
import CalendarModule from './modules/calendar';
import WeatherForecastModule from './modules/weatherForecast';
import IoBrokerModule from './modules/iobroker';
import { migrateStorageObjects } from './modules/storage';
import { resolvePathInside, hasParentSegment } from './safePath';
import type { IModule } from './modules/iModule';

type Modules = {
    browserMod: InstanceType<typeof BrowserModModule>;
    conversation: InstanceType<typeof ConversationModule>;
    logbook: InstanceType<typeof LogbookModule>;
    notifications: InstanceType<typeof PersistentNotifications>;
    todo: InstanceType<typeof TodoModule>;
    person: InstanceType<typeof PersonModule>;
    entityRegistry: InstanceType<typeof EntityRegistry>;
    dashboard: InstanceType<typeof DashboardModule>;
    deviceRegistry: InstanceType<typeof DeviceRegistryModule>;
    areaRegistry: InstanceType<typeof AreaRegistryModule>;
    energy: InstanceType<typeof EnergyModule>;
    userData: InstanceType<typeof UserDataModule>;
    mapTiles: InstanceType<typeof MapTilesModule>;
    themes: InstanceType<typeof ThemesModule>;
    template: InstanceType<typeof TemplateModule>;
    condition: InstanceType<typeof ConditionModule>;
    compat: InstanceType<typeof CompatModule>;
    systemHealth: InstanceType<typeof SystemHealthModule>;
    mediaSource: InstanceType<typeof MediaSourceModule>;
    search: InstanceType<typeof SearchModule>;
    image: InstanceType<typeof ImageModule>;
    calendar: InstanceType<typeof CalendarModule>;
    weatherForecast: InstanceType<typeof WeatherForecastModule>;
    iobroker: InstanceType<typeof IoBrokerModule>;
    history: InstanceType<typeof HistoryModule>;
    statisticsRecorder: InstanceType<typeof StatisticsRecorderModule>;
};

// Modules without TypeScript types — keep as require

const WebSocket = require('ws');

const bodyParser = require('body-parser');
const compression = require('compression');

const multer = require('multer');

const mime = require('mime');

const jstz = require('jstimezonedetect');

const entityData = require('../../lib/dataSingleton');

const ChannelDetector = require('@iobroker/type-detector').default;

// Units a sensor device_class can be displayed/converted to (sensor/device_class_convertible_units),
// mirroring Home Assistant's unit converters. Mainly used by the energy dashboard setup.
const CONVERTIBLE_UNITS: Record<string, string[]> = {
    energy: ['Wh', 'kWh', 'MWh', 'GWh', 'TWh', 'J', 'kJ', 'MJ', 'GJ', 'cal', 'kcal', 'Mcal', 'Gcal'],
    power: ['mW', 'W', 'kW', 'MW', 'GW', 'TW'],
    gas: ['L', 'm³', 'ft³', 'CCF'],
    water: ['L', 'mL', 'm³', 'ft³', 'CCF', 'gal', 'fl. oz.'],
    volume: ['L', 'mL', 'm³', 'ft³', 'CCF', 'gal', 'fl. oz.'],
    temperature: ['°C', '°F', 'K'],
    pressure: ['Pa', 'hPa', 'kPa', 'bar', 'cbar', 'mbar', 'mmHg', 'inHg', 'psi'],
    speed: ['m/s', 'km/h', 'mph', 'ft/s', 'kn'],
    distance: ['km', 'm', 'cm', 'mm', 'mi', 'yd', 'in', 'ft', 'nmi'],
};

const TIMEOUT_AUTH_CODE = 10000; // 10sec
const ROOT_DIR = '../../hass_frontend';

//frontend expects only YYYY.MM.DD -> omit the rest.
const VERSION = fs
    .readFileSync(`${getRootPath()}version.txt`, 'utf8')
    .replace(/(\d{4})(\d{2})(\d{2})\.(\d).*/s, '$1.$2.$3');
const NO_TOKEN = 'no_token';

// Our own version (not the frontend's), used to identify this adapter to the map tile servers.
const ADAPTER_VERSION: string = (require('../../package.json') as { version: string }).version;

function getRootPath() {
    if (ROOT_DIR.match(/^\w:/) || ROOT_DIR.startsWith('/')) {
        return `${ROOT_DIR}/`;
    }
    return path.resolve(`${__dirname}/${ROOT_DIR}`) + path.sep;
}

const generateRandomToken = function (callback: (err: string | false, token?: string) => void): void {
    crypto.randomBytes(256, (_ex, buffer) => {
        crypto.randomBytes(32, (ex, secret) => {
            if (ex) {
                return callback('server_error');
            }

            const token = crypto.createHmac('sha256', secret).update(buffer).digest('hex');

            callback(false, token);
        });
    });
};

/*
possible HASS entity types:
- fan
- input_boolean
- light => STATE on/off, attributes: [brightness, hs_color([h,s]), min_mireds, max_mireds, color_temp, white_value, effect_list, effect, supported_features ], commands: turn_on(brightness_pct, hs_color, brightness, color_temp, white_value, effect), turn_off, toggle
  supported_features: brightness=0x01, colorTemp=0x02, effectList=0x04, color=0x10, whiteValue=0x80
- switch => STATE on/off, attributes: [brightness, hs_color], commands: turn_on, turn_off, toggle
- group
- automation
- climate => STATE on/off, attributes: [current_temperature, operation_mode, operation_list, target_temp_step, target_temp_low, target_temp_high,min_temp, max_temp, temperature], commands:
- cover
- configurator
- input_select
- input_number
- input_text
- lock
- media_player =>
    STATE on/off/playing/paused/idle/standby/unknown,
    attributes: [media_content_type(music/game/music/tvshow/...), entity_picture(as cover), media_duration, supported_features, is_volume_muted, volume_level, media_duration, media_position, media_position_updated_at, media_title, media_artist, media_series_title, media_season, media_episode, app_name, source, source_list, sound_mode, sound_mode_list],
    commands: media_play_pause, media_next_track, media_play_pause, media_previous_track, volume_set(volume_level), turn_off, turn_on, volume_down, volume_mute(is_volume_muted), volume_up, select_source(source), select_sound_mode(sound_mode),
    features for supported_features: PAUSE 0x1, volume_set 0x4, volume_mute 0x8, media_previous_track 0x10, media_next_track 0x20, turn_on 0x80, turn_off 0x100, play_media 0x200, volume_down/volume_up 0x400, select_source 0x800, select_sound_mode (0x10000), play (0x4000)
- scene
- script
- timer => STATE idle/paused/active, attributes: [remaining]
- vacuum
- water_heater
- weblink
- camera
- history_graph
- input_datetime
- sun
- updater
- binary_sensor => STATE on/off
- geo_location => attributes: [latitude, longitude, passive, icon, radius, entity_picture, gps_accuracy, source]
- weather => STATE any-text(no icon)/clear-night/cloudy/fog/hail/lightning/lightning-rainy/partlycloudy/pouring/rainy/snowy/snowy-rainy/sunny/windy/windy-variant, attributes: [temperature, pressure, humidity, wind_speed, wind_bearing, forecast]
       forecast is an array with max 5 items [{datetime: something for new Date(aa), temperature, templow, condition(see STATE), precipitation}, {...}]
 */

const staticOptions = {
    // Seconds - this goes into the Cache-Control header as-is. It used to be multiplied by 1000
    // (milliseconds), which told browsers to cache everything for about 85 years.
    maxAge: 2678400, // 31 days
};

// Frontend files carry a content hash in their name, so a new build is a new url: they can be cached
// forever. That matters for a remote connection (e.g. ioBroker.pro), where the frontend's ~2500 small
// files would otherwise be fetched through the cloud on every load.
const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';
// The entry points have no hash in their name - caching them would hide a frontend update.
// `no-cache` still allows the browser to keep them, it just has to revalidate (a cheap 304).
const REVALIDATE_CACHE = 'no-cache';

/**
 * Whether a file name carries a content hash (`core.3a73894c712f397c.js`, `af-09b920...json`), which
 * makes it safe to cache forever. Everything else under /static (the map style, leaflet.css, icons)
 * keeps its name across frontend versions and only gets the normal cache time.
 *
 * @param name - the file name
 */
function looksHashed(name: string): boolean {
    return /(^|[.\-_])[0-9a-f]{8,}\./.test(name);
}

type AdapterInstance = ioBroker.Adapter & { config: Record<string, unknown> };

interface WebServerOptions {
    adapter: AdapterInstance;
    server: unknown;
    app: unknown;
    words?: Record<string, unknown>;
}

/**
 * WebServer class, handles incomming requests and manages websocket connections.
 */
class WebServer {
    adapter: any;

    config: any;

    log: any;
    lang: string;

    detector: any;

    words: any;

    systemConfig: any;

    private _lovelaceConfig: any;
    /** the writes of the main dashboard config whose change of the object has not come back yet */
    private readonly _ownConfigWrites = new OwnWrites();

    private _ressourceConfig: any[];
    /** file name below `cards/` -> its modification time, filled by `_listFiles()` */
    private _cardModified: Record<string, number> = {};
    /** Remembers which frontend files have a `.br` next to them (see _sendStaticFile). */
    private _brotliFiles = new Map<string, boolean>();
    /** Collects a burst of card file changes into one rescan. */
    private _cardsChangedTimer: ioBroker.Timeout | null = null;
    private _requestableFiles: string[];

    private _subscribed: any[];
    /** true when we subscribed to all foreign states ('*') and filter in onStateChange instead. */
    private _subscribedAll = false;

    private _server: any;

    private _app: any;

    private _auth_flows: AuthSessions;
    /** a session was used since the sessions were stored the last time */
    private _authDirty = false;

    private _objectData: {
        objects: Record<string, any>;
        ids: string[];

        rooms: Record<string, ioBroker.Object>;

        functions: Record<string, ioBroker.Object>;
        roomNames: Record<string, string>;
        funcNames: Record<string, string>;
        updatedIds: string[];
        usedKeys: string[];
    };

    private _modules!: Modules;

    /**
     * Patterns of our own states we react to. While subscribed to all states ('*') they are not
     * subscribed on top of it: a states database that fans out per matching pattern - redis does -
     * delivers such a change twice, and a write to notifications.add then created two notifications.
     */
    private readonly _ownStatePatterns = ['control.*', 'notifications.*', 'instances.*', 'conversation'];
    private _ownStatesSubscribed = false;

    private _wss: any;
    private _indexHtml: string | undefined;
    private _clearInterval: ioBroker.Interval | null | undefined;
    private _sunInterval: ioBroker.Interval | null | undefined;
    private _sunLocationWarned: boolean | undefined;
    /** the entities are read and the server answers */
    private _ready = false;
    private _updateTimer: ioBroker.Timeout | null | undefined;

    /**
     * Constructor of the WebServer class.
     *
     * @param options object with options from the adapter.
     */
    constructor(options: WebServerOptions) {
        this._lovelaceConfig = null;
        this._ressourceConfig = []; //new place to store custom cards (modules) and stuff.
        this.adapter = options.adapter;
        this.config = this.adapter.config;
        this.log = this.adapter.log;
        this.lang = this.config.language || 'en';
        this.detector = new ChannelDetector();
        this.config.ttl = parseInt(this.config.ttl, 10) || 3600;
        this.words = options.words || {};

        //setup entityData:
        entityData.adapter = this.adapter;
        entityData.log = this.adapter.log;
        entityData.words = this.words;
        entityData.server = this;
        // Auto entity_id format for newly created automatic entities: 'name' | 'roomFunction' | 'iobId'.
        entityData.autoEntityIdFormat = (this.config.autoEntityIdFormat as string) || 'name';

        //files that might be requested from frontend and are delivered using readFile. No authority check is applied here!
        this._requestableFiles = [];

        this._subscribed = [];
        this._server = options.server;
        this._app = options.app;
        this._auth_flows = {};

        //object data for updates:
        this._objectData = {
            objects: {}, //id -> object storage
            ids: [], //array of object ids.
            rooms: {},
            functions: {},
            roomNames: {}, //id -> name storage
            funcNames: {},
            updatedIds: [], //temporary storage for updated ids
            usedKeys: [], //temporary storage for used keys (type-detector)
        };

        //initialize modules.
        const person = new PersonModule({ adapter: this.adapter });
        this._modules = {
            browserMod: new BrowserModModule({
                adapter: this.adapter,
                objects: this._objectData.objects,
            }),
            conversation: new ConversationModule({
                adapter: this.adapter,
                sendResponse: (ws: unknown, id: unknown, result?: unknown) => this._sendResponse(ws, id, result),
                lang: this.lang,
                words: this.words,
                assistant: this.config.assistantInstance,
                defaultUser: this.config.defaultUser,
            }),
            logbook: new LogbookModule({
                adapter: this.adapter,
                getUsedEntityIDs: () => {
                    const entities: string[] = [];
                    this._flatJSON(this._lovelaceConfig ? this._lovelaceConfig.views : {}, entities);
                    return entities;
                },
                resolveUser: (ws: any) => this._modules.person.getUserIDFromName(ws?.__auth?.username),
            }),
            notifications: new PersistentNotifications({
                adapter: this.adapter,
                server: this,
            }),
            todo: new TodoModule({
                adapter: this.adapter,
                entityData: entityData,
                server: this,
                getWebsocketServer: () => this._wss,
            }),
            person,
            entityRegistry: new EntityRegistry({
                adapter: this.adapter,
                entityData: entityData,
                sendResponse: (ws: unknown, id: unknown, result: unknown) => this._sendResponse(ws, id, result),
                sendUpdate: (type: string, data?: unknown) => this._sendUpdate(type, data),
                renameEntityIdInConfigs: (oldId: string, newId: string) => this._renameEntityIdInConfigs(oldId, newId),
            }),
            dashboard: new DashboardModule({
                adapter: this.adapter,
                sendResponse: (ws: unknown, id: unknown, result: unknown) => this._sendResponse(ws, id, result),
                sendUpdate: (type: string) => this._sendUpdate(type),
            }),
            deviceRegistry: new DeviceRegistryModule({
                adapter: this.adapter,
                entityData,
                sendResponse: (ws: unknown, id: unknown, result: unknown) => this._sendResponse(ws, id, result),
                getObject: (id: string) => this._objectData.objects[id],
            }),
            areaRegistry: new AreaRegistryModule({
                adapter: this.adapter,
                rooms: this._objectData.rooms,
                sendResponse: (ws: unknown, id: unknown, result: unknown) => this._sendResponse(ws, id, result),
                sendUpdate: (type: string) => this._sendUpdate(type),
            }),
            energy: new EnergyModule({
                adapter: this.adapter,
                sendResponse: (ws: unknown, id: unknown, result: unknown) => this._sendResponse(ws, id, result),
            }),
            userData: new UserDataModule({
                adapter: this.adapter,
                sendResponse: (ws: unknown, id: unknown, result: unknown) => this._sendResponse(ws, id, result),
                // Read lazily: the system language is only known once system.config was read.
                getLanguage: () => this.lang,
                // browser_mod can set a default dashboard per user, per browser or globally.
                getDefaultPanel: (ws: any) => this._modules.browserMod.getDefaultPanel(ws),
                getGlobalDefaultPanel: () => this._modules.browserMod.getGlobalDefaultPanel(),
            }),
            mapTiles: new MapTilesModule({ adapter: this.adapter, version: ADAPTER_VERSION }),
            themes: new ThemesModule({
                adapter: this.adapter,
                sendUpdate: (type: string) => this._sendUpdate(type),
            }),
            template: new TemplateModule({
                adapter: this.adapter,
                sendResponse: (ws: unknown, id: unknown, result?: unknown) => this._sendResponse(ws, id, result),
                subscribeState: (id: string) => this._subscribeExtraState(id),
            }),
            iobroker: new IoBrokerModule({
                adapter: this.adapter,
                sendResponse: (ws: unknown, id: unknown, result?: unknown) => this._sendResponse(ws, id, result),
                getUserIDFromName: (name: string | undefined) => this._modules.person.getUserIDFromName(name),
                subscribeState: (id: string) => this._subscribeExtraState(id),
                getLanguage: () => this.lang,
            }),
            condition: new ConditionModule({
                adapter: this.adapter,
                sendResponse: (ws: unknown, id: unknown, result?: unknown) => this._sendResponse(ws, id, result),
            }),
            compat: new CompatModule({
                sendResponse: (ws: unknown, id: unknown, result?: unknown) => this._sendResponse(ws, id, result),
            }),
            systemHealth: new SystemHealthModule({
                adapter: this.adapter,
                isAdmin: async (ws: unknown) => (await this._getCurrentUser(ws)).is_admin,
                getEntityCount: () => entityData.entities.length,
            }),
            mediaSource: new MediaSourceModule({
                adapter: this.adapter,
                sendResponse: (ws: unknown, id: unknown, result?: unknown) => this._sendResponse(ws, id, result),
                entityData,
            }),
            search: new SearchModule({
                sendResponse: (ws: unknown, id: unknown, result?: unknown) => this._sendResponse(ws, id, result),
                entityData,
            }),
            calendar: new CalendarModule({
                adapter: this.adapter,
                sendResponse: (ws: unknown, id: unknown, result?: unknown) => this._sendResponse(ws, id, result),
                entityData,
                getUserIDFromName: (name: string | undefined) => this._modules.person.getUserIDFromName(name),
            }),
            weatherForecast: new WeatherForecastModule({
                sendResponse: (ws: unknown, id: unknown, result?: unknown) => this._sendResponse(ws, id, result),
                entityData,
            }),
            image: new ImageModule({
                adapter: this.adapter,
                entityData,
                getUserIDFromName: (name: unknown) => this._modules.person.getUserIDFromName(name as string),
                resolveUser: ({ entityId, token, accessToken, url, reqUser, entity }) => {
                    let userName: string | undefined;
                    if (
                        this.config.auth !== false &&
                        (token || accessToken) &&
                        !this._requestableFiles.includes(url as string) &&
                        !entityData.entityIconUrls.includes(url)
                    ) {
                        if (accessToken) {
                            const flowId = findSessionByAccessToken(this._auth_flows, accessToken, Date.now());
                            if (!flowId) {
                                throw new Error('Invalid token!');
                            }
                            userName = this._auth_flows[flowId].username;
                        } else if (token && entity?.attributes.access_token !== token) {
                            this.log.warn(`Invalid access token for ${entityId} - ${token as string}`);
                            throw new Error(`Invalid access token for ${entityId} - ${token as string}`);
                        } else {
                            userName = reqUser as string | undefined;
                        }
                    }
                    return userName;
                },
            }),
            history: new HistoryModule({
                adapter: this.adapter,
                entityData: entityData,
                personModule: person,
            }),
            statisticsRecorder: new StatisticsRecorderModule({
                adapter: this.adapter,
                server: this,
                log: this.log,
                personModule: person,
                dataSingleton: entityData,
                // Costs of the energy dashboard: calculated from an energy meter and its price.
                getCostStatistic: (statisticId: string) => this._modules.energy.getCostStatistic(statisticId),
                getCurrency: () => toCurrencyCode(this.systemConfig?.currency),
            }),
        };

        if (this.adapter.config.updateTimeout !== undefined) {
            this.adapter.config.updateTimeout = Math.max(100, Math.min(this.adapter.config.updateTimeout, 30000));
        }

        // Move legacy root storage objects into the `storage` folder before any module reads them.
        const storageReady = migrateStorageObjects(this.adapter);
        // Entity conversion relies on the registry's restored entity_id reservations
        // (converter uses getReservedEntityId), so _readAllEntities must wait for this.
        const entityRegistryReady = storageReady.then(() => this._modules.entityRegistry.init());

        const concurrentPromises = [
            this._modules.todo.init(),
            this._modules.person.init(),
            entityRegistryReady,
            storageReady.then(() => this._modules.areaRegistry.init()),
            storageReady.then(() => this._modules.energy.init()),
            storageReady.then(() => this._modules.dashboard.init()),
            storageReady.then(() => this._modules.userData.init()),
            this._modules.mapTiles.init(),
            this.adapter
                .getForeignObjectAsync('system.config')
                .then((config: any) => {
                    this.lang = this.config.language || config.common.language;
                    entityData.lang = this.lang;
                    this.systemConfig = config.common;
                    this.systemConfig.ts = config.ts;
                    this._updateConstantEntities();

                    return this.adapter.getObjectAsync('configuration');
                })
                .then((config: any) => {
                    if (config && config.native && config.native.title) {
                        this._lovelaceConfig = config.native;
                    } else {
                        this._lovelaceConfig = require('../../lib/defaultConfig');
                    }
                })
                .then(() => this._modules.browserMod.init(this._lovelaceConfig)),
            entityRegistryReady.then(() => this._readAllEntities()),
            this._listFiles().then(() => this._watchCardFiles()),
            this._modules.themes.init(),
        ];

        Promise.all(concurrentPromises)
            .then(() => {
                this.adapter.subscribeObjects('configuration');
                this._subscribeOwnStates();
                this._init();
                for (const mod of Object.values(this._modules) as IModule[]) {
                    mod.augmentServices?.(entityData.services);
                }

                // check every minute
                if (this.config.auth !== false) {
                    this._clearInterval = this.adapter.setInterval(() => this.clearAuth(), 60000);
                }
                // keep the synthetic sun.sun entity (elevation/azimuth/next_*) up to date
                this._sunInterval = this.adapter.setInterval(() => this._updateSunEntity(), 60000);
                this._ready = true;
                this.adapter.setState('info.readyForClients', true, true);
                this.log.debug('Initialization done.');
            })
            .catch(err => {
                this.log.error(`Initialization error: ${err}`);
                if (typeof this.adapter.terminate === 'function') {
                    this.adapter.terminate(EXIT_CODES.INVALID_ADAPTER_CONFIG);
                } else {
                    process.exit(EXIT_CODES.INVALID_ADAPTER_CONFIG);
                }
            });
    }

    /**
     * Generate all entities from object database using type-detector and custom settings.
     *
     * @returns resolves, when done.
     */
    async _readAllEntities() {
        const smartDevices = await this._updateDevices();
        for (const entity of smartDevices) {
            entity.registerInCaches();
        }
        await this._getManualEntities(); //creates manual entities.
        //now all entities are created. Check for icon urls:
        for (const entity of entityData.entities) {
            if (entity.attributes.entity_picture && !entity.attributes.entity_picture.match(/^data:image\//)) {
                const url = entity.attributes.entity_picture.replace(/^\./, '');
                if (!entityData.entityIconUrls.includes(url)) {
                    entityData.entityIconUrls.push(url);
                }
            }
        }
        await this._getAllStates();
        await this._manageSubscribesFromConfig();
        this.log.debug('entitiesUpdated for startup.');
        this.log.debug('entities: init done');
        await this.adapter.setStateAsync('info.entitiesUpdated', true, true);
    }

    /**
     * Remove auth sessions that expired.
     */
    clearAuth() {
        const removed = removeExpiredSessions(this._auth_flows, Date.now());
        if (removed.length) {
            this.log.debug(`Removed ${removed.length} expired session(s) or login form(s).`);
        }
        if (removed.length || this._authDirty) {
            this._authDirty = false;
            this._saveAuth();
        }
    }

    /**
     * Generates entities from custom settings (TODO: name is misguiding!!)
     *
     * @returns resolves, when done.
     */
    async _getManualEntities() {
        try {
            // Build the list from _objectData.objects (already loaded by _readObjects()) rather than
            // the 'custom' view, whose index can be stale after rapid setObject calls in tests.
            const ids: string[] = [];
            for (const id of Object.keys(this._objectData.objects)) {
                const obj = this._objectData.objects[id];
                if (obj?.common?.custom?.[this.adapter.namespace]) {
                    ids.push(id);
                }
            }
            ids.push(`${this.adapter.namespace}.control.alarm`);

            const created: BaseEntity[] = [];
            for (const id of ids) {
                const entities = await this._processManualEntity(id);
                for (const entity of entities) {
                    created.push(entity);
                    entity.registerInCaches();
                }
            }
            this._modules.entityRegistry.handleUpdatedEntities(
                created as unknown as Parameters<typeof this._modules.entityRegistry.handleUpdatedEntities>[0],
                false,
            );
        } catch (e: any) {
            this.adapter.log.error(`Could not get object view for getAllEntities: ${e.toString()} - ${e.stack}`);
        }
    }

    // ------------------------------- START OF CONVERTERS ---------------------------------------- //

    // Process manually created entity
    /**
     * Create manual entities from custom-part. Process one object here.
     *
     * @param id of ioBroker object
     * @returns manual entity
     */
    async _processManualEntity(id: string): Promise<BaseEntity[]> {
        const entities = await this._buildManualEntities(id);
        if (entities.length) {
            const custom = this._objectData.objects[id]?.common?.custom?.[this.adapter.namespace];
            if (custom) {
                // The objects tell us whether a state holds JSON (array/object), which decides how
                // its value is read.
                await this._loadObjects(collectCustomAttributes(custom).map(mapping => mapping.getId));
                // Expert setting: arbitrary attributes fed from picked states. Applied last so it
                // also works for the types that are built by a converter.
                applyCustomAttributes(entities[0], custom, this._objectData.objects);
            }
        }
        return entities;
    }

    /**
     * Make sure the given ioBroker objects are in the shared cache.
     *
     * @param ids - ioBroker object ids to load
     */
    async _loadObjects(ids: string[]): Promise<void> {
        for (const stateId of ids) {
            if (stateId && !this._objectData.objects[stateId]) {
                try {
                    this._objectData.objects[stateId] = await this.adapter.getForeignObjectAsync(stateId);
                } catch (e: any) {
                    this.adapter.log.warn(`Could not get object ${stateId}: ${e}`);
                }
            }
        }
    }

    /**
     * Build the entities for a manually configured object (without the expert attributes, those are
     * added by the caller).
     *
     * @param id of ioBroker object
     * @returns manual entities
     */
    async _buildManualEntities(id: string): Promise<BaseEntity[]> {
        try {
            // Prefer the in-process object cache (kept current by onObjectChange) to
            // avoid stale data from some DB view implementations.
            const obj = this._objectData.objects[id] ?? (await this.adapter.getForeignObjectAsync(id));
            if (!obj) {
                return [];
            }
            if (!this._objectData.objects[id]) {
                this._objectData.objects[id] = obj;
            }
            if (id === `${this.adapter.namespace}.control.alarm`) {
                obj.common.custom = obj.common.custom || {};
                obj.common.custom[this.adapter.namespace] = obj.common.custom[this.adapter.namespace] || {};
                obj.common.custom[this.adapter.namespace].name =
                    obj.common.custom[this.adapter.namespace].name || 'defaultAlarm';
                obj.common.custom[this.adapter.namespace].entity = 'alarm_control_panel';
                obj.common.custom[this.adapter.namespace].states = {
                    state: id,
                    arm_state: `${this.adapter.namespace}.control.alarm_arm_state`,
                };
            } else if (!obj.common?.custom?.[this.adapter.namespace]) {
                // Object has no custom settings for this namespace — skip silently.
                return [];
            }
            const custom = obj.common.custom[this.adapter.namespace] || {};
            const entityType = custom.entity || utils.autoDetermineEntityType(obj);
            // ... no... don't force entityId of manually created entities... user is in control here and at fault, if something breaks.
            //const forcedEntityId = this._modules.entityRegistry.getEntityId(id);
            const entity_id = utils.createEntityNameFromCustom(obj, this.adapter.namespace); //maybe use forced id if no id set in object... but does that happen at all?

            // Synthetic-control bridge: some types (e.g. cover) are built by synthesizing a
            // type-detector PatternControl from the picked states and running the real converter, so
            // the full converter logic is reused instead of a bespoke processManualEntity.
            // Only take the bridge when the user actually picked at least one state; with no picked
            // states fall through to the legacy/bespoke path (e.g. a manual light/climate with no
            // states picker still works off the main object as before).
            const bridgeStates = syntheticControlStates(entityType, custom);
            if (bridgeStates && Object.keys(bridgeStates).length > 0) {
                for (const stateId of Object.values(bridgeStates)) {
                    if (stateId && !this._objectData.objects[stateId]) {
                        try {
                            this._objectData.objects[stateId] = await this.adapter.getForeignObjectAsync(stateId);
                        } catch (e: any) {
                            this.adapter.log.warn(`Could not get object ${stateId} for manual ${entityType}: ${e}`);
                        }
                    }
                }
                return buildManualViaConverter({
                    entityType,
                    id,
                    custom,
                    objects: this._objectData.objects,
                    adapter: this.adapter,
                    entityRegistry: this._modules.entityRegistry,
                    forcedEntityId: entity_id,
                });
            }

            const entity = new BaseEntity(null, null, null, obj, entityType, entity_id);

            if (
                custom.attr_assumed_state &&
                ['switch', 'light', 'cover', 'climate', 'fan', 'humidifier', 'group', 'water_heater'].includes(
                    entityType,
                )
            ) {
                entity.attributes.assumed_state = true;
            }

            entity.context.STATE = { getId: id, setId: id, attribute: 'state' as const };
            if (obj && obj.common && obj.common.states && ['string', 'number'].includes(obj.common.type)) {
                // common.states can be a string of pairs ("0:off;1:on") - the map it describes.
                const states = normalizeStates(obj.common.states);
                // An array is used as an index map here, as before - only the way back needs keys.
                entity.context.STATE.map2lovelace = states as Record<string | number, string | number> | undefined;
                if (states && !Array.isArray(states)) {
                    entity.context.STATE.map2iob = {};
                    Object.keys(states).forEach(k => (entity.context.STATE.map2iob![states[k]] = k));
                }
            }

            entity.addID2entity(id);
            if (custom.states && custom.states.stateRead) {
                entity.context.STATE.getId = custom.states.stateRead;
                entity.addID2entity(custom.states.stateRead);
            }
            entity.isManual = true;
            if (custom.states) {
                if (custom.states.state && custom.states.state !== id) {
                    this.log.error(
                        `Please define custom settings on main object ${custom.states.state} and not on ${id}. Entity skipped`,
                    );
                    return [];
                }
                custom.states.state = id;

                //get objects of all necessary additional ids here:
                for (const stateId of Object.values(custom.states as Record<string, string>)) {
                    if (!this._objectData.objects[stateId]) {
                        try {
                            this._objectData.objects[stateId] = await this.adapter.getForeignObjectAsync(stateId);
                        } catch (e: any) {
                            this.adapter.log.warn(
                                `Could not get object ${stateId} for manual entity ${entity_id} please check config in ${id}. Error: ${e}`,
                            );
                        }
                    }
                }
                entity.fillFromStates(custom.states);
            }
            for (const key of Object.keys(custom)) {
                // Skip empty values so a cleared select ("none") does not set an empty attribute.
                if (
                    key.startsWith('attr_') &&
                    custom[key] !== '' &&
                    custom[key] !== undefined &&
                    custom[key] !== null
                ) {
                    const attributeName = key.substring('attr_'.length);
                    entity.attributes[attributeName] = custom[key];
                }
            }

            this.log.debug(`Create manual ${entityType} device: ${entity.entity_id} - ${id}`);
            if (entityType === 'light') {
                return converterLight.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'input_datetime') {
                return converterDatetime.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'binary_sensor') {
                return converterBinarySensors.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'sensor') {
                return converterSensors.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'climate') {
                return converterClimate.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'geo_location') {
                return converterGeoLocation.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'device_tracker' || entityType === 'person') {
                return converterDeviceTracker.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'zone') {
                return converterZone.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'camera') {
                entity.context.STATE = { getValue: 'on', getId: null, attribute: 'state' as const };
                entity.context.ATTRIBUTES = [{ getId: id, attribute: 'url' }];
                entity.attributes.code_format = 'number';
                entity.attributes.access_token = crypto
                    .createHmac(
                        'sha256',
                        (crypto.webcrypto.getRandomValues(new Uint32Array(1))[0] * 1000000000).toString(),
                    )
                    .update(Date.now().toString())
                    .digest('hex');
                entity.attributes.model_name = 'Simulated URL';
                entity.attributes.brand = 'ioBroker';
                entity.attributes.motion_detection = false;
            } else if (entityType === 'image') {
                // A still picture instead of the camera the image types used to be mapped to.
                applyImageAttributes(entity, entity.context.STATE.getId || id);
            } else if (entityType === 'alarm_control_panel') {
                return converterAlarmCP.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'input_number') {
                entity.attributes.min = obj.common.min !== undefined ? obj.common.min : 0;
                entity.attributes.max = obj.common.max !== undefined ? obj.common.max : 100;
                entity.attributes.step = obj.common.step || 1;
                entity.attributes.mode =
                    entity.attributes.mode || obj.common.custom[this.adapter.namespace].mode || 'slider'; // or box, will become input box.
                const state = await this.adapter.getForeignStateAsync(id);
                entity.attributes.initial = state ? state.val || 0 : 0;
            } else if (entityType === 'input_boolean') {
                const state = await this.adapter.getForeignStateAsync(id);
                entity.attributes.initial = iobState2EntityState(entity, state ? state.val : undefined, 'initial');
            } else if (entityType === 'input_select') {
                return converterInputSelect.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'fan') {
                return convertFan.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'todo') {
                return this._modules.todo.processManualEntity(
                    id,
                    obj,
                    entity as unknown as Parameters<typeof this._modules.todo.processManualEntity>[2],
                    this._objectData.objects,
                    custom,
                ) as unknown as BaseEntity[];
            } else if (entityType === 'switch') {
                return converterSwitch.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            } else if (entityType === 'timer') {
                return converterTimer.processManualEntity(id, obj, entity, this._objectData.objects, custom);
            }

            entity.addID2entity(id);

            return [entity];
        } catch (e: any) {
            this.adapter.log.error(`Could not process manual entity ${id}: ${e.toString()} - ${e.stack}`);
        }
        return [];
    }

    /**
     * Process a single service call from the frontend.
     *
     * @param ws websocket connection to the frontend
     * @param data data of the service call
     * @param entity_id entity id connected to the call. Required to be a single id in this function.
     * @returns resolves when done.
     */
    async _processSingleCall(ws: any, data: any, entity_id: string) {
        const user = this._modules.person.getUserIDFromName(ws.__auth?.username);

        const entity = entityData.entityId2Entity[entity_id];
        const id = entity.context.STATE.setId;

        if (entity.context.COMMANDS) {
            const command = entity.context.COMMANDS.find((c: any) => c.service === data.service);
            if (command && command.parseCommand) {
                return command
                    .parseCommand(entity, command, data, user)
                    .then((result: any) => this._sendResponse(ws, data.id, result))
                    .catch((e: any) => this._sendResponse(ws, data.id, { result: false, error: e.message || e }));
            }
        }

        if (data.service === 'toggle') {
            this.log.debug(`toggle ${id}`);

            this.adapter.getForeignState(id, { user }, (err: any, state: any) =>
                this.adapter.setForeignState(id, state ? !state.val : true, false, { user }, () =>
                    this._sendResponse(ws, data.id),
                ),
            );
        } else if (data.service === 'volume_set') {
            this.log.debug(`volume_set ${id}`);

            this.adapter.setForeignState(id, Number(data.service_data.value), false, { user }, () =>
                this._sendResponse(ws, data.id),
            );
        } else if (
            data.service === 'trigger' ||
            data.service === 'turn_on' ||
            data.service === 'unlock' ||
            data.service === 'press'
        ) {
            this.log.debug(`${data.service} ${id}`);

            this.adapter.setForeignState(id, true, false, { user }, () => this._sendResponse(ws, data.id));
        } else if (data.service === 'turn_off' || data.service === 'lock') {
            this.log.debug(`${data.service} ${id}`);

            this.adapter.setForeignState(id, false, false, { user }, () => this._sendResponse(ws, data.id));
        } else if (data.service === 'set_temperature') {
            this.log.debug(`set_temperature ${data.service_data.temperature}`);

            if (data.service_data.temperature !== undefined) {
                if (entity.context.ATTRIBUTES) {
                    const attr = entity.context.ATTRIBUTES.find((attr: any) => attr.attribute === 'temperature');
                    if (attr) {
                        return this.adapter.setForeignState(
                            attr.setId,
                            Number(data.service_data.temperature),
                            false,
                            { user },
                            () => this._sendResponse(ws, data.id),
                        );
                    }
                }
            }
            this.log.warn(`Cannot find attribute temperature in ${entity_id}`);
            this._sendResponse(ws, data.id);
        } else if (data.service.startsWith('set_') && data.service !== 'set_datetime') {
            this.log.debug(`${data.service}: ${id} = ${data.service_data[data.service.substring(4)]}`);
            // set_value          => service_data.value
            // set_operation_mode => service_data.operation_mode
            // set_temperature    => service_data.temperature
            // set_speed          => service_data.speed
            let val = data.service_data[data.service.substring(4)];
            if (!val && ['datetime'].includes(entity.context.type)) {
                val = data.service_data.datetime;
            }
            if (entity.context.STATE.map2iob) {
                //TODO: adjust for non number states.
                val = Number(entity.context.STATE.map2iob[val]);
                if (!val && val !== 0) {
                    val = data.service_data[data.service.substring(4)]; //fallback if undefined.
                }
            }
            if (entity.context.stateType === 'number') {
                val = Number(val);
            }

            this.adapter.setForeignState(id, val, false, { user }, () => this._sendResponse(ws, data.id));
        } else if (data.service === 'volume_mute') {
            this.log.debug(`volume_mute ${id} = ${data.service_data.is_volume_muted}`);
            // volume_mute        => service_data.is_volume_muted

            this.adapter.setForeignState(id, data.service_data.is_volume_muted, false, { user }, () =>
                this._sendResponse(ws, data.id),
            );
        } else if (data.service.startsWith('select_')) {
            this.log.debug(`${data.service}: ${id} = ${data.service_data[data.service.substring(7)]}`);
            // select_option      => service_data.option
            // select_source      => service_data.source
            let val = data.service_data[data.service.substring(7)];
            if (entity.context.STATE.map2iob) {
                val = Number(entity.context.STATE.map2iob[val]);
                if (!val && val !== 0) {
                    val = data.service_data[data.service.substring(7)]; //fallback if undefined.
                }
            }

            this.adapter.setForeignState(id, val, false, { user }, () => this._sendResponse(ws, data.id));
        } else if (data.service.endsWith('_say')) {
            this.adapter.setForeignState(id, data.service_data.message, false, { user }, () => {
                this._sendResponse(ws, data.id);
            });
        } else if (data.service === 'update_entity') {
            // The refresh buttons of the frontend (more-info dialog, developer tools) call
            // homeassistant.update_entity. We have no polling to trigger, so re-read the states of
            // the entity from the ioBroker database and push the result to the frontend.
            this.log.debug(`update_entity ${entity_id}`);
            await this._getStatesForEntity(entity);
            this.updateEntityInFrontend(entity);
            this._sendResponse(ws, data.id);
        } else {
            this.log.warn(`Unknown service: ${data.service} (${JSON.stringify(data)})`);
            //{'id": 21, "type": "result", "success": false, "error": {"code": "not_found", "message": "Service not found."}}
            ws.send(
                JSON.stringify({
                    id: data.id,
                    type: 'result',
                    success: false,
                    error: { code: 'not_found', message: 'Service not found.' },
                }),
            );
        }
    }

    /**
     * Process service calls. Extracts entity_id from data. Can be an array, too. Also hands the call to modules, if
     * they process service calls.
     *
     * @param ws websocket connection to the frontend
     * @param data data of the service call
     * @returns resolves when done.
     */
    async _processCall(ws: any, data: any) {
        if (!data.service) {
            this.log.warn('Invalid service call. Make sure service looks like domain.service_name');
            return;
        }
        // The data is optional: `hass.callService(domain, service, undefined, target)` sends none.
        if (!data.service_data || typeof data.service_data !== 'object') {
            data.service_data = {};
        }

        if (data.domain === 'system_log' && data.service === 'write') {
            this.log.info(`Log from UI ${data.service_data.message}`);
            return this._sendResponse(ws, data.id);
        }

        //do that here, because no entity_id in service call!
        let handled = false;
        for (const mod of Object.values(this._modules) as IModule[]) {
            handled = ((await mod.processServiceCall?.(ws, data as Record<string, unknown>)) ?? false) || handled;
        }
        if (handled) {
            return; //already processed.
        }

        //handle new format and convert to old:
        if (data.target && data.target.entity_id) {
            data.service_data.entity_id = data.service_data.entity_id || data.target.entity_id;
        }

        let ids = [data.service_data.entity_id];
        if (data.service_data.entity_id instanceof Array) {
            ids = data.service_data.entity_id;
        }
        delete data.service_data.entity_id; //make sure we do not use entity_id array in processSingleCall -> use param entity_id there.

        for (const id of ids) {
            if (!entityData.entityId2Entity[id]) {
                this.log.warn(`Unknown entity: ${id} for service call ${JSON.stringify(data)}`);
                // Answer anyway, an unanswered call leaves the frontend waiting forever.
                ws.send(
                    JSON.stringify({
                        id: data.id,
                        type: 'result',
                        success: false,
                        error: { code: 'not_found', message: `Entity ${id} not found.` },
                    }),
                );
            } else {
                await this._processSingleCall(ws, data, id);
            }
        }
    }

    /**
     * Get states for all entities and fill entity states / attributes during startup.
     *
     * @returns resolves when all entity states have been populated
     */
    async _getAllStates() {
        for (const entity of entityData.entities) {
            await this._getStatesForEntity(entity);
        }
    }

    /**
     * Read states from iobroker state database and fill entity states / attributes.
     * Usually done to read initial values.
     *
     * @param entity entity to get states for
     * @returns resolves when done.
     */
    async _getStatesForEntity(entity: any) {
        entity.state = entity.state || 'unknown';
        if (entity.context.STATE && entity.context.STATE.getId) {
            try {
                const user = this.config.defaultUser;
                const state = await this.adapter.getForeignStateAsync(entity.context.STATE.getId, { user });
                if (state) {
                    await this.onStateChange(entity.context.STATE.getId, state);
                } else {
                    // a to-do list whose state has no value yet is an empty list: its module counted 0
                    if (entity.context.type !== 'todo') {
                        entity.state = 'unknown';
                    }
                    entity.last_changed = Date.now() / 1000;
                    entity.last_updated = entity.last_changed;
                }
            } catch (e: any) {
                this.adapter.log.error(`Could not get state ${entity.context.STATE.getId}: ${e} - ${e.stack}`);
            }
        } else if (entity.context.type === 'switch') {
            entity.state = 'off';
        } else if (entity.context.STATE.getValue !== undefined) {
            entity.state = entity.context.STATE.getValue;
        } else if (entity.context.type === 'climate') {
            //This seems to be some strange hack... why?
            entity.state = 'on';
        }

        //handle attributes:
        if (entity.context.ATTRIBUTES) {
            const ids = entity.context.ATTRIBUTES.map((entry: any) => entry.getId || '');
            try {
                const states = await this.adapter.getForeignStatesAsync(ids);
                if (ids && ids.length) {
                    entity.attributes = entity.attributes || {};
                    ids.forEach((id: any, i: any) => {
                        const attribute = entity.context.ATTRIBUTES[i].attribute;
                        if (attribute === 'remaining' && entity.context.type === 'timer') {
                            if (!states[id].val) {
                                entity.state = 'idle';
                            } else {
                                entity.state = 'active';
                            }
                            entity.context.lastValue = states[id].val;
                        } else {
                            void this.onStateChange(id, states[id]);
                        }
                    });
                }
            } catch (e: any) {
                this.adapter.log.error(`Could not update state: ${e} - ${e.stack}`);
            }
        }
    }

    /**
     * Subscribe a single foreign state that is not behind an entity (render_template, iobroker/subscribe_states).
     *
     * @param id - ioBroker state id
     */
    _subscribeExtraState(id: string): void {
        // Already covered when we subscribed to all states.
        if (this._subscribedAll) {
            return;
        }
        if (this._subscribed.indexOf(id) === -1) {
            this._subscribed.push(id);
            // Never let a bad id (e.g. from a mis-parsed template) reject unhandled and
            // take the adapter down - log and move on.
            Promise.resolve(this.adapter.subscribeForeignStatesAsync(id)).catch(e =>
                this.log.warn(`Could not subscribe to ${id}: ${String(e)}`),
            );
            this.log.debug(`IoB Subscribe on ${id}`);
        }
    }

    /**
     * Handle a state change.
     *
     * @param id id of the state
     * @param state new state object
     * @param forceUpdate force entity.state update of all clients
     * @returns resolves when done.
     */
    async onStateChange(id: string, state: any, forceUpdate = false) {
        // Under the all-states subscription we receive EVERY state change in the system. Skip the ones
        // we don't care about up front, otherwise the per-change work (modules, entity lookup) for a
        // busy system stalls the event loop and drops the states DB connection. When subscribed
        // individually onStateChange only fires for relevant states anyway, so this is a no-op there.
        if (this._subscribedAll && !forceUpdate) {
            const relevant =
                !!entityData.iobID2entity[id] ||
                id.startsWith(`${this.adapter.namespace}.`) ||
                this._modules.template.referencesState(id, this._wss) ||
                this._modules.iobroker.referencesState(id, this._wss);
            if (!relevant) {
                return;
            }
        }

        if (state) {
            this._modules.themes.onStateChange(id, state);
        }

        // NOTE: template.onStateChange is intentionally NOT called here. The generic module loop at
        // the end of this method already calls it - and it must run AFTER the entities below have been
        // updated, so Jinja templates re-render against fresh entity state/attributes.

        const entities = entityData.iobID2entity[id];
        if (entities) {
            entities.forEach((entity: any) => {
                if (!entity || !entity.context) {
                    this.log.warn(`iobID2entity[${id}] contains an invalid entry - skipping.`);
                    return;
                }
                let updated = false;
                if (state) {
                    // {id: 2, type: "event", "event": {"event_type": "state_changed", "data": {"entity_id": "sun.sun", "old_state": {"entity_id": "sun.sun", "state": "above_horizon", "attributes": {"next_dawn": "2019-05-17T02:57:08+00:00", "next_dusk": "2019-05-16T19:44:32+00:00", "next_midnight": "2019-05-16T23:21:40+00:00", "next_noon": "2019-05-17T11:21:38+00:00", "next_rising": "2019-05-17T03:36:58+00:00", "next_setting": "2019-05-16T19:04:54+00:00", "elevation": 54.81, "azimuth": 216.35, "friendly_name": "Sun"}, "last_changed": "2019-05-16T09:09:53.424242+00:00", "last_updated": "2019-05-16T12:46:30.001390+00:00", "context": {id: "05356b1a7df54b2f939d3c7f8a3e05b4", "parent_id": null, "user_id": null}}, "new_state": {"entity_id": "sun.sun", "state": "above_horizon", "attributes": {"next_dawn": "2019-05-17T02:57:08+00:00", "next_dusk": "2019-05-16T19:44:32+00:00", "next_midnight": "2019-05-16T23:21:40+00:00", "next_noon": "2019-05-17T11:21:38+00:00", "next_rising": "2019-05-17T03:36:58+00:00", "next_setting": "2019-05-16T19:04:54+00:00", "elevation": 54.71, "azimuth": 216.72, "friendly_name": "Sun"}, "last_changed": "2019-05-16T09:09:53.424242+00:00", "last_updated": "2019-05-16T12:47:30.000414+00:00", "context": {id: "e738dc26af1d48b4964c6d9805179595", "parent_id": null, "user_id": null}}}, "origin": "LOCAL", "time_fired": "2019-05-16T12:47:30.000414+00:00", "context": {id: "e738dc26af1d48b4964c6d9805179595", "parent_id": null, "user_id": null}}}
                    if (entity.context.STATE.getId === id) {
                        updated = true;
                        entity.updateTimestamp(state, true);

                        if (entity.context.STATE.getParser) {
                            entity.context.STATE.getParser(entity, 'state', state);
                        } else {
                            entity.state = iobState2EntityState(entity, state.val);
                        }
                    }

                    //can have identical id for state and attributes.
                    if (entity.context.ATTRIBUTES) {
                        const attributes = entity.context.ATTRIBUTES.filter((e: any) => e.getId === id);
                        for (const attr of attributes) {
                            updated = true;
                            entity.updateTimestamp(state, false);

                            if (attr.getParser) {
                                attr.getParser(entity, attr, state);
                            } else {
                                utils.setJsonAttribute(
                                    entity.attributes,
                                    attr.attribute,
                                    iobState2EntityState(entity, state.val, attr.attribute),
                                );
                            }
                        }
                    }
                }

                if (!updated && !forceUpdate) {
                    return; //nothing happened -> do not notify UI.
                }

                this.updateEntityInFrontend(entity, state);
            });
        }

        //check modules:
        for (const mod of Object.values(this._modules) as IModule[]) {
            void mod.onStateChange?.(id, state, this._wss);
        }
    }

    /**
     * Send entity update to all clients / frontends.
     *
     * @param entity entity that changed.
     * @param state ioBroker state, used to get the timestamp.
     */
    updateEntityInFrontend(entity: any, state?: any) {
        const t: any = {
            type: 'event',
            event: {
                a: {} as Record<string, unknown>,
                event_type: 'subscribe_entities',
                origin: 'LOCAL',
                time_fired: state ? state.ts : entity.lu || entity.last_updated || Date.now() / 1000,
            },
        };
        t.event.a[entity.entity_id] = this._getShortEntity(entity);

        this._wss &&
            this._wss.clients.forEach((ws: any) => {
                if (ws._subscribes && ws._subscribes.subscribe_entities) {
                    ws._subscribes.subscribe_entities.forEach((id: any) => {
                        t.id = id;
                        ws.send(JSON.stringify(t));
                    });
                }
            });
    }

    // ------------------------------- END OF CONVERTERS ---------------------------------------- //

    /**
     * Process one ioBroker object, hand it to type-detector, create entities if devices are detected.
     *
     * @param ids ids of all ioBroker objects (or only alias.*)
     * @param objects all ioBroker objects in ids
     * @param id id of object to process
     * @param room room object assigned to object
     * @param func func object assigned to object
     * @param existingEntities array of created entities if any
     * @returns resolves when done.
     */
    async _processIobState(
        ids: string[],
        objects: Record<string, any>,
        id: string,
        room: any,
        func: any,
        existingEntities: any[],
    ) {
        if (!id) {
            return;
        }

        // object might be deleted but still in room/func enums.
        if (!objects[id]) {
            return;
        }

        const friendlyName = utils.getSmartName(objects, id, this.lang);
        if (!friendlyName && !room && !func) {
            return;
        }

        try {
            // try to detect a device
            const options = {
                objects: objects,
                id: id,
                _keysOptional: ids,
                _usedIdsOptional: this._objectData.usedKeys,
            };
            delete this.detector.cache[id];
            const controls = this.detector.detect(options);
            if (controls) {
                // convert devices to entities, filling them in existingEntities array, if valid.
                Converter.convertAll(controls, {
                    id,
                    friendlyName,
                    room,
                    func,
                    objects,
                    existingEntities,
                    adapter: this as any,
                    entityRegistry: this._modules.entityRegistry,
                });
            } else {
                this.adapter.log.debug(`[Type-Detector] Nothing found for ${options.id}`);
            }
        } catch (e: any) {
            this.adapter.log.error(`[Type-Detector] Cannot process "${id}": ${e} stack: ${e.stack}`);
            throw e;
        }
    }

    /**
     * Something changed in system, for example system location, so we need to update constant entities, for example zone.home.
     */
    _updateConstantEntities() {
        //zone.home:
        let entityHome = entityData.entityId2Entity['zone.home'];
        if (!entityHome) {
            entityHome = {
                entity_id: 'zone.home',
                state: 'zoning',
                attributes: {
                    hidden: true,
                    // Home Assistant creates the home zone with 100 m, which is also what the
                    // presence detection assumed when a zone had no radius.
                    radius: 100,
                    passive: false,
                    editable: false,
                    friendly_name: 'Home',
                    icon: 'mdi:home',
                },
                context: {
                    id: 'system.config', // not sure this makes a lot of sense. But prevents crash in UI.
                    STATE: {}, //prevent warning on getting history.
                    type: 'zone',
                },
            };
            entityData.entities.push(entityHome);
            entityData.entityId2Entity[entityHome.entity_id] = entityHome;
        }
        entityHome.attributes.latitude = parseFloat(this.systemConfig.latitude);
        entityHome.attributes.longitude = parseFloat(this.systemConfig.longitude);
        entityHome.last_changed = (this.systemConfig.ts || Date.now()) / 1000;
        entityHome.last_updated = (this.systemConfig.ts || Date.now()) / 1000;
        this._modules.entityRegistry.handleUpdatedEntities([entityHome], false);

        //sun.sun:
        this._updateSunEntity();
    }

    /**
     * Create/refresh the synthetic `sun.sun` entity (Home Assistant style) from the configured
     * latitude/longitude using suncalc. The GPS position from system.config is enough to compute
     * everything; ioBroker exposes no astro API to adapters. Does nothing when no location is set.
     */
    _updateSunEntity() {
        const lat = parseFloat(this.systemConfig?.latitude);
        const lng = parseFloat(this.systemConfig?.longitude);
        if (isNaN(lat) || isNaN(lng)) {
            // No location configured in ioBroker (System settings -> location). Without it the sun
            // position cannot be computed, so sun.sun is not created.
            if (!this._sunLocationWarned) {
                this.log.info('No latitude/longitude in system.config - sun.sun entity is not created.');
                this._sunLocationWarned = true;
            }
            return;
        }
        const { state, attributes } = computeSunState(lat, lng);

        let sun = entityData.entityId2Entity['sun.sun'];
        const isNew = !sun;
        if (!sun) {
            sun = {
                entity_id: 'sun.sun',
                state,
                attributes: { friendly_name: 'Sun', icon: 'mdi:white-balance-sunny' },
                context: { id: 'sun.sun', STATE: {}, type: 'sun' },
            };
            entityData.entities.push(sun);
            entityData.entityId2Entity['sun.sun'] = sun;
            this.log.debug(`Created sun.sun entity (lat ${lat}, lng ${lng}).`);
        }

        sun.state = state;
        Object.assign(sun.attributes, attributes);
        sun.last_changed = Date.now() / 1000;
        sun.last_updated = Date.now() / 1000;

        if (isNew) {
            this._modules.entityRegistry.handleUpdatedEntities([sun], false);
        } else {
            this.updateEntityInFrontend(sun);
        }
    }

    /**
     * Create one entity from type-detector
     *
     * @param id of the main object (i.e., device)
     * @returns array of created entities if any
     */
    async _createOneDevice(id: string) {
        if (this.adapter.config.aliasOnly) {
            if (!id.startsWith('alias.0.')) {
                this.log.debug(
                    `Object ${id} changed, update of automatic created entities not relevant for us, because out of alias.`,
                );
                return [];
            }
        }

        const foundRoom = utils.findEnumForId(Object.values(this._objectData.rooms) as ioBroker.EnumObject[], id);
        const foundFunc = utils.findEnumForId(Object.values(this._objectData.functions) as ioBroker.EnumObject[], id);

        if (foundRoom && foundFunc) {
            if (this._objectData.ids.length !== Object.keys(this._objectData.objects).length) {
                this._objectData.ids = Object.keys(this._objectData.objects);
                this._objectData.ids.sort();
            }

            const entities: any[] = [];
            this.log.debug('Starting processIobState', foundRoom._id, foundFunc._id);
            await this._processIobState(
                this._objectData.ids,
                this._objectData.objects,
                id,
                foundRoom,
                foundFunc,
                entities,
            );
            this._objectData.usedKeys = []; //clean this up again.
            this.log.debug(`Done processIobState, got ${entities.length} new entities.`);

            for (const entity of entities) {
                entity.unregister(); //during update -> make sure old entity is gone.
                entity.registerInCaches();
            }

            return entities;
        }
        return [];
    }

    /**
     * Update all devices from type-detector
     *
     * @returns array of entities created
     */
    async _updateDevices() {
        const result: any[] = [];
        try {
            await this._readObjects();

            if (this._objectData.ids.length !== Object.keys(this._objectData.objects).length) {
                this._objectData.ids = Object.keys(this._objectData.objects);
                this._objectData.ids.sort();
            }

            for (const func of Object.values(this._objectData.functions)) {
                if (
                    !func.common ||
                    !func.common.members ||
                    typeof func.common.members !== 'object' ||
                    !func.common.members.length
                ) {
                    continue;
                }

                //for each member of func, look for the same ID in all rooms:
                for (const id of func.common.members) {
                    for (const room of Object.values(this._objectData.rooms)) {
                        if (
                            !room.common ||
                            !room.common.members ||
                            typeof func.common.members !== 'object' ||
                            !room.common.members.length
                        ) {
                            continue;
                        }

                        // If state or channel is in some room and in some function
                        const pos = room.common.members.indexOf(id);
                        if (pos !== -1) {
                            await this._processIobState(
                                this._objectData.ids,
                                this._objectData.objects,
                                id,
                                room,
                                func,
                                result,
                            );
                        }
                    }
                }
            }

            this._objectData.usedKeys = [];
        } catch (e: any) {
            this.adapter.log.error(`Could not create auto entities: ${e.stack}`);
        }

        result.forEach(entity =>
            this.adapter.log.debug(`AUTO Device detected: ${entity.context?.id} => ${entity.context?.type}`),
        );
        this.log.debug(`Found ${result.length} auto created entities.`);
        this._modules.entityRegistry.handleUpdatedEntities(result, false);
        return result;
    }

    /**
     * Read all objects from object database that are required to create entities from type-detector results.
     *
     * @returns all objects
     */
    async _readObjects() {
        const objects = this._objectData.objects;

        if (Object.keys(this._objectData.objects).length < 10) {
            try {
                const params: Record<string, string> = {};
                if (this.adapter.config.aliasOnly) {
                    params.startkey = 'alias.0.';
                    params.endkey = 'alias.0.\u9999';
                }
                const _states = await this.adapter.getObjectViewAsync('system', 'state', params);
                const _channels = await this.adapter.getObjectViewAsync('system', 'channel', params);
                const _devices = await this.adapter.getObjectViewAsync('system', 'device', params);
                const _folders = await this.adapter.getObjectViewAsync('system', 'folder', {});
                const _enums = await this.adapter.getObjectViewAsync('system', 'enum', {});
                if (_devices && _devices.rows) {
                    for (let i = 0; i < _devices.rows.length; i++) {
                        if (_devices.rows[i].value && _devices.rows[i].value._id) {
                            objects[_devices.rows[i].value._id] = _devices.rows[i].value;
                        }
                    }
                }
                if (_channels && _channels.rows) {
                    for (let i = 0; i < _channels.rows.length; i++) {
                        if (_channels.rows[i].value && _channels.rows[i].value._id) {
                            objects[_channels.rows[i].value._id] = _channels.rows[i].value;
                        }
                    }
                }
                if (_states && _states.rows) {
                    for (let i = 0; i < _states.rows.length; i++) {
                        if (_states.rows[i].value && _states.rows[i].value._id) {
                            objects[_states.rows[i].value._id] = _states.rows[i].value;
                        }
                    }
                }
                if (_folders && _folders.rows) {
                    for (let i = 0; i < _folders.rows.length; i++) {
                        if (_folders.rows[i].value && _folders.rows[i].value._id) {
                            objects[_folders.rows[i].value._id] = _folders.rows[i].value;
                        }
                    }
                }
                if (_enums && _enums.rows) {
                    for (let i = 0; i < _enums.rows.length; i++) {
                        if (_enums.rows[i].value && _enums.rows[i].value._id) {
                            objects[_enums.rows[i].value._id] = _enums.rows[i].value;

                            if (_enums.rows[i].value._id.startsWith('enum.rooms.')) {
                                this._objectData.rooms[_enums.rows[i].value._id] = _enums.rows[i].value;
                            }
                            if (_enums.rows[i].value._id.startsWith('enum.functions.')) {
                                this._objectData.functions[_enums.rows[i].value._id] = _enums.rows[i].value;
                            }
                        }
                    }
                }

                // With "only generate from alias" active the range queries above only load alias.0.*,
                // so manual entities configured elsewhere would be missing (#704: e.g. 0_userdata.0;
                // #709: e.g. system.adapter.javascript.0.eventLoopLag). Load every object that carries
                // our custom config so _getManualEntities sees it on restart; otherwise the entity only
                // reappears after re-saving the object (which goes through onObjectChange). Auto-detection
                // still ignores these because it only runs for objects that are members of both a room
                // and a function enum.
                try {
                    const customView = await this.adapter.getObjectViewAsync('system', 'custom', {});
                    for (const row of customView?.rows || []) {
                        const id = row.id;
                        if (
                            id &&
                            (row.value as Record<string, unknown> | undefined)?.[this.adapter.namespace] &&
                            !objects[id]
                        ) {
                            const obj = await this.adapter.getForeignObjectAsync(id);
                            if (obj) {
                                objects[id] = obj;
                            }
                        }
                    }
                } catch (e: any) {
                    this.adapter.log.warn(`Could not load custom-configured objects: ${e.toString()}`);
                }
            } catch (e: any) {
                this.adapter.log.error(
                    `Failed to get states / channels / devices / enums, entity generation won't work: ${e.toString()} - ${e.stack}`,
                );
            }
        }
        return objects;
    }

    /**
     * Add custom cards as resources so that frontend nows about them.
     * Also lists browser_mod and possibly other static cards.
     *
     * @returns resolves when done.
     */
    async _listFiles() {
        try {
            // Rebuild from scratch so this can be called again at runtime (admin refresh) to pick up
            // added/removed cards. Clear in place to keep the reference handed to `lovelace/resources`.
            this._ressourceConfig.length = 0;
            // iob-web-component-card: web components of ioBroker adapters (vis-2 widgets) as cards, only with the setting
            const staticCards = ['browser_mod.js'];
            if ((this.adapter.config as { webComponents?: boolean }).webComponents) {
                staticCards.push('iob-web-component-card.js');
            }
            for (const file of staticCards) {
                this.log.debug(`Add static card: ${file} as ${'js'}`);
                this._ressourceConfig.push({
                    type: 'module',
                    url: staticCardUrl(file),
                });
            }

            const list = await this.adapter.readDirAsync(this.adapter.namespace, '/cards/');
            this._cardModified = {};
            if (list.length) {
                // One marker for the whole folder, inside the path - see cardsVersion(). It lets the
                // browser cache a card for good while a relative import of a sibling file keeps
                // working (#755), and it does so without knowing how many files a card consists of.
                const version = cardsVersion(list);
                const folder = version ? `/cards/${version}` : '/cards';
                //keep static cards! Just add the dynamic ones during startup.
                for (const file of list) {
                    if (!file.isDir) {
                        const pos = file.file.lastIndexOf('.');
                        const type = file.file.substring(pos + 1).toLowerCase();
                        const stamp = file.modifiedAt || file.stats?.mtimeMs;
                        if (stamp) {
                            this._cardModified[file.file] = stamp;
                        }
                        const url = `${folder}/${file.file}`;
                        if (type === 'js') {
                            //we do not really need to advertise the images, do we? Hm.
                            this.log.debug(`Add custom cards: ${file.file} as ${type}`);
                            this._ressourceConfig.push({
                                type: type === 'js' ? 'module' : type,
                                url,
                            });
                        } else if (['css', 'html'].includes(type)) {
                            this.log.debug(`Add custom font/css/html: ${file.file} as ${type}`);
                            this._ressourceConfig.push({
                                type: type,
                                url,
                            });
                        }
                    }
                }
            }
        } catch (err: any) {
            if (err.message !== 'Not exists') {
                //prevent error if there are no cards at all.
                this.log.warn(`Could not load custom cards: ${err}`);
            }
        }
        this.log.debug('files: init done');
    }

    /**
     * Watch the custom-cards folder, so a card added, replaced or deleted anywhere (the admin file
     * browser, the file selector of the settings page, `iobroker file write`) is picked up without
     * pressing anything.
     */
    async _watchCardFiles(): Promise<void> {
        try {
            // "cards/*" also covers the sub folders a card may bring along.
            await this.adapter.subscribeForeignFiles(this.adapter.namespace, 'cards/*');
        } catch (e: any) {
            this.log.info(`Could not watch the cards folder, cards are only re-read on demand: ${e}`);
        }
    }

    /**
     * A file below our own namespace changed. Re-read the cards folder, collecting the changes of a
     * bulk upload into one rescan.
     *
     * @param id - the object the file belongs to (our namespace)
     * @param fileName - the file, relative to that object
     */
    onFileChange(id: string, fileName: string): void {
        if (id !== this.adapter.namespace || !fileName?.startsWith('cards/')) {
            return;
        }
        this.log.debug(`Custom card ${fileName} changed`);
        if (this._cardsChangedTimer) {
            this.adapter.clearTimeout(this._cardsChangedTimer);
        }
        this._cardsChangedTimer = this.adapter.setTimeout(() => {
            this._cardsChangedTimer = null;
            void this.refreshCardResources().catch((e: Error) =>
                this.log.warn(`Could not refresh card resources: ${String(e)}`),
            );
        }, 1000);
    }

    /**
     * Re-scan the custom-cards folder, rebuild the resource list served on `lovelace/resources`, and
     * notify open clients via `lovelace_updated`. Lets added/removed cards take effect without an
     * adapter restart. A browser reload is still required to actually import a brand-new card module
     * (the backend then already serves it), but no adapter restart is needed anymore.
     *
     * @returns resolves when the rescan and notification are done.
     */
    async refreshCardResources(): Promise<void> {
        await this._listFiles();
        this._sendUpdate('lovelace_updated');
    }

    /**
     * List the custom cards of a folder, with the version the card reports about itself.
     *
     * Used by the admin page: a card has no metadata, so its version is read from the file.
     *
     * @param path - folder below the adapter's file storage, defaults to the cards folder
     * @returns one entry per file (folders included, without a version)
     */
    async listCards(
        path = '/cards/',
    ): Promise<{ file: string; isDir: boolean; size: number; modifiedAt?: number; version?: string }[]> {
        const folder = path.endsWith('/') ? path : `${path}/`;
        let list: ioBroker.ReadDirResult[];
        try {
            list = await this.adapter.readDirAsync(this.adapter.namespace, folder);
        } catch (err: any) {
            if (err.message !== 'Not exists') {
                this.log.warn(`Could not list custom cards: ${err}`);
            }
            return [];
        }

        const result = [];
        for (const file of list) {
            const entry: { file: string; isDir: boolean; size: number; modifiedAt?: number; version?: string } = {
                file: file.file,
                isDir: !!file.isDir,
                size: file.stats?.size || 0,
                modifiedAt: file.modifiedAt,
            };
            if (!file.isDir && file.file.toLowerCase().endsWith('.js')) {
                try {
                    const data = (await this.adapter.readFileAsync(this.adapter.namespace, folder + file.file)).file;
                    entry.version = detectCardVersion(data.toString());
                } catch (err: any) {
                    this.log.debug(`Could not read card ${file.file}: ${err}`);
                }
            }
            result.push(entry);
        }
        return result;
    }

    /**
     * Read enitiy from frontend configuration.
     *
     * @param obj frontend configuration
     * @param entities array to store entities
     */
    _flatJSON(obj: any, entities: any[]) {
        for (const key of Object.keys(obj)) {
            if (key === 'type' && obj[key] === 'custom:auto-entities') {
                handleAutoEntitiesCard(obj, entities, entityData.entities); //add entities from auto-entities card. But also check for entities field, which is supported.
            }

            if (obj[key] instanceof Object) {
                if (obj[key] instanceof Array && key === 'entities' && typeof obj[key][0] === 'string') {
                    // handle entity array -> custom:mini-graph-card stores entities just as string!
                    for (const entity of obj[key]) {
                        entities.indexOf(entity) === -1 && entities.push(entity);
                    }
                } else {
                    this._flatJSON(obj[key], entities);
                }
            } else {
                if (key === 'entity') {
                    entities.indexOf(obj[key]) === -1 && entities.push(obj[key]);
                } else {
                    utils.extractValidEntityIds(obj[key], entities);
                }
            }
        }
    }

    /**
     * Subscribe to ioBroker state changes based on frontend configuration.
     *
     * @returns resolve when done.
     */
    async _manageSubscribesFromConfig() {
        const entities: any[] = [];
        const promises: Promise<any>[] = [];

        if (this._lovelaceConfig.views) {
            // iterate through all objects to get all nested entities Ids
            this._flatJSON(this._lovelaceConfig.views, entities);

            this._modules.browserMod.handeUpdatedConfig(this._lovelaceConfig);
        }

        // this._lovelaceConfig.views && this._lovelaceConfig.views.forEach(view =>
        //     view.cards && view.cards.forEach(card => {
        //         card.entity && entities.indexOf(card.entity) === -1 && entities.push(card.entity);
        //         if (card.entities) {
        //             if (card.entities instanceof Array) {
        //                 card.entities.forEach(subCard => subCard.entity && entities.indexOf(subCard.entity) === -1 && entities.push(subCard.entity));
        //             } else
        //             if (typeof card.entities === 'string') {
        //                 entities.indexOf(card.entities) === -1 && entities.push(card.entities);
        //             }
        //         }
        //     }));

        let ids: string[] = [];
        entities.forEach((entityId: any) => {
            const entity = entityData.entityId2Entity[entityId];
            if (!entity) {
                return;
            }
            if (entity.context.STATE && entity.context.STATE.getId && ids.indexOf(entity.context.STATE.getId) === -1) {
                ids.push(entity.context.STATE.getId);
            }
            if (entity.context.ATTRIBUTES) {
                entity.context.ATTRIBUTES.forEach((attr: any) => {
                    if (attr.getId && ids.indexOf(attr.getId) === -1) {
                        ids.push(attr.getId);
                    }
                });
            }
        });

        // include states referenced by active render_template subscriptions
        ids = ids.concat(this._modules.template.collectSubscribedIds(this._wss));
        // and by iobroker/subscribe_states (web components as cards)
        ids = ids.concat(this._modules.iobroker.collectSubscribedIds(this._wss));

        // Many individual foreign-state subscriptions strain the states DB: on every state change it
        // has to match the changed id against all subscription patterns. Above a threshold it is
        // cheaper to subscribe to ALL states once and let onStateChange filter (it already ignores
        // unknown ids). The JavaScript adapter works the same way.
        const MAX_INDIVIDUAL_STATE_SUBSCRIPTIONS = 50;

        if (ids.length > MAX_INDIVIDUAL_STATE_SUBSCRIPTIONS) {
            if (!this._subscribedAll) {
                // drop the individual subscriptions and switch to a single '*' subscription
                for (const id of this._subscribed) {
                    this.adapter.unsubscribeForeignStates(id);
                }
                this._subscribed = [];
                await this.adapter.subscribeForeignStatesAsync('*');
                this._subscribedAll = true;
                // '*' covers our own states as well; keeping both would deliver their changes twice.
                this._unsubscribeOwnStates();
                this.log.info(
                    `Subscribing to all states (${ids.length} > ${MAX_INDIVIDUAL_STATE_SUBSCRIPTIONS}) and filtering in the adapter.`,
                );
            }
            return;
        }

        // few subscriptions -> individual. If we were on '*' before, drop it first.
        if (this._subscribedAll) {
            this.adapter.unsubscribeForeignStates('*');
            this._subscribedAll = false;
            this._subscribed = [];
            this._subscribeOwnStates();
            this.log.info(`Switched back to individual state subscriptions (${ids.length}).`);
        }

        const deleted = this._subscribed.filter(id => ids.indexOf(id) === -1);

        // unsubscribe
        deleted.forEach(id => {
            this.log.debug(`IoB UnSubscribe on ${id}`);
            this.adapter.unsubscribeForeignStates(id);
            const pos = this._subscribed.indexOf(id);
            this._subscribed.splice(pos, 1);
        });

        // subscribe
        ids.forEach(id => {
            if (this._subscribed.indexOf(id) === -1) {
                this._subscribed.push(id);
                promises.push(this.adapter.subscribeForeignStatesAsync(id));
                this.log.debug(`IoB Subscribe on ${id}`);
            }
        });
        this.log.debug(`Subscribed to ${this._subscribed.length} states.`);

        // wait for asynchronous code.
        if (promises.length) {
            await Promise.all(promises);
        }
    }

    /**
     * Render the index html file on request. May replace some stuff.
     *
     * @returns index html.
     */
    _renderIndex() {
        if (this._indexHtml) {
            return this._indexHtml;
        }
        const text = fs.readFileSync(`${getRootPath()}index.html`).toString('utf-8');
        const lines = text.split('\n');
        const nLines = [];
        let template = false;
        let style = false;
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].trim().match(/^{%/)) {
                template = !template;
                continue;
            } else if (!style && lines[i].trim().match(/<style>/)) {
                style = true;
                nLines.push(lines[i]);
                nLines.push(fs.readFileSync(`${__dirname}/../../assets/style.css`).toString('utf-8'));
                continue;
            } else if (lines[i].trim().match(/<\/body>/)) {
                const hideScript = [];
                /*if (this.config.hideHeader) {
                    hideScript.push('hideHeader();');
                }*/
                if (this.config.auth === false) {
                    hideScript.push('window.hassNoAuth = "NO_AUTH";');
                    hideScript.push('window.__tokenCache = {tokens: undefined, writeEnabled: false};');
                }
                nLines.push(`<script>\n${hideScript.join('\n')}\n</script>`);
                // Load browser_mod globally (like HA's extra_module_url), not only as a Lovelace
                // resource. Otherwise the custom /browser-mod panel renders empty on a direct
                // reload, because Lovelace resources are only loaded on dashboard panels.
                // The module self-inits behind a `window.browser_mod` guard, so the extra import
                // on dashboard pages is a harmless no-op (cached by URL).
                nLines.push(extraModuleScript(staticCardUrl('browser_mod.js'), Number(VERSION.replace(/\D/g, ''))));
                //deprecated.
                //nLines.push('<script>\n' + fs.readFileSync(__dirname + '/../assets/index.js').toString('utf-8') + hideScript.join('\n') + '\n</script>');
            }
            if (template) {
                continue;
            }
            nLines.push(lines[i]);
        }
        this._indexHtml = nLines.join('\n');
        this._indexHtml = this._indexHtml.replace(/{{ no_auth }}/g, '1'); // deprecated
        this._indexHtml = this._indexHtml.replace(/{{ use_oauth }}/g, '0'); // deprecated
        this._indexHtml = this._indexHtml.replace(/{{ theme_color }}/g, this._renderManifest().theme_color); // deprecated
        this._indexHtml = this._indexHtml.replace(/#THEMEC/g, this._renderManifest().theme_color);

        // Configurable PWA/home-screen name. (The browser tab title is not configurable: the
        // frontend sets document.title to the dashboard name, so any static title would just be
        // overwritten - edit the dashboard title instead.)
        const escapeHtml = (s: string): string =>
            s.replace(
                /[&<>"]/g,
                c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c],
            );
        const pwaName = escapeHtml((this.config.pwaName as string) || 'ioBroker');
        this._indexHtml = this._indexHtml.replace(
            'name="apple-mobile-web-app-title" content="ioBroker"',
            `name="apple-mobile-web-app-title" content="${pwaName}"`,
        );
        this._indexHtml = this._indexHtml.replace(
            'name="application-name" content="ioBroker"',
            `name="application-name" content="${pwaName}"`,
        );
        return this._indexHtml;
    }

    /**
     * Creates manifest object based on language.
     *
     * @returns manifest object.
     */
    _renderManifest() {
        let lang = 'en-US';
        if (this.lang === 'ru') {
            lang = 'ru-RU';
        } else if (this.lang === 'de') {
            lang = 'de-DE';
        }

        return {
            background_color: '#FFFFFF',
            description: 'Open-source home automation platform running on Node.js.',
            dir: 'ltr',
            display: 'standalone',
            icons: [
                {
                    sizes: '192x192',
                    src: '/static/icons/favicon-192x192.png',
                    type: 'image/png',
                },
                {
                    sizes: '384x384',
                    src: '/static/icons/favicon-384x384.png',
                    type: 'image/png',
                },
                {
                    sizes: '512x512',
                    src: '/static/icons/favicon-512x512.png',
                    type: 'image/png',
                },
                {
                    sizes: '1024x1024',
                    src: '/static/icons/favicon-1024x1024.png',
                    type: 'image/png',
                },
            ],
            lang,
            name: (this.config.pwaName as string) || 'ioBroker',
            short_name: (this.config.pwaShortName as string) || 'IoB',
            start_url: '/?homescreen=1',
            theme_color: '#03A9F4',
        };
    }

    /**
     * Rendes the authorize page.
     *
     * @returns authorize page html
     */
    _renderAuthorize() {
        let html = fs.readFileSync(`${getRootPath()}authorize.html`).toString('utf-8');
        html = html.replace(/Home Assistant/g, 'ioBroker');
        return html;
    }

    /**
     * Returns lovelace / HASS config for the frontent.
     *
     * @returns config
     */
    _getConfig() {
        const tzone = jstz.determine().name();
        // this.log.debug("tz:" + tzone);
        const configObj = {
            latitude: parseFloat(this.systemConfig.latitude),
            longitude: parseFloat(this.systemConfig.longitude),
            elevation: 0,
            unit_system: {
                length: 'km',
                accumulated_precipitation: 'mm',
                mass: 'g',
                pressure: 'mmHg',
                temperature: this.systemConfig.tempUnit || '\u00b0C',
                volume: 'L',
                wind_speed: 'km/h',
            },
            location_name: 'Home',
            time_zone: tzone,
            components: [
                //TODO: experiment with notify.html5.
                'lovelace',
                'conversation',
                'todo',
                'energy',
                'notify.html5',
                'logbook',
                // the dialog "System information" (Settings -> Repairs) only asks with this
                'system_health',
            ],
            // example: -> seems to be much more complex. hm.
            // ["default_config", "input_number", "device_automation", "homeassistant_alerts", "api", "script", "trace", "image_upload", "light", "stream", "application_credentials", "tts.google_translate", "number", "network", "switch.dlink", "yamaha_musiccast", "zone", "ssdp", "dhcp", "radio_browser", "websocket_api", "sensor.energy", "scene.homeassistant", "auth", "sun", "switch", "analytics", "select", "cloud", "frontend", "logger", "my", "switch_as_x", "lovelace", "media_player", "mobile_app", "person", "backup", "intent", "input_select", "dlink", "hardware", "repairs", "webhook", "notify.mobile_app", "input_boolean", "tts", "weather.met", "sensor.ondilo_ico", "switch.yamaha_musiccast", "scene", "file_upload", "sensor.sun", "input_datetime", "light.switch_as_x", "met", "homeassistant", "stt", "map", "timer", "automation", "search", "http", "persistent_notification", "logbook", "system_log", "accuweather", "input_text", "number.yamaha_musiccast", "media_player.yamaha_musiccast", "sensor", "ondilo_ico", "conversation", "energy", "input_button", "bluetooth", "sensor.accuweather", "blueprint", "schedule", "tag", "system_health", "zeroconf", "weather", "recorder", "assist_pipeline", "onboarding", "counter", "notify", "diagnostics", "select.yamaha_musiccast", "history", "media_source", "config", "weather.accuweather", "usb"],
            version: VERSION,
            config_source: 'storage',
            safe_mode: false,
            state: 'RUNNING',
            external_url: null, // hm.. what happens if we fill this?
            internal_url: null,
            // The ioBroker setting is free text, the frontend needs an ISO code (#749).
            currency: toCurrencyCode(this.systemConfig.currency),
            country: this.systemConfig.country,
            language: this.lang,
        };

        if (this.adapter.config.history) {
            configObj.components.push('history'); //only activate history in frontend if history instance is selected.
        }

        const componentsWithIcons = require('../../lib/componentsWithIcons.json');
        configObj.components.push(...componentsWithIcons);

        return configObj;
    }

    /**
     * Internal: returns the full internal entity objects. Used by main.ts message handlers
     * (browse, checkIdForDuplicates) which need fields like isManual / context.id.
     *
     * @returns entity array.
     */
    getHassStates() {
        // parse config for entity_ids
        return entityData.entities;
    }

    /**
     * Internal: the config of every dashboard (main one first) with the name to show for it. Used by the
     * `getStateUsages` message handler in main.ts to report which card shows a state.
     *
     * @returns array of {name, config}
     */
    getDashboardConfigs(): { name: string; config: unknown }[] {
        const configs: { name: string; config: unknown }[] = [];
        if (this._lovelaceConfig) {
            configs.push({ name: this._modules.dashboard.mainDashboardName(), config: this._lovelaceConfig });
        }
        return configs.concat(this._modules.dashboard.listConfigs());
    }

    /**
     * Internal: what the adapter reports to the system health of admin (`getHealth` in main.ts): a dashboard
     * that shows an entity which does not exist, a history instance that is gone or disabled.
     *
     * @returns the findings, see src/lib/health.ts
     */
    getHealth(): Promise<HealthFinding[]> {
        const dashboards = [
            {
                id: 'lovelace',
                name: this._modules.dashboard.mainDashboardName(),
                config: this._lovelaceConfig || { views: [] },
            },
            // the config of a dashboard that was deleted is still stored, but nobody sees it
            ...this._modules.dashboard.listConfigs().filter((dashboard: { deleted?: boolean }) => !dashboard.deleted),
        ];
        return collectHealth({
            ready: this._ready,
            entityIds: entityData.entities.map((entity: { entity_id: string }) => entity.entity_id),
            dashboards,
            history: this.adapter.config.history,
            getObject: id => this.adapter.getForeignObjectAsync(id),
        });
    }

    /**
     * Internal: every dashboard with its url_path, the main one (`lovelace`) first. The `url_path` is what
     * the frontend and the `*DashboardConfig` messages address a dashboard with. Used by the agent API.
     *
     * @returns array of {id, name, main, config}
     */
    getDashboardList(): { id: string; name: string; main: boolean; config: unknown }[] {
        const list: { id: string; name: string; main: boolean; config: unknown }[] = [
            {
                id: 'lovelace',
                name: this._modules.dashboard.mainDashboardName(),
                main: true,
                config: this._lovelaceConfig || { views: [] },
            },
        ];
        for (const dashboard of this._modules.dashboard.listConfigs()) {
            list.push({ id: dashboard.id, name: dashboard.name, main: false, config: dashboard.config });
        }
        return list;
    }

    /**
     * Internal: every registered browser as a screen of the `screen` family of the shared catalog of sendTo
     * commands, with the ioBroker room its device object is in.
     *
     * @returns array of {id, name, room?, online}
     */
    listScreens(): { id: string; name: string; room?: string; online: boolean }[] {
        return this._modules.browserMod.listScreens().map((screen: { id: string; name: string; online: boolean }) => {
            const room = utils.findEnumForId(
                Object.values(this._objectData.rooms) as ioBroker.EnumObject[],
                `${this.adapter.namespace}.instances.${screen.id}`,
            );
            const roomName = utils.getEnumName(room, this.lang);
            return { ...screen, ...(roomName ? { room: roomName } : {}) };
        });
    }

    /**
     * Internal: the to-do lists of the frontend for the `list` family of the shared catalog of sendTo commands.
     * A change is stored before it is answered, and every open browser shows it at once.
     *
     * @returns what `src/lib/listApi.ts` needs from the todo module
     */
    listContext(): ListContext {
        const todo = this._modules.todo;
        return {
            lists: () => todo.listLists(),
            defaultList: TodoModule.SHOPPING_LIST,
            items: list => todo.getItems(list),
            add: (list, item) => todo.addItem(list, item, true),
            update: (list, uid, changes) => todo.updateItem(list, uid, changes, true),
            remove: (list, uids) => todo.removeItems(list, uids, true),
        };
    }

    /**
     * Internal: every view of every dashboard with the path a browser navigates to, so a `screen.show` can
     * name a view. A view without a path is addressed by its position, as the frontend does.
     *
     * @returns array of {name, path}
     */
    listDashboardViews(): { name: string; path: string }[] {
        const views: { name: string; path: string }[] = [];
        for (const dashboard of this.getDashboardList()) {
            const config = (dashboard.config || {}) as { views?: unknown };
            const list = Array.isArray(config.views) ? config.views : [];
            list.forEach((raw, index) => {
                const view = (raw || {}) as Record<string, unknown>;
                const viewPath = typeof view.path === 'string' && view.path ? view.path : String(index);
                const title = typeof view.title === 'string' && view.title ? view.title : viewPath;
                views.push({
                    name: dashboard.main ? title : `${dashboard.name} / ${title}`,
                    path: `/${dashboard.id}/${viewPath}`,
                });
            });
        }
        return views;
    }

    /**
     * Internal: send a browser_mod command to one browser (a notification, a navigation, a popup).
     *
     * @param browserId - the browser to send to
     * @param event - the browser_mod event
     * @returns false when that browser is not connected
     */
    sendScreenEvent(browserId: string, event: Record<string, unknown>): boolean {
        return this._modules.browserMod.sendScreenEvent(browserId, event);
    }

    /**
     * Internal: wait for the answer of a `screen.ask` question.
     *
     * @param askId - the id the buttons of the popup carry
     * @param seconds - how long to wait
     * @param browserId - the browser the question is shown on
     * @returns the number of the answer that was tapped, or null when nobody tapped one in time
     */
    waitForAnswer(askId: string, seconds: number, browserId: string): Promise<number | null> {
        return this._modules.browserMod.waitForAnswer(askId, seconds, browserId);
    }

    /**
     * Internal: stop waiting for the answer of a question whose popup never arrived.
     *
     * @param askId - the id of the question
     */
    cancelAnswer(askId: string): void {
        this._modules.browserMod.cancelAnswer(askId);
    }

    /**
     * Internal: store the configuration of a dashboard, as the frontend does when the user saves it, and
     * tell every open browser about it. Used by the `setDashboardConfig` message of the agent API.
     *
     * @param config - the whole dashboard configuration (`{views: [...]}`)
     * @param urlPath - the url_path of the dashboard, `lovelace` / undefined for the main one
     */
    async setDashboardConfig(config: unknown, urlPath?: string): Promise<void> {
        // The main config is in the local copy when this returns (see _setLayoutConfig), so a caller that
        // writes the config and reads it back right away (an agent doing read - change - write) gets it.
        await this._setLayoutConfig(config, urlPath);
        if (urlPath && urlPath !== 'lovelace') {
            // A dashboard config is only stored, so tell the open browsers about it here.
            this._sendUpdate('lovelace_updated');
        }
    }

    /**
     * Internal: the entity_ids a card lists by filter instead of by name (`custom:auto-entities`), so a
     * usage can be reported for them as well.
     *
     * @param card - one card of a dashboard config
     * @returns the entity_ids the card shows, empty for every other card
     */
    resolveCardEntities(card: Record<string, unknown>): string[] {
        if (card?.type !== 'custom:auto-entities') {
            return [];
        }
        const entities: string[] = [];
        handleAutoEntitiesCard(card, entities, entityData.entities);
        return entities;
    }

    /**
     * Build the response for the frontend `get_states` message: a clean array of Home Assistant
     * state objects. We deliberately do NOT send the raw internal entities - those carry adapter
     * internals (context.STATE ioBroker ids, ATTRIBUTES/COMMANDS, etc.) the frontend doesn't need,
     * and a non-serializable/circular field would break JSON.stringify (relevant once entities
     * carry an adapter context reference).
     *
     * @returns array of HA HassEntity objects
     */
    _getFrontendStates() {
        return entityData.entities.map((entity: any) => ({
            entity_id: entity.entity_id,
            state: entity.state,
            attributes: entity.attributes,
            last_changed: entity.last_changed,
            last_updated: entity.last_updated,
            context: { id: entity.context?.id ?? entity.entity_id, parent_id: null, user_id: null },
        }));
    }

    /**
     * Send a file from the frontend, preferring the precompressed `.br` next to it.
     *
     * The frontend ships a brotli copy of every larger file. Serving those saves roughly 3/4 of the
     * transfer, which is what a remote connection through a cloud proxy (ioBroker.pro) notices most.
     *
     * @param req - the request (read for its Accept-Encoding)
     * @param res - the response
     * @param baseDir - directory the file has to be located in
     * @param requestPath - path relative to baseDir, taken from the request url
     * @param cacheControl - value for the Cache-Control header
     */
    _sendStaticFile(req: any, res: any, baseDir: string, requestPath: string, cacheControl: string): void {
        // A query is not part of the file name: the frontend asks for the map urls and the map
        // sprites with a `?v=` cache buster, and those requests used to end up looking for a file
        // called "urls.json?v=20260930.3" - which does not exist, so the map could not be built.
        const query = requestPath.indexOf('?');
        if (query !== -1) {
            // A cache buster is the frontend's promise that the content changes with the url, so
            // the answer may be cached for good - the same deal as a hashed file name.
            if (/[?&]v=/.test(requestPath.substring(query))) {
                cacheControl = IMMUTABLE_CACHE;
            }
            requestPath = requestPath.substring(0, query);
        }
        // Most of these routes are reachable without authentication, so a url must never be able to
        // point outside the directory it is served from (#739).
        const filePath = resolvePathInside(baseDir, requestPath);
        if (!filePath) {
            res.status(404).send('File not found');
            return;
        }
        res.setHeader('Cache-Control', cacheControl);
        res.setHeader('Vary', 'Accept-Encoding');

        if (String(req.headers['accept-encoding'] || '').includes('br') && this._hasBrotli(filePath)) {
            // Content-Type has to be set from the real file name: send would derive it from ".br".
            // Ranges are disabled - a range of the compressed bytes is not a range of the file.
            res.setHeader('Content-Encoding', 'br');
            res.type(path.extname(filePath) || 'application/octet-stream');
            res.sendFile(`${filePath}.br`, { acceptRanges: false });
            return;
        }
        res.sendFile(filePath);
    }

    /**
     * Whether a precompressed copy of a file exists. Answers from a cache: this is in the request
     * path, and the frontend files do not change while the adapter runs.
     *
     * @param filePath - absolute path of the uncompressed file
     */
    _hasBrotli(filePath: string): boolean {
        let known = this._brotliFiles.get(filePath);
        if (known === undefined) {
            known = fs.existsSync(`${filePath}.br`);
            this._brotliFiles.set(filePath, known);
        }
        return known;
    }

    /**
     * Frontend requested a card. Read cards from the file system and send them.
     *
     * @param req request with url.
     * @param res response to use to send the result with.
     * @returns resolve when done.
     */
    async onCards(req: any, res: any) {
        let file = req.url.replace('hacsfiles', 'cards');
        file = file.replace('/cards/_static_', '/lovelace/static_cards/');
        const pos = file.indexOf('?');
        // The cards we ship ourselves carry the adapter version as a query.
        const staticVersioned = pos !== -1 && /[?&]v=/.test(file.substring(pos));
        if (pos !== -1) {
            file = file.substring(0, pos);
        }
        // A custom card carries the marker of its folder as a path segment, which is taken off again
        // to find the file. Everything the card imports relatively arrives with the same segment.
        const custom = stripCardsVersion(file);
        file = custom.file;
        try {
            //cards are delivered without authentication -> never allow leaving the cards folders.
            if (hasParentSegment(file)) {
                throw new Error('path must not contain ..');
            }
            const user = this._modules.person.getUserIDFromName(req._user);
            let data;
            if (file.startsWith('/lovelace/')) {
                //static cards
                const filePath = resolvePathInside(
                    `${getRootPath()}static_cards`,
                    file.replace('/lovelace/static_cards/', ''),
                );
                if (!filePath) {
                    throw new Error('path outside of static_cards');
                }
                data = await fs.promises.readFile(filePath, 'utf-8');
            } else {
                //user provided cards
                data = (await this.adapter.readFileAsync(this.adapter.namespace, file, { user })).file;
            }
            const pos = file.lastIndexOf('.');
            res.setHeader(
                'content-type',
                (mime.getType || mime.lookup).call(data.mimeType, file.substring(pos + 1).toLowerCase()),
            );
            // Anything requested with a version marker can be cached for good: a new adapter or a
            // changed cards folder hands out a new url. A card referenced by hand (e.g. in yaml
            // below `/cards/`) carries no marker and is revalidated instead - express answers a 304
            // from the ETag while the file is unchanged, and a replaced card takes effect on a
            // reload. Last-Modified is sent along for clients that revalidate with
            // If-Modified-Since rather than with the ETag.
            const marked = custom.versioned || (staticVersioned && file.startsWith('/lovelace/'));
            res.setHeader('Cache-Control', marked ? IMMUTABLE_CACHE : REVALIDATE_CACHE);
            const modified = this._cardModified[file.replace('/cards/', '')];
            if (modified) {
                res.setHeader('Last-Modified', new Date(modified).toUTCString());
            }
            res.send(data);
        } catch (err: any) {
            this.log.warn(`Could not read card ${file}: ${err}`);
            res.status(404).send('File not found');
        }
    }

    /**
     * Frontend tries to authorozie a user. Check the request and store the result.
     *
     * @param req request with body containing the auth code and action.
     * @param res response to send the result with.
     */
    onAuth(req: any, res: any) {
        const now = Date.now();
        this.log.debug(`[Auth] ${JSON.stringify(req.body)}`);
        if (req.body.action === 'revoke') {
            // the logout of older frontends and of other clients; the frontend itself posts to /auth/revoke
            if (this._revokeSession(req.body.token || req.body.refresh_token)) {
                res.status(200).json({ result: 'revoked' });
            } else {
                res.status(404).json({ result: 'not exists' });
            }
        } else if (req.body.grant_type === 'authorization_code') {
            // simulate token exchange
            if (this.config.auth === false && req.body.code === 'NO_AUTH') {
                res.json({
                    access_token: NO_TOKEN,
                    expires_in: Math.round(3600000000),
                    refresh_token: NO_TOKEN,
                    token_type: 'Bearer',
                });
                return;
            }

            const flowId = Object.keys(this._auth_flows).find(
                flowId =>
                    this._auth_flows[flowId].auth_code === req.body.code &&
                    now - this._auth_flows[flowId].ts < TIMEOUT_AUTH_CODE,
            );

            if (!flowId) {
                res.status(200).json({ abort: 'login_expired' });
            } else {
                generateRandomToken((_err, access_token) => {
                    generateRandomToken((_err, refresh_token) => {
                        const flow = this._auth_flows[flowId];
                        // the code is good for one exchange
                        delete flow.auth_code;
                        flow.refresh_token = refresh_token;
                        addAccessToken(flow, access_token!, this._accessTokenTtl(), now);

                        res.json({
                            access_token: flow.access_token,
                            expires_in: Math.round(this._accessTokenTtl() / 1000),
                            refresh_token: flow.refresh_token,
                            token_type: 'Bearer',
                        });
                        this._saveAuth();
                    });
                });
            }
        } else if (req.body.grant_type === 'refresh_token') {
            // The browser asks for a new access token once the old one ran out. The refresh token stays
            // the same: the frontend keeps the one of the login and ignores any other.
            const flowId = findSessionByRefreshToken(this._auth_flows, req.body.refresh_token, now);
            const refuse = (): void => {
                // 400 is what tells the frontend that the login is over (it then shows the login page)
                res.status(400).json({ error: 'invalid_grant', error_description: 'Login expired' });
            };
            if (!flowId) {
                refuse();
                return;
            }
            void this._sessionUserChanged(this._auth_flows[flowId]).then(changed => {
                if (changed) {
                    this.log.info(`Login of ${this._auth_flows[flowId]?.username} ended: user or password changed.`);
                    this._endSession(flowId);
                    refuse();
                    return;
                }
                generateRandomToken((_err, access_token) => {
                    const flow = this._auth_flows[flowId];
                    if (!flow) {
                        // logged out in the meantime
                        refuse();
                        return;
                    }
                    addAccessToken(flow, access_token!, this._accessTokenTtl(), Date.now());
                    res.json({
                        access_token: flow.access_token,
                        expires_in: Math.round(this._accessTokenTtl() / 1000),
                        token_type: 'Bearer',
                    });
                    this._saveAuth();
                });
            });
        }
    }

    /**
     * How long an access token is good, from the setting "ttl" (seconds, at least a minute).
     *
     * @returns lifetime in ms
     */
    _accessTokenTtl(): number {
        const seconds = Number(this.config.ttl);
        return (Number.isFinite(seconds) && seconds >= 60 ? seconds : 3600) * 1000;
    }

    /**
     * Whether the user of a session is gone, disabled or has another password than at the login.
     *
     * @param session the session
     * @returns true if the session must not go on
     */
    async _sessionUserChanged(session: AuthSession | undefined): Promise<boolean> {
        if (!session?.username) {
            return true;
        }
        try {
            const user = await this.adapter.getForeignObjectAsync(this._sessionUserId(session));
            return sessionsToEndForUser({ session }, () => true, user).length > 0;
        } catch (e: any) {
            // not being able to ask is no reason to throw everybody out
            this.log.warn(`Cannot check the user of a login: ${e?.message || e}`);
            return false;
        }
    }

    /**
     * The ioBroker user of a session.
     *
     * @param session the session
     * @returns id of the user object
     */
    _sessionUserId(session: AuthSession): string {
        // a session of an older adapter version only knows the name
        session.user_id ||= this._modules.person.getUserIDFromName(session.username);
        return session.user_id;
    }

    /**
     * End a session: its tokens are no longer accepted and its open connections are closed.
     *
     * @param flowId id of the session
     */
    _endSession(flowId: string): void {
        if (!this._auth_flows[flowId]) {
            return;
        }
        delete this._auth_flows[flowId];
        this._saveAuth();
        // a connection holds the session object itself, so it would go on working: close the ones of this login
        this._wss?.clients.forEach((client: any) => {
            if (client.__auth?.flowId === flowId) {
                client.close();
            }
        });
    }

    /**
     * A user object changed: the logins of a user that was deleted or disabled, or whose password is a
     * new one, end at once.
     *
     * @param id id of the user object
     * @param obj the user object, null if it was deleted
     */
    _onUserChange(id: string, obj: any): void {
        if (this.config.auth === false) {
            return;
        }
        const ended = sessionsToEndForUser(
            this._auth_flows,
            session => !!session.username && this._sessionUserId(session) === id,
            obj,
        );
        if (ended.length) {
            this.log.info(`${ended.length} login(s) of ${id} ended: user or password changed.`);
            ended.forEach(flowId => this._endSession(flowId));
        }
    }

    /**
     * Send a file requested from frontend.
     *
     * @param req request with url
     * @param res response to send the file with
     * @returns resolves when done.
     */
    async _sendFile(req: any, res: any) {
        let url = req.url;
        url = url.split('/');
        // Skip first /
        url.shift();
        // Get ID
        const id = url.shift();
        url = url.join('/');
        const pos = url.indexOf('?');
        if (pos !== -1) {
            url = url.substring(0, pos);
        }

        this.log.debug(`Trying to send file ${url} for ${id}`);
        try {
            const user = this._modules.person.getUserIDFromName(req._user);
            const image = await this.adapter.readFileAsync(id, url, { user });
            if (image.file === null || image.file === undefined) {
                this.log.error(`File ${url} seems to be empty?`);
                res.contentType('text/html');
                res.status(404).send(`File ${url} not found: file empty`);
            } else {
                image.mimeType =
                    image.mimeType || (mime.getType || mime.lookup).call(image.mimeType, url) || 'text/javascript';
                res.contentType(image.mimeType);
                res.setHeader('Cache-Control', `public, max-age=${staticOptions.maxAge}`);
                res.status(200).send(image.file);
            }
        } catch (err: any) {
            res.contentType('text/html');
            res.status(404).send(`File ${url} not found: ${err}`);
        }
    }

    /**
     * Adds a file to requestable files. This means the file can be requested without credentials. Like cover images, for example.
     *
     * @param stateValue string identifying the file, usually the content of a state (like cover image)
     */
    addRequestableFile(stateValue: any) {
        if (stateValue) {
            if (!this._requestableFiles.includes(stateValue)) {
                this._requestableFiles.push(stateValue);
            }
        }
    }

    /**
     * Remove a file from the list of requestable files.
     * That means the file cannot be requested without credentials anymore. This is used to serve cover images, for example.
     *
     * @param stateValue string identifying the file, usually the content of a state (like cover image)
     */
    removeRequestableFile(stateValue: any) {
        if (stateValue) {
            const index = this._requestableFiles.indexOf(stateValue);
            if (index >= 0) {
                this._requestableFiles.splice(index, 1);
            }
        }
    }

    /**
     * Gets an auth flow object to send to UI for login form / login errors.
     *
     * @param flowId the flow id
     * @returns the flow
     */
    _getAuthFlow(flowId: any): Record<string, any> {
        return {
            data_schema: [
                { name: 'username', type: 'string', required: true },
                { name: 'password', type: 'string', required: true },
            ],
            description_placeholders: null,
            errors: {},
            flow_id: flowId,
            handler: ['iobroker', null],
            last_step: null,
            step_id: 'init',
            type: 'form',
        };
    }

    /**
     * End a session (logout): its tokens are no longer accepted and its open connections are closed.
     *
     * @param token the refresh token of the session
     * @returns whether there was such a session
     */
    _revokeSession(token: unknown): boolean {
        const flowId = findSessionByRefreshToken(this._auth_flows, token);
        if (!flowId) {
            return false;
        }
        this._endSession(flowId);
        return true;
    }

    /**
     * Initialize the webserver (i.e., setup routes and stuff)
     */
    _init() {
        const upload = multer();

        this.adapter.subscribeForeignObjects('*');

        // Compress what is not already compressed on disk: the rendered index, custom cards, the API
        // answers. Responses that carry a precompressed body (see _sendStaticFile) are left alone.
        // This is what a remote connection through a cloud proxy (ioBroker.pro) pays for in traffic.
        this._app.use(compression());

        this._app.use(bodyParser.json());
        this._app.use(bodyParser.urlencoded({ extended: false }));

        // on http://localhost:3000/auth/authorize?response_type=code&client_id=http%3A%2F%2Flocalhost%3A3000%2F&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Flovelace%3Fauth_callback%3D1&state=eyJoYXNzVXJsIjoiaHR0cDovL2xvY2FsaG9zdDozMDAwIiwiY2xpZW50SWQiOiJodHRwOi8vbG9jYWxob3N0OjMwMDAvIn0%3D
        this._app.get('/auth/authorize', (req: any, res: any) => {
            this.log.debug('PRO-debug: auth/authorize - started.');
            /*res.redirect(
                302,
                `/frontend_es5/authorize.html${req.url.replace(/^\//, '').replace(/^auth\/authorize/, '')}`,
            );*/
            //no authorize.html in es5 folder. Seems authorize.html decides which framwork to load?
            res.send(this._renderAuthorize());
        });

        // "Forgot password?" of the login page leads here (npm run rename): what to do in ioBroker
        this._app.get(FORGOT_PASSWORD_PATH, (req: any, res: any) => {
            res.type('html').send(forgotPasswordPage(req.headers['accept-language']));
        });

        this._app.use('/auth/providers', (req: any, res: any) => {
            res.json({
                providers: [
                    {
                        id: null,
                        name: 'ioBroker Local',
                        type: 'iobroker',
                        // no list of users: this is asked before anybody logged in
                    },
                ],
            });
        });

        this._app.post('/auth/login_flow', (req: any, res: any) => {
            this.log.debug(`/auth/login_flow${JSON.stringify(req.query)}${JSON.stringify(req.body)}`);
            this.log.debug('PRO-debug: /auth/login_flow');

            generateRandomToken((_err, token) => {
                this._auth_flows[token!] = { ts: Date.now() };

                res.json(this._getAuthFlow(token));
            });
        });

        this._app.delete('/auth/login_flow/:id', (req: any, res: any) => {
            delete this._auth_flows[req.params.id];
            res.status(200).json({ message: 'Flow aborted' });
        });

        this._app.post('/auth/login_flow/:id', (req: any, res: any) => {
            if (this.config.auth === false) {
                res.status(200).json({
                    description: null,
                    description_placeholders: null,
                    flow_id: req.params.id,
                    handler: ['iobroker', null],
                    version: 1,
                    result: 'NO_AUTH',
                    title: 'ioBroker Local',
                    type: 'create_entry',
                });
                return;
            }

            if (
                !this._auth_flows[req.params.id] ||
                Date.now() - this._auth_flows[req.params.id].ts > TIMEOUT_PASSWORD_ENTER
            ) {
                res.status(200).json({ abort: { reason: 'login_expired' } });
                return;
            }

            let s: any = '';
            req.on('data', (d: any) => (s += d.toString()));
            req.on('end', () => {
                try {
                    s = JSON.parse(s);
                } catch (e: any) {
                    this.log.warn(`Cannot parse with data: ${s} - ${e} - ${e.stack}`);
                }

                this.log.debug(`/auth/login_flow/:id${JSON.stringify(req.query)}${JSON.stringify(req.params)}`);
                //console.log(s);

                this.adapter.checkPassword(s.username, s.password, (result: any) => {
                    const ourResult = this._getAuthFlow(req.params.id);

                    if (result) {
                        generateRandomToken((_err, auth_code) => {
                            const flow = this._auth_flows[req.params.id];
                            if (!flow) {
                                // the form was given up while the password was checked
                                res.status(200).json({ abort: { reason: 'login_expired' } });
                                return;
                            }
                            flow.auth_code = auth_code;
                            flow.client_id = s.client_id;
                            flow.username = s.username;
                            flow.user_id = this._modules.person.getUserIDFromName(s.username);
                            flow.ts = Date.now();

                            ourResult.result = auth_code;
                            ourResult.title = 'ioBroker Local';
                            ourResult.type = 'create_entry';

                            // what the password was at the login, so a new password ends the session
                            void this.adapter
                                .getForeignObjectAsync(flow.user_id)
                                .then(
                                    (user: any) => {
                                        flow.password = passwordFingerprint(user?.common?.password);
                                    },
                                    () => {},
                                )
                                .then(() => {
                                    this._saveAuth();
                                    res.status(200).json(ourResult);
                                });
                        });
                    } else {
                        ourResult.errors = { base: 'invalid_auth' };
                        res.status(200).json(ourResult);
                    }
                });
            });
        });

        const cpUpload = upload.fields([
            { name: 'client_id', maxCount: 1 },
            { name: 'client_secret', maxCount: 1 },
            { name: 'code', maxCount: 1 },
            { name: 'refresh_token', maxCount: 1 },
            { code: 'grant_type', maxCount: 1 },
        ]);

        this._app.post('/auth/token', cpUpload, (req: any, res: any) => this.onAuth(req, res));

        // Logout of the frontend: a form with the refresh token as `token`. Like Home Assistant this always
        // answers 200. Without this route a logout only forgot the tokens in the browser, and the session
        // stayed valid on the server until it timed out.
        this._app.post('/auth/revoke', cpUpload, (req: any, res: any) => {
            this._revokeSession(req.body?.token);
            res.status(200).json({});
        });

        /*const token = this._app.oauth.token();
        this._app.post('/auth/token', (req,res,next) => {
            token(req,res,next);
        });*/

        // /api/image/upload: the frontend sends its token; without the check anybody could fill the storage
        const pagesWithAuth = [
            /^\/adapter\//,
            /^\/state\//,
            /^\/api\/history\//,
            /^\/api\/calendars\//,
            /^\/api\/image\/upload/,
        ];

        this._app.use((req: any, res: any, next: any) => {
            if (req.url.includes('authorize.html')) {
                this.log.debug('authorize.html');
                res.send(this._renderAuthorize());
            } else {
                // check authentication - allow entity_icons to be delivered without token
                if (this.config.auth !== false) {
                    if (pagesWithAuth.some(reg => reg.test(req.url)) && !entityData.entityIconUrls.includes(req.url)) {
                        let access_token = req.headers
                            ? (req.headers.authorization || req.headers.Authorization || '').substring(7)
                            : ''; // "'Bearer '.length
                        access_token = access_token || req.query.token;
                        if (!access_token) {
                            this.log.debug(`No token for ${req.url}.`);
                            res.status(401).json({ abort: { reason: 'login_expired' } });
                            return;
                        } else {
                            const flowId = findSessionByAccessToken(this._auth_flows, access_token, Date.now());

                            if (!flowId) {
                                this.log.debug(`Token for ${req.url} is unknown or ran out.`);
                                res.status(401).json({ abort: { reason: 'login_expired' } });
                                return;
                            } else {
                                req._user = this._auth_flows[flowId].username;
                            }
                        }
                    }
                }

                //if no auth or page does not require auth, use default user:
                //invalid token run into return above and close connection.
                req._user = req._user || this.config.defaultUser;

                next();
            }
        });

        //handle local images that are content of some states:
        this._app.use(async (req: any, res: any, next: any) => {
            if (this._requestableFiles.includes(req.url)) {
                if (!req._user) {
                    //sadly frontend does not send auth info with most request.... :-/
                    req._user = this.config.defaultUser;
                }
                await this._sendFile(req, res);
            } else {
                next();
            }
        });

        //handle static files here.
        this._app.use(async (req: any, res: any, next: any) => {
            //console.log('url', req.url);
            // index.html by its name as well: the file is the Jinja template of the frontend, and sent as
            // it lies on disk it stopped with "Unexpected token '%'" and lacked what _renderIndex() puts in
            // (hassNoAuth, the style, browser_mod). ioBroker.pro asks for exactly this when the visu app
            // opens /lovelace/index.html.
            if (req.url.endsWith('/') || req.url.split('?')[0] === '/index.html') {
                //index: never cached, it names the hashed frontend files of the current build.
                res.setHeader('Cache-Control', REVALIDATE_CACHE);
                res.send(this._renderIndex());
            } else if (req.url.endsWith('manifest.json')) {
                //manifest:
                res.setHeader('Cache-Control', REVALIDATE_CACHE);
                res.send(this._renderManifest());
            } else if (
                req.url.includes('/cards/') ||
                req.url.includes('/hacsfiles/') ||
                req.url.includes('/local/custom_ui/')
            ) {
                //cards:
                //make sure card url is /cards/xyz:
                req.url = req.url.replace(/.*\/cards\//g, '/cards/');
                req.url = req.url.replace(/.*\/hacsfiles\//g, '/cards/');
                req.url = req.url.replace(/.*\/local\/custom_ui\//g, '/cards/');
                await this.onCards(req, res);
            } else if (/\/lib\/esm\/react-1[89]\.js(\?|$)/.test(req.url)) {
                // React as one ES module, for web components that use it (`@iobroker/web-components`):
                // they import `../../../lib/esm/react-19.js` like under web and admin.
                const file = /react-1[89]\.js/.exec(req.url)![0];
                let dir: string | undefined;
                try {
                    dir = path.dirname(require.resolve(`@iobroker/web-components/esm/${file}`));
                } catch (e) {
                    this.adapter.log.warn(`Cannot find ${file} in @iobroker/web-components: ${String(e)}`);
                }
                if (dir) {
                    this._sendStaticFile(req, res, dir, file, REVALIDATE_CACHE);
                } else {
                    res.writeHead(404);
                    res.end('Not found');
                }
            } else if (req.url.includes('/frontend_latest/')) {
                //serve frontend:
                //remove all from before frontend_latest.
                this._sendStaticFile(
                    req,
                    res,
                    `${getRootPath()}frontend_latest`,
                    req.url.replace(/.*\/frontend_latest\//, ''),
                    IMMUTABLE_CACHE,
                );
            } else if (req.url.includes('/frontend_es5/')) {
                //serve frontend:
                //remove all from before frontend_es5.
                this._sendStaticFile(
                    req,
                    res,
                    `${getRootPath()}frontend_es5`,
                    req.url.replace(/.*\/frontend_es5\//, ''),
                    IMMUTABLE_CACHE,
                );
            } else if (req.url.includes('/static/icons/')) {
                //iobroker icons:
                this._sendStaticFile(
                    req,
                    res,
                    path.join(__dirname, '../../assets/icons'),
                    req.url.replace(/.*\/static\/icons\//, ''),
                    `public, max-age=${staticOptions.maxAge}`,
                );
            } else if (req.url.includes('/static/images/home-assistant-logo-loading.svg')) {
                // the launch screen shows the logo of ioBroker, not the one the frontend brings
                this._sendStaticFile(
                    req,
                    res,
                    path.join(__dirname, '../../assets/images'),
                    'logo-loading.svg',
                    `public, max-age=${staticOptions.maxAge}`,
                );
            } else if (req.url.includes('/images/')) {
                //static images:
                this._sendStaticFile(
                    req,
                    res,
                    `${getRootPath()}static/images`,
                    req.url.replace(/.*\/images\//, ''),
                    `public, max-age=${staticOptions.maxAge}`,
                );
            } else if (req.url.includes('/static/')) {
                //static: translations and icon sets carry a content hash, the map style and the
                //leaflet css keep their name across versions.
                const requestPath = req.url.replace(/.*\/static\//, '');
                this._sendStaticFile(
                    req,
                    res,
                    `${getRootPath()}static`,
                    requestPath,
                    looksHashed(path.basename(requestPath))
                        ? IMMUTABLE_CACHE
                        : `public, max-age=${staticOptions.maxAge}`,
                );
            } else if (req.url.endsWith('favicon.ico')) {
                res.setHeader('Cache-Control', `public, max-age=${staticOptions.maxAge}`);
                res.sendFile(path.resolve(`${__dirname}/../../assets/icons/favicon.ico`));
            } else {
                //try to load file from root, but never from outside of it.
                const rootPath = req.url.split('?')[0];
                const filePath = resolvePathInside(getRootPath(), rootPath);
                if (!filePath) {
                    return next();
                }
                fs.access(filePath, fs.constants.R_OK, err => {
                    if (err) {
                        return next();
                    }
                    this.log.debug(`Serving ${filePath}`);
                    // The service worker and the html entry points have no hash in their name; the
                    // rest of the root folder (fonts, robots.txt, ...) changes only with a release.
                    const name = path.basename(filePath);
                    const cacheControl =
                        name.startsWith('sw-') || name.startsWith('service_worker') || name.endsWith('.html')
                            ? REVALIDATE_CACHE
                            : `public, max-age=${staticOptions.maxAge}`;
                    this._sendStaticFile(req, res, getRootPath(), rootPath, cacheControl);
                });
            }
        });

        //do we need  that at all?
        //this._app.get('/lovelace/:id', (req: any, res: any) => res.send(this._renderIndex()));
        //this._app.get('/profile/:id', (req: any, res: any) => res.send(this._renderIndex()));

        this._app.get('/adapter/*adapter', async (req: any, res: any) => {
            await this._modules.image.replyWithImage(req, res);
        });

        // Serve the value of a single ioBroker state, e.g. an image a camera stored as a data URL.
        // This used to read a binary state; ioBroker has none any more (js-controller 6 removed them
        // with getBinaryStateAsync), which made every request to this route fail (#723).
        this._app.get('/state/*state', async (req: any, res: any) => {
            // Not req.params: with the wildcard route of express 5 a nested id would arrive as an
            // array of its path segments.
            const id = decodeURIComponent(req.url.substring('/state/'.length).split('?')[0].split('/')[0]);
            try {
                if (!id) {
                    this.log.warn(`No state id in ${req.url}`);
                    res.status(400).send('400. No state id given');
                    return;
                }
                const user = this._modules.person.getUserIDFromName(req._user);
                const state = await this.adapter.getForeignStateAsync(id, { user });
                if (!state) {
                    res.status(404).send(`404 Not found. State ${id} not found`);
                    return;
                }
                const { contentType, body } = stateToResponse(state.val);
                res.set('Content-Type', contentType);
                res.status(200).send(body);
            } catch (e: any) {
                try {
                    this.log.warn(`Error serving state ${id} for ${req.url}: ${e}`);
                    res.status(500).send(`500. Error${e}`);
                } catch (innerE) {
                    // connection to a client is not open anymore. Don't kill server here!
                    this.log.debug(`Connection to client already closed?: ${innerE} could not send error ${e}`);
                }
            }
        });

        // Base map of the map card / map panel. Proxied (and cached) instead of loaded from a tile
        // provider directly, see modules/mapTiles.
        //
        // One guard in front of all of them, so a route added later cannot forget it. 403 is the
        // status the frontend reacts to: it fetches a fresh token and reloads the style, instead of
        // leaving the map grey.
        this._app.use('/api/map_tiles', (req: any, res: any, next: any) => {
            if (this._modules.mapTiles.isAuthorized(req)) {
                next();
            } else {
                this.log.debug(`Map tiles request without a valid token: ${req.url}`);
                res.status(403).send('Invalid map tiles token');
            }
        });
        this._app.get('/api/map_tiles/raster/:z/:x/:y', async (req: any, res: any) => {
            await this._modules.mapTiles.serveRaster(req, res);
        });
        this._app.get('/api/map_tiles/vector/:z/:x/:y', async (req: any, res: any) => {
            await this._modules.mapTiles.serveVector(req, res);
        });
        this._app.get('/api/map_tiles/tilejson.json', async (req: any, res: any) => {
            await this._modules.mapTiles.serveTileJson(req, res);
        });
        this._app.get('/api/map_tiles/fonts/:fontstack/:range', async (req: any, res: any) => {
            await this._modules.mapTiles.serveGlyphs(req, res);
        });

        this._app.get('/api/history/period/:start', (req: any, res: any) => {
            // a request that fails must not end the adapter (an unhandled rejection does)
            this._modules.history.processRequest(req, res).catch((err: unknown) => {
                this.log.warn(`History request ${req.url} failed: ${String(err)}`);
                if (!res.headersSent) {
                    res.status(500).json({ message: 'History request failed' });
                }
            });
        });
        this._app.get('/api/camera_proxy_stream/:entity_id', async (req: any, res: any) => {
            await this._modules.image.replyWithImage(req, res);
        });

        this._app.get('/api/camera_proxy/:entity_id', async (req: any, res: any) => {
            await this._modules.image.replyWithImage(req, res);
        });

        // The spoken answer of the Assist dialog. The token is what the dialog was told to ask with.
        this._app.get('/api/tts_proxy/:token', async (req: any, res: any) => {
            await this._modules.conversation.replyWithSpeech(req, res);
        });

        // The picture of an `image` entity. Same handler as the camera proxy - the frontend just
        // asks for it under this name, and it checks the entity's access token.
        this._app.get('/api/image_proxy/:entity_id', async (req: any, res: any) => {
            await this._modules.image.replyWithImage(req, res);
        });

        // Image upload used by the frontend (e.g. dashboard background picture, ha-picture-upload).
        // The browser POSTs multipart/form-data with field "file" and expects
        // { id, filesize, name, uploaded_at, content_type }; later it loads the image from
        // /api/image/serve/<id>/<size>. We store both into the adapter's file storage under
        // "uploaded_images/" (binary + a .json sidecar holding the content type).
        const IMAGE_FOLDER = 'uploaded_images';
        this._app.post('/api/image/upload', multer().single('file'), async (req: any, res: any) => {
            try {
                if (!req.file) {
                    return res.status(400).json({ message: 'no file' });
                }
                const user = this._modules.person.getUserIDFromName(req._user);
                const id = crypto.randomUUID();
                const meta = {
                    id,
                    filesize: req.file.size,
                    name: req.file.originalname,
                    uploaded_at: new Date().toISOString(),
                    content_type: req.file.mimetype || 'application/octet-stream',
                };
                await this.adapter.writeFileAsync(this.adapter.namespace, `${IMAGE_FOLDER}/${id}`, req.file.buffer, {
                    user,
                });
                await this.adapter.writeFileAsync(
                    this.adapter.namespace,
                    `${IMAGE_FOLDER}/${id}.json`,
                    JSON.stringify(meta),
                    { user },
                );
                res.json(meta);
            } catch (e: any) {
                this.log.warn(`Image upload failed: ${e.message || e}`);
                res.status(500).json({ message: 'upload failed' });
            }
        });

        // Express 5 (path-to-regexp v8) does not accept "/:size?"; register the sized and unsized
        // variants explicitly. The frontend always requests /<id>/<size> (e.g. 512x512 or original),
        // which we ignore and serve the original anyway.
        const serveUploadedImage = async (req: any, res: any): Promise<void> => {
            try {
                const user = this._modules.person.getUserIDFromName(req._user);
                const id = String(req.params.id).replace(/[^a-zA-Z0-9-]/g, ''); // uuid only, no path traversal
                let contentType = 'application/octet-stream';
                try {
                    const metaFile = await this.adapter.readFileAsync(
                        this.adapter.namespace,
                        `${IMAGE_FOLDER}/${id}.json`,
                        { user },
                    );
                    contentType = JSON.parse(metaFile.file.toString()).content_type || contentType;
                } catch {
                    // no sidecar -> fall back to octet-stream
                }
                const image = await this.adapter.readFileAsync(this.adapter.namespace, `${IMAGE_FOLDER}/${id}`, {
                    user,
                });
                // We serve the original; the requested :size (e.g. 512x512) is ignored.
                res.setHeader('Content-Type', image.mimeType || contentType);
                res.send(image.file);
            } catch {
                res.status(404).json({ message: 'not found' });
            }
        };
        this._app.get('/api/image/serve/:id/:size', serveUploadedImage);
        this._app.get('/api/image/serve/:id', serveUploadedImage);

        this._app.get('/api/calendars/:entity_id', async (req: any, res: any) => {
            //this.log.debug('Calendar for ' + req.params.entity_id + ' from ' + req.query.start + ' to ' + req.query.end);
            if (!entityData.entityId2Entity[req.params.entity_id]) {
                return res.status(404).json({ error: 'Unknown entity' });
            }
            const start = new Date(req.query.start).getTime();
            const end = new Date(req.query.end).getTime();
            if (isNaN(start) || isNaN(end)) {
                this.log.warn(`Start or end malformed for calendar request: ${req.query.start} / ${req.query.end}`);
                return res.status(404).json({ error: 'Start or end misformated' });
            }

            const user = this._modules.person.getUserIDFromName(req._user);
            res.json(await this._modules.calendar.getRestEvents(req.params.entity_id, start, end, user));
        });

        this._app.use((req: any, res: any) => {
            const urlPath = String(req.path || req.url).split('?')[0];
            if (urlPath === '/local/bubble/bubble-modules.yaml') {
                // Bubble Card loads its legacy modules file on every start. An empty file means "no
                // modules"; a 404 makes it warn in the console, and the index page made it log a YAML
                // parsing error, because it tried to read our HTML as YAML.
                this.log.debug(`No Bubble Card modules file, answering ${req.url} with an empty one`);
                res.type('text/yaml').send('');
                return;
            }
            if (urlPath.startsWith('/local/')) {
                // Home Assistant serves its www folder here. We have none (custom cards live in /cards/,
                // /local/custom_ui/ is mapped above), so a file asked for here does not exist.
                this.log.debug(`Not found: ${req.url}`);
                res.status(404).send('Not found');
                return;
            }
            if (String(req.headers?.accept || '').includes('text/html')) {
                // A reload or bookmark of a frontend page (e.g. /lovelace/home): the frontend routes it.
                this.log.debug(`Serving the index page for ${req.url}`);
            } else {
                this.log.info(`Unknown request for ${req.url}`);
            }
            res.send(this._renderIndex());
        });

        //initialize the WebSocket server instance
        this._wss = new WebSocket.Server({ server: this._server });

        if (this.config.auth !== false) {
            this.adapter.getState('session', (err: any, state: any) => {
                if (state && state.val) {
                    try {
                        state = JSON.parse(state.val);
                    } catch (e: any) {
                        this.log.error(`Cannot parse session: ${state}: ${e} - ${e.stack}`);
                        return;
                    }
                    this._auth_flows = state;
                }
            });
        }

        this._wss.on('connection', async (ws: any) => await this._initConnection(ws));
    }

    /**
     * Return the stored configuration.
     *
     * @param urlPath {string|undefined} optional url path of the dashboard to get config for.
     * @returns configuration object
     */
    _getLayoutConfig(urlPath?: any) {
        // The new frontend requests the default dashboard with its panel url_path ('lovelace')
        // instead of null. Map 'lovelace' back to the main configuration object.
        if (urlPath && urlPath !== 'lovelace') {
            return this._modules.dashboard.getConfig(urlPath);
        }
        return this._lovelaceConfig;
    }

    /**
     * Store configuration in object 'configuration'.
     *
     * @param config configuration to store
     * @param urlPath {string|undefined} optional url path of the dashboard to store config for.
     */
    async _setLayoutConfig(config: any, urlPath?: any) {
        if (urlPath && urlPath !== 'lovelace') {
            await this._modules.dashboard.storeConfig(urlPath, config);
        } else {
            // The write is stored a moment later, and the change of the object comes back after that. The
            // local copy has the config from now on, and the write is remembered until its change arrived:
            // the change of an older write must not bring its config back (see OwnWrites, onObjectChange).
            this._lovelaceConfig = config;
            const write = this._ownConfigWrites.begin(config);
            // No change will come for this write. If nothing else of ours is on its way, the object is the
            // truth again - after a write that failed it is not what the local copy has.
            const noChangeToCome = (reload: boolean): void => {
                if (this._ownConfigWrites.cancel(write) && reload) {
                    this.adapter.getObject('configuration', (_err: any, stored: any) => {
                        if (stored && this._ownConfigWrites.arrived(stored.native)) {
                            this._lovelaceConfig = stored.native;
                        }
                    });
                }
            };
            this.adapter.getObject('configuration', (err: any, obj: any) => {
                if (err || !obj) {
                    this.log.error(`Cannot save config: ${err || 'the object "configuration" does not exist'}`);
                    noChangeToCome(true);
                    return;
                }
                if (JSON.stringify(obj.native) === JSON.stringify(config)) {
                    // stored already: nothing is written, so nothing comes back
                    noChangeToCome(false);
                    return;
                }
                obj.native = config;
                this.adapter.setObject('configuration', obj, (err: any) => {
                    if (err) {
                        this.log.error(`Cannot save config: ${err}`);
                        noChangeToCome(true);
                    }
                    this._sendUpdate('lovelace_updated');
                });
            });
        }
    }

    /**
     * Rewrite a renamed entity_id in the stored lovelace configs (main dashboard + additional
     * dashboards) so existing cards keep pointing at the renamed entity. Persists the changed
     * configs and notifies open clients via `lovelace_updated`.
     *
     * @param oldEntityId - previous HA entity_id
     * @param newEntityId - new HA entity_id
     */
    async _renameEntityIdInConfigs(oldEntityId: string, newEntityId: string): Promise<void> {
        let mainChanged = false;
        if (this._lovelaceConfig) {
            mainChanged = utils.replaceEntityIdInConfig(this._lovelaceConfig, oldEntityId, newEntityId);
            if (mainChanged) {
                // _setLayoutConfig persists the main config and pushes 'lovelace_updated'.
                await this._setLayoutConfig(this._lovelaceConfig);
            }
        }
        const dashboardChanged = await this._modules.dashboard.renameEntityId(oldEntityId, newEntityId);
        if (dashboardChanged && !mainChanged) {
            this._sendUpdate('lovelace_updated');
        }
    }

    /**
     * Re-generate the entity_ids of all automatic entities using the currently configured
     * `autoEntityIdFormat`, then rewrite the stored lovelace configs for every changed id.
     * Entities the user customized in the frontend (any registry override) and manual entities are
     * left untouched. Triggered by the admin "Regenerate entity IDs" button (onMessage).
     *
     * @param format - optional auto-id format to apply ('name' | 'roomFunction' | 'iobId'); when given
     *                 it overrides the running config (the admin sends the unsaved select value).
     * @returns the number of entities that were renamed
     */
    async _regenerateAutoEntityIds(format?: string): Promise<number> {
        if (format) {
            entityData.autoEntityIdFormat = format;
        }
        entityData.autoEntityIdFormat = entityData.autoEntityIdFormat || 'name';
        const keyOf = (e: any): string => getRegistryKey(e);

        // Snapshot old ids of regenerate-able entities and collect protected (user-customized) ones.
        const oldKeyToId: Record<string, string> = {};
        const protectedIds = new Set<string>();
        for (const e of entityData.entities as any[]) {
            if (e.isManual || !e.context?.deviceId) {
                continue; // manual entities + synthetic ones (zone.home/sun.sun) are not regenerated
            }
            if (this._modules.entityRegistry.isProtectedFromRegen(e.entity_id)) {
                protectedIds.add(e.entity_id);
                continue;
            }
            oldKeyToId[keyOf(e)] = e.entity_id;
        }

        // Clear the auto reservations (keep protected ones) so a fresh read uses the new format.
        this._modules.entityRegistry.clearAutoReservations(protectedIds);

        // Reset the entity caches in place (other modules hold the same references) and re-read.
        entityData.entities.length = 0;
        for (const k of Object.keys(entityData.entityId2Entity)) {
            delete entityData.entityId2Entity[k];
        }
        for (const k of Object.keys(entityData.iobID2entity)) {
            delete entityData.iobID2entity[k];
        }
        await this._readAllEntities();
        this._updateConstantEntities();

        // Diff old -> new by registry key and rewrite the configs for every changed entity_id.
        let renamed = 0;
        for (const e of entityData.entities as any[]) {
            if (e.isManual || !e.context?.deviceId) {
                continue;
            }
            const oldId = oldKeyToId[keyOf(e)];
            if (oldId && oldId !== e.entity_id) {
                await this._renameEntityIdInConfigs(oldId, e.entity_id);
                renamed++;
            }
        }

        await this._modules.entityRegistry.saveEntityRegistry();
        this._sendUpdate('entity_registry_updated');
        this._sendUpdate('lovelace_updated');
        await this.adapter.setStateAsync('info.entitiesUpdated', true, true);
        this.log.info(`Regenerated entity ids (format "${entityData.autoEntityIdFormat}"): ${renamed} renamed.`);
        return renamed;
    }

    /**
     * Whether the user of a connection is an administrator. Asked for every command that needs it, so
     * the answer is kept for a short time.
     *
     * @param ws websocket connection
     * @returns true for an administrator
     */
    async _isAdmin(ws: any): Promise<boolean> {
        const now = Date.now();
        if (!ws.__isAdmin || now - ws.__isAdmin.ts > 30000) {
            let value = false;
            try {
                value = !!(await this._getCurrentUser(ws)).is_admin;
            } catch (e: any) {
                this.log.warn(`Cannot tell whether the user is an administrator: ${e?.message || e}`);
            }
            ws.__isAdmin = { value, ts: now };
        }
        return ws.__isAdmin.value;
    }

    /**
     * From websocket connection get the username and create HASS user object.
     *
     * @param ws websocket connection
     * @returns user object
     */
    async _getCurrentUser(ws: any) {
        const user = this._modules.person.getUserIDFromName(ws.__auth.username);
        const userObj = {
            id: user,
            name: ws.__auth.username || this._modules.person.getUserNameFromID(this.config.defaultUser),
            is_owner: user === 'system.user.admin',
            is_admin: user === 'system.user.admin',
            credentials: [{ auth_provider_type: 'iobroker', auth_provider_id: null }],
            // We do our own (ioBroker) auth and have no server-side MFA. Advertising a TOTP module
            // here made the profile page offer "Authenticator app" setup, which then sent
            // auth/setup_mfa (a flow we cannot service). An empty list is HA's own default and makes
            // the profile simply show no MFA modules.
            mfa_modules: [] as { id: string; name: string; enabled: boolean }[],
        };

        try {
            const obj = await this.adapter.getForeignObjectAsync(user, { user });
            userObj.name = getFriendlyName(null, obj, null, null);

            if (!userObj.is_admin) {
                //if user is not admin but can write config object -> make lovelace admin.
                const configObj = await this.adapter.getObjectAsync(`${this.adapter.namespace}.configuration`);
                if (configObj.acl) {
                    if (configObj.acl.owner === user) {
                        userObj.is_admin = true;
                        userObj.is_owner = true;
                    } else if (configObj.acl.ownerGroup) {
                        const groupObj = await this.adapter.getForeignObjectAsync(configObj.acl.ownerGroup);
                        if (groupObj.common.members && groupObj.common.members.includes(user)) {
                            userObj.is_admin = true;
                            userObj.is_owner = true;
                        }
                    }
                } else {
                    this.log.warn(
                        `No ACL info in ${this.adapter.namespace}.configuration. Can't determine if user is admin`,
                    );
                }
            }
        } catch (err: any) {
            this.log.warn(`Could not get user ${user}: ${err.stack ? err.stack : err}`);
        }

        return userObj;
    }

    /**
     * Read translations from the filesystem.
     *
     * @param lang language to read the translations in
     * @param category the kind of translations the frontend asks for, e.g. `system_health`
     * @returns translations as object
     */
    _getTranslations(lang: any, category?: unknown) {
        // the rows of the dialog "System information" are named by the module that fills them
        const own = category === 'system_health' ? this._modules.systemHealth.getTranslations(lang) : undefined;
        //TODO: why does this only return de?? :-( Is this used at all?
        if (!lang || !['de', 'en', 'ru'].includes(lang)) {
            lang = 'en';
        }
        const resources = require(`../../lib/translations/${lang}.json`);
        return {
            resources: own ? { ...resources, ...own } : resources,
        };
    }

    /**
     * Send a (success) response to a websocket client
     *
     * @param ws websocket connect
     * @param id id of the request
     * @param [result] optional result to send
     */
    _sendResponse(ws: any, id: unknown, result?: unknown) {
        ws.send(JSON.stringify({ id: Number(id), type: 'result', success: true, result: result || null }));
    }

    /**
     * Send an update of eventType to all connected websocket clients.
     *
     * @param eventType eventType as string
     * @param data optional data to send
     */
    _sendUpdate(eventType: string, data?: unknown) {
        if (this._wss && this._wss.clients && this._wss.clients.size) {
            this._wss.clients.forEach((ws: any) => {
                if (ws._subscribes && ws._subscribes[eventType]) {
                    const t: any = {
                        type: 'event',
                        event: {
                            event_type: eventType,
                            data: data || {},
                            origin: 'LOCAL',
                            time_fired: Date.now() / 1000,
                        },
                    };
                    ws._subscribes[eventType].forEach((id: any) => {
                        t.id = id;
                        ws.send(JSON.stringify(t));
                    });
                }
            });
        }
    }

    /**
     * Return all connected websocket clients that subsribed to a certain event type.
     *
     * @param eventType eventType as string
     * @returns possible empty array of clients
     */
    getClientsWithSubscription(eventType: any) {
        const clients: any[] = [];
        if (this._wss && this._wss.clients && this._wss.clients.size) {
            this._wss.clients.forEach((ws: any) => {
                if (ws._subscribes && ws._subscribes[eventType]) {
                    clients.push(ws);
                }
            });
        }
        return clients;
    }

    /**
     * Transforms an entity into a short version that can be sent to the client.
     * Somehow introduced in newer versions of Home Assistant.
     *
     * @param entity old entity.
     * @returns short entity
     */
    _getShortEntity(entity: any) {
        return {
            s: entity.state,
            a: entity.attributes,
            lc: entity.last_changed,
            lu: entity.last_updated,
        };
    }

    /**
     * Client connected and established a websocket connection. Initialize server here.
     *
     * @param ws - websocket connection
     * @returns - nothing
     */
    async _initConnection(ws: any) {
        ws._subscribes = {};
        this._modules.template.initWs(ws);
        let testTimer: any = null;

        ws.on('error', (e: any) => {
            console.error(`Error: ${e}`);
            //this.log.debug(`PRO-debug: ws error: ${e} - ${e.stack}`);
            clearInterval(testTimer);
            testTimer = null;
        });

        if (this.config.auth) {
            // tell the home assistant to authorize itself.
            this.log.debug('Telling new client to authorize, because authorization is enabled.');
            ws.send(JSON.stringify({ type: 'auth_required', ha_version: VERSION }));
        }

        //connection is up, let's add a simple event
        const onMessage = async (message: any, isBinary: boolean): Promise<void> => {
            //this.log.debug('PRO-debug: ws message received');
            // The only binary messages are the microphone of a voice request, see ConversationModule.
            if (isBinary) {
                this._modules.conversation.processAudio(ws, message);
                return;
            }
            if (typeof message !== 'string') {
                //try to convert to string here?
                if (message instanceof Buffer) {
                    //this.log.debug('PRO-debug: ws message is buffer');
                    message = message.toString('utf8');
                }
            }

            try {
                message = JSON.parse(message);
                //console.log(message);
            } catch (e: any) {
                this.log.debug(
                    `Could not parse message: ${message} with type ${typeof message}, got error ${e} with stack ${e.stack}`,
                );
                //this.log.debug(`PRO-debug stringified message: ${JSON.stringify(message)}`);
                console.error(`Cannot parse message: ${message}`);
                return;
            }

            //make sure we compare numbers with numbers!
            message.id = Number(message.id);
            if (message.subscription) {
                message.subscription = Number(message.subscription);
            }

            // this.log.debug('MESSAGE: ' + message.type);
            const now = Date.now();

            if (message.type === 'auth') {
                this.log.debug(`HASS Auth: ${message.access_token}`);
                // simulate token exchange
                if (this.config.auth === false && message.access_token === NO_TOKEN) {
                    ws.__auth = {};
                    return ws.send(JSON.stringify({ type: 'auth_ok', ha_version: VERSION }));
                }

                const flowId = findSessionByAccessToken(this._auth_flows, message.access_token, now);
                if (!flowId) {
                    this.log.warn(`HASS auth_invalid: ${message.access_token}`);
                    ws.send(JSON.stringify({ type: 'auth_invalid', message: 'Invalid access token or password' }));
                    ws.close(1000);
                } else {
                    ws.__auth = this._auth_flows[flowId];
                    ws.__auth.flowId = flowId;
                    this._authDirty = touchSession(ws.__auth, now) || this._authDirty;
                    ws.send(JSON.stringify({ type: 'auth_ok', ha_version: VERSION }));
                }
                return;
            }

            // check authentication
            if (this.config.auth !== false) {
                if (!ws.__auth) {
                    this.log.warn('Auth token not found! Close connection.');
                    ws.send(JSON.stringify({ type: 'auth_invalid', message: 'Invalid access token or password' }));
                    ws.close();
                    return;
                } else if (this._auth_flows[ws.__auth.flowId] !== ws.__auth || !isSessionAlive(ws.__auth, now)) {
                    // The connection lives as long as its login, as in Home Assistant, not as long as the
                    // access token it was opened with: the frontend only renews a token when it needs one.
                    this.log.info(`Login of ${ws.__auth.username} is over. Close connection.`);
                    ws.send(JSON.stringify({ type: 'auth_invalid', result: false, ha_version: VERSION }));
                    ws.close();
                    return;
                }
                // a dashboard that is in use keeps its login
                this._authDirty = touchSession(ws.__auth, now) || this._authDirty;
            }

            // The frontend hides the settings from a user who is no administrator, but every user has
            // this connection: what changes the configuration is refused here.
            if (requiresAdmin(message.type) && !(await this._isAdmin(ws))) {
                this.log.warn(`${message.type} refused: ${ws.__auth?.username || 'the user'} is no administrator.`);
                ws.send(
                    JSON.stringify({
                        id: message.id,
                        type: 'result',
                        success: false,
                        error: { code: 'unauthorized', message: 'Unauthorized' },
                    }),
                );
                return;
            }

            if (message.type === 'subscribe_events') {
                this.log.debug(`HASS Subscribe: ${message.event_type}`);
                if (ws._subscribes) {
                    ws._subscribes[message.event_type] = ws._subscribes[message.event_type] || [];
                    ws._subscribes[message.event_type].push(message.id);
                }
                this._sendResponse(ws, message.id);
            } else if (message.type === 'unsubscribe_events') {
                this.log.debug(`HASS UnSubscribe: ${JSON.stringify(message)}`);
                if (message.event_type && ws._subscribes && ws._subscribes[message.event_type]) {
                    const pos = ws._subscribes[message.event_type].indexOf(message.subscription);
                    if (pos !== -1) {
                        ws._subscribes[message.event_type].splice(pos, 1);
                    }

                    if (!ws._subscribes[message.event_type].length) {
                        delete ws._subscribes[message.event_type];
                    }
                } else if (!message.event_type) {
                    ws._subscribes &&
                        Object.keys(ws._subscribes).forEach(event_type => {
                            const dynMod = (this._modules as Record<string, unknown>)[event_type] as
                                | Record<string, unknown>
                                | undefined;
                            if (dynMod && typeof dynMod.removeSubscription === 'function') {
                                (dynMod.removeSubscription as (ws: unknown, sub: unknown) => void)(
                                    ws,
                                    message.subscription,
                                );
                            } else {
                                //filter out all that are just the same number and where sub.id matches the number.
                                ws._subscribes[event_type] = ws._subscribes[event_type].filter(
                                    (sub: any) => sub !== message.subscription && sub.id !== message.subscription,
                                );
                            }

                            if (!ws._subscribes[event_type].length) {
                                delete ws._subscribes[event_type];
                            }
                        });

                    this._modules.template.removeTemplate(ws, message.subscription);
                    this._modules.condition.removeSubscription(ws, message.subscription);
                    this._modules.calendar.removeSubscription(ws, message.subscription);
                    this._modules.weatherForecast.removeSubscription(ws, message.subscription);
                    this._modules.iobroker.removeSubscription(ws, message.subscription);
                }

                this._sendResponse(ws, message.id);
            } else if (message.type === 'subscribe_entities') {
                this.log.debug(`Subscribe entities: ${JSON.stringify(message, null, 2)}`);
                if (ws._subscribes) {
                    ws._subscribes.subscribe_entities = ws._subscribes.subscribe_entities || [];
                    ws._subscribes.subscribe_entities.push(message.id);
                }
                //this._sendResponse(ws, message.id);
                //new combined message:
                const subscribeEntitiesResponse: any[] = [
                    { id: message.id, type: 'result', success: true, result: null },
                    { id: message.id, type: 'event', event: { a: {} as Record<string, unknown> } },
                ];
                for (const entity of entityData.entities) {
                    (subscribeEntitiesResponse[1].event.a as Record<string, unknown>)[entity.entity_id] =
                        this._getShortEntity(entity);
                }
                ws.send(JSON.stringify(subscribeEntitiesResponse));
            } else if (message.type === 'supported_features') {
                //this is needed sind 2022.09 -> not sure what to answer here...? But otherwise connect won't happen at all if we answer with a current version
                this.log.debug(`supported_features message: ${JSON.stringify(message.features)}`);
                this._sendResponse(ws, message.id);
            } else if (message.type === 'get_states') {
                this._sendResponse(ws, message.id, this._getFrontendStates());
            } else if (message.type === 'get_config') {
                this._sendResponse(ws, message.id, this._getConfig());
            } else if (message.type === 'get_services') {
                this._sendResponse(ws, message.id, entityData.services);
            } else if (message.type === 'get_panels') {
                this._modules.dashboard.addDashboardsToPanels(PANELS);
                this._modules.dashboard.applyPanelOverrides(PANELS);
                // without its panel the address of the settings does not open for a user who is no administrator
                this._sendResponse(ws, message.id, panelsForUser(PANELS as any, await this._isAdmin(ws)));
            } else if (message.type === 'auth/sign_path') {
                this.log.debug(`Sign: ${message.path}`);
                try {
                    const [path, query] = message.path.split('?');
                    const search: Record<string, string> = {};
                    if (query) {
                        query.split('&').forEach((item: any) => {
                            const parts = item.split('=');
                            search[decodeURIComponent(parts[0])] = decodeURIComponent(parts[1] || '');
                        });
                    }

                    search.signed = this.config.auth !== false ? ws.__auth.access_token : `${NO_TOKEN}_${Date.now()}`;
                    const url = Object.keys(search)
                        .map(attr => `${encodeURIComponent(attr)}=${encodeURIComponent(search[attr])}`)
                        .join('&');
                    this._sendResponse(ws, message.id, { path: `${path}?${url}` });
                } catch (e: any) {
                    this.log.error(e);
                }
            } else if (message.type === 'frontend/get_themes') {
                this._sendResponse(ws, message.id, this._modules.themes.getThemes());
            } else if (message.type === 'auth/current_user') {
                void this._getCurrentUser(ws).then(data => this._sendResponse(ws, message.id, data));
            } else if (message.type === 'auth/refresh_tokens') {
                // Profile > Security lists HA refresh/long-lived tokens. We manage auth via ioBroker
                // and expose none, so return an empty list (the card then shows no tokens).
                this._sendResponse(ws, message.id, []);
            } else if (message.type === 'auth/long_lived_access_token') {
                // The "Create token" button in Profile > Security. We authenticate via ioBroker and
                // cannot issue usable HA long-lived access tokens, so reject cleanly - the dialog then
                // shows an error instead of the request falling through to 'unknown_command'.
                ws.send(
                    JSON.stringify({
                        id: message.id,
                        type: 'result',
                        success: false,
                        error: {
                            code: 'not_supported',
                            message: 'Long-lived access tokens are not supported by ioBroker.lovelace.',
                        },
                    }),
                );
            } else if (message.type === 'frontend/get_translations') {
                this.log.debug(`Get translations: ${message.language}`);
                this._sendResponse(ws, message.id, this._getTranslations(message.language, message.category));
            } else if (message.type === 'frontend/get_icons') {
                // The frontend fetches per-entity/-domain icon overrides. We have none; reply with empty
                // resources so the icon lookup resolves (a missing/unknown_command reply rejects the
                // cached promise, which then throws while rendering entity/device lists - e.g. the
                // "Devices & Services" page).
                this._sendResponse(ws, message.id, { resources: {} });
            } else if (message.type === 'lovelace/info') {
                this._sendResponse(ws, message.id, { resource_mode: 'storage' });
            } else if (message.type === 'lovelace/config') {
                this.log.debug(`get config: ${JSON.stringify(message)}`);
                this._sendResponse(ws, message.id, this._getLayoutConfig(message.url_path));
            } else if (message.type === 'lovelace/config/save') {
                this.log.debug(`save config: ${JSON.stringify(message)}`);
                void this._setLayoutConfig(message.config, message.url_path);
                this._sendResponse(ws, message.id);
            } else if (message.type === 'lovelace/resources') {
                this._sendResponse(ws, message.id, this._ressourceConfig);
            } else if (message.type === 'call_service') {
                //{"type":"call_service","domain":"zone","service":"turn_off","service_data":{"entity_id":"zone.home"},"id":18}
                await this._processCall(ws, message);
            } else if (message.type === 'render_template') {
                //{"type":"render_template","template":"The **Markdown** ", ... ,"id":11}
                this._modules.template.processMessage(ws, message);
            } else if (message.type === 'logger/log_info') {
                this._sendResponse(
                    ws,
                    message.id,
                    Object.keys(entityData.services).map(domain => ({ domain, level: 30 })),
                );
            } else if (message.type === 'sensor/device_class_convertible_units') {
                // Units a given device_class can be displayed in (used by the energy dashboard setup).
                this._sendResponse(ws, message.id, {
                    units: CONVERTIBLE_UNITS[message.device_class as string] || [],
                });
            } else if (message.type === 'ping') {
                this._sendResponse(ws, message.id, { type: 'pong' });
            } else if (message.type === 'vacuum/get_segments') {
                this._sendResponse(ws, message.id, { segments: [] });
            } else if (message.type === 'brands/access_token') {
                // Return empty token — stops the 7-retry backoff loop, brand logo URLs simply 404
                this._sendResponse(ws, message.id, { token: '' });
            } else if (message.type === 'labs/subscribe') {
                // Return disabled feature — prevents unhandled rejections on every dialog/panel open
                ws.send(
                    JSON.stringify([
                        { id: message.id, type: 'result', success: true, result: null },
                        {
                            id: message.id,
                            type: 'event',
                            event: {
                                domain: message.domain,
                                preview_feature: message.preview_feature,
                                enabled: false,
                                is_built_in: true,
                            },
                        },
                    ]),
                );
            } else {
                //check modules:
                let result = false;
                for (const mod of Object.values(this._modules) as IModule[]) {
                    result = ((await mod.processMessage?.(ws, message)) ?? false) || result;
                }
                if (!result) {
                    this.log.info(`Unknown request: ${JSON.stringify(message)}`);
                    ws.send(
                        JSON.stringify({
                            id: message.id,
                            type: 'result',
                            success: false,
                            error: { code: 'unknown_command' },
                        }),
                    );
                }
            }
        };

        // A message the adapter cannot cope with must not end it: what is thrown in the handler is a
        // rejection nobody handles, and that terminates the process.
        ws.on('message', (message: any, isBinary: boolean) => {
            onMessage(message, isBinary).catch((e: any) => {
                let request: { id?: unknown; type?: unknown } = {};
                try {
                    request = isBinary ? {} : JSON.parse(String(message));
                } catch {
                    // not even JSON
                }
                this.log.warn(`Request ${String(request.type)} failed: ${e?.stack || e}`);
                if (request.id !== undefined && ws.readyState === WebSocket.OPEN) {
                    ws.send(
                        JSON.stringify({
                            id: Number(request.id),
                            type: 'result',
                            success: false,
                            error: { code: 'unknown_error', message: String(e?.message || e) },
                        }),
                    );
                }
            });
        });

        ws.on('close', () => {
            this.log.debug('Connection closed');
            //this.log.debug('PRO-debug: ws close');
            ws._subscribes = null;
            this._modules.template.clearWs(ws);
            this._modules.conversation.clearWs(ws);
            this._modules.condition.clearWs(ws);
            this._modules.iobroker.clearWs(ws);
            clearInterval(testTimer);
            testTimer = null;
        });
    }

    /**
     * Saves the successful authentication into ioBroker object database.
     *
     * @param cb callback
     */
    _saveAuth(cb?: () => void) {
        if (this.config.auth !== false) {
            this.log.debug('auth stored.');
            this.adapter.setState('session', JSON.stringify(this._auth_flows), true, cb);
        }
    }

    /**
     * Mark an ioBroker object id as needing an update (entity recreation).
     * Pushes the id into the updatedIds queue which is processed by the update timer.
     *
     * @param id ioBroker object id to mark for update.
     */
    _markForUpdate(id: string): void {
        if (!this._objectData.updatedIds.includes(id)) {
            this._objectData.updatedIds.push(id);
        }
    }

    /**
     * Update entity (by deleting and recreating it)
     *
     * @param id of entity.context.id -> main id / device id.
     * @param idsAutomaticallyProcessed set of ids which were already automatically processed, ids might be added here.
     * @param entitiesNeedsUpdate array of entities that need update, entities might be added here.
     * @returns true if any entity was created, updated, or deleted.
     */
    async _updateById(
        id: string,
        idsAutomaticallyProcessed: Set<string>,
        entitiesNeedsUpdate: any[],
    ): Promise<boolean> {
        const entities = entityData.iobID2entity[id] || [];
        const obj = this._objectData.objects[id];

        if (!obj) {
            // object deleted:
            // we have an entity that is missing its object -> need to delete.
            let deleted = false;
            for (let i = entities.length - 1; i >= 0; i--) {
                // if main object of an entity (or its device root) is deleted, delete entity, too.
                const entity = entities[i];
                if (entity.context.id === id || entity.context.deviceId === id) {
                    entity.unregister();
                    this.log.debug(`Object ${id} deleted, ${entity.entity_id} with deleted, too.`);
                    entities.splice(i, 1);
                    deleted = true;
                }
            }
            return deleted;
        } else {
            // object not deleted, either new or changed.
            // update manual device:
            if (obj.common && obj.common.custom && obj.common.custom[this.adapter.namespace]) {
                this.log.debug(
                    `Processing change in ${id} with manual settings, removing ${entities.length} old entities in order to recreate.`,
                );
                for (const entity of entities) {
                    if (entity.isManual || entity.context.id === id || entity.context.deviceId === id) {
                        entity.unregister();
                    }
                }
                this.log.debug(`Object ${id} changed, required update of manual entity.`);
                const manualEntities = await this._processManualEntity(id);
                for (const entity of manualEntities) {
                    entity.registerInCaches();
                    entitiesNeedsUpdate.push(entity);
                }
                return true;
            }

            // check what type-detector says to this object(s), if we are allowed to process it automatically:
            if (!idsAutomaticallyProcessed.has(id)) {
                // Unregister old entities whose device root (or own main id) is this one,
                // so they don't linger in the caches when the new entity gets a different entity_id.
                // Sub-state object changes (id != device root) leave entities alone — they
                // can't be auto-recreated from a leaf state, and the parent device update
                // path is responsible for full recreation.
                let unregisteredAny = false;
                for (const oldEntity of [...entities]) {
                    if (oldEntity.context.deviceId === id) {
                        oldEntity.unregister();
                        unregisteredAny = true;
                    }
                }
                const newEntities = await this._createOneDevice(id);
                if (entities.length) {
                    for (const entity of entities) {
                        this.log.debug(`Object ${id} changed, updated entity ${entity.entity_id}.`);
                        entitiesNeedsUpdate.push(entity);
                        // make sure we don't run type-detector on any of the child ids of this entity. All processed.
                        for (const id of entity.iobIds) {
                            idsAutomaticallyProcessed.add(id);
                        }
                    }
                    this.log.debug(`Object ${id} did change, got ${entities.length} updated entities.`);
                } else {
                    this.log.debug(`Object ${id} did change, got no updated entities.`);
                }
                idsAutomaticallyProcessed.add(id);
                return unregisteredAny || (newEntities as BaseEntity[]).length > 0;
            }
        }
        return false;
    }

    /**
     * Process object change. Can create / destroy entities.
     *
     * @param id of object
     * @param obj object itself
     * @returns resolves when done.
     */
    async onObjectChange(id: string, obj: any) {
        // Diagnostic: which object changed and which adapter wrote it. Helps spot an adapter that
        // spams object changes (we subscribe to all objects to auto-detect new devices anywhere).
        this.log.debug(`onObjectChange: ${id}${obj ? ` (from ${String(obj.from)})` : ' (deleted)'}`);
        if (id.startsWith('system.user.')) {
            this._onUserChange(id, obj);
        }
        if (obj) {
            if (obj.type === 'state' || obj.type === 'channel' || obj.type === 'device') {
                if (
                    !this.adapter.config.aliasOnly ||
                    id.startsWith('alias.0.') ||
                    (obj.common && obj.common.custom && obj.common.custom[this.adapter.namespace])
                ) {
                    this._objectData.objects[id] = obj;
                    this.log.debug(`${id} updated.`);
                    if (!this._objectData.ids.includes(id)) {
                        this._objectData.ids.push(id);
                    }
                }
            } else if (obj.type === 'enum') {
                if (id.startsWith('enum.rooms.')) {
                    const { ids, entities: affectedEntities } = utils.findEntitiesFromEnumChange(
                        obj as ioBroker.EnumObject,
                        this._objectData.rooms[id] as ioBroker.EnumObject | undefined,
                    );
                    for (const entity of affectedEntities) {
                        if (entity) {
                            this.log.debug(`${id} changed, ${entity.entity_id} affected.`);
                            // Mark the device root for re-evaluation; context.id may be a state id
                            // (when STATE.getId is set) which would not be re-detected on its own.
                            this._markForUpdate(entity.context.deviceId || entity.context.id);
                        }
                    }
                    for (const id of ids) {
                        this._markForUpdate(id);
                    }
                    utils.getEnumName(obj, this.lang, true);
                    this._objectData.rooms[id] = obj;
                    this.log.debug(`enum ${id} updated.`);
                }
                if (id.startsWith('enum.functions.')) {
                    const { ids, entities: affectedEntities } = utils.findEntitiesFromEnumChange(
                        obj as ioBroker.EnumObject,
                        this._objectData.functions[id] as ioBroker.EnumObject | undefined,
                    );
                    for (const entity of affectedEntities) {
                        if (entity) {
                            this.log.debug(`${id} changed, ${entity.entity_id} affected.`);
                            // Mark the device root for re-evaluation; context.id may be a state id
                            // (when STATE.getId is set) which would not be re-detected on its own.
                            this._markForUpdate(entity.context.deviceId || entity.context.id);
                        }
                    }
                    for (const id of ids) {
                        this._markForUpdate(id);
                    }
                    utils.getEnumName(obj, this.lang, true);
                    this._objectData.functions[id] = obj;
                    this.log.debug(`enum ${id} updated.`);
                }
            }
        } else {
            // Compute parent ids BEFORE removing from objects cache (getParentIDs needs the cache).
            const parentIdsOfDeleted = utils.getParentIDs(id, this._objectData.objects);
            // Also find parent devices via entities registered for this sub-state id.
            for (const entity of entityData.iobID2entity[id] || []) {
                if (entity.context.id !== id && !parentIdsOfDeleted.includes(entity.context.id)) {
                    parentIdsOfDeleted.push(entity.context.id);
                }
            }

            delete this._objectData.objects[id];

            delete this._objectData.rooms[id];

            delete this._objectData.functions[id];
            const foundIndex = this._objectData.ids.indexOf(id);
            if (foundIndex !== -1) {
                this._objectData.ids.splice(foundIndex, 1);
            }
            this.log.debug(`${id} deleted.`);

            // Queue parent device ids for re-detection.
            for (const parentId of parentIdsOfDeleted) {
                this._markForUpdate(parentId);
            }
        }

        if (id === `${this.adapter.namespace}.configuration`) {
            // Taken over unless a write of our own is on its way: the local copy has that one already, and
            // this change - the echo of an older write, or what somebody else stored before it - is older.
            if (obj && this._ownConfigWrites.arrived(obj.native)) {
                this._lovelaceConfig = obj.native;
            }
            await this._manageSubscribesFromConfig();
            this.log.debug(`configUpdateProcessed for config.`);
            await this.adapter.setStateAsync('info.configUpdateProcessed', true, true);
        } else if (id === 'system.config') {
            if (obj && obj.common) {
                this.lang = obj.common.language || this.lang || 'en';
                entityData.lang = this.lang;
                this.systemConfig = obj.common;
                this._updateConstantEntities();
                this.log.debug(`${id} -> config updated, constant entities updated.`);
                this.log.debug('entitiesUpdated for system.config.');
                await this.adapter.setStateAsync('info.entitiesUpdated', true, true);
            }
        } else if (
            !id.startsWith(`${this.adapter.namespace}.storage.`) &&
            !id.startsWith(`${this.adapter.namespace}.instances.`) &&
            !id.startsWith(`${this.adapter.namespace}.info.`)
        ) {
            // Skip our own internal objects (storage/instances/info): they are never auto-entities,
            // and writing them (registry save, browser_mod instances, info states) must not schedule
            // the update timer - that would churn the object DB on every internal write.
            //store ids which objects did change:
            if (!this._objectData.updatedIds.includes(id)) {
                this._objectData.updatedIds.push(id);
            }
            //also store parents (for updates, objects cache is still intact):
            const parentIds = obj ? utils.getParentIDs(id, this._objectData.objects) : [];
            for (const id of parentIds) {
                if (!this._objectData.updatedIds.includes(id)) {
                    this._objectData.updatedIds.push(id);
                }
            }

            //handle updates after a short time, so that multiple changes get handled together.
            this._updateTimer && this.adapter.clearTimeout(this._updateTimer);
            this._updateTimer = this.adapter.setTimeout(async () => {
                this._updateTimer = null;
                // Drain the queue first so new changes during processing get queued for the next run.
                const idsToProcess = this._objectData.updatedIds.splice(0);
                idsToProcess.sort(); //make sure parents are processed first.
                const needUpdate: any[] = [];
                this.log.debug(`Update timer expired, ${idsToProcess.length} objects to look at.`);
                const idsTypeDetectorProcessed = new Set<string>(); //makes sure we do not process an id twice with type-detector.
                // Need to check:
                // + check if manual -> if so, just update manual entity and be done.
                // + find parent Devices, if necessary
                // + try type-detector on most parent id and check results
                // + if results include changed id, update entity and be done (with this id).
                // + also check if other id's are included in any of the entities and remember that they were automatically processed.
                // most of this is done in _updateById.

                let anyEntityChanged = false;
                let processedCount = 0;
                for (const id of idsToProcess) {
                    if (!id) {
                        continue;
                    }
                    const changed = await this._updateById(id, idsTypeDetectorProcessed, needUpdate);
                    if (changed) {
                        anyEntityChanged = true;
                    }
                    // Yield to the event loop every few items so a large batch (type-detector is
                    // synchronous and can be heavy) does not block long enough to drop the object-DB
                    // connection ("Objects database successfully reconnected" spam).
                    if (++processedCount % 20 === 0) {
                        await new Promise(resolve => setImmediate(resolve));
                    }
                }
                this.log.debug(`Update processing done, ${needUpdate.length} entities need update.`);

                if (needUpdate.length > 0 || anyEntityChanged) {
                    // read state from iob DB and update entity state / attributes:
                    for (const entity of needUpdate) {
                        await this._getStatesForEntity(entity);
                    }
                    // Apply registry overrides (custom name / icon / device_class) BEFORE pushing to
                    // the frontend. Otherwise a rebuilt entity is first sent with its freshly-derived
                    // default values and only corrected afterwards, which showed the new name/icon for
                    // a moment and then reverted to the defaults.
                    this._modules.entityRegistry?.handleUpdatedEntities(needUpdate, true);
                    for (const entity of needUpdate) {
                        // update entity in frontend:
                        this.updateEntityInFrontend(entity);
                    }
                    await this._manageSubscribesFromConfig();
                    this.log.debug('entitiesUpdated for object changes.');
                    await this.adapter.setStateAsync('info.entitiesUpdated', true, true);
                    this.log.debug('Had changes, updated states and notified entitiesUpdated state.');
                }
            }, this.config.updateTimeout || 5000);
        }

        for (const mod of Object.values(this._modules) as IModule[]) {
            mod.onObjectChange?.(id, obj);
        }
    }

    /** Subscribe to our own states, unless the '*' subscription covers them already. */
    private _subscribeOwnStates(): void {
        if (this._ownStatesSubscribed || this._subscribedAll) {
            return;
        }
        for (const pattern of this._ownStatePatterns) {
            this.adapter.subscribeStates(pattern);
        }
        this._ownStatesSubscribed = true;
    }

    /** Drop the subscriptions of our own states. */
    private _unsubscribeOwnStates(): void {
        if (!this._ownStatesSubscribed) {
            return;
        }
        for (const pattern of this._ownStatePatterns) {
            this.adapter.unsubscribeStates(pattern);
        }
        this._ownStatesSubscribed = false;
    }

    /**
     * Destroy the webserver and all its connections.
     *
     * @param cb callback when done.
     */
    destroy(cb?: () => void) {
        this._unsubscribeOwnStates();
        this._ready = false;
        this.adapter.setState('info.readyForClients', false, true);
        this._saveAuth(() => {
            this.adapter.unsubscribeForeignObjects('*');
            this.adapter.unsubscribeObjects('configuration', cb);
        });
        this._clearInterval && this.adapter.clearInterval(this._clearInterval);
        this._clearInterval = null;
        this._sunInterval && this.adapter.clearInterval(this._sunInterval);
        this._sunInterval = null;
        this._updateTimer && this.adapter.clearTimeout(this._updateTimer);
        this._updateTimer = null;
        this._cardsChangedTimer && this.adapter.clearTimeout(this._cardsChangedTimer);
        this._cardsChangedTimer = null;
        for (const mod of Object.values(this._modules) as IModule[]) {
            void mod.cleanup?.();
        }
    }
}

export = WebServer;
