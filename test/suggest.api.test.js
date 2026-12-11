// End-to-end API tests: start the real server on a spare port with a throwaway database.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 4100 + Math.floor(Math.random() * 800);
const BASE = `http://localhost:${PORT}/api`;
const dir = mkdtempSync(path.join(tmpdir(), 'shop-test-'));
let server;

before(async () => {
  server = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(dir, 'test.db'), NODE_ENV: 'test' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server did not start');
});

after(() => {
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

async function call(method, route, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${route}`, { method, headers, body: body && JSON.stringify(body) });
  const data = res.status === 204 ? null : await res.json();
  return { status: res.status, data };
}

async function suggest(q, category) {
  const params = new URLSearchParams({ q });
  if (category !== undefined) params.set('category', category);
  return call('GET', `/products/suggest?${params}`);
}
const names = (data) => data.map((p) => p.name);

test('suggestions need no sign-in and return the fields the dropdown shows', async () => {
  const { status, data } = await suggest('apple');
  assert.equal(status, 200);
  assert.deepEqual(data, [{ id: 1, name: 'Fresh Gala Apples, 3 lb Bag', category: 'Grocery', price: 4.99, emoji: '🍎' }]);
});

test('matching ignores case and surrounding spaces', async () => {
  assert.deepEqual(names((await suggest('  HEADPHONES ')).data), ['Wireless Noise Cancelling Headphones']);
});

test('fewer than 2 characters returns nothing', async () => {
  for (const q of ['', ' ', 'a', ' o ']) {
    const { status, data } = await suggest(q);
    assert.equal(status, 200);
    assert.deepEqual(data, [], `q=${JSON.stringify(q)}`);
  }
});

test('names that start with the text come first, then a word that starts with it, then anywhere', async () => {
  // "wi": Wireless starts with it; "...Watch with..." has a word starting with it.
  assert.deepEqual(names((await suggest('wi')).data), ['Wireless Noise Cancelling Headphones', 'Smart Watch with Heart Rate Monitor']);
  // "st": Stainless is a word start; Roast and Non-Stick only contain it (then sorted by name).
  assert.deepEqual(names((await suggest('st')).data), [
    'Insulated Stainless Steel Tumbler, 32 oz',
    'Medium Roast Whole Bean Coffee, 2 lb',
    'Non-Stick Frying Pan, 12 inch',
  ]);
  // "bl": Bluetooth (word start) beats Tumbler (inside a word), even though "I" sorts before "P".
  assert.deepEqual(names((await suggest('bl')).data), ['Portable Bluetooth Speaker, Waterproof', 'Insulated Stainless Steel Tumbler, 32 oz']);
});

test('returns at most 6 suggestions', async () => {
  // "le" appears in 7 product names.
  assert.equal((await call('GET', '/products')).data.filter((p) => p.name.toLowerCase().includes('le')).length, 7);
  assert.equal((await suggest('le')).data.length, 6);
});

test('the category filter limits suggestions to that department', async () => {
  assert.equal((await suggest('oo')).data.length, 2); // a speaker and a cookbook
  assert.deepEqual(names((await suggest('oo', 'Books')).data), ["Beginner's Cookbook: 100 Easy Recipes"]);
  assert.deepEqual((await suggest('oo', 'Grocery')).data, []);
});

test('% and _ are matched literally, not as wildcards', async () => {
  assert.deepEqual((await suggest('%%')).data, []);
  assert.deepEqual((await suggest('__')).data, []);
  assert.deepEqual((await suggest('a%e')).data, []); // would match "Apples" etc. as a wildcard
});

test('SQL in the search text is just text', async () => {
  const { status, data } = await suggest("'; DROP TABLE products; --");
  assert.equal(status, 200);
  assert.deepEqual(data, []);
  assert.equal((await call('GET', '/products')).data.length, 14);
});

test('very long search text is rejected with 400', async () => {
  const { status, data } = await suggest('x'.repeat(51));
  assert.equal(status, 400);
  assert.match(data.error, /at most 50/);
  assert.equal((await suggest('x'.repeat(50))).status, 200);
});
