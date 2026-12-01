// Loads Island Desk the way a phone does, collects what every section shows right now,
// and hands that list to the site, which sends alerts for anything new.
import { chromium } from 'playwright-core';
const SITE = process.env.SITE || 'https://www.islanddesk.ca/';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'America/Halifax', locale: 'en-CA' });
  // The site's shortest-lived answers (Alert Ready, ER and ferry) are cached for a couple of minutes. Asking once
  // first makes the server fetch fresh copies, so the page below reads the newest version, not one minutes old.
  await Promise.allSettled(['api/feed?s=alertready', 'api/status'].map(p => fetch(SITE + p, { signal: AbortSignal.timeout(20000) })));
  await new Promise(r => setTimeout(r, 15000));
  const page = await ctx.newPage();
  await page.goto(SITE + '?source=alert-check', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__alertReady && window.__alertReady(), null, { timeout: 150000 });
  await page.waitForTimeout(3000);
  const items = await page.evaluate(() => window.__alertItems());
  console.log('items', items.length);
  // GitHub signs a short-lived ID for this run; the site only accepts lists that carry it.
  const idr = await fetch(process.env.ACTIONS_ID_TOKEN_REQUEST_URL + '&audience=islanddesk-alerts', { headers: { authorization: 'bearer ' + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN } });
  const { value: id } = await idr.json();
  const r = await fetch(SITE + 'api/push?a=check', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + id }, body: JSON.stringify({ items }) });
  const t = await r.text();
  console.log(r.status, t.slice(0, 2000));
  if (!r.ok) process.exitCode = 1;
  // About every 30 minutes, run the site's health check and report which sections are failing.
  // The site tells the owner's phone if one stays broken for 2 hours, and again when it's fixed.
  if (new Date().getUTCMinutes() % 30 < 10 || process.env.HEALTH === '1') {
    try {
      const hr = await fetch(SITE + 'api/health', { signal: AbortSignal.timeout(90000) });
      const h = await hr.json(), checks = h.checks || h.results || [];
      const failing = checks.filter(c => !c.ok).map(c => c.name);
      // The page also checks itself: ER days past a notice must show a dash, Live badges must be on data
      // from the last day, and the winter driving heading must match its list.
      const audit = await page.evaluate(() => window.__audit ? window.__audit() : []).catch(e => ['Page self-check failed to run: ' + e.message]);
      failing.push(...audit);
      // Then look again at iPhone size with every panel open, so text cut off on a phone gets reported too.
      try {
        await page.setViewportSize({ width: 375, height: 812 });
        await page.evaluate(() => document.querySelectorAll('article.fold').forEach(a => a.classList.add('open')));
        await page.waitForTimeout(1500);
        const phone = await page.evaluate(() => (window.__audit ? window.__audit() : []).filter(x => x.startsWith('Text cut off')));
        for (const x of phone) if (!failing.includes(x)) failing.push(x);
      } catch (e) { console.log('phone check skipped:', e.message); }
      const idr2 = await fetch(process.env.ACTIONS_ID_TOKEN_REQUEST_URL + '&audience=islanddesk-alerts', { headers: { authorization: 'bearer ' + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN } });
      const { value: id2 } = await idr2.json();
      const w = await fetch(SITE + 'api/push?a=watch', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + id2 }, body: JSON.stringify({ failing }) });
      console.log('health', checks.length, 'checks, failing:', failing.join(', ') || 'none', '| watch', w.status, (await w.text()).slice(0, 300));
    } catch (e) { console.log('health check skipped:', e.message); }
  }
} finally { await browser.close(); }
