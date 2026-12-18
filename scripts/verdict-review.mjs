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
import { buildLabDirections, labCall } from './asset-direction-lab.mjs';

const ASSETS = [
  { key: 'gold', name: '黄金', ids: ['gold'] },
  // 2026-12-18 起白银从商品观察中剔除，不再产出方向判断；保留映射仅用于列出被排除的样本。
  { key: 'silver', name: '白银', ids: ['silver'], retired: true, retiredNote: 'COMEX 白银已于 2026-12-18 从商品观察中剔除，不再产出方向判断' },
  { key: 'oil', name: '原油', ids: ['brent', 'wti'] },
  // 2026-11-20 起不再纳入：股票有独立的日频仪表盘，宏观站不重复做方向判断。
  // 保留映射是为了在报告里显式列出「被排除的样本数」，而不是静默消失在分母里。
  { key: 'stocks', name: '股票', ids: ['sp500', 'ndx'], retired: true, retiredNote: '股票已有独立仪表盘日频观察，宏观站自 2026-11-20 起不再产出方向判断' },
  { key: 'bonds', name: '债券', ids: ['ust10', 'ust2'] },
  { key: 'usd', name: '美元', ids: ['dxy'] },
];
const ACTIVE = ASSETS.filter((a) => !a.retired);
const IDS = ACTIVE.map((a) => a.key);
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
  for (const asset of ACTIVE) {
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
 * buildVerdictReview(docs, { horizonDays })
 * docs: [{ date, snapshot }] 按日期升序；horizonDays: 验收窗口的自然日数（默认 7）。
 *
 * 为什么用「天」而不是「第 N 份快照」：快照是混合频率（周末周更 + 手动补跑 + 长缺口），
 * 按份数会让验收窗口从 1 天到 33 天不等，无法与周报的「较上一份快照」对齐。
 * 统一为 7 个自然日 = 一个周更周期。
 */
export function buildVerdictReview(docs, { horizonDays = 7 } = {}) {
  const proxies = selectProxies(docs);
  const samples = [];
  let prevCalls = {};        // 上一期各资产的判断，用于「延续上期」基准
  for (let i = 0; i < docs.length; i++) {
    const from = docs[i];
    // 验收点：从该快照起 >= horizonDays 天的第一份快照（不是「第 N 份」）
    const fromMs = Date.parse(from.date);
    let j = -1;
    for (let k = i + 1; k < docs.length; k++) {
      if (Date.parse(docs[k].date) - fromMs >= horizonDays * 86_400_000) { j = k; break; }
    }
    if (j < 0) continue; // 末端不足一个窗口的快照不参与评分
    const to = docs[j];
    const src = from.snapshot ?? from, dst = to.snapshot ?? to;
    const dirs = src.assetDirections;
    if (!dirs) continue;
    // 实验分支：用该快照及其之前的历史算宏观水平分位方向（不读生产版 assetDirections）
    const labDirs = buildLabDirections({ docs: docs.slice(0, i + 1) });
    const rows = [];
    for (const id of IDS) {
      const call = callOf(dirs[id]?.direction);
      if (call === 'neutral') continue;
      const proxyId = proxies[id];
      const prevSnapshotId = proxyId;
      if (!proxyId) continue; // 该资产没有任何可用标的：跳过并在覆盖率里体现
      const p0 = priceOf(src, proxyId), p1 = priceOf(dst, proxyId);
      if (p0 == null || p1 == null || p0 === 0) continue;
      const chgPct = (p1 / p0 - 1) * 100;
      // 平盘不计方向命中（审计 P0-4：旧逻辑把 0 涨跌算作看空命中）
      if (Math.abs(chgPct) < 1e-9) continue;
      // 债券是收益率口径：收益率下行代表债券价格上涨
      const up = id === 'bonds' ? chgPct < 0 : chgPct > 0;
      // 基准对照需要上一窗口的价格方向（价格动量）与上一窗口的判断（延续上期）
      const prevDoc = i > 0 ? docs[i - 1] : null;
      const prevSnap = prevDoc ? (prevDoc.snapshot ?? prevDoc) : null;
      const prevProxy = prevSnapshotId;
      const pp0 = prevSnap && prevProxy ? priceOf(prevSnap, prevProxy) : null;
      const pastUp = pp0 != null && p0 != null && pp0 !== 0 ? p0 > pp0 : null;
      rows.push({
        asset: id, name: NAMES[id] ?? id,
        call, callLabel: dirs[id]?.direction,
        changePct: Math.round(chgPct * 100) / 100,
        hit: call === 'bull' ? up : !up,
        // 实验分支 v2：同一窗口、同一验证标的，只换方向来源
        labCall: labCall(labDirs[id]?.direction),
        labHit: (() => {
          const lc = labCall(labDirs[id]?.direction);
          if (lc === 'neutral') return null; // 中性不计分，与生产版口径一致
          return lc === 'bull' ? up : !up;
        })(),
        labPercentile: labDirs[id]?.percentile ?? null,
        up,           // 事后实际方向：true=上涨（债券为收益率下行）
        pastUp,       // 上一窗口方向：用于价格动量基准
        callPrev: prevCalls[id] ?? null, // 上一期该资产的判断：用于「延续上期」基准
      });
    }
    // 记录本期判断，供下一个窗口做「延续上期」基准
    prevCalls = Object.fromEntries(rows.map((r) => [r.asset, r.call]));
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
  // 基准对照：仪表盘 vs 四个「不用判断」的策略
  //   alwaysBull / alwaysBear：每个窗口固定看多或看空
  //   persist：照抄上一期的判断（不看新数据）
  //   momentum：按上一窗口价格方向外推（过去涨就继续看涨）
  // 命中率必须与这些基准并列读，否则「58% 命中」无法说明是否优于随机。
  const rate = (h, t) => (t ? Math.round((h / t) * 1000) / 10 : null);
  const benchOf = (rows) => {
    const b = {
      bull: { hits: 0, total: 0 },
      bear: { hits: 0, total: 0 },
      persist: { hits: 0, total: 0 },
      momentum: { hits: 0, total: 0 },
    };
    for (const r of rows) {
      b.bull.total += 1; if (r.up) b.bull.hits += 1;
      b.bear.total += 1; if (!r.up) b.bear.hits += 1;
      if (r.callPrev) { b.persist.total += 1; if ((r.callPrev === 'bull') === r.up) b.persist.hits += 1; }
      if (r.pastUp != null) { b.momentum.total += 1; if ((r.pastUp === true) === r.up) b.momentum.hits += 1; }
    }
    return Object.fromEntries(Object.entries(b).map(([k, v]) => [k, { ...v, rate: rate(v.hits, v.total) }]));
  };
  const byAsset = {};
  for (const id of IDS) {
    const rows = samples.flatMap((s) => s.rows.filter((r) => r.asset === id));
    if (!rows.length) continue;
    const hits = rows.filter((r) => r.hit).length;
    const fav = rows.filter((r) => r.hit).map((r) => Math.abs(r.changePct));
    const adv = rows.filter((r) => !r.hit).map((r) => Math.abs(r.changePct));
    const avg = (list) => (list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 100) / 100 : null);
    const benchmarks = benchOf(rows);
    const bestBench = Math.max(...Object.values(benchmarks).map((x) => x.rate ?? -Infinity));
    const labRows = rows.filter((r) => r.labHit != null);
    const labHits = labRows.filter((r) => r.labHit).length;
    byAsset[id] = {
      name: NAMES[id], total: rows.length,
      hits,
      hitRate: rate(hits, rows.length),
      lab: { hits: labHits, total: labRows.length, rate: rate(labHits, labRows.length) },
      avgFavorable: avg(fav),
      avgAdverse: avg(adv),
      benchmarks,
      // 相对最好的「不用判断」策略的增量：正值才说明仪表盘提供了信息
      edgeVsBestBenchmark: rate(hits, rows.length) != null && Number.isFinite(bestBench)
        ? Math.round((rate(hits, rows.length) - bestBench) * 10) / 10
        : null,
    };
  }
  const gaps = samples
    .map((x) => Math.round((Date.parse(x.checkDate) - Date.parse(x.date)) / 86_400_000))
    .sort((a, b) => a - b);
  const medianGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : null;
  const allRows = samples.flatMap((s) => s.rows);
  const overallBench = benchOf(allRows);
  const judgedAssets = Object.keys(byAsset).length;
  return {
    proxies,
    horizonDays,
    horizonNote: `事后窗口 = 判断日后 ${horizonDays} 个自然日内的第一份快照（与周报的「较上一份快照」同一周期）`,
    samples,
    byAsset,
    summary: {
      samples: samples.length,
      hits,
      total,
      hitRate: rate(hits, total),
      lab: (() => {
        const labRows = allRows.filter((r) => r.labHit != null);
        const labHits = labRows.filter((r) => r.labHit).length;
        return { hits: labHits, total: labRows.length, rate: rate(labHits, labRows.length) };
      })(),
      benchmarks: overallBench,
      windowDays: { median: medianGap, min: gaps[0] ?? null, max: gaps[gaps.length - 1] ?? null },
      coverage: {
        judgedAssets,
        trackedAssets: IDS.length,
        retiredAssets: ASSETS.filter((a) => a.retired).map((a) => ({ key: a.key, name: a.name, note: a.retiredNote })),
      },
      note: "命中率需与四个基准并列读：若与固定看多/看空或动量接近，说明方向判断未提供额外信息。",
    },
  };
}
