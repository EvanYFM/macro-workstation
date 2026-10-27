// 历史判断检验（复盘闭环）：把每期「资产方向判定」与事后实际走势对照，算命中率。
//
// 口径纪律：
//   - 只给「有方向标签」的判断打分（偏多/偏空/中性偏多/中性偏空），纯「中性」不打分——
//     中性是「证据不一致」，不是预测；
//   - 债券用收益率：收益率下行 = 债券价格上涨，方向要取反；
//   - 事后窗口用「N 份快照之后」而不是自然日，因为快照本身不是逐日连续的；
//   - 样本不足时如实返回 0 样本，不拼凑。

const IDS = ['gold', 'silver', 'oil', 'stocks', 'bonds', 'usd'];
const NAMES = { gold: '黄金', silver: '白银', oil: '原油', stocks: '股票', bonds: '债券', usd: '美元' };

function itemsOf(snap) {
  return [
    ...(snap?.indicators ?? []),
    ...(snap?.marketGroups ?? []).flatMap((g) => g.instruments ?? []),
  ];
}

export function priceOf(snap, id) {
  const item = itemsOf(snap).find((x) => x.id === id);
  return item && Number.isFinite(item.value) ? item.value : null;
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
      const p0 = priceOf(src, id), p1 = priceOf(dst, id);
      if (p0 == null || p1 == null || p0 === 0) continue;
      const chgPct = (p1 / p0 - 1) * 100;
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
