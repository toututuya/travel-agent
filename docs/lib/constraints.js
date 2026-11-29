import { cities, cityById, findCities } from './catalog.js';

export const MAX_DAYS = 7;
export const MAX_MESSAGE = 600;
const validPending = ['city', 'days', 'budget', 'travelers', 'scope'];
export const interestLabels = {
  museum: '博物馆', history: '历史', nature: '自然', food: '美食',
  family: '亲子', photo: '拍照', architecture: '建筑'
};
export const settingLabels = { indoor: '室内', outdoor: '户外', mixed: '室内外' };
const interestWords = {
  museum: /博物(?:馆|院)|看展|展览/,
  history: /历史|古迹|古城|人文|文化|三国/,
  nature: /自然|公园|湿地|湖边|山水|熊猫/,
  food: /美食|小吃|火锅|吃喝|茶馆|吃东西/,
  family: /亲子|孩子|带娃|小朋友/,
  photo: /拍照|摄影|夜景|出片/,
  architecture: /建筑|园林|老街/
};
const keys = Object.keys(interestLabels);
const settingValue = value => value === 'indoor' || value === 'outdoor';
const NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?(?:[kKwW万千百]\d?)?|[零〇一二两三四五六七八九十百千万]+)`;
const ASK_SCOPE = /(?:[包含算计](?:上|入|含)?|包括|覆盖)(?:.{0,6})(?:住[宿店房]|酒店|房费|机票|火车票|高铁票|城际交通|往返大交通)/;
const LOCAL_SCOPE = /不(?:含|包括|计入|用算|算).{0,14}(?:住宿|酒店|房费|机票|车票|大交通)|市内预算|只算市内/;
const OTHER_CURRENCY = /美元|美金|欧元|港币|港元|日元|日币|英镑|USD|EUR|HKD|JPY|[$€£]/i;

function numberValue(input) {
  if (!input) return NaN;
  const plain = input.replaceAll(',', '');
  const arabic = /^(\d+(?:\.\d+)?)([百千kK万wW]?)(\d?)$/.exec(plain);
  if (arabic) {
    const factor = { 百: 100, 千: 1000, k: 1000, 万: 10000, w: 10000 }[arabic[2].toLowerCase()] ?? 1;
    return Number(arabic[1]) * factor + Number(arabic[3]) * factor / 10;
  }
  const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const units = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
  let sum = 0;
  let segment = 0;
  let digit = null;
  let lastUnit = 1;
  let explicitZero = false;
  for (const char of plain) {
    if (Object.hasOwn(digits, char)) {
      digit = digits[char];
      explicitZero ||= digit === 0;
    } else if (char === '万') {
      sum += (segment + (digit ?? 0) || 1) * units[char];
      segment = 0;
      digit = null;
      lastUnit = units[char];
    } else if (Object.hasOwn(units, char)) {
      segment += (digit ?? 1) * units[char];
      digit = null;
      lastUnit = units[char];
    } else {
      return NaN;
    }
  }
  const trailingFactor = lastUnit > 10 && !explicitZero ? lastUnit / 10 : 1;
  return sum + segment + (digit ?? 0) * trailingFactor;
}

export function cleanState(raw = {}) {
  const value = raw && typeof raw === 'object' ? raw : {};
  const days = Number.isInteger(value.days) && value.days >= 1 && value.days <= MAX_DAYS ? value.days : null;
  const daySettings = {};
  for (let day = 1; day <= MAX_DAYS; day++) {
    if (settingValue(value.daySettings?.[day])) daySettings[day] = value.daySettings[day];
  }
  const budget = value.budget;
  const validMoney = Number.isInteger(budget?.limit) && budget.limit >= 0 && budget.limit <= 1_000_000;
  const hasBudget = validMoney || budget?.open === true;
  const selection = Array.isArray(value.selection) ? value.selection.slice(0, MAX_DAYS).map(day =>
    Array.isArray(day) ? day.filter(id => typeof id === 'string' && id.length <= 40).slice(0, 2) : []
  ) : [];

  return {
    city: cityById(value.city)?.id ?? null,
    days,
    travelers: Number.isInteger(value.travelers) && value.travelers > 0 && value.travelers <= 30 ? value.travelers : null,
    budget: hasBudget ? {
      limit: budget.open === true ? null : budget.limit,
      open: budget.open === true,
      unit: budget.unit === 'group' ? 'group' : 'person',
      span: budget.span === 'day' ? 'day' : 'trip'
    } : null,
    interests: keys.filter(key => Array.isArray(value.interests) && value.interests.includes(key)),
    avoid: keys.filter(key => Array.isArray(value.avoid) && value.avoid.includes(key)),
    setting: settingValue(value.setting) ? value.setting : null,
    daySettings,
    slow: value.slow === true,
    economy: value.economy === true,
    selection,
    pending: validPending.filter(field => Array.isArray(value.pending) && value.pending.includes(field))
  };
}

function settingIn(text) {
  if (/(?:不限|不限制)(?:室内|户外|室外)|取消(?:室内|户外|室外).{0,4}限制|室内外都|恢复默认/.test(text)) return null;
  const indoor = /室内|雨天/.test(text);
  const outdoor = /室外|户外/.test(text);
  if (indoor === outdoor) return undefined;
  const negate = /(?:不想|不要|不去|不安排|避开).{0,6}(?:室内|室外|户外)/.test(text);
  return indoor !== negate ? 'indoor' : 'outdoor';
}

function parseCity(text) {
  const destination = text.replace(/(?:从|由)[^,，。;；]{1,18}?(?:出发(?:去|到|前往)?|前往|到|去)/g, '');
  const candidates = cities.filter(city =>
    destination.includes(city.name) || new RegExp('(^|[^a-z])' + city.id + '(?=$|[^a-z])', 'i').test(destination)
  );
  const unambiguous = candidates.filter(city => !candidates.some(other =>
    other !== city && other.name.includes(city.name) && other.name.length > city.name.length
  ));
  if (unambiguous.length === 1) return unambiguous[0].id;
  if (unambiguous.length > 1) return unambiguous.map(city => city.name);
  return null;
}

function extractBudget(text, before, travelers = before.travelers) {
  if (/预算.{0,3}(?:不限|不设上限|无上限|宽松|不限制)|不设预算|先不考虑预算/.test(text)) {
    return { budget: { open: true } };
  }
  const marked = /预算|上限|人均|每人|每天|每日|两人共|一共|总共|花费|开销/.test(text);
  const currency = /元|块|人民币|RMB|CNY/i.test(text);
  if (!marked && !currency) return {};
  if (OTHER_CURRENCY.test(text)) return { budgetError: '可以把预算换算成人民币发给我吗？' };
  const delta = new RegExp(String.raw`(?:预算\s*(?:降低|下调|再少|减少)|(?:再少|再减|再省))\s*(` + NUMBER + ')', 'i').exec(text);
  if (delta && before.budget?.limit != null) {
    return { budget: { ...before.budget, limit: Math.max(0, before.budget.limit - Math.floor(numberValue(delta[1]))) } };
  }
  const afterMarker = new RegExp(
    String.raw`(?:预算|上限|人均|每人|每天|每日|一共|总共|花费|开销)(?:改成|调整到|降低到|降(?:低)?[到至]|提高到|控制在|控制|是|为|约|大概|最多|不超过|每人|人均|人民币|共|在|[:：=到至\s])*\s*(` +
    NUMBER + String.raw`)(?![\d.])`, 'i'
  ).exec(text);
  const revisedAmount = marked ? new RegExp(
    String.raw`(?:降(?:低)?(?:到|至)|调整(?:到|为)|改(?:成|到|为)|压到|提高到)\s*(` + NUMBER + String.raw`)(?![\d.]|\s*[天日人])`, 'i'
  ).exec(text) : null;
  const withCurrency = new RegExp('(' + NUMBER + String.raw`)\s*(?:元|块钱?|人民币|RMB|CNY)`, 'i').exec(text);
  const amount = revisedAmount ?? afterMarker ?? withCurrency;
  if (!amount) {
    if (/预算.{0,5}(?:降|少|省|减)|(?:降低|下调|压缩|减少).{0,4}预算/.test(text)) return { lower: true };
    return {};
  }
  if (/^(?:\s*[–—~～-]\s*\d|\s*到\s*\d)/.test(text.slice(amount.index + amount[0].length)) ||
      new RegExp(NUMBER + String.raw`\s*[-–—~～至到]\s*` + NUMBER + String.raw`\s*(?:元|块)`).test(text)) {
    return { budgetError: '预算是一个区间。你希望我用多少元作为上限？' };
  }
  if (/(?:天|日|人)/.test(text.slice(amount.index + amount[0].length, amount.index + amount[0].length + 1))) {
    return {};
  }
  if (/^(?:以上|起步|起)/.test(text.slice(amount.index + amount[0].length))) {
    return { budgetError: '请告诉我希望控制在多少元以内，或回复「预算不限」。' };
  }
  const limit = Math.floor(numberValue(amount[1]));
  if (!Number.isFinite(limit) || limit > 1_000_000) return { budgetError: '请给出 0 到 100 万元之间的预算上限。' };
  const daily = /每天|每日|日均|\/天|一天.{0,4}预算/.test(text);
  const total = /一共|共计|总共|总计|合计/.test(text);
  const trip = total || /全程|总预算|全趟/.test(text);
  const group = (total && travelers > 1) ||
    /所有人|全团|全家|一家人|[0-9一二两三四五六七八九十]+人.{0,3}(?:共|合计)/.test(text);
  const person = /人均|每人|单人/.test(text);
  if (/(?:再|少|减少|下调|降低)\s*(?:个)?\s*$/.test(text.slice(0, amount.index)) && before.budget?.limit != null) {
    return { budget: { ...before.budget, limit: Math.max(0, before.budget.limit - limit) } };
  }
  return {
    budget: {
      limit, open: false,
      span: daily ? 'day' : trip ? 'trip' : before.budget?.span ?? 'trip',
      unit: person ? 'person' : group ? 'group' : before.budget?.unit ?? 'person'
    }
  };
}

function readInterests(text) {
  const add = [];
  const remove = [];
  for (const [key, pattern] of Object.entries(interestWords)) {
    const match = pattern.exec(text);
    if (!match) continue;
    const prefix = text.slice(0, match.index).split(/[,，。;；、!！?？但]/).at(-1);
    if (/(?:不要|不去|不想|避开|去掉|取消|跳过|不看|不喜欢)[^，;,。]{0,9}$/.test(prefix)) remove.push(key);
    else add.push(key);
  }
  return { add, remove };
}

export function readMessage(message, before) {
  const text = message.normalize('NFKC');
  const city = parseCity(text);
  const daily = [...text.matchAll(new RegExp(String.raw`第\s*(` + NUMBER + String.raw`)\s*(?:个)?[天日]`, 'gi'))];
  const daySettings = {};
  let badDay = null;
  const clauses = text.split(/[,，。;；!！?？]/);
  for (const match of daily) {
    const day = numberValue(match[1]);
    const part = text.slice(match.index + match[0].length).split(/[,，。;；!！?？]|第/)[0];
    const setting = /^(?:改成|改为)?不限$/.test(part.trim()) ? null : settingIn(part);
    if (setting === undefined) continue;
    if (!Number.isInteger(day) || day < 1 || day > MAX_DAYS) badDay = day;
    else daySettings[day] = setting;
  }
  const withoutDays = clauses.map(clause => {
    const reference = daily.find(match => clause.includes(match[0]));
    return reference ? clause.slice(0, clause.indexOf(reference[0])) : clause;
  }).join('，');
  const days = new RegExp(String.raw`(?:^|[^第\d])(` + NUMBER + String.raw`)\s*(?:个)?天(?!气)`, 'i').exec(withoutDays);
  const daysRange = new RegExp(NUMBER + String.raw`\s*[-–—~～至到]\s*` + NUMBER + String.raw`\s*天`).test(withoutDays);
  const weekend = /周末[游玩]|周末两日|玩个周末|玩一?个周末/.test(withoutDays);
  const travelers = new RegExp('(' + NUMBER + String.raw`)\s*(?:个人|人同行|人一起|人(?:一共|共|总计)|位)`).exec(withoutDays)
    ?? new RegExp('(' + NUMBER + String.raw`)\s*人(?=[,，。;；\s]|$)`).exec(withoutDays);
  const setting = settingIn(withoutDays);
  const resetInterests = /清除偏好|取消所有偏好|兴趣不限|什么都可以|没有偏好/.test(withoutDays);
  const plainNumber = new RegExp('^' + NUMBER + '$', 'i').test(text.trim()) ? numberValue(text.trim()) : undefined;
  const travelerCount = travelers ? numberValue(travelers[1]) : before.pending.includes('travelers') ? plainNumber : undefined;
  const rawBudget = before.pending.includes('budget') && !before.pending.includes('days') &&
    Number.isFinite(plainNumber) ? extractBudget('预算' + plainNumber, before) : extractBudget(text, before, travelerCount);
  const scope = LOCAL_SCOPE.test(withoutDays) ? 'local' : ASK_SCOPE.test(withoutDays) ? 'external' : null;

  return {
    city,
    unknownCity: !city && /(?:想去|打算去|准备去|计划去|改去|换去|前往|目的地[是换：:]|(?:想|改|换)到)(?!掉|掉了)/.test(text) &&
      !/室内|户外|博物馆|展馆|景点|住宿|当天|第一天|第二天|那里|这里/.test(text),
    days: days ? numberValue(days[1]) : weekend ? 2 : before.pending.includes('days') ? plainNumber : undefined,
    daysRange, travelers: travelerCount,
    ...rawBudget,
    scope, daySettings, badDay, setting, resetInterests,
    ...readInterests(withoutDays),
    slow: /慢一点|轻松点|慢节奏|悠闲|不赶|少走|轻松游|少安排|轻松一些/.test(withoutDays) ? true
      : /紧凑一点|紧凑些|多去几处|多安排/.test(withoutDays) ? false : undefined,
    economy: /低预算|省钱|实惠|经济实惠|越便宜越好|节省开支/.test(withoutDays) ? true : undefined,
    hasDayReference: daily.length > 0
  };
}

// Model output is accepted only as a typed patch, with city IDs resolved from the
// bundled directory. Explicit rule matches win before any optional fields are applied.
export function mergeInterpretation(rules, model) {
  if (!model || typeof model !== 'object') return rules;
  const next = { ...rules };
  if (!rules.city && typeof model.city === 'string' && model.city.length <= 40) {
    const exact = findCities(model.city).find(city => city.id === model.city.trim().toLowerCase() || city.name === model.city.trim().replace(/市$/, ''));
    if (exact) {
      next.city = exact.id;
      next.unknownCity = false;
    }
  }
  if (rules.days === undefined && !rules.daysRange && Number.isInteger(model.days) && model.days >= 1 && model.days <= MAX_DAYS) {
    next.days = model.days;
  }
  if (!rules.budget && !rules.lower && !rules.budgetError && !rules.scope &&
      Number.isInteger(model.budget?.limit) && model.budget.limit >= 0 && model.budget.limit <= 1_000_000) {
    next.budget = {
      limit: model.budget.limit, open: false,
      unit: model.budget.unit === 'group' ? 'group' : 'person',
      span: model.budget.span === 'day' ? 'day' : 'trip'
    };
  }
  if (rules.setting === undefined && !rules.hasDayReference && settingValue(model.setting)) next.setting = model.setting;
  if (!rules.resetInterests && !rules.add.length && !rules.remove.length && Array.isArray(model.interests)) {
    next.add = keys.filter(key => model.interests.includes(key));
  }
  return next;
}
