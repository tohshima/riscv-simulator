// ─────────────────────────────────────────────────────────────
// 分岐予測: BTB + 2bit 飽和カウンタ
// ─────────────────────────────────────────────────────────────

import { SaturatingCounter } from './types';

interface BtbEntry {
  target: number;
  counter: SaturatingCounter;
}

export class BranchPredictor {
  private btb = new Map<number, BtbEntry>();
  private totalPredicts = 0;
  private correctPredicts = 0;

  /**
   * 分岐予測。
   * BTB にエントリがあれば taken + ターゲットを予測。
   * カウンタが 2 以上なら taken 予測（飽和カウンタの閾値）。
   */
  predict(pc: number): { taken: boolean; target: number } {
    this.totalPredicts++;
    const entry = this.btb.get(pc);
    if (entry === undefined) {
      // 未学習: not taken 予測
      return { taken: false, target: pc + 4 };
    }
    const taken = entry.counter >= 2;
    return { taken, target: entry.target };
  }

  /**
   * 予測更新。
   * actualTaken と一致すれば correctPredicts を増やす。
   * カウンタを 2bit 飽和カウンタとして更新。
   */
  update(pc: number, actualTaken: boolean, actualTarget: number): boolean {
    const entry = this.btb.get(pc);
    const predictedTaken = entry !== undefined && entry.counter >= 2;
    const correct = predictedTaken === actualTaken;

    if (correct) {
      this.correctPredicts++;
    }

    if (entry === undefined) {
      // 新規エントリ: 中間状態から開始
      this.btb.set(pc, {
        target: actualTarget,
        counter: actualTaken ? 1 : 2, // taken なら 01、not taken なら 10
      });
    } else {
      // カウンタ更新
      let c = entry.counter;
      if (actualTaken) {
        c = Math.min(3, c + 1) as SaturatingCounter;
      } else {
        c = Math.max(0, c - 1) as SaturatingCounter;
      }
      entry.target = actualTarget;
      entry.counter = c;
    }

    return correct;
  }

  /** BTB の内容（可視化用） */
  getState(): { btb: Array<{ pc: number; target: number; counter: SaturatingCounter }>; total: number; correct: number } {
    const entries: Array<{ pc: number; target: number; counter: SaturatingCounter }> = [];
    for (const [pc, entry] of this.btb) {
      entries.push({ pc, target: entry.target, counter: entry.counter });
    }
    return { btb: entries, total: this.totalPredicts, correct: this.correctPredicts };
  }

  getAccuracy(): number {
    return this.totalPredicts === 0 ? 0 : this.correctPredicts / this.totalPredicts;
  }
}