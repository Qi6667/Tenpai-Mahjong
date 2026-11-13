import type { LobbyInfo } from '../contracts';

export function Lobby({
  lobby,
  name,
  setName,
  onJoin,
  joining,
}: {
  lobby: LobbyInfo | null;
  name: string;
  setName: (name: string) => void;
  onJoin: () => void;
  joining: boolean;
}) {
  const full = (lobby?.occupied ?? 0) >= 2;
  const roomUnavailable = full || lobby?.status === 'playing' || lobby?.status === 'aborted';
  return (
    <main className="lobby-main">
      <section className="room-entry">
        <div className="room-entry-title">
          <h1>选择模式</h1>
        </div>
        <form
          className="room-entry-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!roomUnavailable && !joining) onJoin();
          }}
        >
          <label className="nickname-field" htmlFor="nickname">
            <span>称呼</span>
            <input
              id="nickname"
              value={name}
              maxLength={16}
              autoComplete="nickname"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="mode-list">
            <section className="mode-row mode-row-active" aria-labelledby="duel-mode">
              <div className="mode-name">
                <h2 id="duel-mode">双人麻将</h2>
                <span className="mode-description">联机 · 1 号房</span>
              </div>
              <span className="mode-status">
                {roomUnavailable
                  ? '房间已满或对局进行中，请稍后再试'
                  : lobby?.occupied
                    ? (lobby.players[0]?.name ?? '一位玩家') + ' 等待中'
                    : '空闲'}{' '}
                · {lobby?.occupied ?? 0}/2
              </span>
              <button
                className="button button-primary"
                type="submit"
                disabled={joining || roomUnavailable || !name.trim()}
              >
                {joining ? '正在进入…' : roomUnavailable ? '暂时无法加入' : '进入房间'}
              </button>
            </section>
            <section className="mode-row" aria-labelledby="gates-mode">
              <div className="mode-name">
                <h2 id="gates-mode">过五关麻将</h2>
                <span className="mode-description">四人联机</span>
              </div>
              <span className="mode-status">尚未开放</span>
              <button className="button button-outline" type="button" disabled>
                未开放
              </button>
            </section>
            <section className="mode-row" aria-labelledby="solo-mode">
              <div className="mode-name">
                <h2 id="solo-mode">双人人机</h2>
                <span className="mode-description">单人练习</span>
              </div>
              <span className="mode-status">尚未开放</span>
              <button className="button button-outline" type="button" disabled>
                未开放
              </button>
            </section>
          </div>
        </form>
      </section>
    </main>
  );
}
