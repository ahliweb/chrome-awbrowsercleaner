/**
 * TEMPORARY probe for #54; it is removed again before this pull request is ready for review.
 *
 * Question: how long can a cleanup with a time range miss a localStorage write when the older data
 * of the origin is already committed? Chrome commits the pending writes of all origins together, so
 * cases that share a browser influence each other. Every case therefore has its own browser and
 * profile, and nothing else writes localStorage there. Results are logged, not asserted.
 */

import { describe, test, expect, afterAll } from 'bun:test';
import fs from 'node:fs';
import { launchE2E, launchBrowser, loadExtension, sleep } from './helpers.js';

const env = await launchE2E();
afterAll(async () => { await env?.close(); });

const suite = env ? describe : describe.skip;

const COMMITTED_AGE_MS = 7000; // longer than Chrome's 5 s commit delay

// writer: 'same' = one tab stays open from the old write on, like a tester's tab
//         'closed' = the tabs are closed after each write
const CASES = [
    { id: 'same-0', writer: 'same', delay: 0 },
    { id: 'same-3000', writer: 'same', delay: 3000 },
    { id: 'same-8000', writer: 'same', delay: 8000 },
    { id: 'same-30000', writer: 'same', delay: 30000 },
    { id: 'same-62000', writer: 'same', delay: 62000 },
    { id: 'closed-1000', writer: 'closed', delay: 1000 },
    { id: 'reload-1000', writer: 'same', delay: 1000, reload: true },
    { id: 'only-old', writer: 'closed', delay: 0, onlyOld: true }
];

async function runCase(browser, extensionId, c) {
    const origin = env.origins.A;
    const open = async () => {
        const page = await browser.newPage();
        await page.goto(`${origin}/blank`, { waitUntil: 'load' });
        return page;
    };
    const write = (page, tag) => page.evaluate((t) => localStorage.setItem(`aw_${t}`, '1'), tag);
    const read = async () => {
        const page = await open();
        try {
            return await page.evaluate(() => Object.keys(localStorage).sort().map((k) => k.slice(3)).join('+') || '-');
        } finally {
            await page.close();
        }
    };
    const extension = await browser.newPage();
    await extension.goto(`chrome-extension://${extensionId}/options.html`, { waitUntil: 'load' });
    const clean = (since) => extension.evaluate(async (target, sinceMs, url) => {
        const core = await import(url);
        const created = core.createPlan({
            origins: [target], dataTypes: ['localStorage'], since: sinceMs, source: 'popup', cookieMode: 'exact'
        });
        if (!created.ok) throw new Error(`createPlan failed: ${created.code}`);
        return (await core.executePlan(created.plan, { api: chrome })).ok;
    }, origin, since, `chrome-extension://${extensionId}/cleanup-core.js`);

    let page = await open();
    await write(page, 'old');
    if (c.writer === 'closed') await page.close();
    await sleep(COMMITTED_AGE_MS);
    const t0 = Date.now();
    await sleep(300);

    const wroteAt = Date.now();
    if (!c.onlyOld) {
        if (c.writer === 'closed') page = await open();
        await write(page, 'new');
        if (c.writer === 'closed') await page.close();
        if (c.reload) await page.reload({ waitUntil: 'load' });
    }
    await sleep(c.delay);
    const cleanedAfterMs = Date.now() - wroteAt;
    const reportedOk = await clean(t0);
    const atOnce = await read();
    await sleep(1500);
    const later = await read();
    let secondCleanup = 'not run';
    if (later.includes('new')) {
        if (c.writer === 'same') await page.close();
        await sleep(1500);
        await clean(t0);
        secondCleanup = await read();
    }
    return { case: c.id, cleanedAfterMs, reportedOk, atOnce, later, secondCleanup };
}

suite('localStorage commit window (temporary probe)', () => {
    test('logs how long a time-limited cleanup misses a new write', async () => {
        const puppeteer = (await import('puppeteer')).default;
        const started = [];
        try {
            for (const c of CASES) {
                const browser = await launchBrowser({ puppeteer, chromePath: env.chromePath, fixtures: env.fixtures });
                started.push({ c, browser, extensionId: await loadExtension(browser) });
            }
            const rows = await Promise.all(started.map(({ c, browser, extensionId }) => runCase(browser, extensionId, c)));
            for (const row of rows) console.log(`window probe: ${JSON.stringify(row)}`);
            expect(rows.length).toBe(CASES.length);
        } finally {
            for (const { browser } of started) {
                await browser.close();
                fs.rmSync(browser.__awUserDataDir, { recursive: true, force: true });
            }
        }
    }, 240000);
});
