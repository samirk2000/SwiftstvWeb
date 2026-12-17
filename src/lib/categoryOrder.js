// Category ("carpeta") order for a Mexican audience: sports first (Mexico /
// Latino sports ahead of foreign ones), then Mexican channels, then the rest
// in the panel's order, adult categories always last. Client side only.
import { isAdultCategory } from './adult.js';

const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

const SPORTS = /(DEPORT|SPORT|LIGA ?MX|ESPN|TUDN|FOX ?(SPORTS|DEPORTES)|FUTBOL|SOCCER|\bPPV\b|EVENTO|PAY ?PER ?VIEW|\bNFL\b|\bNBA\b|\bMLB\b|\bNHL\b|BOX|BEISBOL|BASEBALL|LUCHA|WWE|UFC|\bMLS\b|FORMULA|RACING|OLIMP)/;
const MEXICO_SPORTS = /(MEXIC|\bMX\b|LATINO|EVENTOS DEPORTIVOS|LIGA ?MX|TUDN|AZTECA|TELEVISA|PREMIUM|\bPPV\b)/;
const FOREIGN = /(\bUSA\b|ESTADOS UNIDOS|ESPANA|SPAIN|ARGENTINA|COLOMBIA|BRASIL|BRAZIL|INGLES|ENGLISH|UK\b)/;
const MEXICO = /(MEXIC|\bMX\b|LOCALES|NACIONAL)/;

/** 0 sports MX/Latino, 1 other sports, 2 Mexico channels, 3 rest, 9 adult. */
export function liveCategoryRank(name) {
  const n = norm(name);
  if (isAdultCategory(name)) return 9;
  if (SPORTS.test(n)) return MEXICO_SPORTS.test(n) && !FOREIGN.test(n) ? 0 : 1;
  if (MEXICO.test(n) && !FOREIGN.test(n)) return 2;
  return 3;
}

function stableBy(list, rankOf) {
  return (list || [])
    .map((c, i) => ({ c, i, r: rankOf(c?.category_name || '') }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.c);
}

export function orderLiveCategories(list) {
  return stableBy(list, liveCategoryRank);
}

// Movies / series: Spanish / Latino / Mexican folders first (after the panel's
// leading folders only if they are not foreign), English/foreign later.
const SPANISH = /(LATINO|LATIN|ESPANOL|CASTELLANO|MEXICAN|MEXICO|DOBLAD|TELENOVELA|NOVELA)/;
const ENGLISH = /(ENGLISH|INGLES|\bUSA\b|SUBTITULAD)/;

export function vodCategoryRank(name) {
  const n = norm(name);
  if (isAdultCategory(name)) return 9;
  if (SPANISH.test(n) && !ENGLISH.test(n)) return 0;
  return 1;
}

/** Movies/series: panel order kept, but Spanish/Latino folders move up. */
export function orderVodCategories(list) {
  return stableBy(list, vodCategoryRank);
}
