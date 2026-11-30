// Owner-only setup for the site watch. ACTION=list shows sign-ups (community and date only, never the address),
// ACTION=set with IDS marks which ones are the owner's phones, ACTION=test sends a test message to them.
const SITE = process.env.SITE || 'https://www.islanddesk.ca/';
const idr = await fetch(process.env.ACTIONS_ID_TOKEN_REQUEST_URL + '&audience=islanddesk-alerts', { headers: { authorization: 'bearer ' + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN } });
const { value: id } = await idr.json();
const a = process.env.ACTION || 'list';
const body = a === 'set' ? { set: String(process.env.IDS || '').split(/[\s,]+/).filter(Boolean) } : a === 'test' ? { test: true } : {};
const r = await fetch(SITE + 'api/push?a=admin', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + id }, body: JSON.stringify(body) });
console.log(r.status, await r.text());
if (!r.ok) process.exitCode = 1;
