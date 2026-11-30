// Loads Island Desk the way a phone does, collects what every section shows right now,
// and hands that list to the site, which sends alerts for anything new.
import { chromium } from 'playwright-core';
const SITE = process.env.SITE || 'https://www.islanddesk.ca/';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'America/Halifax', locale: 'en-CA' });
  const page = await ctx.newPage();
  await page.goto(SITE + '?source=alert-check', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__alertReady && window.__alertReady(), null, { timeout: 150000 });
  await page.waitForTimeout(3000);
  const items = await page.evaluate(() => window.__alertItems());
  console.log('items', items.length);
  const r = await fetch(SITE + 'api/alerts', { method: 'POST', headers: { 'content-type': 'application/json', 'x-alert-key': process.env.ALERT_SECRET || '' }, body: JSON.stringify({ items }) });
  const t = await r.text();
  console.log(r.status, t.slice(0, 2000));
  if (!r.ok) process.exitCode = 1;
} finally { await browser.close(); }
