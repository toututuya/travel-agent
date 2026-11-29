import { runTurn } from './lib/agent.js';
import { cityById } from './lib/catalog.js';
import { mountCitySearch } from './lib/city-search.js';
import { planningCities } from './lib/planner.js';
import { renderItinerary } from './lib/render-itinerary.js';
import { runtime } from './runtime.js';

const byId = id => document.getElementById(id);
const form = byId('composer');
const input = byId('request');
const status = byId('chat-status');
const mode = byId('mode');
const reset = byId('reset');
const log = byId('chat-log');
const panel = byId('itinerary');
const suggestions = byId('quick-actions');
const useCity = byId('use-city');
const defaultSuggestions = [...suggestions.children];
const rulesLabel = runtime.server ? '服务端规则规划' : '浏览器规则规划';
let state;
let mapCity;
let busy = false;

mode.textContent = runtime.model ? '模型辅助解析可用' : rulesLabel;
if (runtime.model) byId('privacy').textContent = '本机服务会把当前消息发给已配置的模型，景点与行程来自项目资料。';
else if (!runtime.server) byId('privacy').textContent = '对话在浏览器内处理，刷新页面会清空记录。';
else byId('privacy').textContent = '对话由本机服务处理，刷新页面会清空记录。';

const supportedCities = planningCities.map(city => city.name);
byId('coverage').textContent = '行程覆盖' + supportedCities.join('、') + '。地图为坐标示意。';

function draft(value) {
  input.value = value;
  input.focus();
}

const map = mountCitySearch({
  lookup: document.querySelector('.city-lookup'),
  destinations: planningCities,
  onSelect: city => {
    mapCity = city;
    useCity.hidden = false;
    useCity.textContent = '规划' + city.name;
  }
});

useCity.addEventListener('click', () => {
  if (!mapCity) return;
  const current = input.value.trim();
  draft('想去' + mapCity.name + (current ? '，' + current : ''));
});

function addMessage(author, message) {
  const entry = document.createElement('article');
  entry.className = 'message ' + (author === '你' ? 'from-user' : 'from-guide');
  const label = document.createElement('span');
  label.textContent = author;
  const body = document.createElement('p');
  body.textContent = message;
  entry.append(label, body);
  log.hidden = false;
  log.append(entry);
  log.scrollTop = log.scrollHeight;
}

function showSuggestions(examples) {
  const buttons = examples.map(example => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.example = example;
    button.textContent = example;
    return button;
  });
  suggestions.setAttribute('aria-label', '修改建议');
  suggestions.replaceChildren(...buttons);
}

suggestions.addEventListener('click', event => {
  const button = event.target.closest('button[data-example]');
  if (button) draft(button.dataset.example);
});

async function submitTurn(message) {
  if (!runtime.server) return runTurn(message, state);
  const response = await fetch('./api/turn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, state }),
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error('规划接口返回 HTTP ' + response.status);
  return response.json();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const message = input.value.trim();
  if (!message || busy) return;
  busy = true;
  byId('send').disabled = true;
  reset.disabled = true;
  input.readOnly = true;
  status.textContent = '正在核对行程条件…';
  try {
    const result = await submitTurn(message);
    addMessage('你', message);
    addMessage('旅程簿', result.reply);
    input.value = '';
    input.placeholder = '例如，第二天改成室内，预算降到 450 元。';
    status.textContent = result.plan ? '行程已更新' : '等待补充';
    state = result.state;
    const selected = cityById(state.city);
    if (selected) {
      map.select(selected);
      mapCity = selected;
      useCity.hidden = true;
    }
    mode.textContent = result.mode === 'model' ? '模型辅助解析'
      : result.mode === 'fallback' ? '规则规划 · 模型暂不可用' : rulesLabel;
    if (result.plan) {
      renderItinerary(panel, result.plan, state);
      byId('view-plan').hidden = false;
      showSuggestions([...(state.days >= 2 ? ['第二天改成室内'] : []), '预算降低', '安排得轻松一些']);
    } else if (panel.childElementCount) {
      const previous = document.createElement('p');
      previous.className = 'waiting';
      previous.textContent = '上一版行程 · 等待补充条件';
      panel.querySelector('.waiting')?.remove();
      panel.prepend(previous);
    } else {
      suggestions.replaceChildren();
    }
  } catch {
    status.textContent = '规划请求未完成。输入已保留，可以再次发送。';
  } finally {
    busy = false;
    byId('send').disabled = false;
    reset.disabled = !log.childElementCount;
    input.readOnly = false;
    input.focus({ preventScroll: true });
  }
});

input.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) {
    event.preventDefault();
    form.requestSubmit();
  }
});

reset.addEventListener('click', () => {
  state = undefined;
  mapCity = undefined;
  log.replaceChildren();
  log.hidden = true;
  panel.replaceChildren();
  panel.hidden = true;
  byId('view-plan').hidden = true;
  status.textContent = '';
  input.placeholder = '例如，去成都玩 3 天，每人预算 800 元，想看历史景点。';
  suggestions.setAttribute('aria-label', '试用示例');
  suggestions.replaceChildren(...defaultSuggestions);
  useCity.hidden = true;
  map.select(null);
  reset.disabled = true;
  draft('');
});
