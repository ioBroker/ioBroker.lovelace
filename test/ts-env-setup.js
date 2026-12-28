// Tells tsx which tsconfig to use, before tsx/cjs loads.
// Used by the test:ts npm script so it works on Windows (cmd.exe) without cross-env.
process.env.TSX_TSCONFIG_PATH = 'tsconfig.test.json';
