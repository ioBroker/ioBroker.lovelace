import { expect } from 'chai';
import { panelsForUser, requiresAdmin } from './adminCommands';

describe('adminCommands', function () {
    describe('requiresAdmin', function () {
        it('keeps changes of the configuration to administrators', function () {
            for (const type of [
                'lovelace/config/save',
                'lovelace/dashboards/create',
                'lovelace/dashboards/delete',
                'lovelace/resources/update',
                'config/entity_registry/update',
                'config/entity_registry/remove',
                'config/area_registry/create',
                'config/area_registry/reorder',
                'config/device_registry/update',
                'config/label_registry/delete',
                'energy/save_prefs',
                'frontend/set_system_data',
                'frontend/update_panel',
                'image/delete',
                'config/auth/list',
                'recorder/clear_statistics',
                'logbook/get_action_calls',
            ]) {
                expect(requiresAdmin(type), type).to.be.true;
            }
        });

        it('leaves reading and using the dashboards to every user', function () {
            for (const type of [
                'get_states',
                'get_panels',
                'call_service',
                'subscribe_entities',
                'lovelace/config',
                'lovelace/dashboards/list',
                'lovelace/resources',
                'config/entity_registry/list',
                'config/entity_registry/list_for_display',
                'config/entity_registry/get',
                'config/area_registry/list',
                'config/device_registry/list',
                'config/device_registry/list_linked_devices',
                'energy/get_prefs',
                'frontend/set_user_data',
                'frontend/get_system_data',
                'history/stream',
                'recorder/statistics_during_period',
                'logbook/event_stream',
                'person/list',
                'todo/item/move',
                'iobroker/set_state',
                'browser_mod/register',
                'auth/current_user',
            ]) {
                expect(requiresAdmin(type), type).to.be.false;
            }
        });

        it('copes with a message without a usable type', function () {
            for (const type of [undefined, null, 5, {}, '']) {
                expect(requiresAdmin(type)).to.be.false;
            }
        });
    });

    describe('panelsForUser', function () {
        const panels: Record<string, { require_admin?: boolean; title: string }> = {
            lovelace: { require_admin: false, title: 'states' },
            config: { require_admin: true, title: 'config' },
            profile: { title: 'profile' },
        };

        it('gives an administrator every panel', function () {
            expect(panelsForUser(panels, true)).to.equal(panels);
        });

        it('leaves out the panels for administrators for everybody else', function () {
            expect(panelsForUser(panels, false)).to.have.all.keys('lovelace', 'profile');
            // the list itself is shared by all connections and must stay complete
            expect(panels).to.have.all.keys('lovelace', 'config', 'profile');
        });
    });
});
