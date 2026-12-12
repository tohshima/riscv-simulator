import { SimSnapshot } from '../simulator/core/types';

const ABI_NAMES = [
  'zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2',
  's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5',
  'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7',
  's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6',
];

/** アーキテクチャレジスタ + 物理レジスタ + RAT マッピング表示 */
export function RegisterView({ snap }: { snap: SimSnapshot }) {
  return (
    <div className="panel panel-wide">
      <h2>レジスタファイル（論理 → 物理）</h2>
      <div className="reg-grid">
        {snap.archRegs.map((val, i) => {
          const phys = snap.rat.mapping[i];
          const physInfo = snap.physRegs[phys];
          const changed = physInfo !== undefined && physInfo.writerId !== null;
          return (
            <div key={i} className={`reg ${changed && i !== 0 ? 'changed' : ''}`}>
              <div className="rname">
                x{i} {ABI_NAMES[i]}
              </div>
              <div className="rval">{String(val >>> 0)}</div>
              <div className="rphys">→ p{phys}{physInfo?.pending ? ' ⏳' : ''}</div>
            </div>
          );
        })}
      </div>
      <div className="legend" style={{ marginTop: 8 }}>
        <span>
          <span className="sw" style={{ background: '#2d2616', border: '1px solid #d29922' }} />
          書き込み中（リネーム済み）
        </span>
        <span>⏳ = 物理レジスタが pending（実行待ち）</span>
        <span>フリーリスト: p{snap.freelist.slice(0, 8).join(', p')}{snap.freelist.length > 8 ? ' …' : ''} ({snap.freelist.length}個)</span>
      </div>
    </div>
  );
}