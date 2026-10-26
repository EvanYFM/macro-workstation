// 10Y 利率三分解（Fisher 恒等 + 期限溢价分层）。纯函数，管线与测试共用。
//
// 口径纪律（重要）：
// 1. 名义 = 实际(TIPS) + 通胀预期(BEI) 是**近似恒等**：DGS10 − DFII10 − T10YIE 日频通常落在 ±5bp 内，
//    差值写进 identityGap 暴露，不四舍五入抹掉。
// 2. 「实际利率 = 未来定价 + 期限溢价」这一层只有**名义口径**的模型估计（Kim-Wright THREEFYTP10）。
//    实际利率的期限溢价需要 TIPS 专用模型，本站不虚构——只给名义口径，并标注不可混用。
// 3. 期限溢价三因子（政策不确定性/债务供给/机构行为）没有可加的恒等式，只做代理观察，
//    每项标 proxy:true，未接入的来源显式 null。

const DAY_MS = 86_400_000;
const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
const okNum = (x) => typeof x === "number" && Number.isFinite(x);

/** 取 <= targetDate 的最近观测（日频序列有周末/假期空档，不能用精确相等匹配）。 */
function latestAtOrBefore(series, targetDate) {
  const rows = series?.rows ?? [];
  let best = null;
  for (const row of rows) {
    if (row.date <= targetDate) best = row;
    else break;
  }
  return best;
}

/**
 * 归因规则（显式阈值，可审计）：
 * 名义变化 = 实际变化 + 通胀预期变化（bp）。两条边的相对大小决定「谁在驱动」。
 * NOISE_BP 以下视为噪音；DOMINANCE 倍数决定「单边主导」。
 */
export const ATTRIBUTION = {
  NOISE_BP: 5,
  DOMINANCE: 1.5,
  labels: {
    real: "实际利率主导",
    bei: "通胀预期主导",
    both: "双驱动（实际与预期同向）",
    offset: "相互抵消（结构在换手）",
    noise: "变化有限（噪音区）",
  },
  /** 每种驱动对资产的含义：只写传导方向，不写交易建议。 */
  meaning: {
    real: "贴现率在变：实际利率上行压制黄金、成长股与长久期资产；下行反之。",
    bei: "通胀补偿在变：预期上行利好实物资产与黄金对冲需求，名义债承压；下行反之。",
    both: "实际与预期同向，名义利率的变动被两条腿放大，久期风险最集中。",
    offset: "名义利率看似平静，但两条腿在换手——结构变化往往先于方向变化。",
    noise: "两腿变化都在阈值内，名义利率的日间波动不足以支撑方向判断。",
  },
};

export function attributeMove({ realBp, beiBp, noiseBp = ATTRIBUTION.NOISE_BP, dominance = ATTRIBUTION.DOMINANCE }) {
  const verdict = (driver, detail) => ({ driver, driverLabel: ATTRIBUTION.labels[driver], detail });
  const r = okNum(realBp) ? realBp : null;
  const b = okNum(beiBp) ? beiBp : null;
  if (r === null || b === null) return verdict("noise", "分项缺失，不做归因");
  const ar = Math.abs(r), ab = Math.abs(b);
  if (ar < noiseBp && ab < noiseBp) return verdict("noise", "两腿变化均在噪音阈值内");
  const sameSign = Math.sign(r) === Math.sign(b) && r !== 0 && b !== 0;
  if (sameSign && ar >= noiseBp && ab >= noiseBp) return verdict("both", "实际与通胀预期同向且都越过阈值");
  if (ar >= ab * dominance && ar >= noiseBp) return verdict("real", "实际利率贡献占优");
  if (ab >= ar * dominance && ab >= noiseBp) return verdict("bei", "通胀预期贡献占优");
  if (!sameSign && r !== 0 && b !== 0) return verdict("offset", "两条腿方向相反");
  return verdict("noise", "两条腿贡献接近，未形成单边主导");
}

/**
 * buildRealRateDecomp({ nominal, real, bei, termPremium })
 * 入参是 FRED 风格 { rows:[{date,value}], value?, date? }，缺任一序列返回 null（不虚构分解）。
 */
export function buildRealRateDecomp({ nominal, real, bei, termPremium, move, tga, reserves, tic, auction } = {}) {
  if (!nominal?.rows?.length || !real?.rows?.length || !bei?.rows?.length) return null;
  const base = nominal.rows.at(-1).date;
  const at = (s, date) => {
    const row = latestAtOrBefore(s, date);
    return row && row.date === date ? row.value : null;
  };
  const level = { nominal: at(nominal, base), real: at(real, base), bei: at(bei, base) };
  if (!okNum(level.nominal) || !okNum(level.real) || !okNum(level.bei)) return null;

  const bp = (v) => (okNum(v) ? v * 100 : null); // 百分点 → bp
  const windows = [
    { id: "d1", name: "日", days: 1 },
    { id: "d5", name: "周", days: 5 },
    { id: "d21", name: "月", days: 21 },
  ];
  const rows = [
    { id: "nominal", name: "10Y 名义利率", level: level.nominal },
    { id: "real", name: "10Y 实际利率（TIPS）", level: level.real },
    { id: "bei", name: "10Y 通胀预期（BEI）", level: level.bei },
  ];
  for (const w of windows) {
    const target = isoDay(Date.parse(base + "T00:00:00Z") - w.days * DAY_MS);
    for (const row of rows) {
      const src = row.id === "nominal" ? nominal : row.id === "real" ? real : bei;
      const prior = latestAtOrBefore(src, target);
      // 差值只在该序列确实覆盖到窗口时才算；否则 null（不是 0）
      row[w.id] = prior && prior.date <= target ? bp(row.level - prior.value) : null;
      row[w.id + "From"] = prior?.date ?? null;
    }
  }

  // 恒等校验：名义 − 实际 − BEI（bp）。>5bp 说明三序列不是同日或口径异常，必须暴露
  const identityGapBp = bp(level.nominal - level.real - level.bei);

  const attribution = {};
  for (const w of windows) {
    const r = rows[1][w.id], b = rows[2][w.id];
    const a = attributeMove({ realBp: r, beiBp: b });
    attribution[w.id] = {
      realBp: r, beiBp: b,
      nominalBp: rows[0][w.id],
      driver: a.driver,
      driverLabel: a.driverLabel,
      meaning: ATTRIBUTION.meaning[a.driver],
      detail: a.detail,
    };
  }

  // 第二层：名义 = 隐含预期短率 + 名义期限溢价（KW 模型）。实际利率的期限溢价无免费口径，不合成
  const tpRow = termPremium?.rows ? latestAtOrBefore(termPremium, base) : null;
  const tpLevel = okNum(tpRow?.value) ? tpRow.value : null;
  const termPremiumLayer = tpLevel == null ? null : {
    level: tpLevel,
    date: tpRow.date,
    model: "Kim-Wright 10Y 零息债期限溢价（FRED THREEFYTP10）",
    impliedExpectedShort: level.nominal - tpLevel,
    impliedExpectedShortBp: bp(level.nominal - tpLevel),
    note: "名义口径：期限溢价衡量持有久期的额外补偿，隐含短率为「名义 − 期限溢价」。这是模型分解，不是恒等式；实际利率的期限溢价需 TIPS 专用模型，本站不代算。",
  };

  // 第三层：三因子代理（无恒等式，只观察；缺的来源显示 null）
  const n = (x) => (okNum(x) ? x : null);
  const proxies = [
    { factor: "政策不确定性", proxy: "MOVE 利率隐含波动", value: n(move?.value), unit: "", date: move?.date ?? null,
      note: "波动率高说明市场对政策路径分歧大，久期要求更高补偿。以 MOVE 代理，不是不确定性的官方度量。" },
    { factor: "债务供给", proxy: "TGA 财政账户余额", value: n(tga?.value), unit: "bn", date: tga?.date ?? null,
      note: "TGA 回补吸走银行准备金，等价于向市场投放更多久期；需与拍卖承接一起读。" },
    { factor: "债务供给", proxy: "长债拍卖承接（10Y/30Y）", value: auction?.value ?? null, unit: "", date: auction?.date ?? null, text: auction?.displayValue ?? null,
      note: "间接投标占比与尾部利差反映承接质量；数据未接入时留空。" },
    { factor: "机构行为", proxy: "银行准备金", value: n(reserves?.value), unit: "tn", date: reserves?.date ?? null,
      note: "准备金收缩限制银行承接能力，是期限溢价的机构侧约束。" },
    { factor: "机构行为", proxy: "TIC 跨境持仓", value: null, unit: "", date: null, text: tic?.displayValue ?? null,
      note: "外资持仓变化是长端需求的慢变量；来源为月度且常缺失，缺时留空不外推。" },
  ];

  return {
    asOf: base,
    level,
    rows,
    windows,
    identityGapBp,
    identityOk: okNum(identityGapBp) && Math.abs(identityGapBp) <= 5,
    attribution,
    termPremium: termPremiumLayer,
    proxies,
  };
}
