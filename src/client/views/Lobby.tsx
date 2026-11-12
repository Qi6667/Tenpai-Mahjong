import type { LobbyInfo } from '../contracts';
import { Tile } from '../tiles';
import { Icon } from '../components/Chrome';

function InkPortrait() {
  return (
    <svg viewBox="0 0 390 390" className="ink-portrait" aria-hidden="true">
      <defs>
        <pattern
          id="hatching"
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(30)"
        >
          <path d="M0 0v5" stroke="currentColor" strokeWidth="1" opacity=".3" />
        </pattern>
      </defs>
      <circle cx="195" cy="190" r="150" fill="none" stroke="currentColor" strokeWidth=".8" />
      {Array.from({ length: 28 }, (_, i) => (
        <path
          key={i}
          d={`M195 25v${i % 3 === 0 ? 37 : 14}`}
          transform={`rotate(${(i * 360) / 28} 195 190)`}
          stroke="currentColor"
          strokeWidth="1"
          opacity=".45"
        />
      ))}
      <path
        d="m79 357 28-95 46-30 11-44-22-22-12-65 22-49 69-25 66 50 1 80-24 42-3 33 43 28 16 97Z"
        fill="#e9e3d6"
        stroke="currentColor"
        strokeWidth="3"
      />
      <path
        d="m130 114 22-62 69-25 66 50 1 59-20-34-5 37-25-43-15 22-17-36-23 41-3-21-32 40-5-26-10 29Z"
        fill="currentColor"
      />
      <path
        d="m148 138 35-8 17 13m17-2 36-15M154 146l28-4-10 10Zm66 0 24-7-13 13ZM207 146l-8 33 12 2M184 201l39-7m-32 16 24-4m-57-42 7 21m86-24-11 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
      />
      <path
        d="m180 218 22 8 29-18-19 29-35 5-14-33Zm-27 14 31 27 28-22 49-7-27 37-38 89h-19l-36-87-22-22m30 23 29 22 18-15m-19 18-12 61m-57-92-21 78m153-86 23 86"
        fill="url(#hatching)"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="m63 335 44-13 18 8 49-7 33 12-4 12-50 9-26-4-42 11-22-4Zm141 0 43-9 29 13 35-12 23 12-5 14-56 10-26-15-44 0"
        fill="#e9e3d6"
        stroke="currentColor"
        strokeWidth="2"
      />
    </svg>
  );
}

export function Lobby({
  lobby,
  name,
  setName,
  onJoin,
  joining,
}: {
  lobby: LobbyInfo | null;
  name: string;
  setName: (s: string) => void;
  onJoin: () => void;
  joining: boolean;
}) {
  const full = (lobby?.occupied ?? 0) >= 2;
  return (
    <main className="lobby-main">
      <section className="lobby-intro">
        <div>
          <div className="eyebrow">
            <span className="short-line" /> ONLINE MAHJONG · FOR FRIENDS
          </div>
          <h1>
            牌逢对手，
            <br />
            <span>才有意思。</span>
          </h1>
          <p>
            一副牌，两个人。
            <br />
            在摸与猜之间，读懂对手的下一步。
          </p>
        </div>
        <div className="intro-aside">
          <span className="vertical-note">好 友 之 间 · 一 局 入 魂</span>
          <InkPortrait />
          <span className="portrait-caption">先手を取れ。心を読め。</span>
          <span className="tiny-seal">
            友人
            <br />
            限定
          </span>
        </div>
      </section>
      <section className="mode-section">
        <div className="section-label">
          <span>
            <span className="section-number">01</span> 选择你的牌局
          </span>
          <span className="nickname-field">
            <span>你的称呼</span>
            <input
              value={name}
              maxLength={16}
              onChange={(e) => setName(e.target.value)}
              aria-label="你的称呼"
            />
          </span>
        </div>
        <div className="mode-grid">
          <article className="mode-card mode-active">
            <div className="mode-card-content">
              <div className="mode-meta">
                <span className="live-dot" /> 现已开放 <span className="mode-badge">2 PLAYERS</span>
              </div>
              <span className="mode-jp">ふたり麻雀</span>
              <h2>双人麻将</h2>
              <p>
                抢先听牌，五张进攻。
                <br />
                你的听口，会被看穿吗？
              </p>
              <div className="card-room">
                <span className={`status-dot ${full ? 'status-full' : ''}`} />
                <span>
                  {full
                    ? '房间已满'
                    : lobby?.occupied
                      ? `${lobby.players?.[0]?.name ?? '一位友人'} 正在等候`
                      : '虚位以待'}
                </span>
                <span className="room-capacity">{lobby?.occupied ?? 0} / 2</span>
              </div>
              <button className="button button-primary" disabled={joining} onClick={onJoin}>
                {joining ? '正在入座…' : full ? '查看房间状态' : '进入唯一房间'}
                <Icon name="arrow" />
              </button>
            </div>
            <div className="hero-tiles" aria-hidden="true">
              <span className="tile-circle" />
              <div className="floating-tile floating-one">
                <Tile code="z7" />
              </div>
              <div className="floating-tile floating-two">
                <Tile code="m1" />
              </div>
              <div className="floating-tile floating-three">
                <Tile code="p5" />
              </div>
              <span className="hero-kanji">聴</span>
            </div>
            <div className="card-bottom">
              ROOM 01 <span>东风常在 · 只争自摸</span>
            </div>
          </article>
          <article className="mode-card mode-soon">
            <span className="mode-index">02</span>
            <div className="mode-meta">
              下一章 <span className="mode-badge">4 PLAYERS</span>
            </div>
            <div className="gates-art" aria-hidden="true">
              <i />
              <i />
              <i />
              <span>五</span>
            </div>
            <span className="mode-jp">五つの関門</span>
            <h2>过五关麻将</h2>
            <p>
              四人对局，步步过关。
              <br />
              另一种博弈，即将开场。
            </p>
            <span className="soon-label">
              筹备中 <span>COMING LATER</span>
            </span>
          </article>
          <article className="mode-card mode-soon">
            <span className="mode-index">03</span>
            <div className="mode-meta">
              未来计划 <span className="mode-badge">SOLO</span>
            </div>
            <div className="ai-art" aria-hidden="true">
              対<span>◇</span>
            </div>
            <span className="mode-jp">ひとり、腕試し</span>
            <h2>人机练习</h2>
            <p>
              随时落座，磨练读牌。
              <br />
              一个人，也能练好下一局。
            </p>
            <span className="soon-label">
              筹备中 <span>COMING LATER</span>
            </span>
          </article>
        </div>
      </section>
      <section className="lobby-notes">
        <span>无需注册 · 分享链接 · 友人入座</span>
        <span>
          <i /> 每种模式一间房，满员后请稍后再试
        </span>
      </section>
    </main>
  );
}
