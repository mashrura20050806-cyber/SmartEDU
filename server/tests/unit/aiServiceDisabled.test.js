/** With no AI_API_KEY the AI features are off: status says so and every call fails fast with a 503. */
delete process.env.AI_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeDb, USERS } = require('./support/autoFake');

installFakeDb();
const ai = require('../../src/services/ai.service');

test('status: disabled, with no provider or model leaked', () => {
  assert.deepEqual(ai.status(), { enabled: false, provider: null, model: null });
});
test('every AI feature is a 503 "not set up yet" and never touches the network', async () => {
  const realFetch = global.fetch;
  global.fetch = () => { throw new Error('fetch must not be called'); };
  try {
    for (const call of [
      () => ai.chat(USERS.STUDENT, { messages: [] }),
      () => ai.draftTask(USERS.TEACHER, { topic: 't' }),
      () => ai.draftNotice(USERS.TEACHER, { topic: 't' }),
      () => ai.improveText(USERS.TEACHER, { text: 't' }),
      () => ai.searchRank(USERS.TEACHER, { query: 'q', candidates: [] }),
    ]) {
      await assert.rejects(call(), (error) => error.statusCode === 503 && /not set up/.test(error.message));
    }
  } finally { global.fetch = realFetch; }
});
