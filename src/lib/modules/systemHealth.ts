import * as fs from 'node:fs';
import * as os from 'node:os';

interface WsLike {
    send(data: string): void;
}

/** What the process knows about the machine it runs on. */
interface SystemFacts {
    /** `docker`, `linux`, `Windows`, `OSX`, ... as js-controller names it */
    platform: string;
    /** operating system and architecture, e.g. `linux x64` */
    system: string;
    node: string;
    /** bytes */
    memory: number;
}

/** A value of the system information, in a shape the frontend shows. */
type InfoValue = string | number | boolean | null | { type: 'date'; value: string };

interface DomainInfo {
    info: Record<string, InfoValue>;
}

interface AdapterLike {
    host?: string;
    version?: string;
    namespace: string;
    getForeignObjectAsync(id: string): Promise<{ common?: Record<string, any> } | null | undefined>;
    getForeignStatesAsync(pattern: string): Promise<Record<string, { val: unknown } | null | undefined>>;
}

/** The domain of the block that tells what the admin adapter found ("System health" in Admin). */
const HEALTH_DOMAIN = 'iobroker_health';

/**
 * Whether the process runs in a container, found the way js-controller finds it.
 *
 * @returns true in Docker or Podman
 */
function isDocker(): boolean {
    try {
        return (
            fs.existsSync('/.dockerenv') ||
            fs.existsSync('/run/.containerenv') ||
            fs.readFileSync('/proc/self/cgroup', 'utf8').includes('docker')
        );
    } catch {
        return false;
    }
}

/**
 * The machine as this process sees it. The adapter runs on the host it tells about, so nothing has to
 * be asked from js-controller - the About page waits for this answer.
 *
 * @returns platform, operating system, Node.js and memory
 */
function systemFacts(): SystemFacts {
    const names: Record<string, string> = { win32: 'Windows', darwin: 'OSX' };
    return {
        platform: isDocker() ? 'docker' : names[process.platform] || process.platform,
        system: `${process.platform} ${os.arch()}`,
        node: process.version,
        memory: os.totalmem(),
    };
}

/** key -> [English, German]: the rows of the dialog "System information". */
const INFO_LABELS: Record<string, [string, string]> = {
    installation_type: ['Installation type', 'Installationsart'],
    version: ['ioBroker.lovelace', 'ioBroker.lovelace'],
    js_controller: ['js-controller', 'js-controller'],
    nodejs: ['Node.js', 'Node.js'],
    platform: ['Platform', 'Plattform'],
    host: ['Host', 'Host'],
    memory: ['Memory', 'Arbeitsspeicher'],
    entities: ['Entities', 'Entitäten'],
};

const HEALTH_LABELS: Record<string, [string, string]> = {
    score: ['Score', 'Bewertung'],
    problems: ['Problems', 'Probleme'],
    errors: ['Errors', 'Fehler'],
    warnings: ['Warnings', 'Warnungen'],
    last_check: ['Last check', 'Letzte Prüfung'],
};

const HEALTH_TITLE: [string, string] = ['System health (ioBroker Admin)', 'Systemgesundheit (ioBroker Admin)'];

/**
 * Answers `system_health/info`: the "Installation method" of the About page and the dialog
 * "System information" (Settings -> Repairs). What Home Assistant tells about itself there is told
 * about ioBroker here: the host this instance runs on, and what the admin adapter found about the
 * health of the system (`admin.<n>.health.*`), if it checks it.
 */
class SystemHealthModule {
    private adapter: AdapterLike;
    private isAdmin: (ws: unknown) => Promise<boolean> | boolean;
    private getEntityCount: () => number;
    private getSystemFacts: () => SystemFacts;

    /**
     * Constructor
     *
     * @param options - options
     * @param options.adapter - ioBroker adapter instance
     * @param options.isAdmin - whether the user of a connection is an administrator
     * @param options.getEntityCount - the number of entities the adapter serves
     * @param options.getSystemFacts - the machine the adapter runs on (for tests)
     */
    constructor(options: {
        adapter: AdapterLike;
        isAdmin: (ws: unknown) => Promise<boolean> | boolean;
        getEntityCount: () => number;
        getSystemFacts?: () => SystemFacts;
    }) {
        this.adapter = options.adapter;
        this.isAdmin = options.isAdmin;
        this.getEntityCount = options.getEntityCount;
        this.getSystemFacts = options.getSystemFacts || systemFacts;
    }

    /**
     * The labels of the rows, as backend translations of the category `system_health`.
     *
     * @param lang - the language of the frontend
     * @returns translation key -> text; German for `de`, English for every other language
     */
    getTranslations(lang: unknown): Record<string, string> {
        const index = lang === 'de' ? 1 : 0;
        const resources: Record<string, string> = {
            [`component.${HEALTH_DOMAIN}.title`]: HEALTH_TITLE[index],
        };
        for (const [key, labels] of Object.entries(INFO_LABELS)) {
            resources[`component.homeassistant.system_health.info.${key}`] = labels[index];
        }
        for (const [key, labels] of Object.entries(HEALTH_LABELS)) {
            resources[`component.${HEALTH_DOMAIN}.system_health.info.${key}`] = labels[index];
        }
        return resources;
    }

    /**
     * What the admin adapter found about the health of the system.
     *
     * @returns the rows; undefined when no admin instance has checked the system
     */
    private async _adminHealth(): Promise<Record<string, InfoValue> | undefined> {
        let states: Record<string, { val: unknown } | null | undefined>;
        try {
            states = await this.adapter.getForeignStatesAsync('admin.*.health.*');
        } catch {
            return undefined;
        }
        // the first admin instance that has a score
        const scoreId = Object.keys(states || {})
            .filter(id => /^admin\.\d+\.health\.score$/.test(id) && typeof states[id]?.val === 'number')
            .sort((a, b) => Number(a.split('.')[1]) - Number(b.split('.')[1]))[0];
        if (!scoreId) {
            return undefined;
        }
        const prefix = scoreId.slice(0, -'score'.length);
        const info: Record<string, InfoValue> = { score: `${String(states[scoreId]!.val)} / 100` };
        for (const key of ['problems', 'errors', 'warnings']) {
            const val = states[prefix + key]?.val;
            if (typeof val === 'number') {
                info[key] = val;
            }
        }
        const lastCheck = states[`${prefix}lastCheck`]?.val;
        if (typeof lastCheck === 'number' && lastCheck > 0) {
            info.last_check = { type: 'date', value: new Date(lastCheck).toISOString() };
        }
        return info;
    }

    /**
     * Collects the system information.
     *
     * @param full - everything (for an administrator), or only what the About page shows to everyone
     * @returns the information by domain, `homeassistant` being the system itself
     */
    private async _collect(full: boolean): Promise<Record<string, DomainInfo>> {
        const system = this.getSystemFacts();
        const info: Record<string, InfoValue> = { installation_type: `ioBroker (${system.platform})` };
        if (!full) {
            return { homeassistant: { info } };
        }

        const host = this.adapter.host || os.hostname();
        info.version = this.adapter.version || null;
        try {
            const hostObj = await this.adapter.getForeignObjectAsync(`system.host.${host}`);
            if (typeof hostObj?.common?.installedVersion === 'string') {
                info.js_controller = hostObj.common.installedVersion;
            }
        } catch {
            // not told then
        }
        info.nodejs = system.node;
        info.platform = system.system.startsWith(system.platform)
            ? system.system
            : `${system.platform} (${system.system})`;
        info.host = host;
        info.memory = `${(system.memory / 1024 ** 3).toFixed(1)} GB`;
        info.entities = this.getEntityCount();

        const result: Record<string, DomainInfo> = { homeassistant: { info } };
        const health = await this._adminHealth();
        if (health) {
            result[HEALTH_DOMAIN] = { info: health };
        }
        return result;
    }

    /**
     * Handle a message of the frontend.
     *
     * @param ws - websocket connection
     * @param message - the message
     * @returns true if handled
     */
    async processMessage(ws: WsLike, message: Record<string, unknown>): Promise<boolean> {
        if (message.type !== 'system_health/info') {
            return false;
        }
        // A subscription: Home Assistant sends what it knows at once and the slow checks one by one.
        // Here everything is known together, so it is one event and the end.
        ws.send(JSON.stringify({ id: message.id, type: 'result', success: true, result: null }));
        let data: Record<string, DomainInfo>;
        try {
            data = await this._collect(await this.isAdmin(ws));
        } catch {
            data = { homeassistant: { info: { installation_type: 'ioBroker' } } };
        }
        ws.send(
            JSON.stringify([
                { id: message.id, type: 'event', event: { type: 'initial', data } },
                { id: message.id, type: 'event', event: { type: 'finish' } },
            ]),
        );
        return true;
    }
}

export = SystemHealthModule;
