import { expect } from 'chai';
import {
    type AuthSession,
    type AuthSessions,
    SESSION_TTL,
    TIMEOUT_PASSWORD_ENTER,
    addAccessToken,
    findSessionByAccessToken,
    findSessionByRefreshToken,
    isSessionAlive,
    passwordFingerprint,
    removeExpiredSessions,
    sessionsToEndForUser,
    touchSession,
} from './authSessions';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 30);

function login(now = T0, ttl = HOUR): AuthSession {
    const session: AuthSession = { ts: now, username: 'max', refresh_token: 'refresh' };
    addAccessToken(session, 'access-1', ttl, now);
    return session;
}

describe('authSessions', function () {
    describe('access tokens', function () {
        it('finds the session of an access token while the token is good', function () {
            const sessions: AuthSessions = { a: login() };
            expect(findSessionByAccessToken(sessions, 'access-1', T0 + HOUR - 1)).to.equal('a');
            expect(findSessionByAccessToken(sessions, 'access-1', T0 + HOUR)).to.equal(undefined);
        });

        it('knows no token that was never given out', function () {
            const sessions: AuthSessions = { a: login() };
            for (const token of ['other', '', undefined, null, 7, 'constructor', '__proto__', 'toString']) {
                expect(findSessionByAccessToken(sessions, token, T0), String(token)).to.equal(undefined);
            }
        });

        it('keeps the token of another tab valid when a new one is made', function () {
            const session = login();
            // two tabs share the stored tokens; both renew when the first token ran out
            addAccessToken(session, 'access-2', HOUR, T0 + HOUR + 1000);
            addAccessToken(session, 'access-3', HOUR, T0 + HOUR + 2000);
            const sessions = { a: session };

            expect(findSessionByAccessToken(sessions, 'access-2', T0 + HOUR + 3000)).to.equal('a');
            expect(findSessionByAccessToken(sessions, 'access-3', T0 + HOUR + 3000)).to.equal('a');
            expect(session.access_token).to.equal('access-3');
            // the first one ran out and was dropped
            expect(session.access_tokens).to.have.all.keys('access-2', 'access-3');
        });

        it('accepts the one token of a session stored by an older version, until it runs out', function () {
            const sessions: AuthSessions = {
                old: { ts: T0, auth_ttl: HOUR, access_token: 'legacy', refresh_token: 'r', username: 'max' },
            };
            expect(findSessionByAccessToken(sessions, 'legacy', T0 + HOUR - 1)).to.equal('old');
            expect(findSessionByAccessToken(sessions, 'legacy', T0 + HOUR + 1)).to.equal(undefined);
        });

        it('takes no access token of a login form that got no password yet', function () {
            const sessions: AuthSessions = { form: { ts: T0, access_token: 'x', auth_ttl: HOUR } };
            expect(findSessionByAccessToken(sessions, 'x', T0)).to.equal(undefined);
        });
    });

    describe('refresh token and lifetime of a login', function () {
        it('renews long after the access token ran out', function () {
            const sessions: AuthSessions = { a: login() };
            expect(findSessionByRefreshToken(sessions, 'refresh', T0 + 29 * DAY)).to.equal('a');
        });

        it('ends a login nobody used for the session lifetime', function () {
            const sessions: AuthSessions = { a: login() };
            expect(isSessionAlive(sessions.a, T0 + SESSION_TTL - 1)).to.be.true;
            expect(isSessionAlive(sessions.a, T0 + SESSION_TTL)).to.be.false;
            expect(findSessionByRefreshToken(sessions, 'refresh', T0 + SESSION_TTL)).to.equal(undefined);
            // the logout still finds it
            expect(findSessionByRefreshToken(sessions, 'refresh')).to.equal('a');
        });

        it('lasts as long as it is used', function () {
            const session = login();
            // a renewal after 20 days, a websocket message after 40
            addAccessToken(session, 'access-2', HOUR, T0 + 20 * DAY);
            expect(touchSession(session, T0 + 40 * DAY)).to.be.true;
            expect(isSessionAlive(session, T0 + 69 * DAY)).to.be.true;
            expect(isSessionAlive(session, T0 + 71 * DAY)).to.be.false;
        });

        it('does not report every message as a change to store', function () {
            const session = login();
            expect(touchSession(session, T0 + 1000)).to.be.false;
            expect(touchSession(session, T0 + 61000)).to.be.true;
            expect(touchSession(session, T0 + 62000)).to.be.false;
        });

        it('knows no refresh token that was never given out', function () {
            const sessions: AuthSessions = { a: login(), form: { ts: T0 } };
            for (const token of ['other', '', undefined, null]) {
                expect(findSessionByRefreshToken(sessions, token, T0), String(token)).to.equal(undefined);
                expect(findSessionByRefreshToken(sessions, token), String(token)).to.equal(undefined);
            }
        });
    });

    describe('removeExpiredSessions', function () {
        it('removes old logins and abandoned login forms, and keeps the rest', function () {
            const sessions: AuthSessions = {
                fresh: login(T0),
                old: login(T0 - SESSION_TTL - 1),
                form: { ts: T0 - 1000 },
                abandoned: { ts: T0 - TIMEOUT_PASSWORD_ENTER - 1 },
            };
            expect(removeExpiredSessions(sessions, T0).sort()).to.deep.equal(['abandoned', 'old']);
            expect(sessions).to.have.all.keys('fresh', 'form');
        });

        it('keeps a login whose access token ran out, and drops that token', function () {
            const sessions: AuthSessions = { a: login(T0) };
            expect(removeExpiredSessions(sessions, T0 + 2 * HOUR)).to.deep.equal([]);
            expect(sessions.a.access_tokens).to.deep.equal({});
            expect(findSessionByRefreshToken(sessions, 'refresh', T0 + 2 * HOUR)).to.equal('a');
        });
    });

    describe('sessionsToEndForUser', function () {
        const user = (password: string, enabled = true): any => ({ common: { enabled, password } });
        const all = (): boolean => true;

        function sessionsOf(password?: string): AuthSessions {
            const session = login();
            session.password = passwordFingerprint(password);
            return { a: session };
        }

        it('keeps the login while the password stays the same', function () {
            expect(sessionsToEndForUser(sessionsOf('hash-1'), all, user('hash-1'))).to.deep.equal([]);
        });

        it('ends the login when the password changes', function () {
            expect(sessionsToEndForUser(sessionsOf('hash-1'), all, user('hash-2'))).to.deep.equal(['a']);
        });

        it('ends the login when the user is disabled or deleted', function () {
            expect(sessionsToEndForUser(sessionsOf('hash-1'), all, user('hash-1', false))).to.deep.equal(['a']);
            expect(sessionsToEndForUser(sessionsOf('hash-1'), all, null)).to.deep.equal(['a']);
            expect(sessionsToEndForUser(sessionsOf('hash-1'), all, undefined)).to.deep.equal(['a']);
        });

        it('only looks at the sessions of that user, and never at login forms', function () {
            const sessions = sessionsOf('hash-1');
            sessions.form = { ts: T0, username: 'max' };
            expect(sessionsToEndForUser(sessions, () => false, null)).to.deep.equal([]);
            expect(sessionsToEndForUser(sessions, all, null)).to.deep.equal(['a']);
        });

        it('keeps a session without a fingerprint (older version) as long as the user exists', function () {
            expect(sessionsToEndForUser(sessionsOf(undefined), all, user('hash-2'))).to.deep.equal([]);
            expect(sessionsToEndForUser(sessionsOf(undefined), all, null)).to.deep.equal(['a']);
        });

        it('does not store the password hash itself', function () {
            const fingerprint = passwordFingerprint('pbkdf2$10000$abc$def');
            expect(fingerprint).to.match(/^[0-9a-f]{64}$/);
            expect(fingerprint).to.not.include('abc');
            expect(passwordFingerprint('')).to.equal(undefined);
            expect(passwordFingerprint(undefined)).to.equal(undefined);
        });
    });
});
