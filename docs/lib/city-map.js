import { cities } from './catalog.js';

const REGIONAL_VIEW = { west: 98, east: 124, south: 23, north: 44 };
const PLANNING_MARKERS = {
  chengdu: 'left', chongqing: 'below', xian: 'right',
  beijing: 'right', hangzhou: 'below', shanghai: 'right'
};

function getView(city) {
  if (!city || (
    city.lng >= 100 && city.lng <= 122 && city.lat >= 25 && city.lat <= 43
  )) return REGIONAL_VIEW;

  return { west: city.lng - 12, east: city.lng + 12, south: city.lat - 9, north: city.lat + 9 };
}

// The x and north-to-south axes use the geographic projection from QingTu v1.
// The previous height axis is omitted for the two-dimensional city index.
function project(lat, lng, view, width, height) {
  const x = lng - 105;
  const z = 36 - lat;
  return [
    23 + (width - 46) * (x - (view.west - 105)) / (view.east - view.west),
    20 + (height - 45) * (z - (36 - view.north)) / (view.north - view.south)
  ];
}

export function mountCityMap(frame, destinations, onPick) {
  const canvas = frame.querySelector('canvas');
  const layer = frame.querySelector('.map-pins');
  let selected = null;

  function draw() {
    const { width, height } = frame.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const view = getView(selected);
    const point = (lat, lng) => project(lat, lng, view, width, height);
    const inView = city => city.lng >= view.west && city.lng <= view.east &&
      city.lat >= view.south && city.lat <= view.north;
    const context = canvas.getContext('2d');
    if (context) {
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.strokeStyle = '#42655a';
      context.fillStyle = '#a4c3b8';
      context.font = '11px system-ui, sans-serif';
      context.textAlign = 'center';
      context.lineWidth = 0.7;
      for (let longitude = Math.ceil(view.west / 5) * 5; longitude < view.east; longitude += 5) {
        const [x, top] = point(view.north, longitude);
        const [, bottom] = point(view.south, longitude);
        context.beginPath();
        context.moveTo(x, top);
        context.lineTo(x, bottom);
        context.stroke();
        context.fillText(Math.abs(longitude) + (longitude < 0 ? '°W' : '°E'), x, height - 10);
      }
      for (let latitude = Math.ceil(view.south / 5) * 5; latitude < view.north; latitude += 5) {
        const [left, y] = point(view.south, view.west);
        const [right] = point(view.south, view.east);
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(right, y);
        context.stroke();
        context.fillText(Math.abs(latitude) + (latitude < 0 ? '°S' : '°N'), 15, y - 3);
      }
      context.fillStyle = '#80a99a';
      for (const city of cities.filter(inView)) {
        const [x, y] = point(city.lat, city.lng);
        context.beginPath();
        context.arc(x, y, 1.35, 0, 2 * Math.PI);
        context.fill();
      }
    }

    const markers = [...destinations, ...(selected && !destinations.includes(selected) ? [selected] : [])];
    const active = document.activeElement?.dataset?.city;
    const buttons = markers.filter(inView).map(city => {
      const [x, y] = point(city.lat, city.lng);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'map-pin ' + (PLANNING_MARKERS[city.id] || 'right');
      button.dataset.city = city.id;
      button.setAttribute('aria-pressed', String(city === selected));
      button.style.left = x + 'px';
      button.style.top = y + 'px';
      button.textContent = city.name;
      button.addEventListener('click', () => onPick(city));
      return button;
    });
    layer.replaceChildren(...buttons);
    if (active) buttons.find(button => button.dataset.city === active)?.focus({ preventScroll: true });
  }

  new ResizeObserver(draw).observe(frame);
  return {
    select(city) {
      selected = city;
      draw();
    }
  };
}
