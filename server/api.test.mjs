import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from './index.mjs';

async function ask(t, question, options) {
  const server = createApi(options).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  return fetch('http://127.0.0.1:' + server.address().port + '/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, apiKey: true }),
  });
}

test('sends trimmed input and returns only the answer', async (t) => {
  const res = await ask(t, ' Hello ', {
    key: 'test',
    request: async (url, opts) => {
      assert.equal(opts.headers.Authorization, 'Bearer test');
      assert.equal(JSON.parse(opts.body).input, 'Hello');
      return Response.json({ output: [{}, { content: [{ text: 'Hi!' }] }] });
    },
  });
  assert.deepEqual(await res.json(), { answer: 'Hi!' });
});

test('rejects invalid questions and missing credentials', async (t) => {
  for (const q of [' ', null, 'a'.repeat(2001)])
    assert.equal((await ask(t, q, { key: '' })).status, 400);
  assert.equal((await ask(t, 'Hello', { key: '' })).status, 503);
});

test('hides provider errors', async (t) => {
  const res = await ask(t, 'Hello', {
    key: 'test',
    request: async () => new Response('private', { status: 401 }),
  });
  assert.equal(res.status, 502);
  assert.doesNotMatch(await res.text(), /private/);
});

test(
  'live OpenAI response',
  { skip: process.env.LIVE_OPENAI !== '1' },
  async (t) => {
    const res = await ask(
      t,
      'What is two plus two? Reply with just the digit.',
      { key: process.env.OPENAI_API_KEY || '' },
    );
    const data = await res.json();
    assert.equal(res.status, 200, data.error);
    assert.match(data.answer, /4/);
  },
);
