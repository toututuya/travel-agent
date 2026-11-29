import assert from 'node:assert/strict';
import test from 'node:test';
import { runTurn } from '../docs/lib/agent.js';
import { cities, findCities } from '../docs/lib/catalog.js';
import { planningCities, searchAttractions } from '../docs/lib/planner.js';

const cityTrip = '成都3天，每人800元，喜欢历史和美食';

test('the QingTu index remains searchable by Chinese name and pinyin', () => {
  assert.equal(cities.length, 192);
  assert.equal(new Set(cities.map(city => city.id)).size, 192);
  assert.equal(findCities('西安市')[0].id, 'xian');
  assert.equal(findCities("xi'an")[0].id, 'xian');
  assert.equal(findCities('ＣＨＥＮＧＤＵ')[0].name, '成都');
  assert.equal(findCities('不存在的城市').length, 0);
});

test('a constrained trip returns unique source-backed stops and a coherent budget', () => {
  const result = runTurn(cityTrip);
  assert.equal(result.status, 'planned');
  assert.equal(result.plan.city.name, '成都');
  assert.equal(result.plan.days.length, 3);
  assert.equal(result.state.budget.limit, 800);
  assert.deepEqual(result.state.interests, ['history', 'food']);
  assert.equal(result.plan.budgetStatus, 'within');
  assert.ok(result.plan.estimate.max <= 800);
  const stops = result.plan.days.flatMap(day => day.stops);
  assert.equal(stops.length, new Set(stops.map(stop => stop.id)).size);
  assert.ok(stops.length >= 3);
  assert.ok(stops.every(stop => new URL(stop.source.url).protocol === 'https:'));
  assert.equal(result.plan.estimate.max, result.plan.days.reduce((sum, day) => sum + day.estimate.max, 0));
});

test('missing duration and budget are requested and saved across turns', () => {
  const destination = runTurn('想去杭州');
  assert.deepEqual(destination.state.pending, ['days', 'budget']);
  assert.match(destination.reply, /天数/);
  const duration = runTurn('两天', destination.state);
  assert.equal(duration.state.city, 'hangzhou');
  assert.deepEqual(duration.state.pending, ['budget']);
  const planned = runTurn('500', duration.state);
  assert.equal(planned.plan.days.length, 2);
  assert.equal(planned.state.budget.limit, 500);
});

test('a day edit keeps the rest of the plan, then budget reduction keeps the indoor constraint', () => {
  const original = runTurn(cityTrip);
  const edited = runTurn('第二天改成室内', original.state);
  assert.equal(edited.state.budget.limit, 800);
  assert.deepEqual(edited.state.interests, original.state.interests);
  assert.deepEqual(edited.state.selection[0], original.state.selection[0]);
  assert.deepEqual(edited.state.selection[2], original.state.selection[2]);
  assert.ok(edited.plan.days[1].stops.length);
  assert.ok(edited.plan.days[1].stops.every(stop => stop.setting === 'indoor'));

  const cheaper = runTurn('预算降低', edited.state);
  assert.equal(cheaper.state.budget.limit, Math.floor(edited.plan.estimate.max * 0.8));
  assert.ok(cheaper.plan.estimate.max < edited.plan.estimate.max);
  assert.equal(cheaper.state.daySettings[2], 'indoor');
  assert.deepEqual(cheaper.state.interests, original.state.interests);
  assert.equal(cheaper.state.days, original.state.days);
  assert.equal(cheaper.state.city, original.state.city);
  assert.ok(cheaper.plan.days[1].stops.every(stop => stop.setting === 'indoor'));
});

test('combined edits apply both fields without clearing preferences', () => {
  const initial = runTurn(cityTrip);
  const edited = runTurn('第二天改成室内，预算降低', initial.state);
  assert.equal(edited.state.daySettings[2], 'indoor');
  assert.ok(edited.state.budget.limit < initial.plan.estimate.max);
  assert.deepEqual(edited.state.interests, initial.state.interests);
  const unlimited = runTurn('预算不限', runTurn('全程只安排室内', edited.state).state);
  assert.equal(unlimited.state.setting, 'indoor');
  assert.equal(unlimited.state.daySettings[2], 'indoor');
  assert.equal(unlimited.state.budget.open, true);
});

test('group and daily ceilings stay in force after changing the amount', () => {
  assert.equal(runTurn('上海2天，总共600元').state.budget.unit, 'person');
  const missing = runTurn('一家人重庆2天，每天一共220元');
  assert.deepEqual(missing.state.pending, ['travelers']);
  const result = runTurn('3人', missing.state);
  assert.ok(result.plan.days.every(day => day.estimate.max * 3 <= 220));
  const revision = runTurn('预算改成210元', result.state);
  assert.deepEqual(revision.state.budget, { limit: 210, open: false, unit: 'group', span: 'day' });
  assert.equal(revision.state.travelers, 3);
  assert.ok(revision.plan.days.every(day => day.estimate.max * 3 <= 210));
});

test('impossible caps and undersupplied indoor days are visible without invented stops', () => {
  const tiny = runTurn('成都3天预算0元');
  assert.equal(tiny.plan.budgetStatus, 'over');
  assert.ok(tiny.plan.days.flatMap(day => day.stops).every(stop => stop.admission[1] === 0));
  const indoor = runTurn('成都7天，全程只安排室内');
  assert.equal(indoor.plan.days.length, 7);
  assert.ok(indoor.plan.days.some(day => !day.stops.length));
  assert.ok(indoor.plan.days.flatMap(day => day.stops).every(stop => stop.setting === 'indoor'));
  assert.match(indoor.plan.notices.join(' '), /自由时间/);
});

test('unsupported destinations, number ranges and out-of-scope costs get a question', () => {
  const unsupported = runTurn('广州3天800元');
  assert.equal(unsupported.status, 'clarify');
  assert.match(unsupported.reply, /地图/);
  const split = runTurn('从上海出发去北京玩3天，喜欢园林');
  assert.equal(split.plan.city.id, 'beijing');
  const range = runTurn('成都 3 到 4 天，预算800元');
  assert.deepEqual(range.state.pending, ['days']);
  const outside = runTurn('上海3天，预算1000元含住宿');
  assert.deepEqual(outside.state.pending, ['scope']);
  assert.equal(runTurn('博物馆', outside.state).status, 'clarify');
  assert.equal(runTurn('市内预算600元', outside.state).state.budget.limit, 600);
  const outOfRange = runTurn('第四天改成室内', split.state);
  assert.equal(outOfRange.status, 'clarify');
  assert.match(outOfRange.reply, /超出/);
});

test('all planning destinations return sourced places, and museum search is city-scoped', () => {
  assert.equal(planningCities.length, 6);
  assert.equal(planningCities.flatMap(city => searchAttractions(city.id)).length, 48);
  assert.ok(searchAttractions('chengdu', '博物馆').some(stop => stop.id === 'cd-museum'));
  assert.ok(searchAttractions('hangzhou', 'museum').every(stop => stop.id.startsWith('hz-')));
  assert.deepEqual(searchAttractions('guangzhou'), []);
});
