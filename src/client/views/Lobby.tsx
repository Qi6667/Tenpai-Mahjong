import type { LobbyInfo } from '../contracts';
import type { FourMode } from '../../game/four/types';
import './lobby-art.css';

function EntryArrow() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 12h15m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function Lobby({
  lobby,
  name,
  onJoin,
  joining,
  onChooseMode,
}: {
  lobby: LobbyInfo | null;
  name: string;
  onJoin: () => void;
  joining: boolean;
  onChooseMode: (mode: FourMode) => void;
}) {
  const full = (lobby?.occupied ?? 0) >= 2;
  const roomUnavailable = full || lobby?.status === 'playing' || lobby?.status === 'aborted';
  const modes = [
    { id: 'standard', name: '常规麻将', description: '四人对局' },
    { id: 'team', name: '组队麻将', description: '团队对抗' },
    { id: 'duel', name: '双人麻将', description: '猜测听口' },
    { id: 'challenge', name: '闯关麻将', description: '四人过五关' },
  ] as const;
  return (
    <main className="lobby-main lobby-art-main">
      <figure className="lobby-scene" aria-hidden="true">
        <img
          className="ink-line-art"
          src="/art/lobby-scattered-tiles.webp"
          alt=""
          width="1254"
          height="1254"
        />
      </figure>
      <h1 className="lobby-wordmark">
        <img src="/art/tianting-wordmark-v2.webp" alt="天听 · 友人麻将" width="1875" height="839" />
      </h1>
      <section className="lobby-mode-menu" aria-label="选择麻将模式">
        {modes.map((mode) => (
          <section
            key={mode.id}
            className="lobby-mode lobby-mode-open"
            aria-labelledby={`${mode.id}-mode`}
          >
            <div className="lobby-mode-copy">
              <h2 id={`${mode.id}-mode`}>{mode.name}</h2>
              <small>{mode.description}</small>
            </div>
            <button
              className="lobby-seat-button"
              type="button"
              title={!name.trim() ? '请先在左上填写称呼' : undefined}
              aria-label={`${mode.name}入座`}
              disabled={joining || !name.trim() || (mode.id === 'duel' && roomUnavailable)}
              onClick={() => (mode.id === 'duel' ? onJoin() : onChooseMode(mode.id))}
            >
              <span>{mode.id === 'duel' && joining ? '入座中…' : '入座'}</span>
              <EntryArrow />
            </button>
          </section>
        ))}
      </section>
    </main>
  );
}
