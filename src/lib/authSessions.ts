import crypto from 'node:crypto';

/**
 * The logins of the frontend (setting "Authentication").
 *
 * A login is a session with two kinds of tokens, as in Home Assistant:
 * - access tokens are short-lived (setting "ttl") and are what every request carries;
 * - the refresh token gets the browser a new access token. It stays the same for the whole session,
 *   because the frontend keeps the one of the login and never stores another.
 *
 * A session ends by logout, when the password of its user changes, when the user is disabled or deleted,
 * or when nothing used it for `SESSION_TTL`. "Used" is a renewal of the access token or a message on a
 * websocket of the session, so a dashboard that stays open on a wall keeps its login.
 *
 * The frontend asks for a new access token only when it needs one, and several tabs share the tokens
 * the browser stored, so more than one access token of a session can be in use at the same time.
 */

/** A login that nothing used for this long is over. Home Assistant uses 90 days. */
export const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
/** How long the login form may stay open before the password is sent. */
export const TIMEOUT_PASSWORD_ENTER = 180000;
/** `last_used` is only written again when it is older than this, so not every message is a change to store. */
const TOUCH_INTERVAL = 60000;

export interface AuthSession {
    /** start of the login form; after the login: when the newest access token was made */
    ts: number;
    username?: string;
    /** id of the ioBroker user the name stands for, e.g. `system.user.max` */
    user_id?: string;
    client_id?: string;
    /** the code the login form answers with; exchanged for the tokens once */
    auth_code?: string;
    /** the newest access token */
    access_token?: string;
    /** every access token that still counts → when it runs out */
    access_tokens?: Record<string, number>;
    refresh_token?: string;
    /** lifetime of an access token in ms */
    auth_ttl?: number;
    /** last login, renewal or websocket message */
    last_used?: number;
    /** fingerprint of the password the user logged in with, see `passwordFingerprint()` */
    password?: string;
    flowId?: string;
}

export type AuthSessions = Record<string, AuthSession>;

/**
 * What a session remembers of the password: enough to notice a change, useless to log in with.
 *
 * @param passwordHash `common.password` of the user object
 * @returns the fingerprint, undefined for a user without a password
 */
export function passwordFingerprint(passwordHash: unknown): string | undefined {
    if (typeof passwordHash !== 'string' || !passwordHash) {
        return undefined;
    }
    return crypto.createHash('sha256').update(passwordHash).digest('hex');
}

/**
 * Whether a login is still good. A session without a refresh token is a login form, not a login.
 *
 * @param session the session
 * @param now current time
 * @returns true while the login can be used
 */
export function isSessionAlive(session: AuthSession | undefined, now: number): boolean {
    if (!session?.refresh_token) {
        return false;
    }
    return now - (session.last_used ?? session.ts) < SESSION_TTL;
}

/**
 * Finds the login an access token belongs to.
 *
 * @param sessions all sessions
 * @param token the access token of a request
 * @param now current time
 * @returns id of the session, undefined if the token is unknown or ran out
 */
export function findSessionByAccessToken(sessions: AuthSessions, token: unknown, now: number): string | undefined {
    if (typeof token !== 'string' || !token) {
        return undefined;
    }
    return Object.keys(sessions).find(id => {
        const session = sessions[id];
        if (!isSessionAlive(session, now)) {
            return false;
        }
        // own property only: a token must not match something every object has, like `constructor`
        if (session.access_tokens && Object.prototype.hasOwnProperty.call(session.access_tokens, token)) {
            return now < session.access_tokens[token];
        }
        // a session stored by an adapter version that knew one access token only
        return !session.access_tokens && session.access_token === token && now - session.ts < (session.auth_ttl || 0);
    });
}

/**
 * Finds the login a refresh token belongs to.
 *
 * @param sessions all sessions
 * @param token the refresh token
 * @param now current time; leave it out to find a session whatever its age (logout)
 * @returns id of the session
 */
export function findSessionByRefreshToken(sessions: AuthSessions, token: unknown, now?: number): string | undefined {
    if (typeof token !== 'string' || !token) {
        return undefined;
    }
    return Object.keys(sessions).find(
        id => sessions[id].refresh_token === token && (now === undefined || isSessionAlive(sessions[id], now)),
    );
}

/**
 * Gives a session a new access token. The ones made before stay valid until they run out.
 *
 * @param session the session
 * @param token the new access token
 * @param ttl lifetime of the token in ms
 * @param now current time
 */
export function addAccessToken(session: AuthSession, token: string, ttl: number, now: number): void {
    const tokens: Record<string, number> = {};
    for (const [old, expires] of Object.entries(session.access_tokens || {})) {
        if (expires > now) {
            tokens[old] = expires;
        }
    }
    tokens[token] = now + ttl;
    session.access_tokens = tokens;
    session.access_token = token;
    session.auth_ttl = ttl;
    session.ts = now;
    session.last_used = now;
}

/**
 * Notes that a session was used.
 *
 * @param session the session
 * @param now current time
 * @returns true if that is a change worth storing
 */
export function touchSession(session: AuthSession, now: number): boolean {
    if (now - (session.last_used ?? 0) < TOUCH_INTERVAL) {
        return false;
    }
    session.last_used = now;
    return true;
}

/**
 * Removes what is over: logins nobody used for too long, login forms that were left open, and the
 * access tokens of the remaining logins that ran out.
 *
 * @param sessions all sessions, changed in place
 * @param now current time
 * @returns the ids of the removed sessions
 */
export function removeExpiredSessions(sessions: AuthSessions, now: number): string[] {
    const removed: string[] = [];
    for (const id of Object.keys(sessions)) {
        const session = sessions[id];
        const over = session.refresh_token ? !isSessionAlive(session, now) : now - session.ts > TIMEOUT_PASSWORD_ENTER;
        if (over) {
            delete sessions[id];
            removed.push(id);
        } else if (session.access_tokens) {
            for (const [token, expires] of Object.entries(session.access_tokens)) {
                if (expires <= now) {
                    delete session.access_tokens[token];
                }
            }
        }
    }
    return removed;
}

/**
 * The sessions of a user whose login no longer holds: the user is gone or disabled, or the password is
 * not the one the session was made with.
 *
 * @param sessions all sessions
 * @param isUser tells whether a session belongs to the user in question
 * @param user the user object, null or undefined if it was deleted
 * @returns the ids of the sessions to end
 */
export function sessionsToEndForUser(
    sessions: AuthSessions,
    isUser: (session: AuthSession) => boolean,
    user: { common?: { enabled?: boolean; password?: unknown } } | null | undefined,
): string[] {
    const usable = !!user?.common && user.common.enabled !== false;
    const fingerprint = usable ? passwordFingerprint(user?.common?.password) : undefined;
    return Object.keys(sessions).filter(id => {
        const session = sessions[id];
        if (!session.refresh_token || !isUser(session)) {
            return false;
        }
        // a session of an older adapter version has no fingerprint: it is kept until it is renewed
        return !usable || (session.password !== undefined && session.password !== fingerprint);
    });
}
