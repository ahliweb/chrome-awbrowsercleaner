/**
 * TEMPORARY probe for #54; it is removed again before this pull request is ready for review.
 *
 * Question: once the older localStorage data of an origin is committed to disk, does a cleanup with
 * a time range miss newer writes that Chrome has not committed yet? The only difference between the
 * "young" control cases and the others is the age of the old data at t0. Every case has its own
 * origin, so all cases run in parallel. Results are logged, not asserted.
 */

import { describe, test, expect, afterAll } from 'bun:test';
import { launchE2E, sleep } from './helpers.js';

const env = await launchE2E();
afterAll(async () => { await env?.close(); });

const suite = env ? describe : describe.skip;

const COMMITTED_AGE_MS = 7000; // longer than Chrome's 5 s commit delay
const YOUNG_AGE_MS = 3000; // what since-matrix.test.js uses

// writer: 'closed' = tab closed after the new write, 'open' = that tab stays open,
//         'same' = one tab stays open from the old write on, like a tester's tab
const CASES = [
    { id: 'young-closed-0', writer: 'closed', delay: 0, young: true },
    { id: 'young-open-0', writer: 'open', delay: 0, young: true },
    { id: 'closed-0-a', writer: 'closed', delay: 0 },
    { id: 'closed-0-b', writer: 'closed', delay: 0 },
    { id: 'closed-2000', writer: 'closed', delay: 2000 },
    { id: 'open-0', writer: 'open', delay: 0 },
    { id: 'open-7000', writer: 'open', delay: 7000 },
    { id: 'open-30000', writer: 'open', delay: 30000 },
    { id: 'open-62000', writer: 'open', delay: 62000 },
    { id: 'same-2000', writer: 'same', delay: 2000 },
    { id: 'same-20000', writer: 'same', delay: 20000 },
    { id: 'same-62000', writer: 'same', delay: 62000 },
    { id: 'reload-1000', writer: 'same', delay: 1000, reload: true },
    { id: 'reload-5000', writer: 'same', delay: 5000, reload: true },
    { id: 'no-old-open-0', writer: 'open', delay: 0, noOld: true },
    { id: 'all-time-open-0', writer: 'open', delay: 0, allTime: true }
];

suite('localStorage commit window (temporary probe)', () => {
    test('logs which writes a time-limited cleanup misses', async () => {
        const port = new URL(env.origins.A).port;
        const originOf = (c) => `http://${c.id}.localtest.me:${port}`;
        const open = async (c) => {
            const page = await env.browser.newPage();
            await page.goto(`${originOf(c)}/blank`, { waitUntil: 'load' });
            return page;
        };
        const write = (page, tag) => page.evaluate((t) => localStorage.setItem(`aw_${t}`, '1'), tag);
        const read = async (c) => {
            const page = await open(c);
            try {
                return await page.evaluate(() => Object.keys(localStorage).sort().map((k) => k.slice(3)).join('+') || '-');
            } finally {
                await page.close();
            }
        };
        const extension = await env.browser.newPage();
        await extension.goto(`chrome-extension://${env.extensionId}/options.html`, { waitUntil: 'load' });
        const clean = (c, since) => extension.evaluate(async (origin, sinceMs, url) => {
            const core = await import(url);
            const created = core.createPlan({
                origins: [origin], dataTypes: ['localStorage'], since: sinceMs, source: 'popup', cookieMode: 'exact'
            });
            if (!created.ok) throw new Error(`createPlan failed: ${created.code}`);
            return (await core.executePlan(created.plan, { api: chrome })).ok;
        }, originOf(c), since, `chrome-extension://${env.extensionId}/cleanup-core.js`);

        const tabs = new Map();
        const seedOld = (young) => Promise.all(CASES.filter((c) => !c.noOld && Boolean(c.young) === young).map(async (c) => {
            const page = await open(c);
            await write(page, 'old');
            if (c.writer === 'same') tabs.set(c.id, page); else await page.close();
        }));
        await seedOld(false);
        await sleep(COMMITTED_AGE_MS - YOUNG_AGE_MS);
        await seedOld(true);
        await sleep(YOUNG_AGE_MS);
        const t0 = Date.now();
        await sleep(300);

        const rows = await Promise.all(CASES.map(async (c) => {
            const page = tabs.get(c.id) ?? await open(c);
            await write(page, 'new');
            const wroteAt = Date.now();
            if (c.writer === 'closed') await page.close();
            if (c.reload) await page.reload({ waitUntil: 'load' });
            await sleep(c.delay);
            const cleanedAfterMs = Date.now() - wroteAt;
            const reportedOk = await clean(c, c.allTime ? 0 : t0);
            const atOnce = await read(c);
            await sleep(1500);
            const later = await read(c);
            let secondCleanup = 'not needed';
            if (later.includes('new')) {
                if (c.writer !== 'closed') await page.close();
                await sleep(1500);
                await clean(c, t0);
                secondCleanup = await read(c);
            }
            return { case: c.id, cleanedAfterMs, reportedOk, atOnce, later, secondCleanup };
        }));
        for (const row of rows) console.log(`window probe: ${JSON.stringify(row)}`);
        expect(rows.length).toBe(CASES.length);
    }, 150000);
});
