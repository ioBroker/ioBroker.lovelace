import { expect } from 'chai';
import panels from './panels';

describe('panels', function () {
    it('gives both browser_mod panels a module url, so that one page can load the two of them', function () {
        // As plain scripts they share one scope and the second one stops with
        // "Identifier ... has already been declared" - the panel stayed empty.
        for (const name of ['browser-mod', 'browser-mod-config'] as const) {
            const custom = panels[name].config._panel_custom;
            expect(custom.module_url, name).to.equal(custom.js_url);
            expect(custom.module_url, name).to.match(/browser_mod_(browser|config)_panel\.js/);
        }
        expect(panels['browser-mod'].config._panel_custom.module_url).to.not.equal(
            panels['browser-mod-config'].config._panel_custom.module_url,
        );
    });
});
