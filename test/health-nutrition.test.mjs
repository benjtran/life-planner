import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const window = {};
runInNewContext(readFileSync(new URL('../public/health-nutrition.js', import.meta.url), 'utf8'), {window});
const {summarize} = window.DaymarkHealthNutrition;

test('weekly calorie balance uses matching days and skips exclusions', () => {
  const dates = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'];
  const records = new Map([
    ['2026-12-06', {caloriesLogged: 4500, caloriesBurned: 2300}],
    ['2026-12-07', {caloriesLogged: 2500, caloriesBurned: 2250}],
    ['2026-12-08', {caloriesLogged: 1650, caloriesBurned: 2100}],
    ['2026-12-09', {caloriesBurned: 1850}],
    ['2026-12-10', {caloriesLogged: 1800, caloriesBurned: 1990}],
  ]);
  const initial = summarize(dates, records, {});
  assert.equal(initial.logged - initial.burned, -390);
  assert.equal(initial.pairedDays, 3);
  const custom = summarize(dates, records, {'2026-12-08': {excluded: true}});
  assert.equal(custom.logged, 4300);
  assert.equal(custom.burned, 4240);
  assert.equal(custom.pairedDays, 2);
  assert.equal(custom.excluded, 1);
});

test('reported zero calories count as data while missing values do not', () => {
  const dates = ['2026-12-07', '2026-12-08'];
  const records = new Map([
    ['2026-12-07', {caloriesLogged: 0, caloriesBurned: 1700}],
    ['2026-12-08', {caloriesLogged: 2100}],
  ]);
  const result = summarize(dates, records, {});
  assert.equal(result.pairedDays, 1);
  assert.equal(result.logged, 0);
  assert.equal(result.burned, 1700);
});
