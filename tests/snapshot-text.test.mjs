import { test } from "node:test";
import assert from "node:assert/strict";
import { bpMove, bpLevel, dirOf, deriveDirection, isDivergent, directionClause } from "../scripts/snapshot-text.mjs";

test("C1 bpMove renders integer basis points, 持平 for zero, — for missing", () => {
  assert.equal(bpMove(-3.0), "-3bp");
  assert.equal(bpMove(2.4), "+2bp");
  assert.equal(bpMove(-0.04), "持平"); // rounds to zero — no "0.0bp" residue
  assert.equal(bpMove(0), "持平");
  assert.equal(bpMove(null), "—");
  assert.equal(bpMove(NaN), "—");
  assert.equal(bpMove(12.6), "+13bp");
});

test("C1 bpLevel keeps integer bp even at zero (levels, not changes)", () => {
  assert.equal(bpLevel(-1.2), "-1bp");
  assert.equal(bpLevel(0), "0bp");
  assert.equal(bpLevel(123), "+123bp");
  assert.equal(bpLevel(null), "—");
});

test("C2 deriveDirection combines price move with macro tailwind", () => {
  assert.equal(deriveDirection({ priceMove: 2.1, tailwind: 2 }), "偏多");
  assert.equal(deriveDirection({ priceMove: -2.1, tailwind: -2 }), "偏空");
  assert.equal(deriveDirection({ priceMove: 0.5, tailwind: 1 }), "中性偏多");
  assert.equal(deriveDirection({ priceMove: -0.5, tailwind: -1 }), "中性偏空");
  assert.equal(deriveDirection({ priceMove: 0, tailwind: 1 }), "中性偏多");
  assert.equal(deriveDirection({ priceMove: 0, tailwind: 0 }), "中性");
  // price down but macro supportive (divergent) must NOT read 中性偏空
  assert.equal(deriveDirection({ priceMove: -0.43, tailwind: 1 }), "中性");
  // price up but macro adverse is also 中性
  assert.equal(deriveDirection({ priceMove: 1.2, tailwind: -2 }), "中性");
});

test("C2 directionClause keeps reason text consistent with the label", () => {
  assert.equal(directionClause({ priceMove: -0.43, tailwind: 1 }), "当前判定中性（价格与宏观信号背离）。");
  assert.equal(directionClause({ priceMove: 0.2, tailwind: 0 }), "当前判定中性。");
  assert.equal(directionClause({ priceMove: 2.1, tailwind: 2 }), "当前判定偏多。");
  assert.ok(isDivergent({ priceMove: -0.43, tailwind: 1 }));
  assert.ok(!isDivergent({ priceMove: -0.43, tailwind: -1 }));
  assert.equal(dirOf(null), 0);
});
