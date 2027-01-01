/*!
 * ioBroker tasks
 * Date: 2026-09-16
 *
 * Node >= 22.19 strips the types itself, so this file runs directly: `node tasks.ts --<task>`.
 * That only works with erasable syntax - no `enum`, no `namespace`, no `import x = require()` -
 * and, because the package has no `"type": "module"`, with `require()` instead of `import`.
 *
 *   npm run rename            patch a freshly copied hass_frontend (branding, relative paths, compressed copies)
 *   npm run prepareDevserver  write the objects from test/testData into the dev-server
 *   npm run updateDevserver   update js-controller and the adapters of the dev-server
 */
'use strict';

// `import type` is erased completely, so these do not turn the file into an ES module
import type * as NodeFs from 'node:fs';
import type * as NodePath from 'node:path';
import type * as NodeChildProcess from 'node:child_process';
import type * as NodeZlib from 'node:zlib';

const fs: typeof NodeFs = require('node:fs');
const path: typeof NodePath = require('node:path');
const cp: typeof NodeChildProcess = require('node:child_process');
const zlib: typeof NodeZlib = require('node:zlib');

const devServerPath = path.join(__dirname, '.dev-server/default');
const devServerIoBrokerPath = path.join(devServerPath, 'node_modules/iobroker.js-controller/iobroker.js');

/** How many dev-server CLI processes may run at the same time */
const MAX_PARALLEL_COMMANDS = 8;

/**
 * Calls func for every file in folder and its sub folders.
 *
 * @param folder folder to walk through
 * @param func called with the full path of every file
 */
function filesWalk(folder: string, func: (fileName: string) => void): void {
    for (const file of fs.readdirSync(folder)) {
        const fullPath = path.join(folder, file);
        if (fs.statSync(fullPath).isDirectory()) {
            filesWalk(fullPath, func);
        } else {
            func(fullPath);
        }
    }
}

/**
 * Removes the script blocks of index.html that exist only for the optional extra modules and scripts of Home
 * Assistant, which we do not have. Those blocks are Jinja templates, so they must not reach the browser.
 *
 * Matching their exact wording used to break silently whenever upstream changed them (that is how
 * `import("{{ extra_module }}").catch(...)` once survived the rename), so every script block that contains a
 * template statement goes and anything left over is logged. `{{ ... }}` placeholders are not touched here:
 * `_renderIndex()` in server.ts substitutes them at runtime.
 *
 * @param text content of index.html
 * @returns the content without the template-only script blocks
 */
function removeTemplateScripts(text: string): string {
    const newText = text.replace(/<script[^>]*>(?:(?!<\/script>)[\s\S])*?{%[\s\S]*?<\/script>\n?/g, '');
    if (newText.includes('{%')) {
        console.error('index.html still contains template statements ({%), please check removeTemplateScripts.');
    }
    return newText;
}

/**
 * Brings the precompressed copy of a frontend file in line with the file itself.
 *
 * The build writes a `.br` next to every larger file and the server prefers that copy (`_sendStaticFile()` in
 * server.ts). Without this step a browser that accepts brotli - every current one, on https and on localhost -
 * would still get the file as it was before it was patched here.
 *
 * @param fileName the uncompressed file
 * @param content current content of that file
 * @returns true if the compressed copy was written again
 */
function syncBrotli(fileName: string, content: Buffer): boolean {
    const brotliName = `${fileName}.br`;
    if (!fs.existsSync(brotliName) || zlib.brotliDecompressSync(fs.readFileSync(brotliName)).equals(content)) {
        return false;
    }
    fs.writeFileSync(
        brotliName,
        zlib.brotliCompressSync(content, {
            params: {
                [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
                [zlib.constants.BROTLI_PARAM_SIZE_HINT]: content.length,
            },
        }),
    );
    return true;
}

/** Where the login page of Home Assistant sends somebody who forgot the password ... */
const HA_FORGOT_PASSWORD_URL = 'https://www.home-assistant.io/docs/locked_out/#forgot-password';
/**
 * ... and where ours does: a page of the adapter (FORGOT_PASSWORD_PATH in src/lib/forgotPassword.ts) that says in
 * the language of the browser how the password of an ioBroker user is set.
 */
const FORGOT_PASSWORD_URL = '/auth/forgot_password';

/**
 * Patches the frontend copied into hass_frontend: replaces the Home Assistant branding, makes the paths in
 * index.html relative, compresses the patched files again and deletes files that are not needed.
 *
 * It may run more than once: a file that is patched already only gets its compressed copy checked.
 */
function rename(): void {
    const frontendPath = path.join(__dirname, 'hass_frontend');
    let compressed = 0;
    filesWalk(frontendPath, fileName => {
        // skip static cards
        if (path.relative(frontendPath, fileName).split(path.sep).includes('static_cards')) {
            return;
        }
        if (fileName.endsWith('.js') || fileName.endsWith('.html') || fileName.endsWith('.json')) {
            let content = fs.readFileSync(fileName);
            const text = content.toString('utf-8');
            let newText = text.replace(/Home Assistant/g, 'ioBroker');
            newText = newText.replace(
                /https:\/\/www.home-assistant.io\/images\/merchandise\/shirt-frontpage.png/g,
                '/images/image.jpg',
            );
            if (fileName.endsWith('index.html')) {
                let m = newText.match(/[^"]<script[^>]*>[^\n]/g);
                m?.forEach(
                    text =>
                        (newText = newText.replace(
                            text,
                            `${text[0]}\n${text.substring(1, text.length - 1)}\n${text[text.length - 1]}`,
                        )),
                );

                m = newText.match(/[^\n]<\/script>/g);
                m?.forEach(text => (newText = newText.replace(text, text.replace('</script>', '\n</script>\n'))));

                // remove absolute paths
                newText = newText.replace(/src='\/([^']+)'/g, "src='$1'");
                newText = newText.replace(/import\("\/([^"]+)"/g, 'import("./$1"');
                newText = newText.replace(/href="\/([^"]+)"/g, 'href="$1"');
                newText = newText.replace(/href='\/([^']+)'/g, "href='$1'");
                newText = newText.replace(/content="\/([^"]+)"/g, 'content="$1"');
                newText = newText.replace(/customPanelJS\s?=\s?"\/([^"]+)"/g, 'customPanelJS="$1"');
                newText = newText.replace(/_ls\("\/([^"]+)"/g, '_ls("$1"');
                newText = newText.replace(/_pf\("\/([^"]+)"/g, '_pf("$1"');

                newText = newText.replace(/\n\n\n/g, '\n');
                newText = newText.replace(/\n\n/g, '\n');
                // remove optional load module stuff we don't have.
                newText = removeTemplateScripts(newText);

                //open home foundation logo (display none, because completely removing the div breaks... uhm.. everything?)
                newText = newText.replace(/<div class="ohf-logo">/gm, '<div class="ohf-logo" style="display:none">');
            }

            //auth error translations:
            newText = newText.replace(/authorize.form.providers.homeassistant/g, 'authorize.form.providers.iobroker');
            // "Forgot password?" of the login page: the passwords are the ones of the ioBroker users
            newText = newText.replaceAll(HA_FORGOT_PASSWORD_URL, FORGOT_PASSWORD_URL);

            if (newText !== text) {
                console.log(`File ${fileName} patched.`);
                content = Buffer.from(newText, 'utf-8');
                fs.writeFileSync(fileName, content);
            }
            if (syncBrotli(fileName, content)) {
                compressed++;
            }
        } else if (fileName.endsWith('.py') || fileName.endsWith('.gz') || path.basename(fileName) === '.DS_Store') {
            console.log(`${fileName} deleted`);
            fs.unlinkSync(fileName);
        }
    });
    const image = fs.readFileSync(path.join(__dirname, 'assets/image.jpg'));
    if (fs.existsSync(path.join(frontendPath, 'images'))) {
        fs.writeFileSync(path.join(frontendPath, 'images/image.jpg'), image);
    } else {
        fs.writeFileSync(path.join(frontendPath, 'static/images/image.jpg'), image);
    }
    console.log(`${compressed} compressed copies (.br) written again.`);
}

/**
 * Runs a command without a shell (so arguments like JSON are passed unchanged) and shows its output.
 *
 * @param command executable to run
 * @param args arguments of the command
 * @param cwd directory to run the command in
 * @param logMessage optional message to log before the command starts
 * @returns resolves when the command is done
 */
function runCommand(command: string, args: string[], cwd: string, logMessage?: string): Promise<void> {
    if (logMessage) {
        console.log(logMessage);
    }
    const cmd = `${command} ${args.join(' ')}`;
    console.log(`"${cmd}" in ${cwd}`);

    return new Promise((resolve, reject) => {
        // npm is a .cmd file on Windows, which can only be started via a shell (its arguments here are plain words)
        const child =
            process.platform === 'win32' && command === 'npm'
                ? cp.spawn(cmd, { cwd, stdio: 'inherit', shell: true })
                : cp.spawn(command, args, { cwd, stdio: 'inherit' });
        child.on('exit', code => {
            // code 1 is a strange error that cannot be explained. Everything is installed but error :(
            if (code && code !== 1) {
                reject(new Error(`"${cmd}" failed with exit code ${code}`));
            } else {
                console.log(`"${cmd}" in ${cwd} finished.`);
                resolve();
            }
        });
        child.on('error', err => {
            console.error(`Cannot execute ${cmd}: ${err}`);
            reject(err instanceof Error ? err : new Error(String(err)));
        });
    });
}

/**
 * Calls the iobroker CLI of the dev-server.
 *
 * @param args arguments for the CLI, e.g. ['upload', 'admin']
 * @param logMessage optional message to log before the command starts
 * @returns resolves when the command is done
 */
function ioBrokerCommand(args: string[], logMessage?: string): Promise<void> {
    return runCommand(process.execPath, [devServerIoBrokerPath, ...args], devServerPath, logMessage);
}

/**
 * Calls npm in the dev-server or, if local is set, in the adapter directory.
 *
 * @param args arguments for npm, e.g. ['install']
 * @param logMessage message to log before the command starts
 * @param local run in the adapter directory instead of the dev-server
 * @returns resolves when the command is done
 */
function npmCommand(args: string[], logMessage: string, local?: boolean): Promise<void> {
    return runCommand('npm', args, local ? __dirname : devServerPath, logMessage);
}

/**
 * Writes all test objects into the dev-server and adds the devices and history adapters.
 */
async function prepareDevserver(): Promise<void> {
    const commands: { args: string[]; logMessage: string }[] = [];
    filesWalk(path.join(__dirname, 'test/testData'), fileName => {
        if (fileName.toLowerCase().endsWith('.json')) {
            const objects = JSON.parse(fs.readFileSync(fileName).toString('utf8')) as Record<string, unknown>;
            for (const id of Object.keys(objects)) {
                commands.push({
                    args: ['object', 'set', id, JSON.stringify(objects[id])],
                    logMessage: `Writing ${id}`,
                });
            }
        }
    });
    // every call starts a CLI process, so do not start all of them at once
    const workers = [];
    for (let i = 0; i < MAX_PARALLEL_COMMANDS; i++) {
        workers.push(
            (async () => {
                for (let command = commands.shift(); command; command = commands.shift()) {
                    await ioBrokerCommand(command.args, command.logMessage);
                }
            })(),
        );
    }
    await Promise.all(workers);
    await ioBrokerCommand(['add', 'devices']);
    await ioBrokerCommand(['add', 'history']);
}

/**
 * Updates js-controller and the adapters of the dev-server and uploads them.
 */
async function updateDevserver(): Promise<void> {
    await npmCommand(['install', 'iobroker.js-controller@latest'], 'Updating js-controller');
    await npmCommand(['install', 'iobroker.admin@latest'], 'Updating admin');
    await npmCommand(['install', 'iobroker.devices@latest'], 'Updating devices');
    await npmCommand(['install', 'iobroker.history@latest'], 'Updating history');
    await npmCommand(['install', 'iobroker.type-detector@latest'], 'Updating type-detector');
    await ioBrokerCommand(['upload', 'devices'], 'Uploading devices');
    await ioBrokerCommand(['upload', 'history'], 'Uploading history');
    await ioBrokerCommand(['upload', 'admin'], 'Uploading admin');
    await ioBrokerCommand(['upload', 'lovelace'], 'Uploading lovelace');
    await npmCommand(['install'], 'Repairing dependencies in lovelace', true);
}

/**
 * Logs the error and ends the process with an error code.
 *
 * @param error error to log
 */
function fail(error: unknown): void {
    console.error(error);
    process.exit(2);
}

if (process.argv.includes('--rename')) {
    rename();
} else if (process.argv.includes('--prepareDevserver')) {
    prepareDevserver().catch(fail);
} else if (process.argv.includes('--updateDevserver')) {
    updateDevserver().catch(fail);
} else {
    console.error('Usage: node tasks.ts --rename | --prepareDevserver | --updateDevserver');
    process.exit(1);
}
