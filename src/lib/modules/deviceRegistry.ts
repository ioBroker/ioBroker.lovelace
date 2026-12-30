type SendResponseFn = (ws: unknown, id: unknown, result: unknown) => void;

interface EntityLike {
    context: {
        id: string;
        deviceId?: string;
        roomId?: string;
    };
    attributes: {
        friendly_name?: string;
    };
}

interface EntityData {
    entities: EntityLike[];
    entityId2Entity: Record<string, EntityLike>;
    /** state id -> entities that use it */
    iobID2entity?: Record<string, EntityLike[]>;
}

type GetObjectFn = (id: string) => { common?: { alias?: { id?: unknown } } } | null | undefined;

/**
 * The states an alias state stands for.
 *
 * @param obj - the object of a state
 * @returns the ids its alias reads from and writes to; empty when it is no alias
 */
function aliasTargets(obj: ReturnType<GetObjectFn>): string[] {
    const target = obj?.common?.alias?.id;
    if (typeof target === 'string') {
        return [target];
    }
    if (target && typeof target === 'object') {
        const { read, write } = target as { read?: unknown; write?: unknown };
        return [read, write].filter((id): id is string => typeof id === 'string');
    }
    return [];
}

/**
 * DeviceRegistry, a module to implement device registry and process messages from the frontend.
 *
 * Will not store anything to the ioBroker db, currently, but generate devices on the fly.
 */
class DeviceRegistry {
    private entityData: EntityData;
    private sendResponse: SendResponseFn;
    private getObject: GetObjectFn;

    /**
     * Constructor
     *
     * @param options - options including adapter.
     * @param options.adapter - ioBroker adapter instance
     * @param options.entityData - shared entity data singleton
     * @param options.sendResponse - function to send a response to a client
     * @param options.getObject - the ioBroker object of a state, as far as the adapter has read it
     */
    constructor(options: {
        adapter: ioBroker.Adapter;
        entityData: EntityData;
        sendResponse: SendResponseFn;
        getObject?: GetObjectFn;
    }) {
        this.entityData = options.entityData;
        this.sendResponse = options.sendResponse;
        this.getObject = options.getObject || ((): undefined => undefined);
    }

    /**
     * Create device registry entry from an entity on the fly.
     *
     * @param entity - the entity to create the entry from
     * @returns the created entry
     */
    private _createEntryFromEntity(entity: EntityLike): Record<string, unknown> {
        return {
            id: entity.context.deviceId,
            config_entries: [],
            config_entries_subentries: {},
            connections: [],
            identifiers: [[entity.attributes.friendly_name, entity.context.deviceId]],
            manufacturer: null,
            model: null,
            model_id: null,
            name: entity.attributes.friendly_name,
            labels: [],
            sw_version: null,
            hw_version: null,
            serial_number: null,
            via_device_id: null,
            area_id: entity.context.roomId || null,
            name_by_user: null,
            entry_type: null,
            disabled_by: null,
            configuration_url: null,
            primary_config_entry: null,
        };
    }

    /**
     * The devices that are the same hardware as the given one. In ioBroker that is an alias device and
     * the device its states stand for, when both are shown: Home Assistant's "linked devices".
     *
     * @param deviceId - id of the device
     * @returns ids of the other devices
     */
    private _linkedDevices(deviceId: string): string[] {
        const stateIds = this.entityData.iobID2entity || {};
        const devicesOf = (stateId: string): string[] =>
            (stateIds[stateId] || []).map(entity => entity.context.deviceId).filter((id): id is string => !!id);
        const linked = new Set<string>();
        for (const stateId of Object.keys(stateIds)) {
            const targets = aliasTargets(this.getObject(stateId));
            if (!targets.length) {
                continue;
            }
            const aliasDevices = devicesOf(stateId);
            const targetDevices = targets.flatMap(devicesOf);
            if (aliasDevices.includes(deviceId)) {
                targetDevices.forEach(id => linked.add(id));
            }
            if (targetDevices.includes(deviceId)) {
                aliasDevices.forEach(id => linked.add(id));
            }
        }
        linked.delete(deviceId);
        return [...linked].sort();
    }

    /**
     * Process incoming messages from the frontend.
     *
     * @param ws - the websocket connection
     * @param message - the message from the frontend
     * @returns true if the message was processed, false if not
     */
    processMessage(ws: unknown, message: Record<string, unknown>): boolean {
        if (message.type === 'config/device_registry/list') {
            // Emit one device per unique deviceId. The converter rewrites context.id to the
            // entity's state id (so it no longer equals deviceId), therefore we group by
            // deviceId instead. The main entity is created before its indicator entities, so
            // the first entity seen for a deviceId provides the device name/room.
            const entries = [];
            const seen = new Set<string>();
            for (const entity of this.entityData.entities) {
                const deviceId = entity.context.deviceId;
                if (!deviceId || seen.has(deviceId)) {
                    continue;
                }
                seen.add(deviceId);
                entries.push(this._createEntryFromEntity(entity));
            }
            this.sendResponse(ws, message.id, entries);
            return true;
        }
        if (message.type === 'config/device_registry/list_linked_devices') {
            // the device page asks for it and shows a card "Linked devices" when there are some
            this.sendResponse(ws, message.id, { linked_devices: this._linkedDevices(String(message.device_id)) });
            return true;
        }
        return false;
    }
}

export = DeviceRegistry;
