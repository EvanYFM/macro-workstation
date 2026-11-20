// 历史判断检验（复盘闭环）：把每期「资产方向判定」与事后实际走势对照，算命中率。
//
// 口径纪律：
//   - 只给「有方向标签」的判断打分（偏多/偏空/中性偏多/中性偏空），纯「中性」不打分——
//     中性是「证据不一致」，不是预测；
//   - 债券用收益率：收益率下行 = 债券价格上涨，方向要取反；
//   - 事后窗口用「N 份快照之后」而不是自然日，因为快照本身不是逐日连续的；
//   - 样本不足时如实返回 0 样本，不拼凑。

// 判断对象（assetDirections 的键）→ 验证标的（快照里真实存在的行情 ID）。
// 2026-11-19 审计 P0-4：旧实现直接用 oil/stocks/bonds/usd 去快照里找价格，而这四个 ID 并不存在
// （实际是 brent/sp500/ust10/dxy），匹配不到就整条跳过 —— 结果 14 个有效判断里 13 个是白银、1 个黄金。
const ASSETS = [
  { key: 'gold', name: '黄金', ids: ['gold'] },
  { key: 'silver', name: '白银', ids: ['silver'] },
  { key: 'oil', name: '原油', ids: ['brent', 'wti'] },
  { key: 'stocks', name: '股票', ids: ['sp500', 'ndx'] },
  { key: 'bonds', name: '债券', ids: ['ust10', 'ust2'] },
  { key: 'usd', name: '美元', ids: ['dxy'] },
];
const IDS = ASSETS.map((a) => a.key);
const NAMES = Object.fromEntries(ASSETS.map((a) => [a.key, a.name]));

function itemsOf(snap) {
  return [
    ...(snap?.indicators ?? []),
    ...(snap?.marketGroups ?? []).flatMap((g) => g.instruments ?? []),
  ];
}

/** 按快照里的真实 ID 精确取价；不做跨标的 fallback（否则会拿 sp500 与 ndx 相除得出 -74%） */
export function priceOf(snap, snapshotId) {
  const item = itemsOf(snap).find((x) => x.id === snapshotId);
  return item && Number.isFinite(item.value) ? item.value : null;
}

/**
 * 为每个资产选定本次复盘全期固定的验证标的：
 * 取在最多快照中都存在的那一个候选，避免同一份报告里混用不同标的。
 * 返回 { key: snapshotId }。
 */
export function selectProxies(docs) {
  const snaps = docs.map((d) => d.snapshot ?? d);
  const out = {};
  for (const asset of ASSETS) {
    let best = null;
    for (const cid of asset.ids) {
      const n = snaps.filter((sn) => itemsOf(sn).some((x) => x.id === cid && Number.isFinite(x.value))).length;
      if (n > 0 && (!best || n > best.n)) best = { id: cid, n };
    }
    out[asset.key] = best ? best.id : null;
  }
  return out;
}

/** 把方向标签归为 看多 / 看空 / 中性（中性不计分）。 */
export function callOf(direction) {
  const d = String(direction ?? '');
  if (/偏多/.test(d) && !/偏空/.test(d)) return 'bull';
  if (/偏空/.test(d)) return 'bear';
  return 'neutral';
}

/**
 * buildVerdictReview(docs, { horizon })
 * docs: [{ date, snapshot }] 按日期升序；horizon: 事后看第 N 份快照（默认 5）。
 */
export function buildVerdictReview(docs, { horizon = 5 } = {}) {
  const proxies = selectProxies(docs);
  const samples = [];
  for (let i = 0; i + horizon < docs.length; i++) {
    const from = docs[i], to = docs[i + horizon];
    const src = from.snapshot ?? from, dst = to.snapshot ?? to;
    const dirs = src.assetDirections;
    if (!dirs) continue;
    const rows = [];
    for (const id of IDS) {
      const call = callOf(dirs[id]?.direction);
      if (call === 'neutral') continue;
      const proxyId = proxies[id];
      if (!proxyId) continue; // 该资产没有任何可用标的：跳过并在覆盖率里体现
      const p0 = priceOf(src, proxyId), p1 = priceOf(dst, proxyId);
      if (p0 == null || p1 == null || p0 === 0) continue;
      const chgPct = (p1 / p0 - 1) * 100;
      // 平盘不计方向命中（审计 P0-4：旧逻辑把 0 涨跌算作看空命中）
      if (Math.abs(chgPct) < 1e-9) continue;
      // 债券是收益率口径：收益率下行代表债券价格上涨
      const up = id === 'bonds' ? chgPct < 0 : chgPct > 0;
      rows.push({
        asset: id, name: NAMES[id] ?? id,
        call, callLabel: dirs[id]?.direction,
        changePct: Math.round(chgPct * 100) / 100,
        hit: call === 'bull' ? up : !up,
      });
    }
    if (!rows.length) continue;
    samples.push({
      date: from.date,
      checkDate: to.date,
      rows,
      hits: rows.filter((r) => r.hit).length,
      total: rows.length,
    });
  }
  const hits = samples.reduce((s, x) => s + x.hits, 0);
  const total = samples.reduce((s, x) => s + x.total, 0);
  const byAsset = {};
  for (const id of IDS) {
    const rows = samples.flatMap((s) => s.rows.filter((r) => r.asset === id));
    if (!rows.length) continue;
    byAsset[id] = {
      name: NAMES[id], total: rows.length,
      hits: rows.filter((r) => r.hit).length,
      hitRate: Math.round((rows.filter((r) => r.hit).length / rows.length) * 1000) / 10,
    };
  }
  return {
    proxies,
    horizon,
    horizonNote: `事后窗口 = 第 ${horizon} 份快照（快照非逐日连续，不用自然日）`,
    samples,
    byAsset,
    summary: {
      samples: samples.length,
      hits,
      total,
      hitRate: total ? Math.round((hits / total) * 1000) / 10 : null,
    },
  };
}
