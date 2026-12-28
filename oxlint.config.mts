import config from '@iobroker/ox-config';

export default {
    ...config,
    // files to exclude from linting
    ignorePatterns: [
        '.dev-server/',
        '.vscode/',
        '.claude/',
        '*.config.mts',
        'build/',
        'dist/',
        'admin/words.js',
        'admin/admin.d.ts',
        '**/adapter-config.d.ts',
        'hass_frontend/',
        'admin/**.min.js',
    ],
    rules: {
        'no-else-return': 'off',
    },
    overrides: [
        {
            // the integration tests run in mocha
            files: ['test/**/*.js'],
            env: { mocha: true },
        },
        {
            // scripts of the login page, they run in the browser
            files: ['assets/**/*.js'],
            env: { browser: true },
        },
        {
            // node runs tasks.ts directly as CommonJS (the package has no "type": "module"), so it has to use require()
            files: ['tasks.ts'],
            rules: {
                'typescript/no-require-imports': 'off',
            },
        },
        {
            // server.ts is a large JS→TS migration in progress.
            // Strict typing rules are relaxed here until the incremental typing pass is done.
            files: ['src/lib/server.ts'],
            rules: {
                'typescript/ban-ts-comment': 'off',
                'typescript/explicit-function-return-type': 'off',
                'typescript/explicit-module-boundary-types': 'off',
                'typescript/no-require-imports': 'off',
                'typescript/restrict-template-expressions': 'off',
                'typescript/require-await': 'off',
            },
        },
    ],
};
