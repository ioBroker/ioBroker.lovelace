import { expect } from 'chai';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const DeviceRegistry = require('../modules/deviceRegistry');

function entity(entityId: string, deviceId: string, name: string, roomId?: string): any {
    return { entity_id: entityId, attributes: { friendly_name: name }, context: { id: deviceId, deviceId, roomId } };
}

function makeModule(
    iobID2entity: Record<string, any[]>,
    objects: Record<string, any> = {},
): { mod: any; responses: any[] } {
    const responses: any[] = [];
    const entities = [...new Set(Object.values(iobID2entity).flat())];
    const mod = new DeviceRegistry({
        adapter: {},
        entityData: { entities, entityId2Entity: {}, iobID2entity },
        sendResponse: (_ws: unknown, _id: unknown, result: unknown) => responses.push(result),
        getObject: (id: string) => objects[id],
    });
    return { mod, responses };
}

describe('modules/deviceRegistry', function () {
    const lamp = entity('light.lamp', 'hue.0.lamp', 'Lamp', 'living');
    const lampBattery = entity('binary_sensor.lamp_battery', 'hue.0.lamp', 'Lamp battery');
    const aliasLamp = entity('light.alias_lamp', 'alias.0.living.lamp', 'Alias lamp');
    const aliasDimmer = entity('light.alias_dimmer', 'alias.0.living.dimmer', 'Alias dimmer');
    const plug = entity('switch.plug', 'zigbee.0.plug', 'Plug');

    const states = {
        'hue.0.lamp.on': [lamp],
        'hue.0.lamp.level': [lamp],
        'hue.0.lamp.battery': [lampBattery],
        'alias.0.living.lamp.on': [aliasLamp],
        'alias.0.living.dimmer.level': [aliasDimmer],
        'zigbee.0.plug.state': [plug],
    };
    const objects = {
        'alias.0.living.lamp.on': { common: { alias: { id: 'hue.0.lamp.on' } } },
        'alias.0.living.dimmer.level': {
            common: { alias: { id: { read: 'hue.0.lamp.level', write: 'hue.0.lamp.level' } } },
        },
        'hue.0.lamp.on': { common: {} },
    };

    it('lists one device per device id, named after its first entity', function () {
        const { mod, responses } = makeModule(states);
        expect(mod.processMessage({}, { type: 'config/device_registry/list', id: 1 })).to.equal(true);

        const devices = responses[0];
        expect(devices.map((d: any) => d.id)).to.have.members([
            'hue.0.lamp',
            'alias.0.living.lamp',
            'alias.0.living.dimmer',
            'zigbee.0.plug',
        ]);
        expect(devices.find((d: any) => d.id === 'hue.0.lamp')).to.include({ name: 'Lamp', area_id: 'living' });
    });

    it('links an alias device with the device its states stand for, in both directions', function () {
        const { mod, responses } = makeModule(states, objects);
        const ask = (deviceId: string): void =>
            mod.processMessage({}, { type: 'config/device_registry/list_linked_devices', id: 1, device_id: deviceId });

        ask('alias.0.living.lamp');
        ask('hue.0.lamp');
        ask('zigbee.0.plug');

        expect(responses[0]).to.deep.equal({ linked_devices: ['hue.0.lamp'] });
        expect(responses[1]).to.deep.equal({ linked_devices: ['alias.0.living.dimmer', 'alias.0.living.lamp'] });
        expect(responses[2]).to.deep.equal({ linked_devices: [] });
    });

    it('answers with no linked devices when the alias points to a state no device uses', function () {
        const { mod, responses } = makeModule(states, {
            'alias.0.living.lamp.on': { common: { alias: { id: 'somewhere.0.else' } } },
        });
        mod.processMessage(
            {},
            { type: 'config/device_registry/list_linked_devices', id: 1, device_id: 'alias.0.living.lamp' },
        );

        expect(responses[0]).to.deep.equal({ linked_devices: [] });
    });

    it('leaves other messages to the other modules', function () {
        const { mod } = makeModule(states);
        expect(mod.processMessage({}, { type: 'config/device_registry/update', id: 1 })).to.equal(false);
    });
});
