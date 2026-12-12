import { SimSnapshot } from '../simulator/core/types';

/** ROB 可視化: 循環バッファを head から順に表示 */
export function RobView({ snap }: { snap: SimSnapshot }) {
  // head → tail 順にエントリを収集
  const entries: { idx: number; entry: NonNullable<SimSnapshot['rob'][number]> | null }[] = [];
  let i = snap.robHead;
  for (let n = 0; n < snap.rob.length; n++) {
    entries.push({ idx: i, entry: snap.rob[i] });
    i = (i + 1) % snap.rob.length;
  }

  let headSeen = false;

  return (
    <div className="panel">
      <h2>ROB（Reorder Buffer）</h2>
      <div className="rob-list">
        {entries.map(({ idx, entry }) => {
          const isHead = !headSeen && entry !== null;
          if (entry === null) {
            return (
              <div key={`empty-${idx}`} className="rob-entry" style={{ opacity: 0.25 }}>
                <span className="pc">[{idx}]</span>
                <span className="dim">— empty —</span>
                <span />
                <span />
                <span />
              </div>
            );
          }
          headSeen = true;
          return (
            <div key={idx} className={`rob-entry st-${entry.status} ${isHead ? 'head' : ''}`}>
              <span className="pc">[{idx}]</span>
              <span>
                #{entry.instr.id} {entry.instr.text}
              </span>
              <span className="dim">p{entry.physDst ?? '—'}</span>
              <span className="state">{entry.status}</span>
              <span className="dim">{entry.result !== null ? String(entry.result) : ''}</span>
            </div>
          );
        })}
      </div>
      <div className="legend" style={{ marginTop: 8 }}>
        <span><span className="sw" style={{ background: '#58a6ff' }} />exec（実行待ち/実行中）</span>
        <span><span className="sw" style={{ background: '#3fb950' }} />done（完了・コミット待ち）</span>
        <span><span className="sw" style={{ background: '#f85149' }} />squashed</span>
      </div>
    </div>
  );
}