import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReplayMatch } from '../../game/replay-types';
import { api } from '../api';
import { ReplayTable } from './ReplayTable';
import { FourReplay } from '../four/FourReplay';
import { ReplayEmpty, ReplayLibrary } from './ReplayLibrary';
import './replays.css';

const MODES = [
  { id: 'standard', name: '常规麻将', description: '四人对局' },
  { id: 'team', name: '组队麻将', description: '团队对抗' },
  { id: 'duel', name: '双人麻将', description: '猜测听口' },
  { id: 'challenge', name: '闯关麻将', description: '四人过五关' },
] as const;
type Mode = (typeof MODES)[number]['id'];
function outcome(match: ReplayMatch) {
  if (match.reason === 'forfeit')
    return `${match.loser === null ? '玩家' : match.names[match.loser]} 离席判负`;
  if (match.reason === 'target') return '成功达到目标点数';
  return match.winner === null ? '时间结束，双方同分' : '时间结束，点数领先';
}

export function ReplayBrowser({
  onClose,
  viewerName,
}: {
  onClose: () => void;
  viewerName?: string;
}) {
  const [matches, setMatches] = useState<ReplayMatch[]>([]);
  const [mode, setMode] = useState<Mode | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [roundIndex, setRoundIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    void api<{ matches: ReplayMatch[] }>('replays', null, undefined, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setMatches(response.matches);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError((failure as Error).message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    backRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        backRef.current?.click();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [onClose]);
  const modeInfo = MODES.find((item) => item.id === mode);
  const available =
    mode === 'duel' ? matches.filter((item) => !item.mode || item.mode === 'duel') : [];
  const match = available.find((item) => item.id === selectedId);
  const round = match?.rounds[roundIndex];
  const goBack = () => {
    if (mode === null) onClose();
    else {
      setMode(null);
      setSelectedId(null);
      setRoundIndex(0);
    }
  };
  return createPortal(
    <div className="replay-overlay" role="dialog" aria-modal="true" aria-labelledby="replay-title">
      <header className="replay-header">
        <div>
          <h1 id="replay-title">牌谱</h1>
          <span>最近五场 · 对局回放</span>
        </div>
        <button
          ref={backRef}
          className="button button-outline"
          onClick={goBack}
          title={mode === null ? '退出牌谱' : '返回模式选择'}
        >
          返回
        </button>
      </header>
      {mode !== null && mode !== 'duel' ? (
        <FourReplay key={mode} mode={mode} />
      ) : (
        <div className="replay-layout">
          {mode === null ? (
            <aside className="replay-library" aria-label="牌谱选择">
              <h2>选择模式</h2>
              <div className="replay-mode-list">
                {MODES.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setMode(item.id);
                      setSelectedId(null);
                      setRoundIndex(0);
                    }}
                  >
                    <b>{item.name}</b>
                    <small>{item.description}</small>
                  </button>
                ))}
              </div>
            </aside>
          ) : (
            <ReplayLibrary
              title={modeInfo?.name ?? '双人麻将'}
              matches={available}
              selectedId={selectedId}
              loading={loading}
              error={error}
              onRetry={() => setAttempt((value) => value + 1)}
              onSelect={(id) => {
                setSelectedId(id);
                setRoundIndex(0);
              }}
            />
          )}
          <section className="replay-match-content">
            {!match ? (
              <ReplayEmpty choosingMode={mode === null} />
            ) : (
              <>
                <div className="replay-match-summary">
                  <b>{match.winner === null ? '本场平局' : `${match.names[match.winner]} 获胜`}</b>
                  <span>
                    {outcome(match)} · 目标 {match.targetScore.toLocaleString()} 点
                  </span>
                </div>
                {match.omittedRound !== null && (
                  <p className="replay-note">
                    第 {match.omittedRound} 局中途结束，仅保留此前已完成局。
                  </p>
                )}
                {match.incomplete && (
                  <p className="replay-note">此场包含升级前未录制的牌局，以下为实际保存的记录。</p>
                )}
                <nav className="replay-round-tabs" aria-label="选择牌局">
                  {match.rounds.map((item, i) => (
                    <button
                      key={item.round}
                      aria-pressed={i === roundIndex}
                      onClick={() => setRoundIndex(i)}
                    >
                      第 {item.round} 局
                    </button>
                  ))}
                </nav>
                {round ? (
                  <ReplayTable
                    key={`${match.id}-${round.round}`}
                    round={round}
                    names={match.names}
                    viewerName={viewerName}
                    canPrevRound={roundIndex > 0}
                    canNextRound={roundIndex < match.rounds.length - 1}
                    onPrevRound={() => setRoundIndex(roundIndex - 1)}
                    onNextRound={() => setRoundIndex(roundIndex + 1)}
                  />
                ) : (
                  <p>本场没有可回放的完整牌局。</p>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>,
    document.body,
  );
}
