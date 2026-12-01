import { useEffect, useRef, useState } from 'react';
import type { GameView } from '../../game/types';
import type { RoomAction } from '../contracts';
import './table-automation.css';

const SETTINGS_KEY = 'tenpai.table.shortcuts.v1';
interface Preferences {
  noCalls: boolean;
  autoWin: boolean;
}
function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    return { noCalls: saved.noCalls === true, autoWin: saved.autoWin === true };
  } catch {
    return { noCalls: false, autoWin: false };
  }
}

export function TableAutomation({
  view,
  pending,
  onAction,
  onNoCallsChange,
}: {
  view: GameView;
  pending: boolean;
  onAction: (action: RoomAction) => Promise<void>;
  onNoCallsChange?: (enabled: boolean) => void;
}) {
  const [preferences, setPreferences] = useState(readPreferences);
  const attempted = useRef<string | null>(null);
  useEffect(() => onNoCallsChange?.(preferences.noCalls), [preferences.noCalls, onNoCallsChange]);
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(preferences));
    } catch {
      /* Optional persistence. */
    }
  }, [preferences]);
  useEffect(() => {
    if (pending || view.phase === 'roundEnd' || view.phase === 'matchEnd') return;
    const action: RoomAction | null =
      preferences.autoWin && view.actions.canTsumo
        ? { type: 'tsumo' }
        : preferences.noCalls && view.phase === 'response' && view.actions.canPass
          ? { type: 'pass' }
          : null;
    if (!action) return;
    const key = `${view.deadline}:${view.round}:${view.eventId}:${view.me}:${action.type}`;
    if (attempted.current === key) return;
    const timer = window.setTimeout(() => {
      attempted.current = key;
      void onAction(action).catch(() => {
        /* The table action handler displays failures. */
      });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [view, pending, preferences, onAction]);
  const toggle = (key: keyof Preferences) => {
    attempted.current = null;
    setPreferences((current) => ({ ...current, [key]: !current[key] }));
  };
  return (
    <div className="table-automation" aria-label="对局快捷设置">
      <button
        type="button"
        role="switch"
        aria-checked={preferences.noCalls}
        onClick={() => toggle('noCalls')}
        title="开启后自动跳过对手弃牌的吃、碰、杠机会"
      >
        <span>不吃碰杠</span>
        <small>{preferences.noCalls ? '开' : '关'}</small>
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={preferences.autoWin}
        onClick={() => toggle('autoWin')}
        title="开启后，在可以合法和牌时自动自摸"
      >
        <span>自动胡牌</span>
        <small>{preferences.autoWin ? '开' : '关'}</small>
      </button>
    </div>
  );
}

export function TurnClock({ view, now }: { view: GameView; now: number }) {
  if (view.discardDeadline == null || view.phase === 'roundEnd' || view.phase === 'matchEnd')
    return null;
  const limit = view.discardTimeoutSeconds ?? 20;
  const seconds = Math.min(limit, Math.max(0, Math.ceil((view.discardDeadline - now) / 1000)));
  return (
    <time
      className={`discard-clock ${seconds <= 5 ? 'discard-clock-urgent' : ''}`}
      role="timer"
      aria-label={`${view.players[view.turn].name}出牌剩余${seconds}秒`}
      title={seconds === 0 ? '正在自动摸切' : `每次出牌限时 ${limit} 秒，超时自动摸切`}
    >
      <span>{view.turn === view.me ? '出牌' : '对手'}</span>
      <b>{seconds}</b>
      <small>秒</small>
      <i style={{ width: `${(seconds / limit) * 100}%` }} />
    </time>
  );
}
