import config from '@iobroker/ox-config/oxfmt.config.mjs';

export default {
    ...config,
    ignorePatterns: [
        ...config.ignorePatterns,
        '.dev-server/',
        'build/',
        'dist/',
        'admin/words.js',
        'admin/admin.d.ts',
        'hass_frontend/',
        'admin/**.min.js',
    ],
};
