import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPmiDerived, pmiNarrative } from '../scripts/cn-pmi-detail.mjs';

const detail = {
  period: '2026-10',
  manufacturing: {
    headline: 49.3, prevHeadline: 50.1,
    production: 49.8, newOrders: 49.4, newExportOrders: 48.7,
    rawInventory: 48.4, finishedInventory: 47.5,
    inputPrices: 56.8, outputPrices: 51.7,
    employment: 48.4, backlog: 44.1, purchases: 48.9,
    large: 50.2, medium: 48.4, small: 47.5,
  },
  nonManufacturing: { headline: 49.7, construction: 48.0, constructionNewOrders: 40.0, services: 50.0 },
};

test('supply-demand gap = new orders − production (negative = demand weaker)', () => {
  const d = buildPmiDerived(detail);
  assert.equal(d.gap, -0.4);
  assert.equal(d.gapRead, '需求弱于供给');
  assert.equal(d.headlineChange, -0.8);
});

test('price scissors = input − output prices, with the 5.1pct reading', () => {
  const d = buildPmiDerived(detail);
  assert.equal(d.priceScissors, 5.1);
  assert.match(d.priceScissorsRead, /传导不畅|利润受压/);
});

test('size spread = large − small, and flags divergence above 2pct', () => {
  const d = buildPmiDerived(detail);
  assert.equal(d.sizeSpread, 2.7);
  assert.match(d.sizeSpreadRead, /分化/);
});

test('below-50 subindices are enumerated rather than summarised away', () => {
  const d = buildPmiDerived(detail);
  assert.equal(d.below50.length, 8);
  for (const k of ['生产', '新订单', '新出口订单', '在手订单', '采购量']) {
    assert.ok(d.below50.includes(k), `${k} missing from below50: ${d.below50.join(',')}`);
  }
});

test('narrative quotes readings with periods and never forecasts', () => {
  const n = pmiNarrative(detail);
  assert.match(n, /49\.3/);
  assert.match(n, /剪刀差 5\.1/);
  assert.match(n, /40\.0/);
  assert.doesNotMatch(n, /预计|将会|有望/);
});

test('missing detail yields null instead of a fabricated reading', () => {
  assert.equal(buildPmiDerived(null), null);
  assert.equal(buildPmiDerived({}), null);
  assert.equal(pmiNarrative({}), null);
});
