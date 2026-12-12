import { SimSnapshot, CacheLine } from '../simulator/core/types';

/** I/D 統合キャッシュ（direct-mapped 8ライン）表示 */
export function CacheView({ snap }: { snap: SimSnapshot }) {
  return (
    <div className="panel">
      <h2>I/D Cache（direct-mapped, 8 lines）</h2>
      <div className="dim" style={{ fontSize: 11, marginBottom: 6 }}>
        I-Cache: 8ワード/ライン（命令8本分） / D-Cache: 4ワード/ライン
      </div>
      <div className="dim" style={{ fontSize: 11, marginBottom: 6 }}>
        hit: {snap.stats.cacheHits}/{snap.stats.cacheAccesses} ({snap.stats.cacheAccesses > 0 ? ((snap.stats.cacheHitRate * 100) | 0) : 0}%)
        {' '}・ I-miss: {snap.stats.icacheMisses} / D-miss: {snap.stats.dcacheMisses}
      </div>
      <div className="cache-grid">
        {snap.icacheLines.map((line, i) => (
          <CacheRow key={`i-${i}`} line={line} idx={i} kind="I" />
        ))}
      </div>
      <div className="dim" style={{ fontSize: 11, margin: '8px 0 6px' }}>D-Cache（データ）</div>
      <div className="cache-grid">
        {snap.dcacheLines.map((line, i) => (
          <CacheRow key={`d-${i}`} line={line} idx={i} kind="D" />
        ))}
      </div>
    </div>
  );
}

function CacheRow({ line, idx, kind }: { line: CacheLine; idx: number; kind: string }) {
  return (
    <div className="cache-line">
      <span className="idx">
        {kind}{idx}
      </span>
      <span className="tag">{line.valid ? `tag ${line.tag.toString(16)}` : 'invalid'}</span>
      <span className="data">
        {line.valid ? line.data.map((w) => (w >>> 0).toString(16).padStart(4, '0')).join(' ') : '—'}
      </span>
      <span className="res">{line.valid ? `c${line.lastCycle}` : ''}</span>
    </div>
  );
}