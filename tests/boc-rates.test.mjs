// 加拿大央行官方日频利率（Valet API）解析测试。
// 用固定观测数组，不发网络请求：线上取数失败时管线退回 FRED，这里只保证解析与容错语义。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchBocRates, lastObservation } from '../scripts/boc-rates.mjs';

const target = {
  observations: [
    { d: '2026-11-12', V39079: { v: '2.50' } },
    { d: '2026-11-10', V39079: { v: '2.50' } },
    { d: '2026-11-09', V39079: { v: '2.25' } },
  ],
};
const bank = { observations: [{ d: '2026-11-12', V39078: { v: '2.75' } }] };

test('lastObservation 不依赖返回顺序，且过滤空值行', () => {
  const shuffled = {
    observations: [
      { d: '2026-11-09', V39079: { v: '2.25' } },
      { d: '2026-11-12', V39079: { v: '2.50' } },
      { d: '2026-11-13', V39079: { v: '' } },
    ],
  };
  assert.deepEqual(lastObservation(shuffled, 'V39079'), { date: '2026-11-12', value: 2.5 });
  assert.throws(() => lastObservation({ observations: [] }, 'V39079'), /no usable observations/);
});

test('同时取政策利率与银行利率，日期与源标签一致', async () => {
  const fetchJson = async (url) => (url.includes('V39079') ? target : bank);
  const r = await fetchBocRates(fetchJson);
  assert.equal(r.value, 2.5);
  assert.equal(r.date, '2026-11-12');
  assert.equal(r.cadence, 'daily');
  assert.equal(r.provider, 'Bank of Canada Valet');
  assert.equal(r.bankRate.value, 2.75);
  assert.match(r.source.label, /Bank of Canada Valet/);
});

test('银行利率序列不可用时不拖垮政策利率', async () => {
  const fetchJson = async (url) => {
    if (url.includes('V39079')) return target;
    throw new Error('V39078 unavailable');
  };
  const r = await fetchBocRates(fetchJson);
  assert.equal(r.value, 2.5);
  assert.equal(r.bankRate, null);
});

test('政策利率序列为空时抛错，让管线退回 FRED 而不是写 0', async () => {
  const fetchJson = async () => ({ observations: [] });
  await assert.rejects(() => fetchBocRates(fetchJson), /no usable observations/);
});
