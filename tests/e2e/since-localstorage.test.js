/**
 * AW Browser Cleaner - E2E: time range ("since") and localStorage that Chrome has not saved yet
 *
 * Chrome keeps one last-modified time per origin for localStorage and only updates it when it saves
 * pending writes to disk. That happens 5 s after a write, or up to about a minute later when the
 * origin was saved recently. A cleanup with `since` compares that time, so it misses data that is
 * not saved yet: it resolves without an error and removes nothing, and closing or reloading the tab
 * does not help (#54). Chromium source: OnLocalStorageUsageInfo in storage_partition_impl.cc,
 * StorageAreaImpl::ComputeCommitDelay in storage_area_impl.cc.
 *
 * Chrome saves the pending writes of all origins together, so this file has its own browser and
 * nothing else in it writes localStorage.
 *
 * Whether the new data is missed is recorded, not asserted, because Chrome may change it. Asserted:
 *   - data older than the range stays when the origin wrote nothing in the range,
 *   - All time also removes data that is not saved yet,
 *   - the popup says so when a time range left Local Storage in place, and still shows the whole
 *     result table (#87).
 */

import { describe, test, expect, afterAll } from 'bun:test';
import {
    launchE2E, guarded, writeArtifact, sleep, openPopupForTab, getOfferedTypes, runCleanup, waitForMain
} from './helpers.js';

// host access: the popup counts the data of the tab through chrome.scripting
const env = await launchE2E({ hostAccess: true });
afterAll(async () => { await env?.close(); });

const suite = env ? describe : describe.skip;

/** Longer than Chrome's 5 s delay, so the old data is saved before the time range starts. */
const SAVED_AFTER_MS = 7000;

async function openTab(origin) {
    const page = await env.browser.newPage();
    await page.goto(`${origin}/blank`, { waitUntil: 'load' });
    return page;
}

/** localStorage keys of an origin, read from a fresh tab. */
async function readKeys(origin) {
    const page = await openTab(origin);
    try {
        return await page.evaluate(() => Object.keys(localStorage).sort());
    } finally {
        await page.close();
    }
}

/** createPlan + executePlan from an extension page. `since` 0 means All time. */
async function cleanLocalStorage(origin, since) {
    const page = await env.browser.newPage();
    try {
        await page.goto(`chrome-extension://${env.extensionId}/options.html`, { waitUntil: 'load' });
        return await page.evaluate(async (target, sinceMs, url) => {
            const core = await import(url);
            const created = core.createPlan({
                origins: [target], dataTypes: ['localStorage'], since: sinceMs, source: 'popup', cookieMode: 'exact'
            });
            if (!created.ok) throw new Error(`createPlan failed: ${created.code}`);
            return (await core.executePlan(created.plan, { api: chrome })).ok;
        }, origin, since, `chrome-extension://${env.extensionId}/cleanup-core.js`);
    } finally {
        await page.close();
    }
}

suite('Time range (since) and localStorage that is not saved yet', () => {
    test('old data outside the range stays, and All time removes data that is not saved yet', guarded(env, 'since-localstorage', async () => {
        const { A, B } = env.origins;
        const tabA = await openTab(A);
        const tabB = await openTab(B);
        for (const tab of [tabA, tabB]) await tab.evaluate(() => localStorage.setItem('aw_old', '1'));
        await sleep(SAVED_AFTER_MS);
        const since = Date.now();
        await sleep(300);

        // B writes nothing in the range
        expect(await cleanLocalStorage(B, since)).toBe(true);
        expect(await readKeys(B)).toEqual(['aw_old']);

        // A writes in a tab that stays open, like the tab of a tester
        await tabA.evaluate(() => localStorage.setItem('aw_new', '1'));
        expect(await cleanLocalStorage(A, since)).toBe(true);
        const missed = (await readKeys(A)).includes('aw_new');
        const note = `${env.chromeVersion}: localStorage written right before a cleanup with a time range was ${missed ? 'MISSED' : 'removed'}.`;
        console.log(`since localStorage: ${note}`);
        writeArtifact('since-localstorage.md', `# Time range and localStorage that is not saved yet\n\n${note}\n`);

        expect(await cleanLocalStorage(A, 0)).toBe(true);
        expect(await readKeys(A)).toEqual([]);

        await tabA.close();
        await tabB.close();
    }));

    test('the popup says when a time range left Local Storage in place', guarded(env, 'since-localstorage-popup', async () => {
        const tab = await openTab(env.origins.A2);
        await tab.evaluate(() => localStorage.setItem('aw_old', '1'));
        await sleep(SAVED_AFTER_MS);
        const options = await env.browser.newPage();
        await options.goto(`chrome-extension://${env.extensionId}/options.html`, { waitUntil: 'load' });
        await options.evaluate(() => chrome.storage.session.set({ 'aw.sessionStart': Date.now() }));

        const popup = await openPopupForTab(env.browser, env.extensionId, tab);
        await popup.select('#afterSelect', 'none');
        // every type that a time range allows, for the longest table
        const types = (await getOfferedTypes(popup)).filter((type) => type !== 'cookies');
        const clean = async (range) => {
            await popup.select('#rangeSelect', range);
            const { tone } = await runCleanup(popup, null, { types });
            return popup.$eval('#screenResult', (el, bannerTone) => {
                const table = el.querySelector('.result-table-wrap');
                return {
                    tone: bannerTone,
                    after: el.querySelector('tr[data-type="localStorage"] .after').textContent,
                    notice: el.querySelector('#resultLocalStorageNotice')?.textContent ?? null,
                    cutOffPx: table.scrollHeight - table.clientHeight
                };
            }, tone);
        };

        expect(await clean('session')).toEqual({ tone: 'success', after: '1', notice: expect.stringContaining('All time'), cutOffPx: 0 });
        await popup.click('#resultDoneBtn');
        await waitForMain(popup);
        expect(await clean('all')).toEqual({ tone: 'success', after: '0', notice: null, cutOffPx: 0 });

        await options.evaluate(() => chrome.storage.session.remove('aw.sessionStart'));
        for (const page of [popup, options, tab]) await page.close();
    }));
});
