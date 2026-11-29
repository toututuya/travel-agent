import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createInterpreter } from '../model.js';
import { createApp } from '../server.js';

async function http(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    get: path => fetch(base + path),
    send: (message, state) => fetch(base + '/api/turn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, state })
    })
  };
}

test('the Express entry serves the UI and completes a no-key planning flow', async t => {
  const api = await http(t);
  assert.match(await (await api.get('/')).text(), /<title>旅程簿 · 中文旅游助手<\/title>/);
  assert.match(await (await api.get('/runtime.js')).text(), /server: true, model: false/);
  const question = await (await api.send('想去杭州')).json();
  assert.match(question.reply, /天数/);
  const response = await api.send('两天，喜欢自然和拍照', question.state);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  const planned = await response.json();
  assert.equal(planned.mode, 'rules');
  assert.equal(planned.plan.days.length, 2);
  assert.equal((await api.send('   ')).status, 400);
  assert.equal((await api.send('好'.repeat(601))).status, 400);
  assert.equal((await api.get('/model.js')).status, 404);
});

test('model credentials remain server-side and model text cannot supply stops or sources', async t => {
  const testKey = 'fixture-model-credential';
  const interpret = createInterpreter({
    TRAVEL_MODEL_ENDPOINT: 'https://example.test/chat/completions',
    TRAVEL_MODEL_KEY: testKey,
    TRAVEL_MODEL_NAME: 'fixture-model'
  }, async (url, options) => {
    assert.equal(url.host, 'example.test');
    assert.equal(options.headers.Authorization, 'Bearer ' + testKey);
    assert.equal(options.redirect, 'error');
    assert.equal(JSON.parse(options.body).messages.at(-1).content, '从上海去北京三天，想看建筑');
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      city: '上海', days: 7, interests: ['nature'], places: [{ source: 'https://example.test/hallucination' }]
    }) } }] });
  });
  const api = await http(t, { interpret });
  const config = await (await api.get('/runtime.js')).text();
  assert.match(config, /model: true/);
  assert.ok(!config.includes(testKey));
  const text = await (await api.send('从上海去北京三天，想看建筑')).text();
  assert.ok(!text.includes(testKey));
  assert.ok(!text.includes('hallucination'));
  const result = JSON.parse(text);
  assert.equal(result.mode, 'model');
  assert.equal(result.plan.city.id, 'beijing');
  assert.equal(result.plan.days.length, 3);
  assert.deepEqual(result.state.interests, ['architecture']);
});

test('provider failure preserves the rule-planning conversation', async t => {
  const api = await http(t, { interpret: async () => { throw new Error('fixture provider error'); } });
  const first = await (await api.send('成都玩3天，喜欢历史')).json();
  const second = await (await api.send('第二天改成室内', first.state)).json();
  assert.equal(second.mode, 'fallback');
  assert.equal(second.plan.city.id, 'chengdu');
  assert.equal(second.state.daySettings[2], 'indoor');
});
