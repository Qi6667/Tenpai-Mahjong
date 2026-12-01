import { useCallback, useEffect, useRef, useState } from 'react';
import type { Snapshot, LobbyInfo, RoomAction } from './contracts';
import { api, ApiError } from './api';
import { Icon, Rules } from './components/Chrome';
import { YakuGuide } from './components/YakuGuide';
import { Lobby } from './views/Lobby';
import { WaitingRoom } from './views/WaitingRoom';
import { Table } from './views/Table';
import { ReplayBrowser } from './views/ReplayBrowser';
import { playTileSound, speakCall } from './audio';
import type { FourMode } from '../game/four/types';
import { FourShell } from './FourShell';
import './header-controls.css';
import './ink-art.css';

const SESSION_KEY = 'tenpai.session';
type SessionStatus = 'restoring' | 'lobby' | 'joined';
type StateResponse = Snapshot | { view: Snapshot };
interface JoinResponse {
  token: string;
  view: Snapshot;
}
const getSnapshot = (response: StateResponse): Snapshot =>
  'view' in response ? response.view : response;
const unauthorized = (error: unknown) => error instanceof ApiError && error.status === 401;

function saveCredential(token: string | null) {
  try {
    if (token) localStorage.setItem(SESSION_KEY, token);
    else localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* The HttpOnly session cookie still supports browsers without local storage. */
  }
}
function readCredential(): string | null {
  try {
    const saved = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
    if (saved) saveCredential(saved);
    return saved || null;
  } catch {
    return null;
  }
}

const FOUR_MODES = new Set<string>(['standard', 'team', 'challenge']);

export function App() {
  const [mode, setMode] = useState<FourMode | null>(() => {
    const linked = new URLSearchParams(window.location.search).get('mode');
    const saved = localStorage.getItem('tenpai.active-mode');
    const initial = linked ?? saved;
    return initial && FOUR_MODES.has(initial) ? (initial as FourMode) : null;
  });
  const chooseMode = (next: FourMode | null) => {
    if (next) localStorage.setItem('tenpai.active-mode', next);
    else localStorage.removeItem('tenpai.active-mode');
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('mode', next);
    else url.searchParams.delete('mode');
    window.history.replaceState(null, '', url);
    setMode(next);
  };
  return mode ? (
    <FourShell key={mode} mode={mode} onLeave={() => chooseMode(null)} />
  ) : (
    <DuelApp onChooseFour={chooseMode} />
  );
}

function DuelApp({ onChooseFour }: { onChooseFour: (mode: FourMode) => void }) {
  const [initialCredential] = useState(readCredential);
  const credentialRef = useRef(initialCredential);
  const [status, setStatus] = useState<SessionStatus>('restoring');
  const statusRef = useRef<SessionStatus>('restoring');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const snapshotRef = useRef<Snapshot | null>(null);
  const [lobby, setLobby] = useState<LobbyInfo | null>(null);
  const [name, setName] = useState(
    () => localStorage.getItem('tenpai.name') ?? '雀客' + Math.floor(100 + Math.random() * 900),
  );
  const [sound, setSound] = useState(() => localStorage.getItem('tenpai.sound') !== 'off');
  const [pending, setPending] = useState(false);
  const operationRef = useRef<object | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rules, setRules] = useState(false);
  const [yaku, setYaku] = useState(false);
  const [replaysOpen, setReplaysOpen] = useState(false);
  const closeReplays = useCallback(() => setReplaysOpen(false), []);
  const [now, setNow] = useState(Date.now());
  const [online, setOnline] = useState(true);
  const [confirmLeave, setConfirmLeave] = useState(false);
  // A generation invalidates earlier responses when an operation or cross-tab change begins.
  const generationRef = useRef(0);
  const [pollGeneration, setPollGeneration] = useState(0);
  const invalidateRequests = useCallback(() => {
    generationRef.current += 1;
    setPollGeneration(generationRef.current);
  }, []);
  const changeStatus = useCallback((next: SessionStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);
  const clearSnapshot = useCallback(() => {
    snapshotRef.current = null;
    setSnapshot(null);
  }, []);
  const updateSnapshot = useCallback((value: Snapshot) => {
    const previous = snapshotRef.current;
    if (previous && previous.room.revision > value.room.revision) return;
    snapshotRef.current = value;
    setSnapshot(value);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    localStorage.setItem('tenpai.name', name);
  }, [name]);
  useEffect(() => {
    localStorage.setItem('tenpai.sound', sound ? 'on' : 'off');
  }, [sound]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const generation = generationRef.current;
    const controller = new AbortController();
    let disposed = false;
    let timer: number | undefined;
    const isCurrent = () => !disposed && generationRef.current === generation;

    async function showLobby() {
      clearSnapshot();
      changeStatus('lobby');
      const data = await api<LobbyInfo>('lobby', null, undefined, controller.signal);
      if (isCurrent()) setLobby(data);
    }
    async function restoreOrRefresh() {
      const token = credentialRef.current;
      try {
        const data = await api<StateResponse>('state', token, undefined, controller.signal);
        if (!isCurrent()) return;
        updateSnapshot(getSnapshot(data));
        changeStatus('joined');
      } catch (failure) {
        if (!isCurrent()) return;
        if (!unauthorized(failure)) throw failure;
        // An old bearer may coexist with a valid newer cookie. Try cookie auth once.
        const wasJoined = statusRef.current === 'joined';
        saveCredential(null);
        credentialRef.current = null;
        clearSnapshot();
        changeStatus('restoring');
        if (token) {
          try {
            const data = await api<StateResponse>('state', null, undefined, controller.signal);
            if (!isCurrent()) return;
            updateSnapshot(getSnapshot(data));
            changeStatus('joined');
            return;
          } catch (cookieFailure) {
            if (!isCurrent()) return;
            if (!unauthorized(cookieFailure)) throw cookieFailure;
          }
        }
        if (wasJoined) setNotice('座位已释放，请重新进入房间。');
        await showLobby();
      }
    }
    async function refresh() {
      try {
        // The action response supplies the next snapshot; polling must not race that request.
        if (operationRef.current) return;
        if (statusRef.current === 'lobby') {
          const data = await api<LobbyInfo>('lobby', null, undefined, controller.signal);
          if (isCurrent()) setLobby(data);
        } else await restoreOrRefresh();
        if (isCurrent()) setOnline(true);
      } catch (failure) {
        if (isCurrent() && !(failure instanceof DOMException && failure.name === 'AbortError'))
          setOnline(false);
      } finally {
        if (isCurrent())
          timer = window.setTimeout(
            () => void refresh(),
            document.hidden
              ? 1500
              : statusRef.current === 'lobby'
                ? 3000
                : snapshotRef.current?.game && snapshotRef.current.room.status !== 'aborted'
                  ? 350
                  : 1000,
          );
      }
    }
    void refresh();
    return () => {
      disposed = true;
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [pollGeneration, changeStatus, clearSnapshot, updateSnapshot]);

  useEffect(() => {
    const syncSession = (event: StorageEvent) => {
      if (event.key !== SESSION_KEY) return;
      credentialRef.current = event.newValue || null;
      clearSnapshot();
      changeStatus('restoring');
      invalidateRequests();
    };
    const refreshOnFocus = () => {
      // A focus event must not discard the successful response to an in-flight operation.
      if (operationRef.current) return;
      if (statusRef.current === 'lobby') changeStatus('restoring');
      invalidateRequests();
    };
    window.addEventListener('storage', syncSession);
    window.addEventListener('focus', refreshOnFocus);
    return () => {
      window.removeEventListener('storage', syncSession);
      window.removeEventListener('focus', refreshOnFocus);
    };
  }, [changeStatus, clearSnapshot, invalidateRequests]);

  const beginOperation = () => {
    if (operationRef.current) return null;
    const operation = {};
    operationRef.current = operation;
    invalidateRequests();
    setPending(true);
    setError('');
    return operation;
  };
  const finishOperation = (operation: object) => {
    if (operationRef.current !== operation) return;
    operationRef.current = null;
    setPending(false);
  };
  const join = async () => {
    const operation = beginOperation();
    if (!operation) return;
    const generation = generationRef.current;
    try {
      const data = await api<JoinResponse>('join', credentialRef.current, {
        name: name.trim() || '无名雀客',
        durationMinutes: 30,
        targetScore: 30000,
      });
      if (generationRef.current !== generation) return;
      credentialRef.current = data.token;
      saveCredential(data.token);
      updateSnapshot(data.view);
      changeStatus('joined');
      setOnline(true);
      invalidateRequests();
    } catch (failure) {
      if (generationRef.current === generation) setError((failure as Error).message);
    } finally {
      finishOperation(operation);
    }
  };
  const action = useCallback(
    async (action: RoomAction) => {
      if (statusRef.current !== 'joined' || !snapshotRef.current || operationRef.current) return;
      const operation = {};
      operationRef.current = operation;
      // Invalidate synchronously, before a prior poll can replace the local discard preview.
      invalidateRequests();
      setPending(true);
      setError('');
      const generation = generationRef.current;
      const previousGame = snapshotRef.current.game;
      const callOption =
        action.type === 'call' || action.type === 'kan'
          ? [...(previousGame?.actions.calls ?? []), ...(previousGame?.actions.kans ?? [])].find(
              (option) => option.id === action.option,
            )
          : undefined;
      try {
        const data = await api<StateResponse>('action', credentialRef.current, {
          action,
          revision: snapshotRef.current.room.revision,
        });
        if (generationRef.current !== generation) return;
        updateSnapshot(getSnapshot(data));
        setNow(Date.now());
        // Table sounds manual discards; OpponentHand sounds the opponent's landing animation.
        // Advance always discards the current attack tile before drawing the next one.
        if (action.type === 'advance') playTileSound(sound);
        if (callOption)
          speakCall(
            callOption.type === 'chi' ? 'chi' : callOption.type === 'pon' ? 'pon' : 'kan',
            sound,
          );
        if (action.type === 'discard' && action.declare === 'riichi') speakCall('riichi', sound);
        if (action.type === 'tsumo') speakCall('tsumo', sound);
      } catch (failure) {
        if (generationRef.current !== generation) return;
        if (unauthorized(failure)) {
          changeStatus('restoring');
          invalidateRequests();
        } else if (failure instanceof ApiError && failure.status === 409) {
          try {
            const data = await api<StateResponse>('state', credentialRef.current);
            if (generationRef.current === generation) updateSnapshot(getSnapshot(data));
          } catch (refreshFailure) {
            if (generationRef.current !== generation) return;
            if (unauthorized(refreshFailure)) {
              changeStatus('restoring');
              invalidateRequests();
            } else setOnline(false);
          }
        } else setError((failure as Error).message);
      } finally {
        finishOperation(operation);
      }
    },
    [changeStatus, invalidateRequests, sound, updateSnapshot],
  );

  const leave = async () => {
    const operation = beginOperation();
    if (!operation) return;
    const generation = generationRef.current;
    try {
      try {
        await api('leave', credentialRef.current, {});
      } catch (failure) {
        if (!unauthorized(failure)) throw failure;
        try {
          await api('leave', null, {});
        } catch (cookieFailure) {
          if (!unauthorized(cookieFailure)) throw cookieFailure;
        }
      }
      if (generationRef.current !== generation) return;
      saveCredential(null);
      credentialRef.current = null;
      clearSnapshot();
      setLobby(null);
      changeStatus('lobby');
      setConfirmLeave(false);
      invalidateRequests();
    } catch (failure) {
      if (generationRef.current === generation) setError((failure as Error).message);
    } finally {
      finishOperation(operation);
    }
  };
  const share = async () => {
    const link = window.location.origin + window.location.pathname;
    try {
      await navigator.clipboard.writeText(link);
      setNotice('邀请链接已复制。');
    } catch {
      setNotice('邀请链接：' + link);
    }
  };
  const inRoom = status === 'joined' && snapshot !== null;
  const playing = inRoom && snapshot.game !== null && snapshot.room.status !== 'aborted';
  const canBrowseReplays = status === 'lobby';
  useEffect(() => {
    if (!canBrowseReplays) setReplaysOpen(false);
  }, [canBrowseReplays]);
  const playerName = inRoom
    ? (snapshot.game?.players[snapshot.room.seat].name ??
      snapshot.room.players.find((player) => player.seat === snapshot.room.seat)?.name ??
      name)
    : name;
  return (
    <div className={'app' + (inRoom ? ' app-room' : '') + (playing ? ' app-playing' : '')}>
      <header className="site-header">
        {inRoom ? (
          <span className="header-player-name">{playerName}</span>
        ) : (
          <label className="header-nickname" htmlFor="player-nickname">
            <span>称呼</span>
            <input
              id="player-nickname"
              value={name}
              maxLength={16}
              autoComplete="nickname"
              placeholder="你的称呼"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
        )}
        <nav aria-label="房间操作">
          {canBrowseReplays && (
            <button className="header-link" onClick={() => setReplaysOpen(true)}>
              牌谱
            </button>
          )}
          <button className="header-link" onClick={() => setRules(true)}>
            规则
          </button>
          <button className="header-link header-yaku" onClick={() => setYaku(true)}>
            役种
          </button>
          <button
            className="header-link header-volume"
            onClick={() => {
              setSound(!sound);
            }}
            aria-label={sound ? '音量：已开启，点击关闭' : '音量：已关闭，点击开启'}
            aria-pressed={sound}
            title={sound ? '音量已开启' : '音量已关闭'}
          >
            音量
          </button>
          {inRoom && (
            <>
              <button
                className="header-link"
                onClick={() => void share()}
                aria-label="分享"
                title="复制邀请链接"
              >
                分享
              </button>
              <button className="header-link leave-link" onClick={() => setConfirmLeave(true)}>
                离席
              </button>
            </>
          )}
        </nav>
      </header>
      {!online && <div className="connection-banner">连接中断，正在重连。</div>}
      {error && (
        <div className="error-toast" role="alert">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="关闭提示">
            <Icon name="close" />
          </button>
        </div>
      )}
      {notice && (
        <div className="notice-toast" role="status">
          {notice}
        </div>
      )}
      {status === 'restoring' ? (
        <main className="loading-screen">
          <p role="status">正在恢复座位…</p>
        </main>
      ) : inRoom ? (
        snapshot.room.status === 'aborted' ? (
          <main className="waiting-main abort-main">
            <h1>{snapshot.room.forfeit ? '本场对局已结束' : '本场对局已中止'}</h1>
            <p>
              {snapshot.room.forfeit && snapshot.game
                ? `${snapshot.game.players[snapshot.room.forfeit.loser].name} 离席，本场判负。${snapshot.room.forfeit.winner === null ? '' : `${snapshot.game.players[snapshot.room.forfeit.winner].name} 获胜。`}`
                : '一位玩家已离席或座位保留时间已过。'}
            </p>
            <div>
              <button
                className="button button-outline"
                disabled={pending}
                onClick={() => void leave()}
              >
                返回界面
              </button>
              <button
                className="button button-primary"
                disabled={pending || snapshot.room.hostSeat !== snapshot.room.seat}
                title={
                  snapshot.room.hostSeat !== snapshot.room.seat ? '等待房主重新开局' : undefined
                }
                onClick={() => void action({ type: 'reset' })}
              >
                重新开局
              </button>
            </div>
          </main>
        ) : snapshot.game ? (
          <Table
            view={snapshot.game}
            room={snapshot.room}
            onAction={action}
            pending={pending}
            now={now}
            sound={sound}
            onReturn={() => void leave()}
          />
        ) : (
          <WaitingRoom
            snapshot={snapshot}
            onAction={action}
            pending={pending}
            onShare={() => void share()}
          />
        )
      ) : (
        <Lobby
          lobby={lobby}
          name={name}
          onJoin={() => void join()}
          joining={pending}
          onChooseMode={onChooseFour}
        />
      )}
      {rules && <Rules onClose={() => setRules(false)} />}
      {yaku && <YakuGuide onClose={() => setYaku(false)} />}
      {replaysOpen && canBrowseReplays && (
        <ReplayBrowser onClose={closeReplays} viewerName={playerName} />
      )}
      {confirmLeave && (
        <div className="modal-backdrop">
          <section
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-title"
          >
            <h2 id="leave-title">确认离席？</h2>
            <p>
              {snapshot?.game && snapshot.game.phase !== 'matchEnd' && !snapshot.room.forfeit
                ? '对局中离席将判负，已完成各局的牌谱会保留。只想暂时离开时，直接关闭页面即可。'
                : '离席会释放座位。直接关闭页面后，仍可打开链接回到原座位。'}
            </p>
            <div>
              <button className="button button-outline" onClick={() => setConfirmLeave(false)}>
                留在房间
              </button>
              <button
                className="button button-primary"
                disabled={pending}
                onClick={() => void leave()}
              >
                确认离席
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
