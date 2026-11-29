import { places } from '../data/places.js';
import { cityById } from './catalog.js';

export const planningCities = Object.keys(places).map(cityById);
export const priceScope = '景点基础门票、市内交通和餐饮';
export const priceExcludes = '住宿、城际往返、另售展览和额外体验需单独估算。';

export function searchAttractions(city, keyword = '') {
  const query = keyword.normalize('NFKC').trim().toLowerCase();
  const catalog = Object.hasOwn(places, city) ? places[city] : [];
  return catalog.filter(stop =>
    !query || [stop.name, stop.area, stop.id, ...stop.tags].some(value => value.toLowerCase().includes(query))
  );
}

function budgetLimits(state) {
  const budget = state.budget;
  const multiplier = budget?.unit === 'group' ? state.travelers : 1;
  const unitLimit = budget?.limit != null ? budget.limit / multiplier : Infinity;
  const dailyCap = budget?.span === 'day' ? Math.floor(unitLimit) : Infinity;
  const tripCap = budget?.span === 'day' ? dailyCap * state.days : Math.floor(unitLimit);
  const economy = state.economy || tripCap < state.days * 120;
  const allowance = economy ? [45, 65] : [80, 120];
  return { dailyCap, tripCap, allowance, economy, multiplier };
}

function withDailyBase(day, allowance) {
  return day.stops.reduce((range, stop) => [
    range[0] + stop.admission[0],
    range[1] + stop.admission[1]
  ], allowance);
}

export function scheduleTrip(state, attractions, { keep = state.selection, changedDays = [] } = {}) {
  const limits = budgetLimits(state);
  const days = Array.from({ length: state.days }, (_, index) => ({
    number: index + 1,
    setting: state.daySettings[index + 1] ?? state.setting,
    stops: []
  }));
  const permitted = attractions.filter(stop => !stop.tags.some(tag => state.avoid.includes(tag)));
  const used = new Set();
  let tripHigh = state.days * limits.allowance[1];
  const placesPerDay = state.slow ? 1 : 2;
  const otherDayStops = new Set(keep.flatMap((ids, index) => changedDays.includes(index + 1) ? [] : ids));

  function fits(day, stop) {
    if (used.has(stop.id) || (day.setting && day.setting !== stop.setting)) return false;
    const [anchor] = day.stops;
    if (anchor && (anchor.area !== stop.area || anchor.minutes + stop.minutes > 245)) return false;
    if (tripHigh + stop.admission[1] > limits.tripCap && stop.admission[1] > 0) return false;
    return withDailyBase(day, limits.allowance)[1] + stop.admission[1] <= limits.dailyCap || stop.admission[1] === 0;
  }

  function score(stop, day) {
    const interests = stop.tags.filter(tag => state.interests.includes(tag)).length;
    const retention = changedDays.includes(day.number) && otherDayStops.has(stop.id) ? -50 : 0;
    return interests * 16 + retention - (limits.economy ? stop.admission[1] / 7 : 0);
  }

  function fill(day, position, reuse) {
    if (day.stops.length !== position) return;
    const feasible = permitted.filter(stop => fits(day, stop));
    const oldId = keep[day.number - 1]?.[position];
    const retained = feasible.find(stop => stop.id === oldId);
    const stop = retained ?? (reuse ? null : feasible.sort((a, b) => score(b, day) - score(a, day))[0]);
    if (!stop) return;
    day.stops.push(stop);
    used.add(stop.id);
    tripHigh += stop.admission[1];
  }

  // Days with an explicit location-type constraint get first access to eligible stops.
  const constrained = days.filter(day => day.setting);
  const general = days.filter(day => !day.setting);
  for (const day of constrained) fill(day, 0, true);
  for (const day of constrained) fill(day, 0, false);
  for (const day of general) fill(day, 0, true);
  for (const day of general) fill(day, 0, false);
  if (placesPerDay > 1) {
    for (const day of days) fill(day, 1, true);
    for (const day of days) fill(day, 1, false);
  }

  const estimate = days.reduce((total, day) => {
    const [min, max] = withDailyBase(day, limits.allowance);
    day.estimate = { min, max };
    day.area = day.stops[0]?.area ?? null;
    return { min: total.min + min, max: total.max + max };
  }, { min: 0, max: 0 });
  const wouldExceed = estimate.max > limits.tripCap || days.some(day => day.estimate.max > limits.dailyCap);
  const missing = days.filter(day => !day.stops.length).map(day => day.number);
  const moved = days.filter(day => keep[day.number - 1]?.length && !changedDays.includes(day.number) &&
    day.stops.map(stop => stop.id).join() !== keep[day.number - 1].join()).map(day => day.number);
  const notices = [];
  if (wouldExceed) notices.push('餐饮和市内交通的估算上界已超过预算，计划保留可用的免费停留。');
  if (missing.length) notices.push('第 ' + missing.join('、') + ' 天的可用景点不足，已保留自由时间。');
  if (moved.length) notices.push('为满足当前条件，第 ' + moved.join('、') + ' 天也调整了景点。');
  return {
    city: cityById(state.city), days, estimate,
    groupEstimate: limits.multiplier > 1 ? { min: estimate.min * limits.multiplier, max: estimate.max * limits.multiplier } : null,
    budgetStatus: wouldExceed ? 'over' : state.budget?.limit != null ? 'within' : 'open',
    allowance: { min: limits.allowance[0], max: limits.allowance[1] },
    notices,
    examined: attractions.length,
    selection: days.map(day => day.stops.map(stop => stop.id))
  };
}
