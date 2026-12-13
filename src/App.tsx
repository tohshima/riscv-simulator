// ─────────────────────────────────────────────────────────────
// アプリシェル: サイドバー（プログラム選択・コントロール・統計）
//            + メイン（可視化パネル群）
// ─────────────────────────────────────────────────────────────

import { useState } from 'react';
import { useSimulation } from './ui/useSimulation';
import { StatsView } from './ui/StatsView';
import { EventLog } from './ui/EventLog';
import { PipelineDiagram } from './ui/PipelineDiagram';
import { RobView } from './ui/RobView';
import { RegisterView } from './ui/RegisterView';
import { CacheView } from './ui/CacheView';
import { GanttView } from './ui/GanttView';
import { InstrHelp, SourceEditorWithHelp } from './ui/InstrHelp';

export function App() {
  const sim = useSimulation();
  const [customSource, setCustomSource] = useState<string | null>(null);
  const snap = sim.snapshot;

  return (
    <div className="app">
      <header className="app-header">
        <h1>RISC-V Out-of-Order Simulator</h1>
        <div className="cycle">
          cycle {snap ? snap.stats.cycle : 0}
          {snap?.halted ? ' — HALTED' : ''}
        </div>
      </header>

      {/* ── サイドバー ─────────────────────────────── */}
      <aside className="sidebar">
        <div className="panel controls">
          <h2>プログラム</h2>
          <select
            value={sim.programName}
            onChange={(e) => {
              const p = sim.samples.find((s) => s.name === e.target.value);
              if (p) {
                setCustomSource(null);
                sim.loadSample(p);
              }
            }}
          >
            {sim.samples.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name} — {p.description}
              </option>
            ))}
          </select>

          <div className="btn-row">
            <button className="primary" onClick={sim.togglePlay} disabled={snap?.halted}>
              {sim.playing ? '⏸ 一時停止' : '▶ 再生'}
            </button>
            <button onClick={sim.stepOnce} disabled={sim.playing || snap?.halted}>
              ⏭ 1サイクル
            </button>
            <button onClick={sim.reset}>↺ リセット</button>
          </div>

          <div className="speed-row">
            <span className="dim">速度</span>
            <input
              type="range"
              min={1}
              max={60}
              value={sim.speed}
              onChange={(e) => sim.setSpeed(Number(e.target.value))}
            />
            <span className="mono">{sim.speed} cy/s</span>
          </div>
        </div>

        <div className="panel">
          <h2>アセンブリソース（編集可）</h2>
          <SourceEditorWithHelp
            value={customSource ?? sampleSource(sim.programName, sim.samples)}
            onChange={(v) => setCustomSource(v)}
            onBlur={() => {
              if (customSource !== null) sim.loadSource('custom', customSource);
            }}
          />
          {sim.error && <div className="error-text">{sim.error}</div>}
          <div className="dim" style={{ fontSize: 11, marginTop: 4 }}>
            編集後、フォーカスを外すと再ロードされます。命令にマウスを乗せるとヘルプ表示
          </div>
        </div>

        <InstrHelp />

        {snap && <StatsView stats={snap.stats} />}
        {snap && <EventLog events={snap.events} />}
      </aside>

      {/* ── メイン可視化 ───────────────────────────── */}
      <main className="main">
        {snap && (
          <>
            <PipelineDiagram snap={snap} />
            <RegisterView snap={snap} />
            <RobView snap={snap} />
            <CacheView snap={snap} />
            <GanttView snap={snap} />
          </>
        )}
        <footer className="app-footer">
          <span>
            riscv-simulator — MIT License © 2026 tohshima
          </span>
          <span>
            使用ライブラリ: React / React DOM / Scheduler（MIT）—{' '}
            <a href="https://github.com/tohshima/riscv-simulator/blob/main/LICENSES.md" target="_blank" rel="noreferrer">
              ライセンス一覧（LICENSES.md）
            </a>
          </span>
        </footer>
      </main>
    </div>
  );
}

function sampleSource(name: string, samples: { name: string; source: string }[]): string {
  return samples.find((s) => s.name === name)?.source ?? '';
}