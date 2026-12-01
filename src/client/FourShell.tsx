import { useCallback, useEffect, useState } from 'react';
import type { FourMode } from '../game/four/types';
import { FourRoom } from './four/FourRoom';
import { Rules } from './components/Chrome';
import { YakuGuide } from './components/YakuGuide';
import './header-controls.css';

export function FourShell({ mode, onLeave }: { mode: FourMode; onLeave: () => void }) {
  const [name] = useState(
    () => localStorage.getItem('tenpai.name') ?? '雀客' + Math.floor(100 + Math.random() * 900),
  );
  const [sound, setSound] = useState(() => localStorage.getItem('tenpai.sound') !== 'off');
  const [status, setStatus] = useState<'lobby' | 'waiting' | 'playing' | 'replay'>('lobby');
  const [exitRequest, setExitRequest] = useState(0);
  const [rules, setRules] = useState(false);
  const [yaku, setYaku] = useState(false);
  const [notice, setNotice] = useState('');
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
  const share = useCallback(async () => {
    const link = new URL(window.location.pathname, window.location.origin);
    link.searchParams.set('mode', mode);
    try {
      await navigator.clipboard.writeText(link.href);
      setNotice('邀请链接已复制。');
    } catch {
      setNotice('邀请链接：' + link.href);
    }
  }, [mode]);
  return (
    <div className={`app app-room${status === 'playing' ? ' app-playing' : ''}`}>
      <header className="site-header">
        <span className="header-player-name">{name}</span>
        <nav aria-label="房间操作">
          <button className="header-link" onClick={() => setRules(true)}>
            规则
          </button>
          <button className="header-link header-yaku" onClick={() => setYaku(true)}>
            役种
          </button>
          <button
            className="header-link header-volume"
            aria-pressed={sound}
            aria-label={sound ? '音量：已开启，点击关闭' : '音量：已关闭，点击开启'}
            onClick={() => setSound(!sound)}
          >
            音量
          </button>
          <button className="header-link" onClick={() => void share()}>
            分享
          </button>
          <button className="header-link leave-link" onClick={() => setExitRequest((n) => n + 1)}>
            {status === 'lobby' ? '返回首页' : '离席'}
          </button>
        </nav>
      </header>
      {notice && (
        <div className="notice-toast" role="status">
          {notice}
        </div>
      )}
      <FourRoom
        mode={mode}
        name={name}
        sound={sound}
        onLeave={onLeave}
        onShare={() => void share()}
        onStatusChange={setStatus}
        exitRequest={exitRequest}
      />
      {rules && <Rules onClose={() => setRules(false)} initialMode={mode} />}
      {yaku && <YakuGuide onClose={() => setYaku(false)} />}
    </div>
  );
}
