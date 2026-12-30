import { expect } from 'chai';
import fs from 'node:fs';
import path from 'node:path';
import { FORGOT_PASSWORD_PATH } from './forgotPassword';

/**
 * What the adapter changes in the frontend without a change of the fork hangs on names the frontend chose. A
 * new frontend that names them differently would bring the logo and the link of Home Assistant back without
 * anybody noticing - these tests notice.
 */
describe('frontend overrides', function () {
    const root = path.join(__dirname, '../..');
    const frontend = path.join(root, 'hass_frontend');

    it('the launch screen asks for the logo the server replaces', function () {
        // server.ts answers this address with assets/images/logo-loading.svg
        const index = fs.readFileSync(path.join(frontend, 'index.html'), 'utf8');
        expect(index).to.include('/static/images/home-assistant-logo-loading.svg');
        expect(fs.existsSync(path.join(root, 'assets/images/logo-loading.svg'))).to.equal(true);
    });

    for (const build of ['frontend_latest', 'frontend_es5']) {
        it(`"Forgot password?" of the login page leads to the page of the adapter (${build})`, function () {
            const chunks = fs
                .readdirSync(path.join(frontend, build))
                .filter(name => /^authorize\.[^.]+\.js$/.test(name));
            expect(chunks, 'the chunk of the login page').to.have.lengthOf(1);
            const text = fs.readFileSync(path.join(frontend, build, chunks[0]), 'utf8');
            // npm run rename replaces the link; if it is still there, the frontend changed its address
            expect(text).to.not.include('home-assistant.io/docs/locked_out');
            expect(text).to.include(`href="${FORGOT_PASSWORD_PATH}"`);
        });
    }
});
