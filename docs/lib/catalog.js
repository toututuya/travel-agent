import { cities } from '../data/cities.js';

export { cities };
const byId = new Map(cities.map(city => [city.id, city]));

export function cityById(id) {
  return byId.get(id) ?? null;
}

// Retains QingTu v1's name/romanization matching and uses the snapshot's slug field.
export function findCities(input) {
  const query = input.normalize('NFKC').trim().toLowerCase().replace(/市$/, '');
  if (!query) return [];

  const latin = query.replace(/[\s'-]/g, '');
  const rank = city => {
    if (city.name === query || city.id === latin) return 0;
    if (city.name.startsWith(query) || (latin && city.id.startsWith(latin))) return 1;
    return 2;
  };

  return cities
    .filter(city => city.name.includes(query) || (latin && city.id.includes(latin)))
    .sort((left, right) => rank(left) - rank(right));
}
