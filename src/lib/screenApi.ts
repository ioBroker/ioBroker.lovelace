/**
 * The `screen` family of the shared catalog of sendTo commands (HELP.md of ioBroker.assistant): a Lovelace
 * browser is a screen that something can be shown on for a while - a text, a view, a picture, a web page or a
 * camera - and that a question with buttons can be asked on.
 *
 * Everything is shown through browser_mod, which this adapter implements for the frontend: `notification` for a
 * text, `navigate` for a view and `popup` with a card for everything else. This file only builds the browser_mod
 * event and picks the screens; the module sends it to the browsers.
 */

/** One browser that is registered with browser_mod. */
export interface ScreenInfo {
    /** The browser ID browser_mod gave it. */
    id: string;
    /** The name of its ioBroker device object, which the user can rename. */
    name: string;
    /** The ioBroker room its device object is in. */
    room?: string;
    /** Whether the browser is connected right now. Only a connected browser can show anything. */
    online: boolean;
}

/** One view of one dashboard, as a browser can navigate to it. */
export interface ScreenView {
    /** The name to show and to match a `show {kind: 'view'}` against. */
    name: string;
    /** The path of the view, e.g. `/lovelace/living_room`. */
    path: string;
}

/** An answer that failed, as rule 4 of the catalog describes it. */
export interface ScreenError {
    /** What went wrong, as a text for a human. */
    error: string;
    /** The code of the catalog: NOT_FOUND, AMBIGUOUS, NOT_CONNECTED, NOT_SUPPORTED, BAD_REQUEST. */
    reason: string;
    /** The names that would fit, for NOT_FOUND and AMBIGUOUS. */
    candidates?: string[];
}

/** A browser_mod event, as the frontend expects it from this adapter. */
export type ScreenEvent = Record<string, unknown>;

/** The kinds of `show` a Lovelace browser can do. */
export const SCREEN_KINDS = ['text', 'view', 'image', 'url', 'camera'] as const;

/** How long a `show` lasts without `seconds`. */
export const DEFAULT_SHOW_SECONDS = 30;

/**
 * Whether an answer is an error.
 *
 * @param answer the answer to check
 */
export function isScreenError(answer: unknown): answer is ScreenError {
    return !!answer && typeof answer === 'object' && typeof (answer as ScreenError).error === 'string';
}

/**
 * A text of the message as a trimmed string, '' for anything else.
 *
 * @param value the value from the message
 */
function textOf(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

/**
 * The screens of this adapter with what they can show, as `screen.getScreens` answers it.
 *
 * @param screens the registered browsers
 * @param views the views of every dashboard
 */
export function agentGetScreens(
    screens: ScreenInfo[],
    views: ScreenView[],
): { screens: { id: string; name: string; room?: string; online: boolean; kinds: string[]; views: string[] }[] } {
    const names = views.map(view => view.name);
    return {
        screens: screens.map(screen => ({
            id: screen.id,
            name: screen.name,
            ...(screen.room ? { room: screen.room } : {}),
            online: screen.online,
            kinds: [...SCREEN_KINDS],
            views: names,
        })),
    };
}

/**
 * The screens a message is meant for: the one named in `screen` (by id or name, without case, an exact name
 * before a partial one), every screen of `room`, or every connected screen when the message names neither.
 * Only connected browsers are offered - a browser that is not open cannot show anything.
 *
 * @param message the message of the sendTo
 * @param screens the registered browsers
 */
export function pickScreens(message: unknown, screens: ScreenInfo[]): ScreenInfo[] | ScreenError {
    const params = (message && typeof message === 'object' ? message : {}) as Record<string, unknown>;
    const wanted = textOf(params.screen);
    const room = textOf(params.room).toLowerCase();
    const online = screens.filter(screen => screen.online);

    if (wanted) {
        const lower = wanted.toLowerCase();
        const exact = screens.filter(s => s.id === wanted || s.name.toLowerCase() === lower);
        const partial = exact.length ? exact : screens.filter(s => s.name.toLowerCase().includes(lower));
        if (!partial.length) {
            return {
                error: `No screen "${wanted}"`,
                reason: 'NOT_FOUND',
                candidates: screens.map(s => s.name),
            };
        }
        if (partial.length > 1) {
            return {
                error: `"${wanted}" fits several screens`,
                reason: 'AMBIGUOUS',
                candidates: partial.map(s => s.name),
            };
        }
        if (!partial[0].online) {
            return { error: `The browser "${partial[0].name}" is not open`, reason: 'NOT_CONNECTED' };
        }
        return partial;
    }

    const inRoom = room ? online.filter(s => s.room && s.room.toLowerCase().includes(room)) : online;
    if (!inRoom.length) {
        return {
            error: room ? `No open browser in "${textOf(params.room)}"` : 'No browser is open',
            reason: 'NOT_CONNECTED',
            candidates: screens.map(s => s.name),
        };
    }
    return inRoom;
}

/**
 * The view a `show {kind: 'view'}` means: matched against the name and the path of every view, without case,
 * an exact hit before a partial one.
 *
 * @param wanted the name from the message
 * @param views the views of every dashboard
 */
function findView(wanted: string, views: ScreenView[]): ScreenView | undefined {
    const lower = wanted.toLowerCase();
    return (
        views.find(view => view.name.toLowerCase() === lower || view.path.toLowerCase() === lower) ||
        views.find(view => view.name.toLowerCase().includes(lower))
    );
}

/**
 * A picture as a URL a card can show: a data URL and an http(s) URL as they are, base64 with its content type
 * as a data URL. `iobfile://` is not served by this adapter, so it is refused instead of showing nothing.
 *
 * @param params the message of the sendTo
 */
function pictureUrl(params: Record<string, unknown>): string | ScreenError {
    const image = params.image;
    if (typeof image === 'string' && image) {
        if (image.startsWith('data:') || /^https?:\/\//.test(image) || image.startsWith('/')) {
            return image;
        }
        return {
            error: `image must be a data URL, an http(s) URL or a path of this server, not "${image.split(':')[0]}:"`,
            reason: 'BAD_REQUEST',
        };
    }
    if (image && typeof image === 'object') {
        const data = (image as Record<string, unknown>).data;
        const type = (image as Record<string, unknown>).contentType || (image as Record<string, unknown>).mimeType;
        if (typeof data === 'string' && data && typeof type === 'string' && type.startsWith('image/')) {
            return data.startsWith('data:') ? data : `data:${type};base64,${data}`;
        }
    }
    return { error: 'image is missing', reason: 'BAD_REQUEST' };
}

/**
 * The browser_mod event for a `screen.show`, or why it cannot be shown. `text` becomes a notification,
 * `view` a navigation and everything else a popup with the card that shows it.
 *
 * @param message the message of the sendTo
 * @param options what the adapter knows
 * @param options.views the views of every dashboard
 * @param options.hasEntity whether an entity_id is one this adapter serves
 */
export function buildShowEvent(
    message: unknown,
    options: { views: ScreenView[]; hasEntity: (entityId: string) => boolean },
): { event: ScreenEvent; kind: string } | ScreenError {
    const params = (message && typeof message === 'object' ? message : {}) as Record<string, unknown>;
    const kind = textOf(params.kind).toLowerCase();
    if (!kind) {
        return { error: `kind is missing, one of: ${SCREEN_KINDS.join(', ')}`, reason: 'BAD_REQUEST' };
    }
    if (!(SCREEN_KINDS as readonly string[]).includes(kind)) {
        return { error: `This screen cannot show "${kind}"`, reason: 'NOT_SUPPORTED' };
    }
    const title = textOf(params.title);
    const seconds = typeof params.seconds === 'number' && params.seconds >= 0 ? params.seconds : DEFAULT_SHOW_SECONDS;

    if (kind === 'text') {
        const text = textOf(params.text);
        if (!text) {
            return { error: 'text is missing', reason: 'BAD_REQUEST' };
        }
        const event: ScreenEvent = { command: 'notification', message: title ? `${title}: ${text}` : text };
        if (seconds > 0) {
            event.duration = seconds * 1000;
        }
        return { event, kind };
    }

    if (kind === 'view') {
        const wanted = textOf(params.view);
        if (!wanted) {
            return { error: 'view is missing', reason: 'BAD_REQUEST' };
        }
        const view = findView(wanted, options.views);
        if (!view) {
            return {
                error: `No view "${wanted}"`,
                reason: 'NOT_FOUND',
                candidates: options.views.map(v => v.name),
            };
        }
        // A navigation lasts until the user leaves the view again, `seconds` does not apply to it.
        return { event: { command: 'navigate', path: view.path }, kind };
    }

    let content: Record<string, unknown>;
    if (kind === 'image') {
        const url = pictureUrl(params);
        if (isScreenError(url)) {
            return url;
        }
        content = { type: 'picture', image: url };
    } else if (kind === 'url') {
        const url = textOf(params.url);
        if (!url) {
            return { error: 'url is missing', reason: 'BAD_REQUEST' };
        }
        content = { type: 'iframe', url, aspect_ratio: '75%' };
    } else {
        const camera = textOf(params.camera);
        if (!camera) {
            return { error: 'camera is missing', reason: 'BAD_REQUEST' };
        }
        if (!options.hasEntity(camera)) {
            // A camera of another adapter is not an entity of this one, so the frontend cannot fetch its
            // live picture. NOT_SUPPORTED makes the caller send its snapshot as `image` instead.
            return { error: `${camera} is not a camera of this instance`, reason: 'NOT_SUPPORTED' };
        }
        content = { type: 'picture-entity', entity: camera, camera_view: 'live', show_state: false };
    }

    const event: ScreenEvent = { command: 'popup', content, dismissable: true };
    if (title) {
        event.title = title;
    }
    if (seconds > 0) {
        event.timeout = seconds * 1000;
    }
    return { event, kind };
}

/**
 * The browser_mod event that ends a `show`: a popup is closed, a notification goes away by itself and a
 * navigation is not taken back (the user is on that view now).
 */
export function buildHideEvent(): ScreenEvent {
    return { command: 'close_popup' };
}

/** The service a button of a `screen.ask` calls when it is tapped. */
export const ASK_DOMAIN = 'lovelace';
/** The name of that service. */
export const ASK_SERVICE = 'answer';
/** At most this many answers fit on a popup. */
export const MAX_ASK_ANSWERS = 6;
/** How long a question waits for an answer without `timeoutSec`. */
export const DEFAULT_ASK_SECONDS = 60;

/**
 * The browser_mod popup of a `screen.ask`: a question with a button per answer. Up to two answers are the two
 * buttons of the popup itself; more become a card with a button each, because a popup has only two buttons.
 *
 * Every button calls `lovelace.answer` with the id of the question and the answer that was tapped. browser_mod
 * turns a `*_action` of the backend into exactly such a service call, a card of the popup uses the action of the
 * frontend - hence the two shapes below.
 *
 * @param message the message of the sendTo
 * @param askId the id this question is waiting under
 */
export function buildAskEvent(
    message: unknown,
    askId: string,
): { event: ScreenEvent; answers: string[]; seconds: number } | ScreenError {
    const params = (message && typeof message === 'object' ? message : {}) as Record<string, unknown>;
    const text = textOf(params.text);
    if (!text) {
        return { error: 'text is missing', reason: 'BAD_REQUEST' };
    }
    const answers = (Array.isArray(params.answers) ? params.answers : []).map(answer => textOf(answer)).filter(Boolean);
    if (answers.length < 1) {
        return { error: 'answers must be a list of at least one answer', reason: 'BAD_REQUEST' };
    }
    if (answers.length > MAX_ASK_ANSWERS) {
        return { error: `At most ${MAX_ASK_ANSWERS} answers fit on a popup`, reason: 'BAD_REQUEST' };
    }
    const seconds =
        typeof params.timeoutSec === 'number' && params.timeoutSec > 0 ? params.timeoutSec : DEFAULT_ASK_SECONDS;
    const title = textOf(params.title);

    const event: ScreenEvent = {
        command: 'popup',
        title: title || text,
        // The question is asked, not offered: it has to be answered, and it goes away when it timed out.
        dismissable: false,
        timeout: seconds * 1000,
    };
    if (answers.length <= 2) {
        event.content = { type: 'markdown', content: text };
        // The first answer is the one the user is expected to take, so it is the primary button.
        event.right_button = answers[0];
        event.right_button_action = {
            service: `${ASK_DOMAIN}.${ASK_SERVICE}`,
            data: { ask: askId, index: 0 },
        };
        if (answers[1]) {
            event.left_button = answers[1];
            event.left_button_action = {
                service: `${ASK_DOMAIN}.${ASK_SERVICE}`,
                data: { ask: askId, index: 1 },
            };
        }
    } else {
        event.content = {
            type: 'vertical-stack',
            cards: [
                { type: 'markdown', content: text },
                {
                    type: 'grid',
                    columns: answers.length > 4 ? 3 : 2,
                    square: false,
                    cards: answers.map((answer, index) => ({
                        type: 'button',
                        name: answer,
                        show_icon: false,
                        show_state: false,
                        tap_action: {
                            action: 'perform-action',
                            perform_action: `${ASK_DOMAIN}.${ASK_SERVICE}`,
                            // `service` is what a frontend before the rename of the action reads.
                            service: `${ASK_DOMAIN}.${ASK_SERVICE}`,
                            data: { ask: askId, index },
                        },
                    })),
                },
            ],
        };
    }
    return { event, answers, seconds };
}

/** What the `screen` commands need from the running adapter. */
export interface ScreenContext {
    /** Every registered browser. */
    screens: () => ScreenInfo[];
    /** Every view of every dashboard. */
    views: () => ScreenView[];
    /** Whether an entity_id is one this adapter serves. */
    hasEntity: (entityId: string) => boolean;
    /** Sends a browser_mod event to one browser; false when it is not connected. */
    send: (browserId: string, event: ScreenEvent) => boolean;
    /**
     * Waits for the answer of a question: the index of the answer that was tapped, or null when nobody
     * tapped one within `seconds`. The browser is needed to close the popup once it is answered.
     */
    waitForAnswer?: (askId: string, seconds: number, browserId: string) => Promise<number | null>;
    /** Stops waiting for an answer. */
    cancelAnswer?: (askId: string) => void;
}

/** Counts the questions of this process, so every one of them has an id of its own. */
let askCounter = 0;

/**
 * `screen.ask`: shows a question with a button per answer on one browser and waits for the tap. Exactly one
 * browser is asked - two browsers would give two answers - so a message that fits several is ambiguous.
 *
 * @param message the message of the sendTo
 * @param context what the adapter offers
 */
export async function screenAsk(
    message: unknown,
    context: ScreenContext,
): Promise<{ answer: string; index: number } | { timeout: true } | ScreenError> {
    if (!context.waitForAnswer || !context.cancelAnswer) {
        return { error: 'This instance cannot ask a question', reason: 'NOT_SUPPORTED' };
    }
    const screens = pickScreens(message, context.screens());
    if (isScreenError(screens)) {
        return screens;
    }
    if (screens.length > 1) {
        return {
            error: 'A question needs one browser, not several',
            reason: 'AMBIGUOUS',
            candidates: screens.map(s => s.name),
        };
    }
    const askId = `ask_${Date.now().toString(36)}_${++askCounter}`;
    const built = buildAskEvent(message, askId);
    if (isScreenError(built)) {
        return built;
    }

    // Wait before the popup is sent, so a tap that comes at once is not missed.
    const answer = context.waitForAnswer(askId, built.seconds, screens[0].id);
    if (!context.send(screens[0].id, built.event)) {
        context.cancelAnswer(askId);
        return { error: `The browser "${screens[0].name}" closed in between`, reason: 'NOT_CONNECTED' };
    }
    const index = await answer;
    if (index === null || index === undefined || !built.answers[index]) {
        return { timeout: true };
    }
    return { answer: built.answers[index], index };
}

/**
 * Sends an event to the screens a message is meant for and answers which of them got it.
 *
 * @param message the message of the sendTo
 * @param context what the adapter offers
 * @param event the browser_mod event to send
 * @param kind what was shown, for the answer
 */
function sendToScreens(
    message: unknown,
    context: ScreenContext,
    event: ScreenEvent,
    kind: string,
): { ok: true; kind: string; screens: string[] } | ScreenError {
    const screens = pickScreens(message, context.screens());
    if (isScreenError(screens)) {
        return screens;
    }
    const shown = screens.filter(screen => context.send(screen.id, event));
    if (!shown.length) {
        return {
            error: 'The browser closed in between',
            reason: 'NOT_CONNECTED',
            candidates: screens.map(s => s.name),
        };
    }
    return { ok: true, kind, screens: shown.map(s => s.name) };
}

/**
 * `screen.show`: shows a text, a view, a picture, a web page or a camera on the browsers the message names.
 *
 * @param message the message of the sendTo
 * @param context what the adapter offers
 */
export function screenShow(
    message: unknown,
    context: ScreenContext,
): { ok: true; kind: string; screens: string[] } | ScreenError {
    const built = buildShowEvent(message, { views: context.views(), hasEntity: context.hasEntity });
    if (isScreenError(built)) {
        return built;
    }
    return sendToScreens(message, context, built.event, built.kind);
}

/**
 * `screen.hide`: closes what `show` put over the browsers the message names.
 *
 * @param message the message of the sendTo
 * @param context what the adapter offers
 */
export function screenHide(
    message: unknown,
    context: ScreenContext,
): { ok: true; kind: string; screens: string[] } | ScreenError {
    return sendToScreens(message, context, buildHideEvent(), 'hide');
}
