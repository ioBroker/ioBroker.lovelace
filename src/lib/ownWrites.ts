/**
 * Tells the echo of an own write from a change by somebody else.
 *
 * The adapter keeps a copy of an object it also writes (the configuration of the main dashboard). A write is
 * stored a moment later, and the change of the object comes back as an event after that. If the copy simply took
 * every event, the event of an older write would bring its content back after a newer one was written already -
 * a reader would get the older configuration until the event of the newer write arrives.
 *
 * So the copy is set when the write starts, and the write is remembered here until its event arrived. An event
 * is taken over only when no own write is on its way any more: then the object is the truth. Events arrive in
 * the order the object was stored, so while an own write is on its way, whatever arrives is older than it.
 */
export class OwnWrites {
    private pending: { key: string; content: string; ts: number }[] = [];
    private counter = 0;

    /**
     * @param maxAge how long a write is waited for (ms). A write whose event never arrives must not keep the
     *               changes of others away for good.
     * @param now the clock, for tests
     */
    constructor(
        private readonly maxAge = 10000,
        private readonly now: () => number = Date.now,
    ) {}

    /** Forgets the writes whose event did not arrive in time */
    private expire(): void {
        const limit = this.now() - this.maxAge;
        this.pending = this.pending.filter(write => write.ts > limit);
    }

    /**
     * An own write starts. Call it before the write, with what is written.
     *
     * @param value the new content of the object
     * @returns the key of this write, for {@link cancel}
     */
    begin(value: unknown): string {
        this.expire();
        const key = String(++this.counter);
        this.pending.push({ key, content: JSON.stringify(value) ?? '', ts: this.now() });
        return key;
    }

    /**
     * The write was not needed or failed, so no event will come for it.
     *
     * @param key what {@link begin} returned
     * @returns true if no own write is on its way any more
     */
    cancel(key: string): boolean {
        this.pending = this.pending.filter(write => write.key !== key);
        this.expire();
        return !this.pending.length;
    }

    /**
     * A change of the object arrived. If it is the echo of an own write, that write and every older one are
     * settled.
     *
     * @param value the content of the object as the event carries it
     * @returns true if the copy is to be replaced by it: no own write is on its way (any more)
     */
    arrived(value: unknown): boolean {
        this.expire();
        const content = JSON.stringify(value) ?? '';
        const index = this.pending.findIndex(write => write.content === content);
        if (index !== -1) {
            this.pending.splice(0, index + 1);
        }
        return !this.pending.length;
    }
}
