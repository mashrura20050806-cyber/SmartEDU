/** ai.service with the Anthropic adapter, with no key (features off), and with the key but a stubbed `fetch`. */
process.env.AI_API_KEY = 'anthropic-key';
process.env.AI_PROVIDER = 'anthropic';
process.env.AI_MODEL = 'test-model';
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeDb, USERS } = require('./support/autoFake');

installFakeDb();
const ai = require('../../src/services/ai.service');
const realFetch = global.fetch;
test.after(() => { global.fetch = realFetch; });

test('the Anthropic adapter posts to /v1/messages with the key header and joins the text parts', async () => {
  let seen;
  global.fetch = async (url, options) => {
    seen = { url, options, body: JSON.parse(options.body) };
    return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'Part one. ' }, { type: 'tool_use' }, { type: 'text', text: 'Part two.' }] }) };
  };
  const result = await ai.chat(USERS.STUDENT, { messages: [{ role: 'user', content: 'Hi' }] });
  assert.equal(result.reply, 'Part one. Part two.');
  assert.equal(seen.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen.options.headers['x-api-key'], 'anthropic-key');
  assert.equal(seen.body.model, 'test-model');
  assert.match(seen.body.system, /study helper/);
  assert.equal(ai.status().provider, 'anthropic');
});
test('a non-OK Anthropic answer becomes a provider error, even when its body is not JSON', async () => {
  global.fetch = async () => ({ ok: false, status: 401, json: async () => { throw new Error('not json'); } });
  await assert.rejects(ai.chat(USERS.STUDENT, { messages: [] }), (e) => e.statusCode === 502 && /API key/.test(e.message));
});
