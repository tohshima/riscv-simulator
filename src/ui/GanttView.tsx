import { SimSnapshot } from '../simulator/core/types';

const UNIT_COLORS: Record<string, string> = {
  ALU: '#58a6ff',
  MUL: '#bc8cff',
  LD: '#39d2c0',
  ST: '#f0883e',
  BR: '#d29922',
  other: '#8b949e',
};

interface Bar {
  instrId: number;
  label: string;
  unit: string;
  /** fetch サイクル（バーの開始。未確認なら issue） */
  startCycle: number;
  /** commit サイクル（未 commit なら現在サイクルまで伸びる） */
  endCycle: number;
  committed: boolean;
  squashCycle: number | null;
}

/**
 * 全命令の完全履歴ガントチャート。
 *
 * イベントログ（全サイクル分）から命令ごとのライフサイクルを復元する:
 *   fetch（取得）→ issue（発行）→ execute 完了 → commit（ retirement ）
 *
 * バーは「fetch 時点から commit まで」を描画し、commit 済みでも
 * 履歴として残る（消えない）。squash された命令は赤点線で表示。
 * 横軸=sサイクル、各行=1命令。OoO の並列さがバーの重なりで視える。
 */
export function GanttView({ snap }: { snap: SimSnapshot }) {
  const instrMap = new Map(snap.program.instrs.map((i) => [i.id, i]));
  const bars = new Map<number, Bar>();

  // 全イベントを順に走査してライフサイクルを復元
  for (const ev of snap.events) {
    if (ev.instrId === null) continue;
    const instr = instrMap.get(ev.instrId);
    let bar = bars.get(ev.instrId);
    if (bar === undefined) {
      bar = {
        instrId: ev.instrId,
        label: instr ? `#${ev.instrId} ${instr.text}` : `#${ev.instrId}`,
        unit: instr?.unit ?? 'other',
        startCycle: ev.cycle,
        endCycle: ev.cycle,
        committed: false,
        squashCycle: null,
      };
      bars.set(ev.instrId, bar);
    }
    // fetch / rename / dispatch / issue の最初が開始点
    if (
      (ev.type === 'FETCH' || ev.type === 'RENAME' || ev.type === 'DISPATCH' || ev.type === 'ISSUE') &&
      ev.cycle < bar.startCycle
    ) {
      bar.startCycle = ev.cycle;
    }
    if (ev.type === 'COMMIT') {
      bar.endCycle = ev.cycle;
      bar.committed = true;
    }
    if (ev.type === 'SQUASH') {
      bar.squashCycle = ev.cycle;
      bar.endCycle = ev.cycle;
    }
  }

  // 未 commit の命令は現在サイクルまでバーを伸ばす（実行中）
  const allBars = [...bars.values()].map((b) =>
    b.committed || b.squashCycle !== null ? b : { ...b, endCycle: snap.stats.cycle },
  );
  // 命令 ID 順に並べ替え（プログラムの自然順）
  allBars.sort((a, b) => a.instrId - b.instrId);

  const maxCycle = Math.max(snap.stats.cycle, 10);
  const rowH = 16;
  const labelW = 210;
  const chartW = 660;
  const height = Math.max(allBars.length * rowH + 24, 60);

  // サイクル目盛間隔（幅に応じて自動）
  const tickStep = maxCycle > 200 ? 20 : maxCycle > 100 ? 10 : 5;

  return (
    <div className="panel panel-wide">
      <h2>命令ガントチャート（全履歴: fetch → commit）</h2>
      {allBars.length === 0 ? (
        <div className="dim">まだ命令がありません</div>
      ) : (
        <div className="gantt-wrap gantt">
          <svg width={labelW + chartW + 30} height={height} role="img" aria-label="gantt chart">
            {/* cycle grid */}
            {Array.from({ length: Math.floor(maxCycle / tickStep) + 1 }, (_, t) => t * tickStep).map((c) => {
              const x = labelW + (c / maxCycle) * chartW;
              return (
                <g key={c}>
                  <line x1={x} y1={0} x2={x} y2={height - 14} stroke="#21262d" strokeWidth={1} />
                  <text x={x} y={height - 4}>{c}</text>
                </g>
              );
            })}
            {allBars.map((b, i) => {
              const x = labelW + (b.startCycle / maxCycle) * chartW;
              const w = Math.max(((b.endCycle - b.startCycle) / maxCycle) * chartW, 3);
              const color = UNIT_COLORS[b.unit] ?? UNIT_COLORS.other;
              const isSquashed = b.squashCycle !== null;
              const isRunning = !b.committed && !isSquashed;
              return (
                <g key={b.instrId}>
                  <text x={4} y={i * rowH + 12} fontSize={9} fill={isSquashed ? '#f85149' : '#8b949e'}>
                    {b.label.slice(0, 34)}
                  </text>
                  <rect
                    x={x}
                    y={i * rowH + 2}
                    width={w}
                    height={rowH - 5}
                    rx={2}
                    fill={isSquashed ? 'transparent' : color}
                    stroke={isSquashed ? '#f85149' : 'none'}
                    strokeDasharray={isSquashed ? '3 2' : undefined}
                    opacity={isRunning ? 0.55 : 0.9}
                  />
                  {/* commit マーカー */}
                  {b.committed && (
                    <line
                      x1={labelW + (b.endCycle / maxCycle) * chartW}
                      y1={i * rowH + 1}
                      x2={labelW + (b.endCycle / maxCycle) * chartW}
                      y2={i * rowH + rowH - 3}
                      stroke="#3fb950"
                      strokeWidth={1.5}
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
      <div className="legend" style={{ marginTop: 6 }}>
        {Object.entries(UNIT_COLORS).map(([unit, color]) => (
          <span key={unit}>
            <span className="sw" style={{ background: color }} />
            {unit}
          </span>
        ))}
        <span><span className="sw" style={{ background: '#3fb950' }} />commit 時点（緑線）</span>
        <span className="dim">半透明 = 実行中 / 赤点線 = squash 済み / 行は命令 ID 順・履歴は残る</span>
      </div>
    </div>
  );
}