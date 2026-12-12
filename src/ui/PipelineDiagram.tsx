import { SimSnapshot, UnitType } from '../simulator/core/types';

const UNIT_COLORS: Record<string, string> = {
  ALU: '#58a6ff',
  MUL: '#bc8cff',
  LD: '#39d2c0',
  ST: '#f0883e',
  BR: '#d29922',
};

const UNIT_CAPACITY: Record<UnitType, number> = {
  ALU: 2, // スーパースカラ: ALU は 2 命令/サイクル
  MUL: 1,
  LD: 1,
  ST: 1,
  BR: 1,
};

/**
 * マイクロアーキテクチャ構造図（SVG）— 7 ステージ・パイプラインの並列動作を可視化。
 *
 *   ① Fetch → ② Rename → ③ Dispatch → ④ RS → ⑤ Execute → ⑥ ROB → ⑦ Commit
 *
 * 各ステージは独立的なスロットを持ち、1 サイクルで複数のステージが同時に
 * 命令を処理する（＝ステージ並列）。各ブロックには「今サイクル実際に処理した
 * 命令」（snap.cycleActivity）を表示し、複数ブロックが同時に点灯することで
 * 並列動作の証拠を見せる。
 */
export function PipelineDiagram({ snap }: { snap: SimSnapshot }) {
  // RS 内をユニット別グループ化
  const rsByUnit = new Map<UnitType, typeof snap.rs>();
  for (const item of snap.rs) {
    const arr = rsByUnit.get(item.unit) ?? [];
    arr.push(item);
    rsByUnit.set(item.unit, arr);
  }

  // ステージ活性（pipelineStages は Fetch..Commit の 7 本）
  const st = snap.pipelineStages;

  // 実行中（execute 中）の命令をユニット・スロット別に変換
  const executing: Record<string, Array<{ instrId: number; label: string }>> = {
    ALU: [],
    MUL: [],
    LD: [],
    ST: [],
    BR: [],
  };
  for (const u of snap.units) {
    if (u.busy && u.instrId !== null) {
      executing[u.unit].push({ instrId: u.instrId, label: u.label });
    }
  }

  // 今サイクルの実Activity（ステージ並列の証拠）
  const act = snap.cycleActivity;
  const activeStages =
    (act.fetch.length > 0 ? 1 : 0) +
    (act.rename.length > 0 ? 1 : 0) +
    (act.dispatch.length > 0 ? 1 : 0) +
    (act.issue.length > 0 ? 1 : 0) +
    (act.execute.length > 0 ? 1 : 0) +
    (act.commit.length > 0 ? 1 : 0);

  const W = 1060;
  const H = 430;

  return (
    <div className="panel panel-wide">
      <h2>
        7 stage パイプライン（サイクル {snap.stats.cycle}）—{' '}
        <span style={{ color: activeStages >= 2 ? '#3fb950' : '#8b949e', fontWeight: 'normal' }}>
          今サイクル {activeStages} ステージ並列活性
        </span>
      </h2>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="pipeline diagram">
        <defs>
          <marker id="arrowhead" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 Z" fill="#8b949e" />
          </marker>
        </defs>

        {/* ── Stage 1: Fetch ── */}
        <StageBlock
          x={10}
          y={20}
          w={150}
          h={86}
          title="① Fetch（幅2）"
          instrs={act.fetch}
          sub={`PC = ${hex(snap.program.pc)}`}
          stall={st[0].stall}
          ifetchHit={st[0].ifetchHit}
        />

        {/* ── Stage 2: Rename ── */}
        <StageBlock
          x={10}
          y={120}
          w={150}
          h={86}
          title="② Rename（幅2）"
          instrs={act.rename}
          sub={`freelist ${snap.freelist.length}/32`}
        />

        {/* ── Stage 3: Dispatch ── */}
        <StageBlock
          x={10}
          y={220}
          w={150}
          h={86}
          title="③ Dispatch（幅2）"
          instrs={act.dispatch}
          sub="ROB予約 + RS投入"
        />

        {/* ── Reservation Stations（Stage 4） ── */}
        <text x={200} y={16} fontSize={11} fill="#8b949e" fontWeight="bold">
          ④ Reservation Stations（待機中）
        </text>
        {(['ALU', 'MUL', 'LD', 'ST', 'BR'] as const).map((unit, i) => {
          const items = rsByUnit.get(unit) ?? [];
          const cap = UNIT_CAPACITY[unit];
          const x = 200 + (i % 3) * 165;
          const y = 28 + Math.floor(i / 3) * 100;
          return (
            <Block
              key={unit}
              x={x}
              y={y}
              w={150}
              h={86}
              title={`RS ${unit}${cap > 1 ? ' ×' + cap : ''} (${items.length})`}
              busy={items.length > 0}
              color={UNIT_COLORS[unit]}
            >
              {items.slice(0, 3).map((item, j) => (
                <text key={item.instr.id} x={x + 10} y={y + 42 + j * 14} fontSize={9} fill="#c9d1d9">
                  #{item.instr.id} {item.instr.text.slice(0, 19)}
                </text>
              ))}
              {items.length > 3 && (
                <text x={x + 10} y={y + 80} fontSize={9} fill="#8b949e">
                  … +{items.length - 3}
                </text>
              )}
              {items.length === 0 && (
                <text x={x + 10} y={y + 48} fontSize={9} fill="#484f58">
                  empty
                </text>
              )}
            </Block>
          );
        })}

        {/* ── Stage 5: Execute units ── */}
        <text x={290} y={252} fontSize={11} fill="#8b949e" fontWeight="bold">
          ⑤ Execute units（スーパースカラ: ALU ×2）
        </text>
        {(['ALU', 'ALU', 'MUL', 'LD', 'ST', 'BR'] as const).map((unit, slot) => {
          // ALU は executing.ALU の 0/1 番目をスロットに対応
          const item = unit === 'ALU' ? executing.ALU[slot] : executing[unit]?.[0];
          const x = 200 + slot * 92;
          const color = UNIT_COLORS[unit];
          // 今サイクルこのユニットで完了した命令があるか
          const finishedHere = act.execute.some(
            (i) => i.unit === unit && (unit !== 'ALU' || true),
          );
          return (
            <g key={slot}>
              <rect
                x={x}
                y={258}
                width={84}
                height={56}
                rx={5}
                fill={item || finishedHere ? '#161b22' : '#0d1117'}
                stroke={item || finishedHere ? color : '#30363d'}
                strokeWidth={item || finishedHere ? 2 : 1}
              />
              <text x={x + 8} y={275} fontSize={10} fill={item || finishedHere ? color : '#8b949e'} fontWeight="bold">
                {unit}
                {unit === 'ALU' ? `#${slot + 1}` : ''}
              </text>
              {item ? (
                <>
                  <text x={x + 8} y={291} fontSize={8.5} fill="#c9d1d9">
                    #{item.instrId} {item.label.slice(0, 13)}
                  </text>
                  <text x={x + 8} y={305} fontSize={8} fill="#3fb950">
                    ▶ busy
                  </text>
                </>
              ) : finishedHere ? (
                <text x={x + 8} y={293} fontSize={9} fill="#3fb950">
                  ✓ done this cycle
                </text>
              ) : (
                <text x={x + 8} y={293} fontSize={9} fill="#484f58">
                  idle
                </text>
              )}
            </g>
          );
        })}

        {/* ── Stage 6: ROB + Stage 7: Commit ── */}
        <Block
          x={770}
          y={28}
          w={280}
          h={286}
          title={`⑥ ROB (${snap.rob.filter((e) => e !== null).length}/16)`}
          busy={snap.rob.some((e) => e?.status === 'exec')}
        >
          {snap.rob
            .map((e, i) => ({ e, i }))
            .filter(({ e }) => e !== null)
            .slice(0, 12)
            .map(({ e, i }, j) => (
              <text key={i} x={782} y={52 + j * 19} fontSize={9} fill={statusColor(e!.status)}>
                [{i}] #{e!.instr.id} {e!.instr.text.slice(0, 20)}
              </text>
            ))}
        </Block>
        {/* ⑦ Commit ブロック（ROB の下、コミット宽度に応じて点灯） */}
        <Block
          x={770}
          y={324}
          w={280}
          h={64}
          title={`⑦ Commit（順序リタイア）`}
          busy={act.commit.length > 0}
          color="#3fb950"
        >
          {act.commit.length > 0 ? (
            act.commit.slice(0, 2).map((i, j) => (
              <text key={i.id} x={782} y={356 + j * 15} fontSize={9} fill="#3fb950">
                ✓ #{i.id} {i.text.slice(0, 22)}
              </text>
            ))
          ) : (
            <text x={782} y={358} fontSize={9} fill="#484f58">
              —（今サイクルのコミットなし）
            </text>
          )}
        </Block>

        {/* ── 接続矢印（RS の箱と重ならない経路） ── */}
        {/* Fetch → Rename → Dispatch（左列の縦_chain） */}
        <Arrow x1={85} y1={106} x2={85} y2={120} />
        <Arrow x1={85} y1={206} x2={85} y2={220} />
        {/* Dispatch → RS 列（RS 左端 200 の手前で曲がる） */}
        <Arrow x1={160} y1={250} x2={185} y2={250} />
        <line x1={185} y1={250} x2={185} y2={71} stroke="#8b949e" strokeWidth={1.5} />
        <Arrow x1={185} y1={71} x2={200} y2={71} />
        {/* RS → Execute（RS 下端からExecute 上端へ） */}
        <line x1={275} y1={228} x2={275} y2={240} stroke="#8b949e" strokeWidth={1.5} />
        <Arrow x1={275} y1={240} x2={275} y2={258} />
        {/* Execute → ROB（Execute 右端から ROB 左端へ） */}
        <Arrow x1={748} y1={286} x2={770} y2={200} />
        {/* ROB → Commit（ROB 下端から ⑦ へ） */}
        <Arrow x1={850} y1={314} x2={850} y2={324} />
        {/* Dispatch → ROB（下部を経由して ROB 下辺へ、RS の下を横切る） */}
        <line x1={160} y1={280} x2={755} y2={280} stroke="#8b949e" strokeWidth={1.5} strokeDasharray="4 3" />
        <line x1={755} y1={280} x2={755} y2={314} stroke="#8b949e" strokeWidth={1.5} />
        <Arrow x1={755} y1={314} x2={770} y2={314} />
      </svg>
      <div className="legend" style={{ marginTop: 6 }}>
        <span><span className="sw" style={{ background: '#58a6ff' }} />ALU ×2（スーパースカラ）</span>
        <span><span className="sw" style={{ background: '#bc8cff' }} />MUL</span>
        <span><span className="sw" style={{ background: '#39d2c0' }} />LD</span>
        <span><span className="sw" style={{ background: '#f0883e' }} />ST</span>
        <span><span className="sw" style={{ background: '#d29922' }} />BR</span>
        <span className="dim">
          各ブロックに「今サイクル実際に処理した命令」を表示。複数ブロックが同時に点灯 = ステージ並列動作中
        </span>
      </div>
    </div>
  );
}

/** ステージブロック（タイトル + 今サイクル処理した命令 + 補足） */
function StageBlock({
  x,
  y,
  w,
  h,
  title,
  instrs,
  sub,
  stall,
  ifetchHit,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  instrs: SimSnapshot['cycleActivity']['fetch'];
  sub?: string;
  /** I-Cache ミス・ペナルティ中（Fetch のみ） */
  stall?: boolean;
  /** 直近の I-Cache 結果（Fetch のみ） */
  ifetchHit?: boolean | null;
}) {
  const busy = instrs.length > 0;
  const stroked = stall ? '#f85149' : busy ? '#3fb950' : undefined;
  return (
    <Block x={x} y={y} w={w} h={h} title={title} busy={busy || !!stall} color={stroked}>
      {busy ? (
        instrs.slice(0, 3).map((i, j) => (
          <text key={i.id} x={x + 10} y={y + 38 + j * 14} fontSize={9.5} fill="#c9d1d9">
            #{i.id} {i.text.slice(0, 18)}
          </text>
        ))
      ) : (
        <text x={x + 10} y={y + 40} fontSize={9.5} fill="#8b949e">
          —
        </text>
      )}
      {sub && (
        <text x={x + 10} y={y + (busy ? 38 + Math.min(instrs.length, 3) * 14 : 58)} fontSize={9} fill="#8b949e">
          {sub}
        </text>
      )}
      {stall ? (
        <text x={x + 10} y={y + (busy ? 52 + Math.min(instrs.length, 3) * 14 : 74)} fontSize={8} fill="#f85149">
          ⏸ I-Cache MISS（penalty 中）
        </text>
      ) : busy ? (
        <text x={x + 10} y={y + (busy ? 52 + Math.min(instrs.length, 3) * 14 : 74)} fontSize={8} fill="#3fb950">
          ▶ active ({instrs.length}){ifetchHit === true ? ' HIT' : ifetchHit === false ? ' MISS' : ''}
        </text>
      ) : null}
    </Block>
  );
}

function Block({
  x,
  y,
  w,
  h,
  title,
  busy,
  color,
  children,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  busy: boolean;
  color?: string;
  children?: React.ReactNode;
}) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={6} fill="#161b22" stroke={busy ? color ?? '#58a6ff' : '#30363d'} strokeWidth={busy ? 2 : 1} />
      <text x={x + 10} y={y + 18} fontSize={11} fill={busy ? color ?? '#58a6ff' : '#8b949e'} fontWeight="bold">
        {title}
      </text>
      {children}
    </g>
  );
}

function Arrow({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#8b949e" strokeWidth={1.5} markerEnd="url(#arrowhead)" />;
}

function statusColor(status: string): string {
  switch (status) {
    case 'done':
      return '#3fb950';
    case 'committed':
      return '#238636';
    case 'squashed':
      return '#f85149';
    default:
      return '#58a6ff';
  }
}

function hex(v: number): string {
  return '0x' + (v >>> 0).toString(16);
}