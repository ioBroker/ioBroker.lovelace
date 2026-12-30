import { expect } from 'chai';
import { FORGOT_PASSWORD_PATH, forgotPasswordPage, pickLanguage } from './forgotPassword';

describe('forgotPassword', function () {
    it('takes the first language of the browser that the page has', function () {
        expect(pickLanguage('de-DE,de;q=0.9,en;q=0.8')).to.equal('de');
        expect(pickLanguage('en-US,en;q=0.9,de;q=0.8')).to.equal('en');
        // French is not there: the next one the browser would take
        expect(pickLanguage('fr-FR,fr;q=0.9,de;q=0.8,en;q=0.7')).to.equal('de');
        // the order of the header does not count, the weight does
        expect(pickLanguage('de;q=0.5,en;q=0.9')).to.equal('en');
        expect(pickLanguage('de;q=0,en;q=0.1')).to.equal('en');
    });

    it('falls back to English', function () {
        expect(pickLanguage(undefined)).to.equal('en');
        expect(pickLanguage('')).to.equal('en');
        expect(pickLanguage('fr,ru;q=0.5')).to.equal('en');
        expect(pickLanguage(['de'])).to.equal('en');
    });

    it('says in the language of the browser how the password is set in ioBroker', function () {
        const german = forgotPasswordPage('de-DE,de;q=0.9');
        expect(german).to.include('<html lang="de">');
        expect(german).to.include('Passwort vergessen?');
        expect(german).to.include('iobroker user passwd &lt;user&gt;');
        const english = forgotPasswordPage('en');
        expect(english).to.include('<html lang="en">');
        expect(english).to.include('Forgot your password?');
        expect(english).to.include('iobroker user passwd &lt;user&gt;');
    });

    it('links the documentation in both languages', function () {
        const page = forgotPasswordPage('en');
        expect(page).to.include('/docs/en/features.md#forgot-your-password');
        expect(page).to.include('/docs/de/features.md#passwort-vergessen');
    });

    it('is a page of the login, which needs no token', function () {
        expect(FORGOT_PASSWORD_PATH).to.match(/^\/auth\//);
    });
});
