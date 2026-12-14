/* global it before */
const http = require('node:http');
const tools = require('./testTools');
const expect = require('chai').expect;

/**
 * GET request that sends the path exactly as given. Unlike browsers or curl, node does not resolve .. segments.
 *
 * @param {string} urlPath path to request, may contain .. segments
 * @returns {Promise<{status: number, headers: object, body: string}>} status, headers and body of the response
 */
function rawGet(urlPath) {
    return new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: tools.lovelacePort, path: urlPath }, res => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', chunk => (body += chunk));
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        }).on('error', reject);
    });
}

exports.runTests = function (suite) {
    suite('http static files', getHarness => {
        before(async () => {
            tools.clearClient();
            const harness = getHarness();
            await tools.startAndGetEntities(harness, {}, [], []);
            await harness.objects.writeFileAsync('lovelace.0', 'cards/user-card.js', 'console.log("user card");');
            await harness.objects.writeFileAsync('lovelace.0', 'uploaded_images/secret.json', '{"secret":true}');
        });

        it('serves user cards from the file storage', async () => {
            const card = await rawGet('/cards/user-card.js');
            expect(card.status).to.equal(200);
            expect(card.body).to.include('user card');
        });

        it('serves static cards, icons and root files', async () => {
            const card = await rawGet('/cards/_static_/browser_mod.js');
            expect(card.status).to.equal(200);
            expect(card.body).to.not.be.empty;

            expect((await rawGet('/static/icons/favicon-192x192.png')).status).to.equal(200);
            expect((await rawGet('/static/images/appstore.svg')).status).to.equal(200);
            expect((await rawGet('/robots.txt')).status).to.equal(200);
        });

        // All of these point to the adapter's own package.json, which lives outside every served folder.
        const traversalUrls = [
            '/cards/_static_/../../package.json', // hass_frontend/static_cards -> adapter root
            '/cards/_static_/../../../iobroker.lovelace/package.json',
            '/hacsfiles/_static_/../../package.json',
            '/local/custom_ui/_static_/../../package.json',
            '/foo/cards/_static_/../../package.json',
            '/cards/_static_/..\\..\\package.json',
            '/cards/_v1/../../package.json', // the version marker is stripped before the path is checked
            '/static/icons/../../package.json', // assets/icons -> adapter root
            '/frontend_latest/../../package.json',
            '/frontend_es5/../../package.json',
            '/static/images/../../../package.json',
            '/static/../../package.json',
            '/static/../../package.json?v=1', // the query is cut off before the path is checked
            '/../package.json',
        ];
        // Unknown urls may fall back to the index page (status 200), so check the content instead of the status.
        for (const url of traversalUrls) {
            it(`does not deliver files outside the served folders for ${url}`, async () => {
                const { body } = await rawGet(url);
                expect(body).to.not.include('"iobroker.lovelace"');
            });
        }

        it('renders the start page when it is asked for by its file name', async () => {
            // ioBroker.pro asks for /index.html when the visu app opens /lovelace/index.html. The file is the
            // Jinja template of the frontend: sent as it lies on disk, it stopped with "Unexpected token '%'".
            for (const url of ['/', '/index.html', '/index.html?kiosk']) {
                const page = await rawGet(url);
                expect(page.status, url).to.equal(200);
                expect(page.body, url).to.not.include('{%');
                expect(page.body, url).to.include('browser_mod.js');
                expect(page.headers['cache-control'], url).to.equal('no-cache');
            }
        });

        it('serves a static file that is asked for with a cache buster', async () => {
            // The frontend builds the map style from these two, both with a `?v=` query. Looking for
            // a file literally named "urls.json?v=20260930.3" left the map without a style at all.
            const urls = await rawGet('/static/map/urls.json?v=20260930.3');
            expect(urls.status).to.equal(200);
            expect(JSON.parse(urls.body).glyphsPattern).to.contain('/api/map_tiles/fonts/');
            // A cache buster makes the url change with the content, so it may be cached for good.
            expect(urls.headers['cache-control']).to.contain('immutable');

            const sprite = await rawGet('/static/map/sprites/base.json?v=f18fcb40');
            expect(sprite.status).to.equal(200);
            expect(JSON.parse(sprite.body)).to.be.an('object');
        });

        it('answers the Bubble Card modules file with an empty one', async () => {
            // Bubble Card loads it on every start. The index page in its place made it log
            // "Bubble Card - YAML parsing error", because it read our HTML as YAML.
            const modules = await rawGet('/local/bubble/bubble-modules.yaml?v=1796380725899');
            expect(modules.status).to.equal(200);
            expect(modules.body).to.equal('');
        });

        it('answers other files below /local/ with 404, not with the index page', async () => {
            const missing = await rawGet('/local/some/file.yaml');
            expect(missing.status).to.equal(404);
            expect(missing.body).to.not.include('<html');
        });

        it('serves the index page for a reload of a frontend page', async () => {
            const page = await new Promise((resolve, reject) => {
                http.get(
                    {
                        host: '127.0.0.1',
                        port: tools.lovelacePort,
                        path: '/lovelace/home',
                        headers: { accept: 'text/html' },
                    },
                    res => {
                        let body = '';
                        res.setEncoding('utf8');
                        res.on('data', chunk => (body += chunk));
                        res.on('end', () => resolve({ status: res.statusCode, body }));
                    },
                ).on('error', reject);
            });
            expect(page.status).to.equal(200);
            expect(page.body).to.include('<html');
        });

        it('does not leave the cards folder of the file storage', async () => {
            const { status, body } = await rawGet('/cards/../uploaded_images/secret.json');
            expect(body).to.not.include('"secret"');
            expect(status).to.equal(404);
        });

        it('serves the value of a state, an image as the image it holds (#723)', async () => {
            const harness = getHarness();
            const image = Buffer.from('fake png');
            await harness.objects.setObjectAsync('lovelace.0.test.snapshot', {
                type: 'state',
                common: { name: 'snapshot', type: 'string', role: 'state', read: true, write: false },
                native: {},
            });
            await harness.objects.setObjectAsync('lovelace.0.test.text', {
                type: 'state',
                common: { name: 'text', type: 'string', role: 'state', read: true, write: false },
                native: {},
            });
            await harness.states.setStateAsync(
                'lovelace.0.test.snapshot',
                `data:image/png;base64,${image.toString('base64')}`,
                true,
            );
            await harness.states.setStateAsync('lovelace.0.test.text', 'hello', true);

            // Before, this route read a binary state, which ioBroker does not have any more - every
            // request answered with 500 "getBinaryStateAsync is not a function".
            const snapshot = await rawGet('/state/lovelace.0.test.snapshot');
            expect(snapshot.status).to.equal(200);
            expect(snapshot.body).to.contain('fake png');

            const text = await rawGet('/state/lovelace.0.test.text');
            expect(text.status).to.equal(200);
            expect(text.body).to.equal('hello');

            expect((await rawGet('/state/lovelace.0.does.not.exist')).status).to.equal(404);
            // /state/ alone does not even reach the route (its wildcard needs a segment) and lands on
            // the index page - it must not answer with an error.
            expect((await rawGet('/state/')).status).to.not.equal(500);
        });
    });
};
