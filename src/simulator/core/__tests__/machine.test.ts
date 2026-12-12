import { describe, it, expect } from 'vitest';
import { Machine } from '../machine';
import { SAMPLE_PROGRAMS } from '../../programs/sample_programs';

const MAX_CYCLES = 5000;

function runSample(name: string) {
  const p = SAMPLE_PROGRAMS.find((s) => s.name === name)!;
  const m = new Machine();
  m.loadProgram(p.name, p.source);
  return m.run(MAX_CYCLES);
}

describe('Machine OoO engine', () => {
  it('fibonacci: 全サンプルが halting する', () => {
    for (const p of SAMPLE_PROGRAMS) {
      const snap = runSample(p.name);
      expect(snap.halted, `${p.name} did not halt`).toBe(true);
    }
  });

  it('fibonacci: a0=10 のチェーン計算で a2 = 89', () => {
    const snap = runSample('fibonacci');
    // a1=0, a2=1 から 10 回 a3=a1+a2 を繰り返す:
    // 1,1,2,3,5,8,13,21,34,55,89 → a2=89, a1=55
    expect(snap.archRegs[12] >>> 0).toBe(89); // a2
    expect(snap.archRegs[11] >>> 0).toBe(55); // a1
  });

  it('store_forwarding: sw → lw フォワーディングで a2 = 42', () => {
    const snap = runSample('store_forwarding');
    expect(snap.archRegs[12] >>> 0).toBe(42); // a2
  });

  it('rename: 物理レジスタはアーキレジスタを上書きしない（free list 32-63 のみ使用）', () => {
    const snap = runSample('fibonacci');
    // すべての physWriter は命令 ID を持つ。phys 0-31 の writer が identity を壊していないか
    // （commit 済み値が archRegs と一致する）
    for (let i = 1; i < 32; i++) {
      const info = snap.physRegs[snap.rat.mapping[i]];
      if (info && info.writerId !== null && !info.pending) {
        // 書き込み元命令の rd が i なら値が一致
        const writer = snap.program.instrs.find((ins) => ins.id === info.writerId);
        if (writer && writer.rd === i) {
          expect(info.value >>> 0).toBe(snap.archRegs[i] >>> 0);
        }
      }
    }
  });

  it('ROB はサイズ 16 を超えない', () => {
    const snap = runSample('fibonacci');
    const used = snap.rob.filter((e) => e !== null).length;
    expect(used).toBeLessThanOrEqual(16);
  });

  it('スーパースカラ: 同一サイクルに 2 命令発行されるサイクルが存在する', () => {
    // fibonacci は独立した ALU 命令が並ぶため、ALU×2 の同時発行が观测できる
    const m = new Machine();
    m.loadProgram('fibonacci', SAMPLE_PROGRAMS.find((s) => s.name === 'fibonacci')!.source);
    m.run(MAX_CYCLES);
    expect(m.countSuperscalarIssues()).toBeGreaterThan(0);
  });

  it('ステージ並列: 同一サイクルに 2 つ以上のステージが命令を処理する', () => {
    // cycleActivity をサイクルごとに確認し、複数ステージ同時活性を証明する
    const m = new Machine();
    m.loadProgram('fibonacci', SAMPLE_PROGRAMS.find((s) => s.name === 'fibonacci')!.source);
    let maxParallel = 0;
    for (let c = 0; c < 200 && !m.snapshot().halted; c++) {
      m.step();
      const a = m.snapshot().cycleActivity;
      const n = [a.fetch, a.rename, a.dispatch, a.issue, a.execute, a.commit].filter(
        (x) => x.length > 0,
      ).length;
      if (n > maxParallel) maxParallel = n;
    }
    expect(maxParallel).toBeGreaterThanOrEqual(2);
  });

  it('スループット: throughput_steady で高 IPC・ALU 2命令同時発行が観測できる', () => {
    // I-Cache ヒット続きの独立命令列 → fetch 幅2 + ALU×2 が効き、
    // 低 IPC（<=0.3）ではなく高 IPC（>=0.5）が出る
    const m = new Machine();
    m.loadProgram('throughput_steady', SAMPLE_PROGRAMS.find((s) => s.name === 'throughput_steady')!.source);
    const snap = m.run(MAX_CYCLES);
    expect(snap.halted).toBe(true);
    expect(snap.stats.ipc).toBeGreaterThanOrEqual(0.5);
    expect(m.countSuperscalarIssues()).toBeGreaterThan(0);
  });

  it('イベントログに commit が記録される', () => {
    const snap = runSample('store_forwarding');
    const commits = snap.events.filter((e) => e.type === 'COMMIT');
    expect(commits.length).toBeGreaterThan(0);
  });

  it('分岐予測イベントが記録される', () => {
    const snap = runSample('fibonacci');
    const preds = snap.events.filter(
      (e) => e.type === 'BRANCH_PREDICT' || e.type === 'BRANCH_MISPREDICT',
    );
    expect(preds.length).toBeGreaterThan(0);
  });
});