interface ReplayEntry {
  id: string;
  endedAt: number;
  names: readonly string[];
  scores: readonly number[];
  rounds: readonly unknown[];
}

const dateTime = (at: number) =>
  new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Shanghai',
  }).format(at);

export function ReplayLibrary({
  title,
  matches,
  selectedId,
  loading,
  error,
  onRetry,
  onSelect,
}: {
  title: string;
  matches: readonly ReplayEntry[];
  selectedId: string | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onSelect: (id: string) => void;
}) {
  return (
    <aside className="replay-library" aria-label="牌谱选择">
      <h2>{title}</h2>
      <span className="replay-muted">选择对局 · 最近五场</span>
      {loading ? (
        <p role="status">读取中…</p>
      ) : error ? (
        <div role="alert">
          <p>{error}</p>
          <button className="button button-outline" onClick={onRetry}>
            重新读取
          </button>
        </div>
      ) : matches.length ? (
        <div className="replay-matches">
          {matches.map((item) => (
            <button
              key={item.id}
              aria-pressed={selectedId === item.id}
              onClick={() => onSelect(item.id)}
            >
              <small>{dateTime(item.endedAt)}</small>
              <b>{item.names.join(' / ')}</b>
              <span>
                {item.scores.join(' : ')} · {item.rounds.length} 局
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="replay-muted">暂无已结束的对局</p>
      )}
    </aside>
  );
}

export function ReplayEmpty({ choosingMode = false }: { choosingMode?: boolean }) {
  return (
    <div className="replay-empty">
      <span className="replay-empty-mark">譜</span>
      <h2>{choosingMode ? '先选择一个模式' : '选择一场对局'}</h2>
      <p>沿着巡目，重新看见每一张牌。</p>
    </div>
  );
}
