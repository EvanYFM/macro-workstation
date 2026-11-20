// P1-6 六变量合成层：把底层指标合成 score ∈ {-2,-1,0,+1,+2}（-2=最紧/最不利于风险资产 … +2=最松）。
// 阈值表显式可审计，不用模板拼接；每一项指标贡献都写进 reason，便于人工复核推导。
// 纯函数模块：update-daily-data / update-low-frequency-data 写 snapshot.scorecard，测试直接 import。
// 标度统一为「紧→松」：政策/利率类紧为负；信用利差走阔=紧=负；通胀上行=紧=负。

export const SCORECARD_SCALE = {
  min: -2,
  max: 2,
  labels: { "-2": "很紧", "-1": "偏紧", "0": "中性", "1": "偏松", "2": "很松" },
  note: "score 为紧→松标度：-2 最紧/最不利于风险资产，+2 最松。每维度取证据分值的加权平均后「半数远离零」取整，推导链在 evidence/reason 里逐步可审。confidence ∈ 高/中/低，证据缺失时降低并写明缺口。",
};

const ROUND = (x) => Math.round(x * 100) / 100 + 0; // +0 normalizes -0 to 0 for strict-equal tests
const okNum = (x) => typeof x === "number" && Number.isFinite(x);
const clamp2 = (x) => Math.max(-2, Math.min(2, x));

// 从 macroPulse metric 提取数值。cpi/pce 的 details.yoy = [headline, core]；
// 其余 metric 取 .value，缺失返回 null（不虚构）。
function metricValue(metrics, id, pick) {
  const m = (metrics || []).find((x) => x.id === id);
  if (!m) return null;
  if (pick === "coreYoy") return okNum(m.details?.yoy?.[1]) ? m.details.yoy[1] : null;
  if (pick === "core3m") return okNum(m.details?.core3mAnnualized) ? m.details.core3mAnnualized : null;
  if (pick === "sahm") {
    // pair 模式 displayValue = "失业率 / Sahm"；Sahm 触发为 ≥0.50，未触发值 <0.5。
    const s = Number(String(m.displayValue ?? "").split("/")[1]);
    return Number.isFinite(s) ? s : null;
  }
  return okNum(m.value) ? m.value : (() => {
    // value 缺失时从 displayValue 解析首个数值（gdpnow 等只写 displayValue 的行），
    // 解析失败返回 null，绝不虚构。
    const match = String(m.displayValue ?? "").match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : null;
  })();
}

/**
 * 一段（dimension）合成：inputs 为已解析的数值或 null；bands 为阈值表。
 * bands: [{ id, label, value, unit, neutral, bands:[{min,max,score,note}] , missingNote? }]
 * 返回 { score, confidence, reason, evidence:[{label,value,unit,score,note}] }
 */
export function synthDimension({ id, name, question, theme, inputs, weights, measuredAs }) {
  const evidence = [];
  let sum = 0, wsum = 0, missing = 0;
  for (const inp of inputs) {
    const { label, value, unit = "", bands, weight = 1, missingNote = "缺失，不计入" } = inp;
    if (!okNum(value)) {
      evidence.push({ label, value: null, unit, score: null, note: missingNote });
      missing += 1;
      continue;
    }
    const band = bands.find((b) => value >= b.min && value < b.max) ?? bands.at(-1);
    evidence.push({ label, value: ROUND(value), unit, score: band.score, note: band.note });
    sum += band.score * weight;
    wsum += weight;
  }
  const raw = wsum > 0 ? sum / wsum : 0;
  // 分值四舍五入到 {-2..+2}，采用「半数远离零」而非 Math.round 的「半数向 +∞」：
  // (-1 + 0)/2 = -0.5 必须落 -1（偏紧），否则「实际利率偏高」的证据会被渲染成 0「中性」，
  // 与 C2 那类「中性当缺省」的缺陷同型。+0 消除 -0。
  const score = clamp2(Math.sign(raw) * Math.round(Math.abs(raw))) + 0;
  const total = inputs.length;
  let confidence = "高";
  if (missing > 0 && missing < total) confidence = "中";
  if (missing === total || total === 0) confidence = "低";
  const reason = evidence
    .map((e) => (e.value === null ? `${e.label}缺失` : `${e.label} ${e.value}${e.unit} → ${e.score > 0 ? "+" : ""}${e.score}`))
    .join("；");
  return {
    id,
    name,
    question,
    theme,
    // 测量边界：说明这一维「测什么、不测什么」，避免名字比证据走得远（审计 P1-5）
    measuredAs: measuredAs ?? null,
    score,
    label: SCORECARD_SCALE.labels[String(score)],
    confidence,
    reason: reason || "无可用水位证据",
    evidence,
    missingCount: missing,
  };
}

// ---- 各维度阈值表（可审计；数值为「紧→松」标度上的证据）----

// 1. 实际贴现率（capacity，原「长期生产能力」）：真实利率水平 + 通胀预期锚定。
//    真实利率高=资本回报要求高=紧；但长期生产能力主题关注的是「潜在供给/生产率」，
//    此处用 TIPS（真实贴现率）与盈亏平衡通胀（预期锚）双证据：TIPS 高=紧，通胀预期失锚=紧。
export function scoreCapacity({ tips10, breakeven10 }) {
  return synthDimension({
    id: "capacity",
    // 审计 P1-5：这一维只测「贴现环境」，测不出长期产能（生产率的来源是生产率、劳动供给与资本形成）。
    // 与其留一个名不副实的名字，不如改名并把测量边界写在维度上；产能侧未接入，不用替代指标充数。
    name: "实际贴现率",
    measuredAs: "10Y 实际利率 + 10Y 盈亏平衡通胀。只回答「真实贴现率在什么水平」，不回答产能与生产率；后者需生产率、劳动供给与资本形成，站内未接入。",
    question: "经济的长期供给上限在哪里？",
    theme: "capacity",
    inputs: [
      {
        label: "10Y TIPS 实际利率",
        value: tips10,
        unit: "%",
        bands: [
          { min: -Infinity, max: 1.0, score: 2, note: "实际利率极低，资本约束宽松" },
          { min: 1.0, max: 2.0, score: 1, note: "实际利率偏低" },
          { min: 2.0, max: 2.5, score: 0, note: "实际利率中性区间" },
          { min: 2.5, max: 3.2, score: -1, note: "实际利率偏高，贴现压力上升" },
          { min: 3.2, max: Infinity, score: -2, note: "实际利率很高，资本回报门槛高" },
        ],
      },
      {
        label: "10Y 盈亏平衡通胀",
        value: breakeven10,
        unit: "%",
        bands: [
          { min: -Infinity, max: 1.8, score: 1, note: "通胀预期偏低，锚定良好" },
          { min: 1.8, max: 2.5, score: 0, note: "通胀预期锚定区间" },
          { min: 2.5, max: 3.0, score: -1, note: "通胀预期偏高" },
          { min: 3.0, max: Infinity, score: -2, note: "通胀预期有失锚风险" },
        ],
      },
    ],
  });
}

// 2. 实体经济循环（real）：增长动能。GDPNow + 实际消费环比 + 制造业 PMI。
export function scoreReal({ gdpnow, realConsumptionMom, mfgPmi }) {
  return synthDimension({
    id: "real",
    name: "实体经济循环",
    measuredAs: "GDPNow + 实际消费月环比 + 地区联储制造业景气。回答「支出与生产在扩张还是收缩」，不含就业与价格。",
    question: "谁在增加支出，资金从哪里来？",
    theme: "real",
    inputs: [
      {
        label: "GDPNow 年化预测",
        value: gdpnow,
        unit: "%",
        bands: [
          { min: -Infinity, max: 0, score: -2, note: "增长收缩" },
          { min: 0, max: 1.5, score: -1, note: "增长偏弱" },
          { min: 1.5, max: 2.5, score: 0, note: "增长接近潜在水平" },
          { min: 2.5, max: 4.0, score: 1, note: "增长偏强" },
          { min: 4.0, max: Infinity, score: 2, note: "增长过热" },
        ],
      },
      {
        label: "实际消费月环比",
        value: realConsumptionMom,
        unit: "%",
        bands: [
          { min: -Infinity, max: -0.2, score: -2, note: "消费收缩" },
          { min: -0.2, max: 0.1, score: -1, note: "消费近乎停滞" },
          { min: 0.1, max: 0.4, score: 0, note: "消费温和" },
          { min: 0.4, max: 0.8, score: 1, note: "消费稳健" },
          { min: 0.8, max: Infinity, score: 2, note: "消费强劲" },
        ],
      },
      {
        // 输入是纽约联储 + 费城联储的制造业景气扩散指数均值，不是全国 ISM/S&P PMI。
        // 扩散指数的中点（荣枯线）是 0，不是 50 —— 用 ISM 标度会把 23.2 判成「明显收缩」，
        // 方向完全相反（2026-11-19 审计 P0-1）。这里按 0 为中点重定分档。
        label: "地区联储制造业景气（0 为荣枯线）",
        value: mfgPmi,
        unit: "",
        bands: [
          { min: -Infinity, max: -20, score: -2, note: "地区调查显著收缩" },
          { min: -20, max: -5, score: -1, note: "地区调查温和收缩" },
          { min: -5, max: 5, score: 0, note: "地区调查接近荣枯线" },
          { min: 5, max: 20, score: 1, note: "地区调查扩张" },
          { min: 20, max: Infinity, score: 2, note: "地区调查显著扩张" },
        ],
      },
    ],
  });
}

// 3. 增长就业通胀三角（triangle）：就业松紧 + 通胀压力（反向标度）。
export function scoreTriangle({ nfp, unemployment, sahm, initialClaims4w, core3mAnnualized }) {
  return synthDimension({
    id: "triangle",
    name: "增长就业通胀",
    measuredAs: "非农、失业率、Sahm 规则、初请、核心通胀 3M 年化。是「三角背离」的粗略合成，不是增长预测模型。",
    question: "增长、就业和通胀的组合如何变化？",
    theme: "triangle",
    inputs: [
      {
        label: "非农新增",
        value: nfp,
        unit: "K",
        bands: [
          { min: -Infinity, max: 0, score: -2, note: "就业净流失" },
          { min: 0, max: 50, score: -1, note: "招聘明显降温" },
          { min: 50, max: 150, score: 0, note: "招聘温和" },
          { min: 150, max: 250, score: 1, note: "招聘稳健" },
          { min: 250, max: Infinity, score: 2, note: "招聘强劲" },
        ],
      },
      {
        label: "失业率",
        value: unemployment,
        unit: "%",
        bands: [
          { min: -Infinity, max: 3.8, score: 2, note: "就业市场紧俏" },
          { min: 3.8, max: 4.5, score: 1, note: "就业市场平衡偏紧" },
          { min: 4.5, max: 5.0, score: 0, note: "就业市场转弱" },
          { min: 5.0, max: 6.0, score: -1, note: "就业市场疲软" },
          { min: 6.0, max: Infinity, score: -2, note: "就业市场衰退区间" },
        ],
      },
      {
        label: "Sahm 规则值",
        value: sahm,
        unit: "",
        bands: [
          { min: -Infinity, max: 0.3, score: 1, note: "Sahm 未触发" },
          { min: 0.3, max: 0.5, score: 0, note: "Sahm 接近触发" },
          { min: 0.5, max: Infinity, score: -2, note: "Sahm 已触发，衰退信号" },
        ],
      },
      {
        label: "初请4周均值",
        value: initialClaims4w,
        unit: "K",
        bands: [
          { min: -Infinity, max: 180, score: 1, note: "劳动力需求紧俏" },
          { min: 180, max: 220, score: 0, note: "初请中性区间" },
          { min: 220, max: 280, score: -1, note: "裁员边际上升" },
          { min: 280, max: Infinity, score: -2, note: "裁员压力显著" },
        ],
      },
      {
        label: "核心通胀3个月年化",
        value: core3mAnnualized,
        unit: "%",
        // 通胀反向标度：上行=紧=负分。
        bands: [
          { min: -Infinity, max: 1.5, score: 2, note: "通胀低于目标，政策有宽松空间" },
          { min: 1.5, max: 2.2, score: 1, note: "通胀接近目标" },
          { min: 2.2, max: 3.0, score: 0, note: "通胀偏高" },
          { min: 3.0, max: 4.0, score: -1, note: "通胀明显偏高" },
          { min: 4.0, max: Infinity, score: -2, note: "通胀过热" },
        ],
      },
    ],
  });
}

// 4. 信用与金融条件（credit）：利差走阔=紧=负分。
export function scoreCredit({ hy, cccBbb, hyChange5d, ratingBreadth }) {
  return synthDimension({
    id: "credit",
    name: "信用与金融条件",
    measuredAs: "HY OAS 水平 + CCC−BBB 分层。只测信用价格与分层，不含发行量、到期墙与银行信贷标准。",
    question: "融资的量、价和门槛是否变化？",
    theme: "credit",
    inputs: [
      {
        label: "HY OAS",
        value: hy,
        unit: "%",
        bands: [
          // 只表达「水平」：不含走阔速度。允许与下方 CCC-BBB「分层」给出相反方向——
          // 审计 P1-6 指出，同一套信用数据在评分卡里读作「温和」、在简报里读作「转向压力」，
          // 根因是把水平、变化、扩散塞进了同一个阈值。这里显式拆开。
          { min: -Infinity, max: 3.0, score: 2, note: "HY 水平低位" },
          { min: 3.0, max: 3.6, score: 1, note: "HY 水平温和" },
          { min: 3.6, max: 4.2, score: 0, note: "HY 水平中性" },
          { min: 4.2, max: 5.0, score: -1, note: "HY 水平偏阔" },
          { min: 5.0, max: Infinity, score: -2, note: "HY 水平很阔" },
        ],
      },
      {
        label: "CCC-BBB 分层",
        value: cccBbb,
        unit: "%",
        bands: [
          { min: -Infinity, max: 8.0, score: 1, note: "低评级分层不明显" },
          { min: 8.0, max: 10.5, score: 0, note: "分层中性" },
          { min: 10.5, max: 12.5, score: -1, note: "分层走阔：低评级相对 BBB 承压" },
          { min: 12.5, max: Infinity, score: -2, note: "分层显著走阔：低评级明显承压" },
        ],
      },
      {
        // 审计 P1-6：水平温和 ≠ 未恶化。这一项只测「变化速度」，与上面两项的「水平/结构」互补，
        // 允许出现「HY 水平温和、但 5 日快速走阔」的组合。
        label: "HY OAS 5 日变化",
        value: hyChange5d,
        unit: "bp",
        bands: [
          { min: -Infinity, max: -25, score: 1, note: "利差明显收窄，风险偏好改善" },
          { min: -25, max: 10, score: 0, note: "利差变化平稳" },
          { min: 10, max: 40, score: -1, note: "利差走阔，压力上升" },
          { min: 40, max: Infinity, score: -2, note: "利差快速走阔" },
        ],
      },
      {
        // 扩散范围：HY / BBB / CCC 三档里，5 日内走阔（> +10bp）的有几个。
        // 用于区分「总量平稳但低评级恶化」与「三档同步改善」这两种完全不同的状态。
        label: "评级扩散（5 日走阔档数）",
        value: ratingBreadth,
        unit: "/3",
        bands: [
          { min: -Infinity, max: 0.5, score: 1, note: "三档均未走阔" },
          { min: 0.5, max: 1.5, score: 0, note: "单一档走阔（常见于低评级）" },
          { min: 1.5, max: 2.5, score: -1, note: "两档走阔，扩散中" },
          { min: 2.5, max: Infinity, score: -2, note: "三档同步走阔，系统性压力" },
        ],
      },
    ],
  });
}

// 5. 政策与流动性（policy）：融资价格 + 流动性数量 + 货币市场压力。
export function scorePolicy({ sofrIorb, reservesChangePct, proxy }) {
  return synthDimension({
    id: "policy",
    name: "政策与流动性",
    measuredAs: "SOFR−IORB + 准备金变化 + 代理比率。测货币市场压力与准备金充裕度，不含财政与离岸美元。",
    question: "政策立场与流动性是松是紧？",
    theme: "policy",
    inputs: [
      {
        label: "SOFR-IORB",
        value: sofrIorb,
        unit: "bp",
        bands: [
          { min: -Infinity, max: -5, score: 2, note: "融资利率明显低于 IORB，流动性充裕" },
          { min: -5, max: 5, score: 1, note: "融资价格平稳" },
          { min: 5, max: 12, score: 0, note: "融资价格中性偏紧" },
          { min: 12, max: 25, score: -1, note: "融资价格偏紧" },
          { min: 25, max: Infinity, score: -2, note: "融资压力显著" },
        ],
      },
      {
        label: "准备金环比",
        value: reservesChangePct,
        unit: "%",
        bands: [
          { min: -Infinity, max: -1.5, score: -2, note: "准备金明显收缩" },
          { min: -1.5, max: -0.5, score: -1, note: "准备金边际收缩" },
          { min: -0.5, max: 0.5, score: 0, note: "准备金基本平稳" },
          { min: 0.5, max: 1.5, score: 1, note: "准备金边际改善" },
          { min: 1.5, max: Infinity, score: 2, note: "准备金明显扩张" },
        ],
      },
      {
        label: "Proxy-EFFR",
        value: proxy,
        unit: "bp",
        bands: [
          { min: -Infinity, max: 75, score: 1, note: "体感政策利率偏低" },
          { min: 75, max: 100, score: 0, note: "体感政策利率中性" },
          { min: 100, max: 130, score: -1, note: "体感政策利率偏高" },
          { min: 130, max: Infinity, score: -2, note: "体感政策利率很高" },
        ],
      },
    ],
  });
}

// 6. 波动与风险定价（pricing，原「估值与定价」）：波动率 + 利率水平。MOVE/VIX 高=紧=负分。
export function scorePricing({ move, vix, ust10 }) {
  return synthDimension({
    id: "pricing",
    // 审计 P1-5：MOVE/VIX/10Y 名义利率测的是「波动与利率约束」，测不出估值贵贱
    // （那需要盈利收益率、股权风险溢价等）。改名并把边界写明。
    name: "波动与风险定价",
    measuredAs: "MOVE + VIX + 10Y 名义利率。只回答「波动与利率约束是否收紧」，不回答估值高低；估值需盈利收益率或对应资产的估值指标，站内未接入。",
    question: "市场对风险的定价是贵是便宜？",
    theme: "pricing",
    inputs: [
      {
        label: "MOVE 债券波动",
        value: move,
        unit: "",
        bands: [
          { min: -Infinity, max: 70, score: 2, note: "利率波动低位" },
          { min: 70, max: 85, score: 1, note: "利率波动温和" },
          { min: 85, max: 100, score: 0, note: "利率波动中性偏高" },
          { min: 100, max: 120, score: -1, note: "利率波动升温" },
          { min: 120, max: Infinity, score: -2, note: "利率波动很高" },
        ],
      },
      {
        label: "VIX",
        value: vix,
        unit: "",
        bands: [
          { min: -Infinity, max: 15, score: 2, note: "权益波动低位" },
          { min: 15, max: 20, score: 1, note: "权益波动温和" },
          { min: 20, max: 25, score: 0, note: "权益波动中性偏高" },
          { min: 25, max: 35, score: -1, note: "权益波动升温" },
          { min: 35, max: Infinity, score: -2, note: "权益波动很高" },
        ],
      },
      {
        label: "10Y 名义利率",
        value: ust10,
        unit: "%",
        bands: [
          { min: -Infinity, max: 3.5, score: 2, note: "长端利率低位，贴现压力小" },
          { min: 3.5, max: 4.2, score: 1, note: "长端利率偏低" },
          { min: 4.2, max: 4.8, score: 0, note: "长端利率中性" },
          { min: 4.8, max: 5.2, score: -1, note: "长端利率偏高" },
          { min: 5.2, max: Infinity, score: -2, note: "长端利率很高" },
        ],
      },
    ],
  });
}

/**
 * buildScorecard(context) → snapshot.scorecard
 * context: { indicators:{tips10,breakeven10,sofrIorb,proxy,move,vix,ust10,hy,cccBbb,hyChange5d,ratingBreadth,reserves,reservesPrev},
 *            metrics:{gdpnow,realConsumptionMom,mfgPmi,nfp,unemployment,sahm,initialClaims4w,core3mAnnualized} }
 * 任一输入缺失即为 null，对应维度降置信、不虚构。
 */
export function buildScorecard(context = {}) {
  const ind = context.indicators ?? {};
  const met = context.metrics ?? {};
  const reservesChangePct =
    okNum(ind.reserves) && okNum(ind.reservesPrev) && ind.reservesPrev !== 0
      ? ((ind.reserves - ind.reservesPrev) / ind.reservesPrev) * 100
      : null;
  const dimensions = [
    scoreCapacity({ tips10: ind.tips10, breakeven10: ind.breakeven10 }),
    scoreReal({ gdpnow: met.gdpnow, realConsumptionMom: met.realConsumptionMom, mfgPmi: met.mfgPmi }),
    scoreTriangle({
      nfp: met.nfp,
      unemployment: met.unemployment,
      sahm: met.sahm,
      initialClaims4w: met.initialClaims4w,
      core3mAnnualized: met.core3mAnnualized,
    }),
    scoreCredit({ hy: ind.hy, cccBbb: ind.cccBbb, hyChange5d: ind.hyChange5d, ratingBreadth: ind.ratingBreadth }),
    scorePolicy({ sofrIorb: ind.sofrIorb, reservesChangePct, proxy: ind.proxy }),
    scorePricing({ move: ind.move, vix: ind.vix, ust10: ind.ust10 }),
  ];
  const usable = dimensions.filter((d) => d.confidence !== "低");
  const composite = usable.length ? ROUND(usable.reduce((s, d) => s + d.score, 0) / usable.length) : null;
  return {
    scale: SCORECARD_SCALE,
    generatedAt: new Date().toISOString(),
    dimensions,
    composite:
      composite === null
        ? { score: null, label: "—", confidence: "低", note: "六变量证据全部缺失，不做合成" }
        : {
            score: ROUND(composite),
            label: SCORECARD_SCALE.labels[String(clamp2(Math.round(composite)))] ?? "—",
            confidence: usable.length === dimensions.length ? "高" : "中",
            note: `六变量合成 ${ROUND(composite)}（紧→松标度），可用水位 ${usable.length}/${dimensions.length}`,
          },
  };
}

// 从 macroPulse 指标集合解析 scorecard 所需宏观数值。
export function extractMetricInputs(metrics) {
  const cons = (metrics || []).find((m) => m.id === "realConsumption");
  const momMatch = String(cons?.change ?? "").match(/月环比\s*([+-]?\d+(?:\.\d+)?)%/);
  // 制造业景气：地区联储调查均值（ISM / S&P PMI 已不可得，改用 NY + Philly 扩散指数）
  const survey = (metrics || []).find((m) => m.id === "mfgSurvey");
  const surveyValues = String(survey?.displayValue ?? "")
    .split("/")
    .map((x) => x.trim())
    .filter((x) => x !== "" && x !== "—") // Number("") === 0，必须先剔除空串，否则会把缺失读成 0
    .map(Number)
    .filter((x) => Number.isFinite(x));
  const mfg = surveyValues.length
    ? { value: surveyValues.reduce((a, b) => a + b, 0) / surveyValues.length }
    : undefined;
  return {
    gdpnow: metricValue(metrics, "gdpnow"),
    realConsumptionMom: momMatch ? Number(momMatch[1]) : null,
    mfgPmi: okNum(mfg?.value) ? mfg.value : Number(String(mfg?.displayValue ?? "")) || null,
    nfp: (() => {
      const m = (metrics || []).find((x) => x.id === "nfp");
      const match = String(m?.displayValue ?? "").match(/([+-]?\d+(?:\.\d+)?)K/);
      return match ? Number(match[1]) : null;
    })(),
    unemployment: metricValue(metrics, "unemployment"),
    sahm: metricValue(metrics, "unemployment", "sahm"),
    initialClaims4w: (() => {
      const m = (metrics || []).find((x) => x.id === "initialClaims4w");
      return okNum(m?.value) ? m.value / 1000 : null;
    })(),
    core3mAnnualized: metricValue(metrics, "cpi", "core3m") ?? metricValue(metrics, "pce", "core3m"),
    coreYoy: metricValue(metrics, "cpi", "coreYoy") ?? metricValue(metrics, "pce", "coreYoy"),
  };
}

// regime 两段式：「合成结果 + 市场结果」。marketState 为原有 regime 字符串（市场涨跌概括）。
export function twoStageRegime(scorecard, marketState) {
  const comp = scorecard?.composite;
  const synth =
    comp && comp.score !== null
      ? `合成 ${comp.score > 0 ? "+" : ""}${comp.score}（${comp.label}）`
      : "合成 —（证据不足）";
  return `${synth} · ${marketState}`;
}
