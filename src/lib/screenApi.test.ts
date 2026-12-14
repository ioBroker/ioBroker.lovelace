import { expect } from 'chai';
import {
    DEFAULT_ASK_SECONDS,
    DEFAULT_SHOW_SECONDS,
    MAX_ASK_ANSWERS,
    SCREEN_KINDS,
    agentGetScreens,
    buildAskEvent,
    buildShowEvent,
    isScreenError,
    pickScreens,
    screenAsk,
    screenHide,
    screenShow,
    type ScreenContext,
    type ScreenError,
    type ScreenInfo,
    type ScreenView,
} from './screenApi';

const SCREENS: ScreenInfo[] = [
    { id: 'abc123', name: 'Kitchen tablet', room: 'Kitchen', online: true },
    { id: 'def456', name: 'Living room TV', room: 'Living room', online: true },
    { id: 'ghi789', name: 'Office laptop', online: false },
];

const VIEWS: ScreenView[] = [
    { name: 'Home', path: '/lovelace/home' },
    { name: 'Weather', path: '/lovelace/weather' },
    { name: 'Guests / Weather', path: '/guests/weather' },
];

/**
 * The browser_mod event an answer of buildShowEvent carries.
 *
 * @param built the answer
 */
function eventOf(built: unknown): Record<string, unknown> {
    return (built as { event: Record<string, unknown> }).event;
}

/**
 * The card a popup of buildShowEvent shows.
 *
 * @param built the answer
 */
function contentOf(built: unknown): Record<string, unknown> {
    return eventOf(built).content as Record<string, unknown>;
}

/** The options of buildShowEvent with the test views and one known camera. */
const SHOW_OPTIONS = { views: VIEWS, hasEntity: (id: string): boolean => id === 'camera.front_door' };

describe('lib/screenApi', function () {
    describe('getScreens', function () {
        it('answers every browser with its room, what it can show and the views', function () {
            const answer = agentGetScreens(SCREENS, VIEWS);
            expect(answer.screens).to.have.length(3);
            expect(answer.screens[0]).to.deep.equal({
                id: 'abc123',
                name: 'Kitchen tablet',
                room: 'Kitchen',
                online: true,
                kinds: [...SCREEN_KINDS],
                views: ['Home', 'Weather', 'Guests / Weather'],
            });
            // a browser without a room has no room field at all (rule 5 of the catalog)
            expect(answer.screens[2]).to.not.have.property('room');
            expect(answer.screens[2].online).to.equal(false);
        });
    });

    describe('pickScreens', function () {
        it('takes a browser by its id and by its name, without case', function () {
            expect((pickScreens({ screen: 'abc123' }, SCREENS) as ScreenInfo[]).map(s => s.id)).to.deep.equal([
                'abc123',
            ]);
            expect((pickScreens({ screen: 'kitchen TABLET' }, SCREENS) as ScreenInfo[]).map(s => s.id)).to.deep.equal([
                'abc123',
            ]);
            expect((pickScreens({ screen: 'laptop' }, SCREENS) as ScreenError).reason).to.equal('NOT_CONNECTED');
        });

        it('answers AMBIGUOUS with the names when a partial name fits several', function () {
            const screens = [
                { id: 'a', name: 'Tablet kitchen', online: true },
                { id: 'b', name: 'Tablet bath', online: true },
            ];
            const answer = pickScreens({ screen: 'tablet' }, screens) as ScreenError;
            expect(answer.reason).to.equal('AMBIGUOUS');
            expect(answer.candidates).to.deep.equal(['Tablet kitchen', 'Tablet bath']);
        });

        it('prefers an exact name over a partial one', function () {
            const screens = [
                { id: 'a', name: 'Tablet', online: true },
                { id: 'b', name: 'Tablet bath', online: true },
            ];
            expect((pickScreens({ screen: 'Tablet' }, screens) as ScreenInfo[]).map(s => s.id)).to.deep.equal(['a']);
        });

        it('answers NOT_FOUND with the browsers that exist', function () {
            const answer = pickScreens({ screen: 'bathroom mirror' }, SCREENS) as ScreenError;
            expect(answer.reason).to.equal('NOT_FOUND');
            expect(answer.candidates).to.include('Kitchen tablet');
        });

        it('takes every open browser of a room, and every open browser without one', function () {
            expect((pickScreens({ room: 'kitchen' }, SCREENS) as ScreenInfo[]).map(s => s.id)).to.deep.equal([
                'abc123',
            ]);
            expect((pickScreens({}, SCREENS) as ScreenInfo[]).map(s => s.id)).to.deep.equal(['abc123', 'def456']);
            expect((pickScreens({ room: 'cellar' }, SCREENS) as ScreenError).reason).to.equal('NOT_CONNECTED');
            expect((pickScreens({}, [SCREENS[2]]) as ScreenError).reason).to.equal('NOT_CONNECTED');
        });
    });

    describe('buildShowEvent', function () {
        it('shows a text as a notification with the time it should stay', function () {
            const built = buildShowEvent({ kind: 'text', text: 'The washing machine is done' }, SHOW_OPTIONS);
            expect(isScreenError(built)).to.equal(false);
            expect(built).to.deep.equal({
                kind: 'text',
                event: {
                    command: 'notification',
                    message: 'The washing machine is done',
                    duration: DEFAULT_SHOW_SECONDS * 1000,
                },
            });
        });

        it('puts the title in front of the text and takes seconds', function () {
            const built = buildShowEvent({ kind: 'text', text: 'open', title: 'Garage', seconds: 5 }, SHOW_OPTIONS);
            expect(eventOf(built).message).to.equal('Garage: open');
            expect(eventOf(built).duration).to.equal(5000);
        });

        it('navigates to a view by its name or its path, without case', function () {
            expect(eventOf(buildShowEvent({ kind: 'view', view: 'weather' }, SHOW_OPTIONS))).to.deep.equal({
                command: 'navigate',
                path: '/lovelace/weather',
            });
            expect(eventOf(buildShowEvent({ kind: 'view', view: '/guests/weather' }, SHOW_OPTIONS)).path).to.equal(
                '/guests/weather',
            );
        });

        it('answers NOT_FOUND with the views that exist for an unknown one', function () {
            const built = buildShowEvent({ kind: 'view', view: 'cellar' }, SHOW_OPTIONS) as ScreenError;
            expect(built.reason).to.equal('NOT_FOUND');
            expect(built.candidates).to.deep.equal(['Home', 'Weather', 'Guests / Weather']);
        });

        it('shows a picture as a popup with a picture card', function () {
            const built = buildShowEvent(
                { kind: 'image', image: 'https://example.com/door.jpg', title: 'Front door', seconds: 10 },
                SHOW_OPTIONS,
            );
            expect(eventOf(built)).to.deep.equal({
                command: 'popup',
                content: { type: 'picture', image: 'https://example.com/door.jpg' },
                dismissable: true,
                title: 'Front door',
                timeout: 10000,
            });
        });

        it('takes a picture as base64 with its content type and as a data URL', function () {
            const base64 = buildShowEvent(
                { kind: 'image', image: { data: 'QUJD', contentType: 'image/jpeg' } },
                SHOW_OPTIONS,
            );
            expect(contentOf(base64).image).to.equal('data:image/jpeg;base64,QUJD');
            const dataUrl = buildShowEvent({ kind: 'image', image: 'data:image/png;base64,QUJD' }, SHOW_OPTIONS);
            expect(contentOf(dataUrl).image).to.equal('data:image/png;base64,QUJD');
        });

        it('refuses a picture it cannot show and one that is missing', function () {
            expect(
                (buildShowEvent({ kind: 'image', image: 'iobfile://cameras.0/door.jpg' }, SHOW_OPTIONS) as ScreenError)
                    .reason,
            ).to.equal('BAD_REQUEST');
            expect((buildShowEvent({ kind: 'image' }, SHOW_OPTIONS) as ScreenError).reason).to.equal('BAD_REQUEST');
        });

        it('shows a web page in a frame', function () {
            const built = buildShowEvent({ kind: 'url', url: 'https://example.com' }, SHOW_OPTIONS);
            expect(contentOf(built).type).to.equal('iframe');
            expect(contentOf(built).url).to.equal('https://example.com');
        });

        it('shows the live picture of a camera of this instance', function () {
            const built = buildShowEvent({ kind: 'camera', camera: 'camera.front_door' }, SHOW_OPTIONS);
            expect(contentOf(built)).to.deep.equal({
                type: 'picture-entity',
                entity: 'camera.front_door',
                camera_view: 'live',
                show_state: false,
            });
        });

        it('answers NOT_SUPPORTED for a camera of another adapter, so the caller sends a picture instead', function () {
            const built = buildShowEvent({ kind: 'camera', camera: 'camera.of_frigate' }, SHOW_OPTIONS) as ScreenError;
            expect(built.reason).to.equal('NOT_SUPPORTED');
        });

        it('refuses a kind it cannot show and a message without one', function () {
            expect((buildShowEvent({ kind: 'qr', text: 'wlan' }, SHOW_OPTIONS) as ScreenError).reason).to.equal(
                'NOT_SUPPORTED',
            );
            expect((buildShowEvent({}, SHOW_OPTIONS) as ScreenError).reason).to.equal('BAD_REQUEST');
            expect((buildShowEvent({ kind: 'text' }, SHOW_OPTIONS) as ScreenError).reason).to.equal('BAD_REQUEST');
        });

        it('leaves out the time when seconds is 0, so it stays until hide', function () {
            const built = buildShowEvent({ kind: 'url', url: 'https://example.com', seconds: 0 }, SHOW_OPTIONS);
            expect(eventOf(built)).to.not.have.property('timeout');
        });
    });

    describe('show and hide', function () {
        /**
         * A context that remembers what was sent to which browser.
         *
         * @param sent collects the events per browser id
         * @param offline a browser that refuses the event, as a browser that closed in between does
         */
        function context(sent: Record<string, unknown>, offline?: string): ScreenContext {
            return {
                screens: () => SCREENS,
                views: () => VIEWS,
                hasEntity: (id: string) => id === 'camera.front_door',
                send: (browserId: string, event: Record<string, unknown>) => {
                    if (browserId === offline) {
                        return false;
                    }
                    sent[browserId] = event;
                    return true;
                },
            };
        }

        it('sends to every open browser and answers their names', function () {
            const sent: Record<string, unknown> = {};
            const answer = screenShow({ kind: 'text', text: 'Hello' }, context(sent)) as {
                ok: true;
                kind: string;
                screens: string[];
            };
            expect(answer.ok).to.equal(true);
            expect(answer.kind).to.equal('text');
            expect(answer.screens).to.deep.equal(['Kitchen tablet', 'Living room TV']);
            expect(Object.keys(sent)).to.deep.equal(['abc123', 'def456']);
        });

        it('sends to the browser that was named', function () {
            const sent: Record<string, unknown> = {};
            screenShow({ screen: 'Living room TV', kind: 'view', view: 'Home' }, context(sent));
            expect(Object.keys(sent)).to.deep.equal(['def456']);
        });

        it('does not send anything when the message is wrong', function () {
            const sent: Record<string, unknown> = {};
            expect((screenShow({ kind: 'view', view: 'cellar' }, context(sent)) as ScreenError).reason).to.equal(
                'NOT_FOUND',
            );
            expect(sent).to.deep.equal({});
        });

        it('answers NOT_CONNECTED when the browser closed in between', function () {
            const sent: Record<string, unknown> = {};
            const answer = screenShow(
                { screen: 'Kitchen tablet', kind: 'text', text: 'Hello' },
                context(sent, 'abc123'),
            ) as ScreenError;
            expect(answer.reason).to.equal('NOT_CONNECTED');
            expect(sent).to.deep.equal({});
        });

        it('closes the popup again', function () {
            const sent: Record<string, unknown> = {};
            const answer = screenHide({ screen: 'abc123' }, context(sent)) as { screens: string[] };
            expect(answer.screens).to.deep.equal(['Kitchen tablet']);
            expect(sent.abc123).to.deep.equal({ command: 'close_popup' });
        });
    });
    describe('ask', function () {
        it('asks two answers as the two buttons of the popup', function () {
            const built = buildAskEvent(
                { text: 'Turn off the lights downstairs?', answers: ['Yes', 'No'] },
                'ask_1',
            ) as { event: Record<string, unknown>; answers: string[]; seconds: number };
            expect(built.answers).to.deep.equal(['Yes', 'No']);
            expect(built.seconds).to.equal(DEFAULT_ASK_SECONDS);
            expect(built.event.command).to.equal('popup');
            // a question has to be answered, so it cannot be clicked away
            expect(built.event.dismissable).to.equal(false);
            expect(built.event.timeout).to.equal(DEFAULT_ASK_SECONDS * 1000);
            expect(built.event.right_button).to.equal('Yes');
            expect(built.event.right_button_action).to.deep.equal({
                service: 'lovelace.answer',
                data: { ask: 'ask_1', index: 0 },
            });
            expect(built.event.left_button).to.equal('No');
            expect(built.event.left_button_action).to.deep.equal({
                service: 'lovelace.answer',
                data: { ask: 'ask_1', index: 1 },
            });
        });

        it('leaves the second button out for a single answer', function () {
            const built = buildAskEvent({ text: 'Done', answers: ['OK'], timeoutSec: 10 }, 'ask_2') as {
                event: Record<string, unknown>;
            };
            expect(built.event.right_button).to.equal('OK');
            expect(built.event).to.not.have.property('left_button');
            expect(built.event.timeout).to.equal(10000);
        });

        it('asks more than two answers as a button per answer', function () {
            const built = buildAskEvent({ text: 'Which room?', answers: ['Kitchen', 'Bath', 'Office'] }, 'ask_3') as {
                event: Record<string, unknown>;
            };
            expect(built.event).to.not.have.property('right_button');
            const content = built.event.content as { cards: Record<string, unknown>[] };
            const grid = content.cards[1] as { cards: { name: string; tap_action: Record<string, unknown> }[] };
            expect(grid.cards.map(c => c.name)).to.deep.equal(['Kitchen', 'Bath', 'Office']);
            expect(grid.cards[2].tap_action).to.deep.include({
                action: 'perform-action',
                perform_action: 'lovelace.answer',
            });
            expect(grid.cards[2].tap_action.data).to.deep.equal({ ask: 'ask_3', index: 2 });
        });

        it('refuses a question without a text, without answers and with too many', function () {
            expect((buildAskEvent({ answers: ['Yes'] }, 'a') as ScreenError).reason).to.equal('BAD_REQUEST');
            expect((buildAskEvent({ text: 'Why?' }, 'a') as ScreenError).reason).to.equal('BAD_REQUEST');
            const many = Array.from({ length: MAX_ASK_ANSWERS + 1 }, (_unused, i) => `Answer ${i}`);
            expect((buildAskEvent({ text: 'Why?', answers: many }, 'a') as ScreenError).reason).to.equal('BAD_REQUEST');
        });

        /**
         * A context that answers a question with the given index, or lets it time out with null.
         *
         * @param sent collects the events per browser id
         * @param tapped the index the user taps, null for nobody
         */
        function askContext(sent: Record<string, unknown>, tapped: number | null): ScreenContext {
            return {
                screens: () => SCREENS,
                views: () => VIEWS,
                hasEntity: () => false,
                send: (browserId: string, event: Record<string, unknown>) => {
                    sent[browserId] = event;
                    return true;
                },
                waitForAnswer: () => Promise.resolve(tapped),
                cancelAnswer: () => undefined,
            };
        }

        it('answers the text of the button that was tapped', async function () {
            const sent: Record<string, unknown> = {};
            const answer = (await screenAsk(
                { screen: 'Kitchen tablet', text: 'Lights off?', answers: ['Yes', 'No'] },
                askContext(sent, 1),
            )) as { answer: string; index: number };
            expect(answer).to.deep.equal({ answer: 'No', index: 1 });
            expect(Object.keys(sent)).to.deep.equal(['abc123']);
        });

        it('answers that nobody tapped a button', async function () {
            const answer = await screenAsk(
                { screen: 'abc123', text: 'Lights off?', answers: ['Yes'] },
                askContext({}, null),
            );
            expect(answer).to.deep.equal({ timeout: true });
        });

        it('refuses to ask several browsers at once', async function () {
            const answer = (await screenAsk(
                { text: 'Lights off?', answers: ['Yes', 'No'] },
                askContext({}, 0),
            )) as ScreenError;
            expect(answer.reason).to.equal('AMBIGUOUS');
            expect(answer.candidates).to.deep.equal(['Kitchen tablet', 'Living room TV']);
        });

        it('gives up the waiting when the popup cannot be sent', async function () {
            let cancelled = '';
            const context: ScreenContext = {
                ...askContext({}, 0),
                send: () => false,
                cancelAnswer: (askId: string) => {
                    cancelled = askId;
                },
            };
            const answer = (await screenAsk(
                { screen: 'abc123', text: 'Lights off?', answers: ['Yes'] },
                context,
            )) as ScreenError;
            expect(answer.reason).to.equal('NOT_CONNECTED');
            expect(cancelled).to.match(/^ask_/);
        });
    });
});
