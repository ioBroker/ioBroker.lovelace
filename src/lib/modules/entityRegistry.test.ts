import { expect } from 'chai';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const EntityRegistry = require('../modules/entityRegistry');

function makeAdapter(): ioBroker.Adapter {
    return {
        log: { debug: () => {}, warn: () => {} },
        getObjectAsync: () => Promise.resolve({ native: { entries: {}, iobIdToEntityId: {}, entityCategories: {} } }),
        setObject: async () => {},
    } as unknown as ioBroker.Adapter;
}

function makeEntityData(entities: unknown[] = [], entityId2Entity: Record<string, unknown> = {}): unknown {
    return { entities, entityId2Entity };
}

function makeEntity(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        entity_id: 'binary_sensor.test',
        platform: 'binary_sensor',
        attributes: {
            friendly_name: 'Test Device',
            icon: 'mdi:test',
            device_class: 'motion',
        },
        context: {
            id: 'adapter.0.device',
            deviceId: 'adapter.0.parent',
            roomId: 'enum.rooms.living_room',
            aliases: ['alias1'],
            capabilities: null,
        },
        ...overrides,
    };
}

function makeRegistry(overrides: Record<string, unknown> = {}): InstanceType<typeof EntityRegistry> {
    const entityData = makeEntityData();
    const responses: unknown[] = [];
    const updates: unknown[] = [];
    return new EntityRegistry({
        adapter: makeAdapter(),
        entityData,
        sendResponse: (ws: unknown, id: unknown, data: unknown) => responses.push({ ws, id, data }),
        sendUpdate: (event: unknown) => updates.push(event),
        _responses: responses,
        _updates: updates,
        ...overrides,
    });
}

describe('modules/entityRegistry', function () {
    describe('reserveEntityId / getReservedEntityId', function () {
        it('returns undefined for unknown composite key', function () {
            const registry = makeRegistry();
            expect(registry.getReservedEntityId('light.adapter.0.unknown')).to.be.undefined;
        });

        it('round-trips reserved entity id', function () {
            const registry = makeRegistry();
            registry.reserveEntityId('light.adapter.0.device', 'light.living_room');
            expect(registry.getReservedEntityId('light.adapter.0.device')).to.equal('light.living_room');
        });

        it('overwrites previously reserved entity id', function () {
            const registry = makeRegistry();
            registry.reserveEntityId('light.adapter.0.device', 'light.old');
            registry.reserveEntityId('light.adapter.0.device', 'light.new');
            expect(registry.getReservedEntityId('light.adapter.0.device')).to.equal('light.new');
        });

        it('stores multiple composite keys independently', function () {
            const registry = makeRegistry();
            registry.reserveEntityId('light.adapter.0.device1', 'light.one');
            registry.reserveEntityId('switch.adapter.0.device2', 'switch.two');
            expect(registry.getReservedEntityId('light.adapter.0.device1')).to.equal('light.one');
            expect(registry.getReservedEntityId('switch.adapter.0.device2')).to.equal('switch.two');
        });
    });

    describe('convertEntryForDisplay', function () {
        it('maps all expected fields from entity_id-keyed entry', function () {
            const registry = makeRegistry();
            const entry = {
                entity_id: 'light.living_room',
                name: 'Living Room',
                original_name: 'Original Name',
                area_id: 'area_1',
                icon: 'mdi:lamp',
                original_icon: 'mdi:lamp-original',
                device_id: 'device_42',
                labels: ['tag1'],
                hidden: false,
                entity_category: 'config',
                translation_key: null,
                platform: 'light',
                display_precision: 2,
            };
            const result = registry.convertEntryForDisplay(entry);
            expect(result.ei).to.equal('light.living_room');
            expect(result.en).to.equal('Living Room');
            expect(result.ai).to.equal('area_1');
            expect(result.ic).to.equal('mdi:lamp');
            expect(result.di).to.equal('device_42');
            expect(result.lb).to.deep.equal(['tag1']);
            expect(result.hb).to.equal(false);
            // the number of the category in `entity_categories`, which is how the frontend reads it
            expect(result.ec).to.equal(0);
            expect(result.tk).to.be.null;
            expect(result.pl).to.equal('light');
            expect(result.dp).to.equal(2);
        });

        it('sends no category for an entity that has none', function () {
            const registry = makeRegistry();
            expect(registry.convertEntryForDisplay({ entity_id: 'x.y', entity_category: null }).ec).to.be.undefined;
        });

        it('lists a diagnostic entity under the number the frontend resolves to diagnostic', function () {
            const responses: { data: any }[] = [];
            const entity = makeEntity({
                entity_id: 'sensor.plug_signal_strength',
                platform: 'sensor',
                context: { id: 'adapter.0.plug.rssi', deviceId: 'adapter.0.plug', entityCategory: 'diagnostic' },
            });
            const registry = makeRegistry({
                entityData: makeEntityData([makeEntity(), entity]),
                sendResponse: (_ws: unknown, _id: unknown, data: unknown) => responses.push({ data }),
            });

            registry.processMessage({}, { id: 1, type: 'config/entity_registry/list_for_display' });
            const { entities, entity_categories } = responses[0].data;
            const byId = Object.fromEntries(entities.map((e: any) => [e.ei, e]));
            // this is the lookup the frontend does
            expect(entity_categories[byId['sensor.plug_signal_strength'].ec]).to.equal('diagnostic');
            expect(byId['binary_sensor.test'].ec).to.be.undefined;

            registry.processMessage({}, { id: 2, type: 'config/entity_registry/list' });
            const full = responses[1].data.find((e: any) => e.entity_id === 'sensor.plug_signal_strength');
            expect(full.entity_category).to.equal('diagnostic');
        });

        it('takes the category from the entity, also for an entry that was stored without one', function () {
            const responses: { data: any }[] = [];
            const entity = makeEntity({
                entity_id: 'sensor.plug_battery',
                platform: 'sensor',
                context: { id: 'adapter.0.plug.battery', deviceId: 'adapter.0.plug', entityCategory: 'diagnostic' },
            });
            const registry = makeRegistry({
                entityData: makeEntityData([entity], { 'sensor.plug_battery': entity }),
                sendResponse: (_ws: unknown, _id: unknown, data: unknown) => responses.push({ data }),
            });
            // the user renamed the sensor before it became a diagnostic entity
            (registry as Record<string, any>)._entries = {
                'sensor.plug_battery': { entity_id: 'sensor.plug_battery', name: 'Plug', entity_category: null },
            };

            registry.processMessage({}, { id: 1, type: 'config/entity_registry/list' });
            expect(responses[0].data[0]).to.include({ name: 'Plug', entity_category: 'diagnostic' });
            registry.processMessage(
                {},
                { id: 2, type: 'config/entity_registry/get', entity_id: 'sensor.plug_battery' },
            );
            expect(responses[1].data.entity_category).to.equal('diagnostic');
            registry.processMessage(
                {},
                { id: 3, type: 'config/entity_registry/get_entries', entity_ids: ['sensor.plug_battery'] },
            );
            expect(responses[2].data['sensor.plug_battery'].entity_category).to.equal('diagnostic');
        });

        it('falls back to original_name when name is null', function () {
            const registry = makeRegistry();
            const entry = { name: null, original_name: 'Original', entity_id: 'x.y' };
            expect(registry.convertEntryForDisplay(entry).en).to.equal('Original');
        });

        it('falls back to original_icon when icon is null', function () {
            const registry = makeRegistry();
            const entry = { icon: null, original_icon: 'mdi:fallback', entity_id: 'x.y' };
            expect(registry.convertEntryForDisplay(entry).ic).to.equal('mdi:fallback');
        });
    });

    describe('_createEntryFromEntity', function () {
        it('creates a basic entry with correct fields', function () {
            const registry = makeRegistry();
            const entity = makeEntity();
            const entry = (
                registry as Record<string, unknown> & {
                    _createEntryFromEntity: (e: unknown) => Record<string, unknown>;
                }
            )._createEntryFromEntity(entity);

            expect(entry.entity_id).to.equal('binary_sensor.test');
            expect(entry.platform).to.equal('binary_sensor');
            expect(entry.original_name).to.equal('Test Device');
            expect(entry.original_icon).to.equal('mdi:test');
            // device_class is the user override, null until set in the frontend; the default lives
            // in original_device_class.
            expect(entry.device_class).to.equal(null);
            expect(entry.original_device_class).to.equal('motion');
            expect(entry.device_id).to.equal('adapter.0.parent');
            expect(entry.area_id).to.equal('enum.rooms.living_room');
            expect(entry.aliases).to.deep.equal(['alias1']);
        });

        it('creates sensor options for sensor platform', function () {
            const registry = makeRegistry();
            const entity = makeEntity({
                entity_id: 'sensor.temp',
                platform: 'sensor',
                attributes: {
                    friendly_name: 'Temperature',
                    display_precision: 1,
                    suggested_display_precision: 2,
                    unit_of_measurement: '°C',
                },
            });
            const entry = (
                registry as Record<string, unknown> & {
                    _createEntryFromEntity: (e: unknown) => Record<string, unknown>;
                }
            )._createEntryFromEntity(entity);
            expect(entry.options).to.have.property('sensor');
            expect((entry.options as Record<string, Record<string, unknown>>).sensor.display_precision).to.equal(1);
            expect(
                (entry.options as Record<string, Record<string, unknown>>).sensor.suggested_display_precision,
            ).to.equal(2);
            expect((entry.options as Record<string, Record<string, unknown>>).sensor.unit_of_measurement).to.equal(
                '°C',
            );
        });

        it('creates light options for light platform', function () {
            const registry = makeRegistry();
            const entity = makeEntity({
                entity_id: 'light.rgb',
                platform: 'light',
                attributes: { friendly_name: 'RGB Light', favorite_colors: ['#ff0000'] },
            });
            const entry = (
                registry as Record<string, unknown> & {
                    _createEntryFromEntity: (e: unknown) => Record<string, unknown>;
                }
            )._createEntryFromEntity(entity);
            expect((entry.options as Record<string, Record<string, unknown>>).light.favorite_colors).to.deep.equal([
                '#ff0000',
            ]);
        });

        it('creates lock options for lock platform', function () {
            const registry = makeRegistry();
            const entity = makeEntity({
                platform: 'lock',
                attributes: { friendly_name: 'Door Lock', default_code: '1234' },
            });
            const entry = (
                registry as Record<string, unknown> & {
                    _createEntryFromEntity: (e: unknown) => Record<string, unknown>;
                }
            )._createEntryFromEntity(entity);
            expect((entry.options as Record<string, Record<string, unknown>>).lock.default_code).to.equal('1234');
        });

        it('has null options for platforms without special handling', function () {
            const registry = makeRegistry();
            const entry = (
                registry as Record<string, unknown> & {
                    _createEntryFromEntity: (e: unknown) => Record<string, unknown>;
                }
            )._createEntryFromEntity(makeEntity());
            expect(entry.options).to.be.null;
        });
    });

    describe('updateEntityFromRegistry', function () {
        it('keeps the manual entity_id but still applies frontend name/icon overrides', function () {
            const registry = makeRegistry();
            (registry as Record<string, unknown>)._entries = {
                'binary_sensor.test': {
                    entity_id: 'binary_sensor.updated',
                    name: 'Manual Custom Name',
                    icon: 'mdi:custom',
                    device_class: 'door',
                },
            };
            (registry as Record<string, unknown>).entityData = { entityId2Entity: {} };
            const entity = makeEntity({ isManual: true });
            const originalId = entity.entity_id;
            registry.updateEntityFromRegistry(entity);
            // entity_id is owned by the manual object's custom config -> registry must not change it.
            expect(entity.entity_id).to.equal(originalId);
            // ...but name/icon/device_class set via the frontend are applied (#issue: were ignored).
            expect((entity.attributes as Record<string, unknown>).friendly_name).to.equal('Manual Custom Name');
            expect((entity.attributes as Record<string, unknown>).icon).to.equal('mdi:custom');
            expect((entity.attributes as Record<string, unknown>).device_class).to.equal('door');
        });

        it('does nothing when no entry exists for entity', function () {
            const registry = makeRegistry();
            const entity = makeEntity();
            const originalId = entity.entity_id;
            registry.updateEntityFromRegistry(entity);
            expect(entity.entity_id).to.equal(originalId);
        });

        it('updates entity_id, name, and icon from stored entry', function () {
            const registry = makeRegistry();
            (registry as Record<string, unknown>)._entries = {
                'binary_sensor.test': {
                    entity_id: 'binary_sensor.updated',
                    name: 'Updated Name',
                    original_name: 'Original Name',
                    icon: 'mdi:updated',
                    original_icon: 'mdi:original',
                    platform: 'binary_sensor',
                    device_class: 'door',
                    original_device_class: 'motion',
                },
            };
            const entityData = { entityId2Entity: {} };
            (registry as Record<string, unknown>).entityData = entityData;

            const entity = makeEntity();
            registry.updateEntityFromRegistry(entity);

            expect(entity.entity_id).to.equal('binary_sensor.updated');
            expect((entity.attributes as Record<string, unknown>).friendly_name).to.equal('Updated Name');
            expect((entity.attributes as Record<string, unknown>).icon).to.equal('mdi:updated');
            expect((entity.attributes as Record<string, unknown>).device_class).to.equal('door');
        });

        it('keeps the entity own values when no override is set (ignores original_*)', function () {
            const registry = makeRegistry();
            // original_* are stale snapshots (e.g. captured while an auto entity held this id); they
            // must NOT be applied over the entity's own freshly-computed values.
            (registry as Record<string, unknown>)._entries = {
                'binary_sensor.test': {
                    entity_id: 'binary_sensor.test',
                    name: null,
                    original_name: 'Stale Original',
                    icon: null,
                    original_icon: 'mdi:stale',
                    platform: 'binary_sensor',
                    device_class: null,
                    original_device_class: 'motion',
                },
            };
            (registry as Record<string, unknown>).entityData = { entityId2Entity: {} };
            const entity = makeEntity(); // friendly_name 'Test Device', icon 'mdi:test', device_class 'motion'
            registry.updateEntityFromRegistry(entity);
            expect((entity.attributes as Record<string, unknown>).friendly_name).to.equal('Test Device');
            expect((entity.attributes as Record<string, unknown>).icon).to.equal('mdi:test');
            expect((entity.attributes as Record<string, unknown>).device_class).to.equal('motion');
        });

        it('does not let a stale original_device_class overwrite a manual entity attr device_class', function () {
            const registry = makeRegistry();
            (registry as Record<string, unknown>)._entries = {
                'binary_sensor.test': {
                    entity_id: 'binary_sensor.test',
                    name: null,
                    icon: null,
                    device_class: null, // no explicit user override
                    original_device_class: 'motion', // stale, captured while an auto entity held the id
                },
            };
            (registry as Record<string, unknown>).entityData = { entityId2Entity: {} };
            const entity = makeEntity({
                isManual: true,
                attributes: { friendly_name: 'Manual', icon: 'mdi:manual', device_class: 'door' },
            });
            registry.updateEntityFromRegistry(entity);
            // The manual entity's own attr_device_class must win.
            expect((entity.attributes as Record<string, unknown>).device_class).to.equal('door');
        });
    });

    describe('config/entity_registry/update no-op rename', function () {
        it('does not rename/persist when new_entity_id equals the current id', function () {
            let renameCalled = false;
            const entity = makeEntity({
                isManual: true,
                entity_id: 'sensor.manual',
                attributes: { friendly_name: 'Old', icon: 'mdi:old' },
                context: { id: 'javascript.0.x' },
            });
            const entityData = { entities: [entity], entityId2Entity: { 'sensor.manual': entity } };
            const registry = new EntityRegistry({
                adapter: makeAdapter(),
                entityData,
                sendResponse: () => {},
                sendUpdate: () => {},
                renameEntityIdInConfigs: () => {
                    renameCalled = true;
                },
            });

            // The frontend sends new_entity_id (unchanged) on every save together with name/icon.
            registry.processMessage(
                {},
                {
                    type: 'config/entity_registry/update',
                    entity_id: 'sensor.manual',
                    new_entity_id: 'sensor.manual', // unchanged
                    name: 'New Name',
                    icon: 'mdi:new',
                    id: 1,
                },
            );

            // No rename triggered -> no object rewrite / rebuild.
            expect(renameCalled).to.equal(false);
            expect(entity.entity_id).to.equal('sensor.manual');
            // ...but the name/icon edits are applied.
            expect((entity.attributes as Record<string, unknown>).friendly_name).to.equal('New Name');
            expect((entity.attributes as Record<string, unknown>).icon).to.equal('mdi:new');
        });
    });

    describe('config/entity_registry/update rename', function () {
        it('reserves the new id under the key of this entity alone', function () {
            // two key buttons of one TV: same device object, same state to write to
            const up = makeEntity({
                entity_id: 'button.tv_up',
                context: { id: 'a.0.tv', registryId: 'a.0.tv.key?UP', STATE: { getId: null } },
                unregister: () => {},
            });
            const down = makeEntity({
                entity_id: 'button.tv_down',
                context: { id: 'a.0.tv', registryId: 'a.0.tv.key?DOWN', STATE: { getId: null } },
                unregister: () => {},
            });
            const entityData = {
                entities: [up, down],
                entityId2Entity: { 'button.tv_up': up, 'button.tv_down': down },
            };
            const registry = new EntityRegistry({
                adapter: makeAdapter(),
                entityData,
                sendResponse: () => {},
                sendUpdate: () => {},
                renameEntityIdInConfigs: () => {},
            });
            registry.reserveEntityId('button.a.0.tv.key?UP', 'button.tv_up');
            registry.reserveEntityId('button.a.0.tv.key?DOWN', 'button.tv_down');

            registry.processMessage(
                {},
                {
                    type: 'config/entity_registry/update',
                    entity_id: 'button.tv_up',
                    new_entity_id: 'button.louder',
                    id: 1,
                },
            );

            expect(registry.getReservedEntityId('button.a.0.tv.key?UP')).to.equal('button.louder');
            expect(registry.getReservedEntityId('button.a.0.tv.key?DOWN')).to.equal('button.tv_down');
        });
    });

    describe('config/entity_registry/update options (favorite_colors)', function () {
        it('nests options under options_domain and returns them in entity_entry', function () {
            const responses: { data: unknown }[] = [];
            const entity = makeEntity({
                entity_id: 'light.rgb',
                platform: 'light',
                attributes: { friendly_name: 'RGB', favorite_colors: [] },
                context: { id: 'adapter.0.light.rgb' },
            });
            const entityData = { entities: [entity], entityId2Entity: { 'light.rgb': entity } };
            const registry = new EntityRegistry({
                adapter: makeAdapter(),
                entityData,
                sendResponse: (_ws: unknown, _id: unknown, data: unknown) => responses.push({ data }),
                sendUpdate: () => {},
            });

            const colors = [['rgb_color', [255, 0, 0]]];
            const handled = registry.processMessage(
                {},
                {
                    type: 'config/entity_registry/update',
                    entity_id: 'light.rgb',
                    options_domain: 'light',
                    options: { favorite_colors: colors },
                    id: 1,
                },
            );

            expect(handled).to.equal(true);
            const entry = (responses[0].data as { entity_entry: Record<string, any> }).entity_entry;
            // options must be nested under the domain, not flattened
            expect(entry.options).to.have.property('light');
            expect(entry.options.light.favorite_colors).to.deep.equal(colors);
            expect(entry.options).to.not.have.property('favorite_colors');
            // the helper key must not leak into the stored entry
            expect(entry).to.not.have.property('options_domain');
            // and the value propagates onto the entity attribute
            expect((entity.attributes as Record<string, unknown>).favorite_colors).to.deep.equal(colors);
        });

        it('clears stored options on reset (empty options replaces, not merges)', function () {
            const responses: { data: unknown }[] = [];
            const entity = makeEntity({
                entity_id: 'light.rgb',
                platform: 'light',
                attributes: { friendly_name: 'RGB', favorite_colors: [] },
                context: { id: 'adapter.0.light.rgb' },
            });
            const entityData = { entities: [entity], entityId2Entity: { 'light.rgb': entity } };
            const registry = new EntityRegistry({
                adapter: makeAdapter(),
                entityData,
                sendResponse: (_ws: unknown, _id: unknown, data: unknown) => responses.push({ data }),
                sendUpdate: () => {},
            });

            // set favorite colors
            registry.processMessage(
                {},
                {
                    type: 'config/entity_registry/update',
                    entity_id: 'light.rgb',
                    options_domain: 'light',
                    options: { favorite_colors: [['rgb_color', [1, 2, 3]]] },
                    id: 1,
                },
            );
            // reset: frontend's `favorite_colors: undefined` is dropped by JSON, arriving as options: {}
            registry.processMessage(
                {},
                {
                    type: 'config/entity_registry/update',
                    entity_id: 'light.rgb',
                    options_domain: 'light',
                    options: {},
                    id: 2,
                },
            );

            const entry = (responses[1].data as { entity_entry: Record<string, any> }).entity_entry;
            expect(entry.options.light).to.deep.equal({});
            expect(entry.options.light).to.not.have.property('favorite_colors');
        });
    });

    describe('regenerate helpers', function () {
        it('isProtectedFromRegen is true only when a registry entry exists', function () {
            const registry = makeRegistry();
            registry._entries = { 'light.kept': { entity_id: 'light.kept', userRenamed: true } };
            expect(registry.isProtectedFromRegen('light.kept')).to.equal(true);
            expect(registry.isProtectedFromRegen('light.untouched')).to.equal(false);
        });

        it('clearAutoReservations keeps protected entity reservations and drops the rest', function () {
            const registry = makeRegistry();
            registry._iobIdToEntityId = {
                'light.adapter.0.a': 'light.kept',
                'light.adapter.0.b': 'light.auto',
                'switch.adapter.0.c': 'switch.auto',
            };
            registry.clearAutoReservations(new Set(['light.kept']));
            expect(registry._iobIdToEntityId).to.deep.equal({ 'light.adapter.0.a': 'light.kept' });
        });
    });

    describe('cleanupStaleRegistry', function () {
        it('drops reservations AND overrides whose ioBroker object is gone, keeps the rest', async function () {
            const adapter = {
                log: { debug: () => {}, warn: () => {} },
                getObjectAsync: () => Promise.resolve({ native: {} }),
                setObject: async () => {},
                // objects whose id contains 'gone' no longer exist
                getForeignObjectAsync: (id: string) => Promise.resolve(id.includes('gone') ? null : { _id: id }),
            } as unknown as ioBroker.Adapter;
            const registry = makeRegistry({ adapter }) as Record<string, any>;
            registry._iobIdToEntityId = {
                'light.adapter.0.alive': 'light.alive',
                'light.adapter.0.gone': 'light.gone',
            };
            registry._entries = {
                'light.alive': { id: 'adapter.0.alive', name: 'Custom' },
                'light.gone': { id: 'adapter.0.gone', name: 'Orphan' },
            };

            await registry.cleanupStaleRegistry();

            expect(registry._iobIdToEntityId).to.deep.equal({ 'light.adapter.0.alive': 'light.alive' });
            expect(Object.keys(registry._entries)).to.deep.equal(['light.alive']);
        });

        it('looks up the state of a key that names one of several entities of that state', async function () {
            // the key buttons of a TV all write to one state: `<state id>?<key>`
            const asked: string[] = [];
            const adapter = {
                log: { debug: () => {}, warn: () => {} },
                getObjectAsync: () => Promise.resolve({ native: {} }),
                setObject: async () => {},
                getForeignObjectAsync: (id: string) => {
                    asked.push(id);
                    return Promise.resolve(id.includes('gone') ? null : { _id: id });
                },
            } as unknown as ioBroker.Adapter;
            const registry = makeRegistry({ adapter }) as Record<string, any>;
            registry._iobIdToEntityId = {
                'button.adapter.0.tv.key?UP': 'button.tv_up',
                'button.adapter.0.tv.key?DOWN': 'button.tv_down',
                'button.adapter.0.gone.key?UP': 'button.gone_up',
            };

            await registry.cleanupStaleRegistry();

            expect(registry._iobIdToEntityId).to.deep.equal({
                'button.adapter.0.tv.key?UP': 'button.tv_up',
                'button.adapter.0.tv.key?DOWN': 'button.tv_down',
            });
            expect(asked).to.deep.equal(['adapter.0.tv.key', 'adapter.0.gone.key']);
        });

        it('keeps everything on a transient DB error (getForeignObject throws)', async function () {
            const adapter = {
                log: { debug: () => {}, warn: () => {} },
                getObjectAsync: () => Promise.resolve({ native: {} }),
                setObject: async () => {},
                getForeignObjectAsync: () => Promise.reject(new Error('db down')),
            } as unknown as ioBroker.Adapter;
            const registry = makeRegistry({ adapter }) as Record<string, any>;
            registry._iobIdToEntityId = { 'light.adapter.0.x': 'light.x' };
            registry._entries = { 'light.x': { id: 'adapter.0.x' } };

            await registry.cleanupStaleRegistry();

            expect(registry._iobIdToEntityId).to.deep.equal({ 'light.adapter.0.x': 'light.x' });
            expect(Object.keys(registry._entries)).to.deep.equal(['light.x']);
        });
    });
});
