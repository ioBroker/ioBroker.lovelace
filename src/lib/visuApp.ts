/**
 * The QR code the ioBroker Visu app (iOS/Android) scans in its tab "Local".
 *
 * The code is a line `iotConfig|port:..|ips:..|cu:..|cp:..|https:..|auth:..`, base64 encoded: where the
 * app finds a server in the local network, and the ioBroker.pro account for the way in from outside.
 * iot, cloud and web show such a code for the web instance; this one carries the address and the port
 * of the lovelace instance.
 *
 * The ioBroker.pro account belongs to cloud or iot, and they keep it to themselves (`protectedNative`),
 * so this adapter cannot read it. A running cloud instance builds the whole line when it is asked
 * (`qrCode`). Without one the account stays empty and the code only describes the local network.
 */

export interface VisuAppDeps {
    /** this instance, e.g. `lovelace.0` */
    namespace: string;
    /** host this instance runs on */
    host: string;
    config: { bind?: string; port?: number | string; secure?: boolean; auth?: boolean };
    getObject: (id: string) => Promise<any>;
    /** instance objects of an adapter */
    getInstances: (adapter: string) => Promise<any[]>;
    isAlive: (instance: string) => Promise<boolean>;
    sendTo: (instance: string, command: string, message: unknown) => Promise<unknown>;
    log: { debug: (message: string) => void };
}

export interface VisuAppPayload {
    /** what the QR code shows */
    payload: string;
    /** the instance the ioBroker.pro account comes from, empty without one */
    source: string;
}

/**
 * The addresses of this server as `<ip>/<netmask>`, the way the app searches the local network. An
 * instance that listens on every address lists all external IPv4 addresses of its host.
 *
 * @param deps access to the objects
 * @returns the addresses
 */
export async function getAddresses(deps: Pick<VisuAppDeps, 'config' | 'host' | 'getObject'>): Promise<string[]> {
    const bind = deps.config.bind;
    if (bind && bind !== '0.0.0.0' && bind !== '::') {
        return [bind];
    }
    const addresses: string[] = [];
    const hostObject = await deps.getObject(`system.host.${deps.host}`);
    const interfaces = hostObject?.native?.hardware?.networkInterfaces as
        | Record<string, { family?: string | number; internal?: boolean; address?: string; netmask?: string }[]>
        | undefined;
    for (const list of Object.values(interfaces || {})) {
        for (const iface of list || []) {
            if ((iface.family === 'IPv4' || iface.family === 4) && !iface.internal && iface.address) {
                addresses.push(`${iface.address}/${iface.netmask}`);
            }
        }
    }
    return addresses;
}

/**
 * Asks the cloud instances for the finished line, with their ioBroker.pro account in it.
 *
 * @param deps access to the instances
 * @returns the payload and the instance it comes from, undefined if no cloud instance could build it
 */
async function askCloud(deps: VisuAppDeps): Promise<VisuAppPayload | undefined> {
    const instances = (await deps.getInstances('cloud')) || [];
    // an enabled instance first
    instances.sort((a, b) => Number(!!b?.common?.enabled) - Number(!!a?.common?.enabled));
    for (const instance of instances) {
        const id = String(instance._id).replace('system.adapter.', '');
        if (!(await deps.isAlive(id))) {
            continue;
        }
        try {
            const answer = await deps.sendTo(id, 'qrCode', {
                instance: deps.namespace,
                credentialType: instance.native?.credentialType,
                credentialId: instance.native?.credentialId,
            });
            // the payload comes as a plain string, a problem as `{ error }`
            if (typeof answer === 'string' && answer) {
                return { payload: answer, source: id };
            }
            deps.log.debug(`${id} did not build the QR code: ${JSON.stringify(answer)}`);
        } catch (e) {
            deps.log.debug(`${id} did not build the QR code: ${String(e)}`);
        }
    }
    return undefined;
}

/**
 * Everything the app needs to reach this instance.
 *
 * @param deps access to objects and instances
 * @returns the text of the QR code
 */
export async function buildVisuAppPayload(deps: VisuAppDeps): Promise<VisuAppPayload> {
    const fromCloud = await askCloud(deps);
    if (fromCloud) {
        return fromCloud;
    }
    const addresses = await getAddresses(deps);
    const text =
        `iotConfig|port:${deps.config.port}|ips:${addresses.join(',')}|cu:|cp:` +
        `|https:${!!deps.config.secure}|auth:${!!deps.config.auth}`;
    return { payload: Buffer.from(text, 'utf8').toString('base64'), source: '' };
}
