import { expect } from 'chai';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import ImageModule from './image';

const STATE_ID = 'cam.0.front.url';

/**
 * An image module with one camera entity whose url state holds the given url
 *
 * @param url - the value of the url state
 * @param limits - the limits for loading a picture
 * @param limits.maxImageBytes - how big it may be
 * @param limits.imageTimeoutMs - how long it may take
 */
function makeModule(url: string, limits: { maxImageBytes?: number; imageTimeoutMs?: number } = {}): ImageModule {
    return new ImageModule({
        adapter: {
            log: { debug: () => {}, warn: () => {} },
            getForeignStateAsync: () => Promise.resolve({ val: url }),
        } as unknown as ioBroker.Adapter,
        entityData: {
            entityId2Entity: { 'camera.front': { attributes: {}, context: { STATE: { getId: STATE_ID } } } },
        },
        getUserIDFromName: () => 'system.user.admin',
        resolveUser: () => 'admin',
        ...limits,
    });
}

describe('modules/image', function () {
    let server: http.Server;
    let base: string;
    const open = new Set<http.ServerResponse>();

    before(function (done) {
        server = http.createServer((req, res) => {
            if (req.url === '/picture.png') {
                res.writeHead(200, { 'content-type': 'image/png' });
                res.end(Buffer.from('a picture'));
            } else if (req.url === '/stream') {
                // the MJPEG stream of a camera: frame after frame, without an end
                res.writeHead(200, { 'content-type': 'multipart/x-mixed-replace; boundary=frame' });
                open.add(res);
                const timer = setInterval(() => res.write(Buffer.alloc(4096, 1)), 2);
                res.on('close', () => {
                    clearInterval(timer);
                    open.delete(res);
                });
            } else {
                // never answers
                open.add(res);
                res.on('close', () => open.delete(res));
            }
        });
        server.listen(0, '127.0.0.1', () => {
            base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
            done();
        });
    });

    after(function (done) {
        for (const res of open) {
            res.destroy();
        }
        server.close(() => done());
    });

    it('loads the picture behind the url of an entity', async function () {
        const result = await makeModule(`${base}/picture.png`).getImage('camera.front', 'token');
        expect(result.content_type).to.equal('image/png');
        expect(Buffer.from(result.content, 'base64').toString()).to.equal('a picture');
    });

    it('gives up on a url that delivers a stream instead of a picture', async function () {
        let error: Error | undefined;
        await makeModule(`${base}/stream`, { maxImageBytes: 64 * 1024 })
            .getImage('camera.front', 'token')
            .catch(e => (error = e));
        expect(error?.message).to.match(/^Cannot load the picture from the url in cam\.0\.front\.url: .*exceeded/);
        expect(error?.message).to.contain('not a stream');
    });

    it('gives up on a url that takes too long', async function () {
        let error: Error | undefined;
        await makeModule(`${base}/silent`, { imageTimeoutMs: 50 })
            .getImage('camera.front', 'token')
            .catch(e => (error = e));
        expect(error?.message).to.match(/^Cannot load the picture from the url in cam\.0\.front\.url: /);
    });

    it('names the state when the url is no http(s) address', async function () {
        let error: Error | undefined;
        await makeModule('rtsp://192.168.1.2/stream1')
            .getImage('camera.front', 'token')
            .catch(e => (error = e));
        expect(error?.message).to.match(/^Cannot load the picture from the url in cam\.0\.front\.url: /);
    });
});
