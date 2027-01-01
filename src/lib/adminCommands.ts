/**
 * What only an administrator may do, as in Home Assistant: change the configuration (dashboards,
 * registries, energy settings, what everybody sees) and read what the settings pages show about users.
 *
 * The frontend hides these things from a user who is no administrator, but hiding is no protection:
 * every logged-in user has a websocket and can send any command. So the server refuses them, too.
 *
 * Switching devices (`call_service`) is open to every user, and the commands of the ioBroker cards
 * (`iobroker/*`) run with the rights of the ioBroker user anyway.
 */

const ADMIN_COMMANDS = new Set<string>([
    // dashboards and their resources
    'lovelace/config/save',
    'lovelace/config/delete',
    'lovelace/dashboards/create',
    'lovelace/dashboards/update',
    'lovelace/dashboards/delete',
    'lovelace/resources/create',
    'lovelace/resources/update',
    'lovelace/resources/delete',
    // what all users share
    'energy/save_prefs',
    'frontend/set_system_data',
    'frontend/update_panel',
    'image/delete',
    'config/core/update',
    // the users
    'config/auth/list',
    'config/auth/create',
    'config/auth/update',
    'config/auth/delete',
    'person/create',
    'person/update',
    'person/delete',
    // statistics
    'recorder/validate_statistics',
    'recorder/update_statistics_issues',
    'recorder/clear_statistics',
    'recorder/update_statistics_metadata',
    'recorder/change_statistics_unit',
    'recorder/adjust_sum_statistics',
    'recorder/import_statistics',
    // what was called by whom (Tools -> Action history)
    'logbook/get_action_calls',
]);

/** Every change of a registry: entity ids, names and icons, areas, devices, floors, labels, categories. */
const REGISTRY_CHANGE = /^config\/[a-z_]+_registry\/(create|update|delete|remove|reorder)$/;

/**
 * Whether a websocket command is for administrators only.
 *
 * @param type `type` of the message
 * @returns true if a user who is no administrator must be refused
 */
export function requiresAdmin(type: unknown): boolean {
    return typeof type === 'string' && (ADMIN_COMMANDS.has(type) || REGISTRY_CHANGE.test(type));
}

/**
 * The panels a user gets. Home Assistant leaves out the ones for administrators, so their address
 * does not open for anybody else.
 *
 * @param panels all panels by url path
 * @param isAdmin whether the user is an administrator
 * @returns the panels of the user
 */
export function panelsForUser<T extends { require_admin?: boolean }>(
    panels: Record<string, T>,
    isAdmin: boolean,
): Record<string, T> {
    if (isAdmin) {
        return panels;
    }
    return Object.fromEntries(Object.entries(panels).filter(([, panel]) => !panel.require_admin));
}
