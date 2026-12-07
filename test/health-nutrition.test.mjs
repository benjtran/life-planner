import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const window = {};
runInNewContext(readFileSync(new URL('../public/health-nutrition.js', import.meta.url), 'utf8'), {window});
const {summarize} = window.DaymarkHealthNutrition;

test('weekly calorie balance uses matching days and exclusions also remove protein', () => {
  const dates = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'];
  const records = new Map([
    ['2026-12-06', {caloriesLogged: 4500, caloriesBurned: 2300, proteinGrams: 123}],
    ['2026-12-07', {caloriesLogged: 2500, caloriesBurned: 2250, proteinGrams: 90}],
    ['2026-12-08', {caloriesLogged: 1650, caloriesBurned: 2100, proteinGrams: 80}],
    ['2026-12-09', {caloriesBurned: 1850, proteinGrams: 120}],
    ['2026-12-10', {caloriesLogged: 1800, caloriesBurned: 1990}],
  ]);
  const initial = summarize(dates, records, {});
  assert.equal(initial.logged - initial.burned, -390);
  assert.equal(initial.pairedDays, 3);
  assert.equal(initial.protein, 290);
  const custom = summarize(dates, records, {
    '2026-12-07': {proteinGrams: 200},
    '2026-12-08': {excluded: true, proteinGrams: 220},
    '2026-12-10': {proteinGrams: 112.5},
  });
  assert.equal(custom.logged, 4300);
  assert.equal(custom.burned, 4240);
  assert.equal(custom.pairedDays, 2);
  assert.equal(custom.protein, 322.5);
  assert.equal(custom.proteinDays, 3);
  assert.equal(custom.excluded, 1);
});

test('reported zeroes count as data while missing calories and protein do not', () => {
  const dates = ['2026-12-07', '2026-12-08'];
  const records = new Map([
    ['2026-12-07', {caloriesLogged: 0, caloriesBurned: 1700, proteinGrams: 0}],
    ['2026-12-08', {caloriesLogged: 2100}],
  ]);
  const result = summarize(dates, records, {});
  assert.equal(result.pairedDays, 1);
  assert.equal(result.proteinDays, 1);
  assert.equal(result.logged, 0);
  assert.equal(result.burned, 1700);
  assert.equal(result.protein, 0);
});
