import { expect } from 'chai';
import { OwnWrites } from './ownWrites';

describe('OwnWrites', function () {
    const A = { views: [{ title: 'A' }] };
    const B = { views: [{ title: 'B' }] };
    const X = { views: [{ title: 'by somebody else' }] };

    it('takes every change while nothing was written', function () {
        const writes = new OwnWrites();
        expect(writes.arrived(X)).to.equal(true);
        expect(writes.arrived(A)).to.equal(true);
    });

    it('takes the echo of the only write', function () {
        const writes = new OwnWrites();
        writes.begin(A);
        // the same content, as it comes back from the database
        expect(writes.arrived(JSON.parse(JSON.stringify(A)))).to.equal(true);
        // and everything after it
        expect(writes.arrived(X)).to.equal(true);
    });

    it('does not take the echo of an older write while a newer one is on its way', function () {
        const writes = new OwnWrites();
        writes.begin(A);
        writes.begin(B);
        expect(writes.arrived(A)).to.equal(false);
        expect(writes.arrived(B)).to.equal(true);
    });

    it('does not take the change of somebody else that was stored before an own write', function () {
        const writes = new OwnWrites();
        writes.begin(B);
        // events arrive in the order of the store: this one is older than our write
        expect(writes.arrived(X)).to.equal(false);
        expect(writes.arrived(B)).to.equal(true);
        // stored after it
        expect(writes.arrived(X)).to.equal(true);
    });

    it('settles the older writes with the echo of a newer one', function () {
        const writes = new OwnWrites();
        writes.begin(A);
        writes.begin(B);
        // the event of A got lost
        expect(writes.arrived(B)).to.equal(true);
    });

    it('settles one write per echo when the same content was written twice', function () {
        const writes = new OwnWrites();
        writes.begin(A);
        writes.begin(B);
        writes.begin(A);
        expect(writes.arrived(A)).to.equal(false);
        expect(writes.arrived(B)).to.equal(false);
        expect(writes.arrived(A)).to.equal(true);
    });

    it('forgets a write that was not needed or failed', function () {
        const writes = new OwnWrites();
        const first = writes.begin(A);
        const second = writes.begin(B);
        expect(writes.cancel(second)).to.equal(false);
        expect(writes.cancel(first)).to.equal(true);
        expect(writes.arrived(X)).to.equal(true);
    });

    it('stops waiting for an echo that never arrives', function () {
        let now = 1000;
        const writes = new OwnWrites(10000, () => now);
        writes.begin(A);
        now += 9000;
        expect(writes.arrived(X)).to.equal(false);
        now += 2000;
        // the changes of others are not kept away for good
        expect(writes.arrived(X)).to.equal(true);
    });

    it('copes with a content that is none', function () {
        const writes = new OwnWrites();
        writes.begin(undefined);
        expect(writes.arrived(undefined)).to.equal(true);
        expect(writes.arrived(null)).to.equal(true);
    });
});
