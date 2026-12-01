// After each deploy of Island Desk, load the live site the way people do and fail loudly if anything is broken.
// Checks: no page errors on the front page (desktop and phone) or any section page, no panel stuck on "Updating",
// every section page opens directly, and the desktop front page doesn't jump while it loads.
import { chromium } from 'playwright-core';
const SITE = (process.env.SITE || 'https://www.islanddesk.ca/').replace(/\/?$/, '/');
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };
const CLS = `window.__cls=0;new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__cls+=e.value}).observe({type:'layout-shift',buffered:true})`;
const STUCK = () => [...document.querySelectorAll('.badge')].filter(e => e.offsetParent && /Updating/i.test(e.textContent)).map(e => e.id || e.textContent.trim());

async function open(ctx, path, label, wait = 30000) {
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e.message || e).slice(0, 160)));
  const r = await page.goto(SITE + path.replace(/^\//, '') + (path.includes('?') ? '&' : '?') + 'source=smoke', { waitUntil: 'load', timeout: 60000 });
  ok(r && r.status() === 200, `${label}: HTTP ${r ? r.status() : 'no response'}`);
  await page.waitForTimeout(wait);
  const stuck = await page.evaluate(STUCK).catch(() => []);
  ok(!stuck.length, `${label}: stuck on Updating after ${wait / 1000}s (${stuck.join(', ')})`);
  ok(!errs.length, `${label}: page error: ${errs[0]}`);
  return page;
}

try {
  // Desktop front page, with layout shift measured from the first paint.
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', timezoneId: 'America/Halifax', locale: 'en-CA' });
  await desk.addInitScript(CLS);
  const front = await open(desk, '/', 'Front page (desktop)');
  const cls = await front.evaluate('window.__cls');
  console.log('desktop layout shift', cls.toFixed(3));
  ok(cls < 0.1, `Front page (desktop): layout shift ${cls.toFixed(3)}, over 0.1`);
  // Section pages come from the nav pills, so new sections are covered without editing this file.
  const sections = [...new Set(await front.evaluate(() => [...document.querySelectorAll('nav a[href^="/"]')].map(a => a.getAttribute('href')).filter(h => h && h !== '/')))];
  console.log('sections', sections.length, sections.join(' '));
  ok(sections.length >= 10, `Front page: only ${sections.length} section links found in the nav`);
  for (const s of sections) {
    const p = await open(desk, s, `Section ${s}`, 8000);
    const title = await p.title();
    ok(/Island Desk/.test(title), `Section ${s}: unexpected page title "${title}"`);
    await p.close();
  }
  await desk.close();
  // Phone front page.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', timezoneId: 'America/Halifax', locale: 'en-CA' });
  await (await open(phone, '/', 'Front page (phone)', 20000)).close();
  await phone.close();
} catch (e) {
  fails.push('Smoke test could not finish: ' + String(e.message || e).slice(0, 200));
} finally { await browser.close(); }

if (fails.length) {
  console.log('FAILED (' + fails.length + '):\n- ' + fails.join('\n- '));
  if (process.env.GITHUB_STEP_SUMMARY) (await import('fs')).appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Island Desk deploy check failed\n\n- ' + fails.join('\n- ') + '\n');
  process.exit(1);
}
console.log('PASSED');
