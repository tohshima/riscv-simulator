import { describe, it, expect } from 'vitest';
import { BranchPredictor } from '../branch_predictor';

describe('BranchPredictor', () => {
  it('未学習の分岐は not taken と予測する', () => {
    const bpu = new BranchPredictor();
    const pred = bpu.predict(0x80000010);
    expect(pred.taken).toBe(false);
  });

  it('2回 taken を予測すると 2bit カウンタが taken 側に倒れる', () => {
    const bpu = new BranchPredictor();
    const pc = 0x80000010;
    const target = 0x80000000;
    // 学習: taken 2回
    bpu.update(pc, true, target);
    bpu.update(pc, true, target);
    const pred = bpu.predict(pc);
    expect(pred.taken).toBe(true);
    expect(pred.target).toBe(target);
  });

  it('update の戻り値が予測正しさになる', () => {
    const bpu = new BranchPredictor();
    const pc = 0x80000020;
    // 初回: not taken 予測（counter 0 相当）→ 実際 taken → mispredict (false)
    // 新規エントリは counter=1 で初期化される
    expect(bpu.update(pc, true, pc + 8)).toBe(false);
    // 2回目: counter=1 → still not taken 予測 → 実際 taken → mispredict (false)
    // counter が 2 上升到達
    expect(bpu.update(pc, true, pc + 8)).toBe(false);
    // 3回目: counter=2 → taken 予測 → 実際 taken → correct (true)
    expect(bpu.update(pc, true, pc + 8)).toBe(true);
  });

  it('精度を集計できる（predict 呼び回数を total とする）', () => {
    const bpu = new BranchPredictor();
    const pc = 0x80000030;
    // 1回目: 未学習 → not taken 予測、実際 taken → mispredict
    bpu.predict(pc); // total=1
    expect(bpu.update(pc, true, pc + 4)).toBe(false);
    // 2回目: counter=1 → not taken 予測、実際 taken → mispredict、counter=2 に
    bpu.predict(pc); // total=2
    expect(bpu.update(pc, true, pc + 4)).toBe(false);
    // 3回目: counter=2 → taken 予測 → correct
    bpu.predict(pc); // total=3
    expect(bpu.update(pc, true, pc + 4)).toBe(true);
    const acc = bpu.getState();
    expect(acc.total).toBe(3);
    expect(acc.correct).toBe(1);
    expect(bpu.getAccuracy()).toBe(1 / 3);
  });
});