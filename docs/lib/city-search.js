import { findCities } from './catalog.js';
import { mountCityMap } from './city-map.js';

export function mountCitySearch({ lookup, destinations, onSelect = () => {} }) {
  const form = lookup.querySelector('form');
  const field = form.querySelector('input');
  const results = lookup.querySelector('.city-results');
  const location = lookup.querySelector('.map-location');
  const choose = city => {
    select(city);
    onSelect(city);
  };
  const map = mountCityMap(lookup.querySelector('.map-frame'), destinations, choose);

  function select(city) {
    map.select(city);
    location.textContent = city ? city.name + ' · ' + city.province : '选择地图标记，或搜索城市定位。';
    field.value = city?.name ?? '';
    results.replaceChildren();
  }

  function display() {
    results.replaceChildren();
    const query = field.value.trim();
    if (!query) return;
    const matches = findCities(query).slice(0, 8);
    if (!matches.length) {
      const label = document.createElement('p');
      label.textContent = '没有匹配城市。';
      results.append(label);
    }
    for (const city of matches) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = city.name + ' · ' + city.province;
      button.addEventListener('click', () => {
        choose(city);
        field.focus();
      });
      results.append(button);
    }
  }

  field.addEventListener('input', display);
  field.addEventListener('keydown', event => {
    if (event.key === 'Escape') results.replaceChildren();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const city = findCities(field.value)[0];
    if (city) choose(city);
    else display();
  });
  return { select };
}
