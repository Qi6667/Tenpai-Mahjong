import { useCallback, useEffect, useRef, useState } from 'react';
import type { Snapshot, LobbyInfo, RoomAction } from './contracts';
import { api } from './api';
import { Brand, Icon, Rules } from './components/Chrome';
import { Lobby } from './views/Lobby';
import { WaitingRoom } from './views/WaitingRoom';
import { Table } from './views/Table';
import { playTileSound, speakCall } from './audio';

const SESSION_KEY = 'tenpai.session';

export function App() {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(SESSION_KEY)),
    [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [lobby, setLobby] = useState<LobbyInfo | null>(null);
  const [name, setName] = useState(
      () => localStorage.getItem('tenpai.name') ?? `雀客${Math.floor(100 + Math.random() * 900)}`,
    ),
    [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [rules, setRules] = useState(false),
    [sound, setSound] = useState(() => localStorage.getItem('tenpai.sound') !== 'off'),
    [now, setNow] = useState(Date.now()),
    [online, setOnline] = useState(true),
    [confirmLeave, setConfirmLeave] = useState(false);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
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
    const timer = window.setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  const updateSnapshot = useCallback(
    (value: Snapshot) =>
      setSnapshot((previous) =>
        previous && previous.room.revision > value.room.revision ? previous : value,
      ),
    [],
  );
  useEffect(() => {
    let disposed = false,
      busy = false;
    const refresh = async () => {
      if (busy) return;
      busy = true;
      try {
        const data = await api(token ? 'state' : 'lobby', token);
        if (disposed) return;
        setOnline(true);
        if (token) updateSnapshot(data.view ?? data);
        else setLobby(data);
      } catch (e) {
        if (disposed) return;
        setOnline(false);
        if ((e as { status?: number }).status === 401) {
          sessionStorage.removeItem(SESSION_KEY);
          setToken(null);
          setSnapshot(null);
          setError('座位已释放，请重新入座。');
        }
      } finally {
        busy = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), token ? 1000 : 3000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [token, updateSnapshot]);
  const join = async () => {
    setPending(true);
    setError('');
    try {
      const data = await api('join', null, {
        name: name.trim() || '无名雀客',
        durationMinutes: 30,
      });
      sessionStorage.setItem(SESSION_KEY, data.token);
      setToken(data.token);
      updateSnapshot(data.view ?? data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  };
  const action = useCallback(
    async (a: RoomAction) => {
      if (!token || !snapshotRef.current) return;
      setPending(true);
      setError('');
      try {
        const previousGame = snapshotRef.current.game;
        const callOption =
          a.type === 'call' || a.type === 'kan'
            ? [...(previousGame?.actions.calls ?? []), ...(previousGame?.actions.kans ?? [])].find(
                (o) => o.id === a.option,
              )
            : undefined;
        const data = await api('action', token, {
          action: a,
          revision: snapshotRef.current.room.revision,
        });
        updateSnapshot(data.view ?? data);
        playTileSound(sound);
        if (callOption) {
          speakCall(
            callOption.type === 'chi' ? 'chi' : callOption.type === 'pon' ? 'pon' : 'kan',
            sound,
          );
        }
        if (a.type === 'discard' && a.declare === 'riichi') speakCall('riichi', sound);
        if (a.type === 'tsumo') speakCall('tsumo', sound);
      } catch (e) {
        const err = e as Error & { status?: number };
        if (err.status === 409) {
          try {
            const data = await api('state', token);
            updateSnapshot(data.view ?? data);
          } catch {
            setOnline(false);
          }
        } else setError(err.message);
      } finally {
        setPending(false);
      }
    },
    [token, sound, updateSnapshot],
  );
  const leave = async () => {
    if (!token) return;
    setPending(true);
    try {
      await api('leave', token, {});
      sessionStorage.removeItem(SESSION_KEY);
      setToken(null);
      setSnapshot(null);
      setConfirmLeave(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  };
  const share = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}`);
      setNotice('邀请链接已复制，发给朋友即可入座。');
    } catch {
      setNotice(`邀请链接：${window.location.origin}`);
    }
  };
  const inRoom = !!snapshot && !!token;
  return (
    <div className={`app ${inRoom ? 'app-room' : ''}`}>
      <header className="site-header">
        <Brand light={inRoom} onClick={() => (inRoom ? setConfirmLeave(true) : undefined)} />
        <nav>
          <span className="header-room-label">
            {inRoom ? '双人麻将 / ROOM 01' : '友人之间，随时开局'}
          </span>
          <button className="header-link" onClick={() => setRules(true)}>
            玩法说明 <Icon name="help" />
          </button>
          <button
            className="icon-button"
            onClick={() => {
              setSound(!sound);
              playTileSound(!sound);
            }}
            aria-label={sound ? '关闭音效' : '开启音效'}
            title="浏览器合成音效与日语语音（真人配音待接入）"
          >
            <Icon name={sound ? 'sound' : 'mute'} />
          </button>
          {inRoom && (
            <>
              <button
                className="icon-button"
                onClick={() => void share()}
                aria-label="复制邀请链接"
              >
                <Icon name="share" />
              </button>
              <button className="header-link leave-link" onClick={() => setConfirmLeave(true)}>
                离席
              </button>
            </>
          )}
        </nav>
      </header>
      {!online && <div className="connection-banner">连接暂时中断，正在重连。请保留当前页面。</div>}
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
      {token && !snapshot ? (
        <main className="loading-screen">
          <span className="loading-seal">天</span>
          <p>正在回到你的座位…</p>
        </main>
      ) : inRoom ? (
        snapshot.room.status === 'aborted' ? (
          <main className="waiting-main abort-main">
            <span className="eyebrow">TABLE PAUSED</span>
            <h1>本场对局已结束</h1>
            <p>一位玩家已离席或长时间断线。房主可以重新开放房间，等待友人入座。</p>
            {snapshot.room.hostSeat === snapshot.room.seat ? (
              <button
                className="button button-primary"
                disabled={pending}
                onClick={() => void action({ type: 'reset' })}
              >
                重新开放房间 <Icon name="arrow" />
              </button>
            ) : (
              <p>等待房主重新开放房间，或点击右上角「离席」。</p>
            )}
          </main>
        ) : snapshot.game ? (
          <Table
            view={snapshot.game}
            room={snapshot.room}
            onAction={action}
            pending={pending}
            now={now}
            sound={sound}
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
          setName={setName}
          onJoin={() => void join()}
          joining={pending}
        />
      )}
      <footer className="site-footer">
        <span>
          天听 <i /> 友人麻将室
        </span>
        <span>
          一局好牌，一位老友。<span className="footer-mark">發</span>
        </span>
      </footer>
      {rules && <Rules onClose={() => setRules(false)} />}{' '}
      {confirmLeave && (
        <div className="modal-backdrop">
          <section
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-title"
          >
            <span className="eyebrow">LEAVE TABLE</span>
            <h2 id="leave-title">准备离席？</h2>
            <p>{snapshot?.game ? '当前对局将结束，双方回到房间。' : '你的座位将立即释放。'}</p>
            <div>
              <button className="button button-outline" onClick={() => setConfirmLeave(false)}>
                继续留座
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
