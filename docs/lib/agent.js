import { cityById } from './catalog.js';
import { cleanState, interestLabels, MAX_DAYS, MAX_MESSAGE, mergeInterpretation, readMessage, settingLabels } from './constraints.js';
import { planningCities, scheduleTrip, searchAttractions } from './planner.js';

const cityList = planningCities.map(city => city.name).join('、');
const prompts = {
  city: '目的地',
  days: '游玩天数',
  budget: '预算上限或偏好（例如博物馆、亲子或预算不限）',
  travelers: '同行人数',
  scope: '市内预算'
};

function missingFields(state) {
  const missing = [];
  if (!state.city) missing.push('city');
  if (!state.days) missing.push('days');
  if (!state.budget && !state.interests.length && !state.avoid.length &&
      !state.setting && !Object.keys(state.daySettings).length && !state.slow && !state.economy) missing.push('budget');
  if (state.budget?.unit === 'group' && !state.travelers) missing.push('travelers');
  return missing;
}

function reduceBudget(before) {
  const existing = before.budget;
  let comparison = existing?.limit;
  if (before.city && before.days && before.selection.length &&
      (existing?.unit !== 'group' || before.travelers)) {
    const previous = scheduleTrip(before, searchAttractions(before.city));
    const perPerson = existing?.span === 'day'
      ? Math.max(...previous.days.map(day => day.estimate.max))
      : previous.estimate.max;
    const comparable = perPerson * (existing?.unit === 'group' ? before.travelers : 1);
    comparison = Math.min(comparison ?? Infinity, comparable);
  }
  if (comparison == null) return null;
  return { unit: existing?.unit ?? 'person', span: existing?.span ?? 'trip', open: false, limit: Math.floor(comparison * 0.8) };
}

function applyChanges(before, changes) {
  const next = structuredClone(before);
  if (typeof changes.city === 'string' && changes.city !== before.city) {
    next.city = changes.city;
    next.selection = [];
    if (before.city) next.daySettings = {};
  }
  if (Number.isInteger(changes.days) && changes.days > 0 && changes.days <= MAX_DAYS && !changes.daysRange) {
    next.days = changes.days;
    next.selection = next.selection.slice(0, next.days);
    for (const key of Object.keys(next.daySettings)) {
      if (Number(key) > changes.days) delete next.daySettings[key];
    }
  }
  if (Number.isInteger(changes.travelers) && changes.travelers > 0 && changes.travelers <= 30) next.travelers = changes.travelers;
  if (changes.budget) {
    next.budget = changes.budget.open
      ? { limit: null, open: true, unit: 'person', span: 'trip' }
      : changes.budget;
  }
  if (changes.lower) next.budget = reduceBudget(before) ?? next.budget;
  if (changes.resetInterests) {
    next.interests = [];
    next.avoid = [];
  }
  const add = (values, extra, remove) => [...new Set([...values, ...extra])].filter(key => !remove.includes(key));
  next.interests = add(next.interests, changes.add, changes.remove);
  next.avoid = add(next.avoid, changes.remove, changes.add);
  if (changes.setting !== undefined) next.setting = changes.setting;
  if (changes.slow !== undefined) next.slow = changes.slow;
  if (changes.economy !== undefined) next.economy = changes.economy;
  for (const [day, setting] of Object.entries(changes.daySettings)) {
    if (next.days && Number(day) > next.days) continue;
    if (setting === null) delete next.daySettings[day];
    else next.daySettings[day] = setting;
  }
  if (changes.scope === 'external') next.pending.push('scope');
  if (changes.scope === 'local') next.pending = next.pending.filter(field => field !== 'scope');
  return cleanState(next);
}

export function runTurn(message, rawState, interpretation = null, mode = 'rules') {
  const before = cleanState(rawState);
  const clarify = (reply, state, pending = []) => ({
    status: 'clarify', reply, state: { ...state, pending: [...new Set(pending)] }, plan: null, mode
  });
  if (typeof message !== 'string' || !message.trim() || message.trim().length > MAX_MESSAGE) {
    return clarify('请发来 1 到 ' + MAX_MESSAGE + ' 个字的旅行需求。', before, before.pending);
  }
  const changes = mergeInterpretation(readMessage(message.trim(), before), interpretation);
  const next = applyChanges(before, changes);
  const missing = missingFields(next);
  if (next.pending.includes('scope')) {
    return clarify('行程预算覆盖景点、餐饮和市内交通。你可以回复「只算市内」，或给出扣除住宿和城际车票后的市内预算。', next, ['scope', ...missing]);
  }
  if (Array.isArray(changes.city)) {
    return clarify('我找到了' + changes.city.join('、') + '。先为哪一座城市排计划？',
      { ...next, city: null, selection: [] }, ['city', ...missing]);
  }
  if (changes.unknownCity) {
    return clarify('我没能识别新的目的地。请发城市名，目前可规划' + cityList + '。',
      { ...next, city: null, selection: [] }, ['city', ...missing]);
  }
  if (next.city && !planningCities.some(city => city.id === next.city)) {
    return clarify(cityById(next.city).name + '可以在地图上定位。逐日行程覆盖' + cityList + '，请选择其中一座。', next, ['city', ...missing]);
  }
  if (changes.daysRange || (changes.days !== undefined &&
      (!Number.isInteger(changes.days) || changes.days < 1 || changes.days > MAX_DAYS))) {
    return clarify('请确认游玩天数，输入 1 到 ' + MAX_DAYS + ' 天中的一个数。', next, ['days', ...missing]);
  }
  if (changes.budgetError) return clarify(changes.budgetError, next, ['budget', ...missing]);
  if (changes.travelers !== undefined && (!Number.isInteger(changes.travelers) || changes.travelers < 1 || changes.travelers > 30)) {
    return clarify('请给出 1 到 30 人之间的同行人数。', next, ['travelers', ...missing]);
  }
  const referenced = changes.badDay ?? Object.keys(changes.daySettings).map(Number).find(day => next.days && day > next.days);
  if (referenced != null) {
    const available = next.days ?? MAX_DAYS;
    return clarify('第 ' + referenced + ' 天超出了当前行程范围。请给出第 1 至 ' + available + ' 天中的一天。', next, missing);
  }
  if (changes.lower && !next.budget) {
    return clarify('你希望预算降到多少元？可以回复「每人 400 元」或直接输入金额。', next, ['budget', ...missing]);
  }
  if (missing.length) {
    const reply = next.city ? '已记下' + cityById(next.city).name + '。' : '我可以帮你排一份单城市行程。';
    return clarify(reply + '再告诉我' + missing.map(field => prompts[field]).join('、') + '。', next, missing);
  }
  const changedDays = Object.keys(changes.daySettings).map(Number);
  const understood = changes.city || changes.days !== undefined || changes.travelers !== undefined || changes.budget ||
    changes.lower || changes.setting !== undefined || changes.slow !== undefined || changes.economy !== undefined ||
    changes.resetInterests || changes.add.length || changes.remove.length || changedDays.length || changes.scope === 'local';
  if (!understood) {
    return clarify('你想改哪项？可以说「第二天改成室内」、「预算改到 450 元」或「少安排一些景点」。', next);
  }

  const changedPreferences = before.setting !== next.setting || before.slow !== next.slow ||
    before.interests.join() !== next.interests.join() || before.avoid.join() !== next.avoid.join();
  const canKeep = next.city === before.city && !changedPreferences;
  const candidates = searchAttractions(next.city);
  const plan = scheduleTrip(next, candidates, { keep: canKeep ? next.selection : [], changedDays });
  const actions = changedDays.map(day => '第 ' + day + ' 天' + (next.daySettings[day]
    ? '改为' + settingLabels[next.daySettings[day]] : '恢复默认设置'));
  if (changes.lower) actions.push('按上一版金额与估算上界的较低者下调 20%');
  const hasOldPlan = canKeep && before.selection.length;
  const reply = (actions.length ? actions.join('，') + '。' : '') +
    (hasOldPlan ? '已更新' : '已排好') + ' ' + plan.city.name + ' ' + next.days + ' 天行程。' +
    (plan.budgetStatus === 'over' ? '预算仍偏紧，估算明细见行程。' : '');
  const state = { ...next, selection: plan.selection, pending: [] };
  return { status: 'planned', reply, state, plan, mode };
}

export function describePreferences(state) {
  return [
    ...state.interests.map(key => interestLabels[key]),
    ...state.avoid.map(key => '避开' + interestLabels[key]),
    ...(state.setting ? [settingLabels[state.setting]] : []),
    ...(state.slow ? ['慢节奏'] : []),
    ...(state.economy ? ['省钱'] : [])
  ];
}
