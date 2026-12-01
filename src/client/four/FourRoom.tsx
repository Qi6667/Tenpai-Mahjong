import { useCallback, useEffect, useRef, useState } from 'react';
import type { FourMode } from '../../game/four/types';
import type { FourRoomAction, FourSnapshot } from '../four-contracts';
import { api, ApiError } from '../api';
import { FourWaitingRoom, FOUR_MODE_NAMES } from './FourWaitingRoom';
import { FourTable } from './FourTable';
import './four.css';

type Status = 'lobby' | 'waiting' | 'playing' | 'replay';
function readToken(mode: FourMode) {
  try {
    return localStorage.getItem(`tenpai.${mode}.session`);
  } catch {
    return null;
  }
}
export function FourRoom({
  mode,
  name,
  onLeave,
  onShare,
  sound,
  onStatusChange,
  exitRequest = 0,
}: {
  mode: FourMode;
  name: string;
  onLeave: () => void;
  onShare: () => void;
  sound: boolean;
  onStatusChange: (status: Status) => void;
  exitRequest?: number;
}) {
  const [snapshot, setSnapshot] = useState<FourSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [now, setNow] = useState(Date.now());
  const token = useRef(readToken(mode));
  const latest = useRef(snapshot);
  latest.current = snapshot;
  const mounted = useRef(true);
  const pending = useRef(false);
  const generation = useRef(0);
  const autoJoinPaused = useRef(false);
  const [joinName] = useState(name);
  const exitSeen = useRef(exitRequest);
  const prefix = `modes/${mode}`;
  const remember = useCallback(
    (value: string | null) => {
      token.current = value;
      try {
        if (value) localStorage.setItem(`tenpai.${mode}.session`, value);
        else localStorage.removeItem(`tenpai.${mode}.session`);
      } catch {
        /* Optional persistence. */
      }
    },
    [mode],
  );
  const accept = useCallback((value: FourSnapshot) => {
    if (!mounted.current) return;
    if (latest.current && value.room.revision < latest.current.room.revision) return;
    latest.current = value;
    setSnapshot(value);
  }, []);
  const join = useCallback(
    async (signal?: AbortSignal) => {
      if (pending.current || signal?.aborted || !mounted.current) return;
      pending.current = true;
      const version = ++generation.current;
      autoJoinPaused.current = false;
      setBusy(true);
      setError('');
      try {
        const response = await api<{ token: string; view: FourSnapshot }>(
          `${prefix}/join`,
          token.current,
          { name: joinName },
          signal,
        );
        if (!signal?.aborted && mounted.current && generation.current === version) {
          remember(response.token);
          accept(response.view);
        }
      } catch (cause) {
        if (!signal?.aborted && mounted.current && generation.current === version) {
          autoJoinPaused.current = true;
          setError(cause instanceof Error ? cause.message : '入座失败，请重试。');
        }
      } finally {
        pending.current = false;
        if (mounted.current && !signal?.aborted) setBusy(false);
      }
    },
    [prefix, joinName, remember, accept],
  );
  const refresh = useCallback(
    async (signal?: AbortSignal, expectedGeneration?: number) => {
      const current = () =>
        !signal?.aborted &&
        mounted.current &&
        (expectedGeneration === undefined || generation.current === expectedGeneration);
      try {
        const value = await api<FourSnapshot>(`${prefix}/state`, token.current, undefined, signal);
        if (current()) {
          accept(value);
          return true;
        }
      } catch (cause) {
        if (!current()) return;
        if (cause instanceof ApiError && cause.status === 401) {
          if (token.current) {
            try {
              const restored = await api<FourSnapshot>(`${prefix}/state`, null, undefined, signal);
              if (current()) {
                remember(null);
                accept(restored);
                return true;
              }
              return;
            } catch (fallback) {
              if (!current()) return;
              if (!(fallback instanceof ApiError) || fallback.status !== 401) throw fallback;
            }
          }
          if (!current()) return;
          remember(null);
          latest.current = null;
          setSnapshot(null);
          return false;
        } else throw cause;
      }
    },
    [accept, prefix, remember],
  );
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    let timer: number;
    const poll = async () => {
      try {
        if (!pending.current && !(autoJoinPaused.current && !latest.current)) {
          const version = generation.current;
          const restored = await refresh(controller.signal, version);
          if (!controller.signal.aborted && mounted.current && version === generation.current) {
            if (restored === false && !latest.current) await join(controller.signal);
            else setError('');
          }
        }
      } catch (cause) {
        if (!controller.signal.aborted && mounted.current) {
          if (!latest.current) autoJoinPaused.current = true;
          setError(cause instanceof Error ? cause.message : '连接暂时中断，正在重连。');
        }
      } finally {
        if (!controller.signal.aborted) {
          setReady(true);
          timer = window.setTimeout(() => void poll(), 650);
        }
      }
    };
    void poll();
    return () => {
      mounted.current = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [refresh, join]);
  useEffect(() => {
    const restore = () => {
      if (pending.current) return;
      const saved = readToken(mode);
      if (saved !== token.current) {
        generation.current++;
        token.current = saved;
        autoJoinPaused.current = false;
        latest.current = null;
        setSnapshot(null);
      }
      void refresh(undefined, generation.current).catch(() => {
        /* Polling retries. */
      });
    };
    const storage = (event: StorageEvent) => {
      if (event.key === `tenpai.${mode}.session`) restore();
    };
    window.addEventListener('focus', restore);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener('focus', restore);
      window.removeEventListener('storage', storage);
    };
  }, [mode, refresh]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(
    () => onStatusChange(snapshot ? (snapshot.game ? 'playing' : 'waiting') : 'lobby'),
    [snapshot, onStatusChange],
  );
  useEffect(() => {
    if (exitSeen.current === exitRequest) return;
    exitSeen.current = exitRequest;
    if (snapshot || pending.current) setLeaving(true);
    else onLeave();
  }, [exitRequest, snapshot, onLeave]);
  const action = useCallback(
    async (value: FourRoomAction) => {
      if (pending.current || !latest.current) return;
      pending.current = true;
      generation.current++;
      setBusy(true);
      setError('');
      try {
        accept(
          await api<FourSnapshot>(`${prefix}/action`, token.current, {
            action: value,
            revision: latest.current.room.revision,
          }),
        );
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 409) {
          try {
            await refresh();
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : '连接中断，正在重连。');
          }
        } else setError(cause instanceof Error ? cause.message : '操作未成功。');
      } finally {
        pending.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [prefix, accept, refresh],
  );
  const leave = async () => {
    if (pending.current) return;
    pending.current = true;
    generation.current++;
    setBusy(true);
    setError('');
    try {
      await api(`${prefix}/leave`, token.current, {});
      remember(null);
      onLeave();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        remember(null);
        onLeave();
      } else {
        if (cause instanceof ApiError && cause.status === 409) {
          try {
            await refresh();
          } catch {
            /* Polling will restore the current room. */
          }
        }
        setError(cause instanceof Error ? cause.message : '离席失败，请重试。');
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <div className={`four-room ${snapshot?.game ? 'four-room-playing' : ''}`}>
      {error && (
        <p className="four-error" role="alert">
          {error}
        </p>
      )}
      {!snapshot ? (
        <main className="four-connection" aria-live="polite">
          <h1>{FOUR_MODE_NAMES[mode]}</h1>
          {ready && error && !busy ? (
            <>
              <p>暂时无法入座，请重试或返回首页。</p>
              <button
                className="button button-primary"
                onClick={() => {
                  autoJoinPaused.current = false;
                  setError('');
                  setReady(false);
                }}
              >
                重试
              </button>
              <button className="button button-outline" onClick={onLeave}>
                返回首页
              </button>
            </>
          ) : (
            <p>正在入座…</p>
          )}
        </main>
      ) : snapshot.room.status === 'aborted' ? (
        <main className="four-entry">
          <h1>本场已结束</h1>
          <p>
            {snapshot.room.forfeit
              ? `${snapshot.room.players.find((p) => p.seat === snapshot.room.forfeit!.loser)?.name ?? '玩家'}离席，该方判负。`
              : '本场对局已中止。'}
          </p>
          <button className="button button-outline" disabled={busy} onClick={() => void leave()}>
            返回界面
          </button>
          <button
            className="button button-primary"
            disabled={busy || snapshot.room.hostSeat !== snapshot.room.seat}
            title={snapshot.room.hostSeat !== snapshot.room.seat ? '等待房主重新开局' : undefined}
            onClick={() => void action({ type: 'reset' })}
          >
            重新开局
          </button>
        </main>
      ) : snapshot.game ? (
        <FourTable
          view={snapshot.game}
          room={snapshot.room}
          pending={busy}
          now={now}
          onAction={action}
          sound={sound}
          onReturn={() => void leave()}
        />
      ) : (
        <FourWaitingRoom snapshot={snapshot} pending={busy} onAction={action} onShare={onShare} />
      )}
      {leaving && (
        <div
          className="four-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="four-leave-title"
        >
          <section>
            <h2 id="four-leave-title">确认离席</h2>
            <p>
              {snapshot?.room.status === 'playing'
                ? '对局中离席将判你方失败，尚未结束的本局不会公开牌山。'
                : '离开当前房间，返回模式选择。'}
            </p>
            <button className="button button-primary" disabled={busy} onClick={() => void leave()}>
              确认离席
            </button>
            <button
              className="button button-outline"
              disabled={busy}
              onClick={() => setLeaving(false)}
            >
              取消
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
