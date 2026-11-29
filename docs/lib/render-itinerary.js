import { describePreferences } from './agent.js';
import { settingLabels } from './constraints.js';
import { priceExcludes, priceScope } from './planner.js';

const currency = new Intl.NumberFormat('zh-CN', {
  style: 'currency', currency: 'CNY', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0
});

function element(tag, text = '', classes = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (classes) node.className = classes;
  return node;
}

function money(min, max) {
  return min === max ? currency.format(max) : currency.format(min) + '–' + currency.format(max);
}

function budgetLabel(budget) {
  if (!budget || budget.open) return budget?.open ? '预算不限' : '';
  return '预算 ' + currency.format(budget.limit) + ' / ' +
    (budget.unit === 'group' ? '全团' : '人') + ' · ' + (budget.span === 'day' ? '每天' : '全程');
}

function sourceLink(stop) {
  const link = element('a', stop.source.label + ' ↗', 'source-link');
  link.href = stop.source.url;
  link.rel = 'noopener noreferrer';
  link.target = '_blank';
  return link;
}

function renderDay(day) {
  const item = element('li', '', 'day');
  const header = element('div', '', 'day-title');
  header.append(element('h3', '第 ' + day.number + ' 天'));
  const meta = [day.area, day.setting && settingLabels[day.setting]].filter(Boolean);
  if (meta.length) header.append(element('span', meta.join(' · ')));
  header.append(element('span', '约 ' + money(day.estimate.min, day.estimate.max) + ' / 人', 'day-cost'));
  item.append(header);
  if (!day.stops.length) {
    item.append(element('p', '自由安排。已查资料中的景点未能满足当天条件。', 'free-time'));
    return item;
  }
  const stops = element('ol', '', 'stops');
  day.stops.forEach((stop, index) => {
    const row = element('li', '', 'stop');
    const slot = day.stops.length === 1 ? '主行程' : index === 0 ? '上午' : '下午';
    row.append(element('span', slot, 'time'));
    const details = element('div', '', 'stop-detail');
    details.append(element('h4', stop.name), element('p', stop.description));
    const facts = element('div', '', 'stop-facts');
    const label = settingLabels[stop.setting] + ' · 约 ' + stop.minutes + ' 分钟 · 门票估 ' +
      money(...stop.admission) + ' / 人';
    facts.append(element('span', label), sourceLink(stop));
    details.append(facts);
    if (stop.note) details.append(element('p', stop.note, 'stop-note'));
    row.append(details);
    stops.append(row);
  });
  item.append(stops);
  return item;
}

export function renderItinerary(panel, plan, state) {
  const title = element('h2', plan.city.name + ' · ' + state.days + ' 天');
  const header = element('header', '', 'plan-head');
  header.append(title);
  const prefs = describePreferences(state);
  if (prefs.length) header.append(element('p', prefs.join(' · '), 'plan-prefs'));

  const summary = element('div', '', 'plan-budget');
  const total = element('div', '', 'total');
  total.append(element('span', '全程估算 · 每人'), element('strong', money(plan.estimate.min, plan.estimate.max)));
  const budget = element('div', '', 'budget-detail');
  if (budgetLabel(state.budget)) budget.append(element('span', budgetLabel(state.budget)));
  if (plan.groupEstimate) budget.append(element('span', '全团估 ' + money(plan.groupEstimate.min, plan.groupEstimate.max)));
  if (plan.budgetStatus === 'within') budget.append(element('span', '估算上界在预算内', 'budget-fit'));
  if (plan.budgetStatus === 'over') budget.append(element('span', '估算可能超预算', 'budget-over'));
  summary.append(total);
  if (budget.childElementCount) summary.append(budget);

  const uncertainty = element('p', '开放时间、预约和实时票价待确认。' + priceExcludes, 'uncertainty');
  const days = element('ol', '', 'days');
  for (const day of plan.days) days.append(renderDay(day));

  const method = element('details', '', 'plan-method');
  method.append(
    element('summary', '估算与资料来源'),
    element('p', '城市检索命中' + plan.city.name + '，景点工具找到 ' + plan.examined +
      ' 处有出处的停留点。行程编排优先在同片区排同一天，并尽量保留未被修改的日期。'),
    element('p', '金额估算覆盖' + priceScope + '。每日每人餐饮和市内交通预留约 ' +
      money(plan.allowance.min, plan.allowance.max) + '。估算为规划假设，景点链接可用于核对官方信息。')
  );
  const notices = plan.notices.length ? element('ul', '', 'plan-notices') : null;
  if (notices) notices.append(...plan.notices.map(notice => element('li', notice)));
  panel.replaceChildren(header, summary, uncertainty, ...(notices ? [notices] : []), days, method);
  panel.hidden = false;
}
