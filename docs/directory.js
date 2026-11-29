import { cityById } from './lib/catalog.js';
import { mountCitySearch } from './lib/city-search.js';

mountCitySearch({
  lookup: document.querySelector('.city-lookup'),
  destinations: ['chengdu', 'hangzhou', 'beijing', 'shanghai', 'xian', 'chongqing'].map(cityById)
});
