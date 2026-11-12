import { useEffect, useState } from 'react';
import type { CallOption, GameView, PlayerView, Seat } from '../../game/types';
import type { RoomAction, RoomInfo } from '../contracts';
import { Tile, TILE_TYPES, tileName } from '../tiles';
import { playTileSound } from '../audio';
import { Icon } from '../components/Chrome';

const PHASE_NAMES: Record<GameView['phase'], string> = {
  race: '抢先听牌',
  response: '鸣牌确认',
  guess: '看破听口',
  attack: '五张进攻',
  roundEnd: '本局结束',
  matchEnd: '对局结束',
};
const CALL_NAMES: Record<string, string> = {
  chi: '吃',
  pon: '碰',
  kan: '明杠',
  ankan: '暗杠',
  kakan: '加杠',
};

function formatTime(deadline: number, now: number, maxSeconds: number) {
  const total = Math.min(maxSeconds, Math.max(0, Math.ceil((deadline - now) / 1000)));
  return `${Math.floor(total / 60)
    .toString()
    .padStart(2, '0')}:${(total % 60).toString().padStart(2, '0')}`;
}

function PlayerBadge({
  player,
  opponent = false,
  active = false,
  role,
}: {
  player: PlayerView;
  opponent?: boolean;
  active?: boolean;
  role?: string;
}) {
  return (
    <div
      className={`player-badge ${opponent ? 'opponent-badge' : ''} ${active ? 'player-active' : ''}`}
    >
      <span className="player-avatar">
        {player.name.slice(0, 1)}
        <span>{player.wind}</span>
      </span>
      <div className="player-identity">
        <b>
          {player.name}
          {!opponent && <small>你</small>}
        </b>
        <span>
          {role ??
            (player.declared === 'riichi'
              ? '立直'
              : player.declared === 'tenpai'
                ? '已听牌'
                : '门前对局')}{' '}
          · <i className="riichi-stick" />
          {player.sticks}
        </span>
      </div>
      <strong className="player-score">
        {player.score.toLocaleString()}
        <small>点</small>
      </strong>
    </div>
  );
}
function Melds({ player }: { player: PlayerView }) {
  return (
    <div className="melds">
      {player.melds.map((meld, i) => (
        <div key={i} className="meld" title={CALL_NAMES[meld.type]}>
          {meld.tiles.map((tile, j) => (
            <Tile
              key={j}
              code={tile}
              small
              back={meld.type === 'ankan' && (j === 0 || j === 3)}
              rotated={meld.type !== 'ankan' && j === 0}
            />
          ))}
          <small>{CALL_NAMES[meld.type]}</small>
        </div>
      ))}
    </div>
  );
}
function River({
  player,
  opponent = false,
  revealed = false,
}: {
  player: PlayerView;
  opponent?: boolean;
  revealed?: boolean;
}) {
  return (
    <div className={`river ${opponent ? 'opponent-river' : ''}`}>
      <span className="river-label">{opponent ? '对手牌河' : '你的牌河'}</span>
      <div className="river-grid">
        {player.river.map((discard, i) => (
          <div
            key={i}
            className={`discard ${discard.tsumogiri ? 'tsumogiri' : 'tedashi'} ${discard.called ? 'discard-called' : ''}`}
            title={
              !revealed && (discard.hidden || discard.tile === 'back')
                ? '背面弃牌 · 放过自摸'
                : `${tileName(discard.tile)} · ${discard.hidden ? '放过自摸后亮牌' : discard.tsumogiri ? '摸切' : '手切'}${discard.riichi ? ' · 立直宣言牌' : ''}${discard.called ? ' · 已被鸣牌' : ''}`
            }
          >
            <Tile
              code={discard.tile}
              small
              back={!revealed && (discard.hidden || discard.tile === 'back')}
              rotated={discard.riichi}
              muted={discard.tsumogiri}
            />
            <span className="discard-origin">
              {discard.hidden ? '扣' : discard.called ? '鸣' : discard.tsumogiri ? '摸' : '手'}
            </span>
          </div>
        ))}
      </div>
      {!player.river.length && <span className="empty-river">尚无舍牌</span>}
    </div>
  );
}

function CallChoices({
  options,
  type,
  onAction,
  pending,
}: {
  options: CallOption[];
  type: 'call' | 'kan';
  onAction: (a: RoomAction) => Promise<void>;
  pending: boolean;
}) {
  return (
    <>
      {options.map((option) => (
        <button
          key={option.id}
          className="call-choice"
          disabled={pending}
          onClick={() => onAction({ type, option: option.id })}
        >
          <span>{CALL_NAMES[option.type]}</span>
          <span>
            {option.tiles.map((tile, i) => (
              <Tile key={i} code={tile} tiny />
            ))}
          </span>
        </button>
      ))}
    </>
  );
}

export function Table({
  view,
  room,
  onAction,
  pending,
  now,
  sound,
}: {
  view: GameView;
  room: RoomInfo;
  onAction: (a: RoomAction) => Promise<void>;
  pending: boolean;
  now: number;
  sound: boolean;
}) {
  const me = view.players[view.me],
    otherSeat = (1 - view.me) as Seat,
    opponent = view.players[otherSeat],
    myTurn = view.turn === view.me;
  const [declaration, setDeclaration] = useState<'riichi' | 'tenpai' | null>(null),
    [guess, setGuess] = useState<string | null>(null),
    [fast, setFast] = useState(false),
    [auto, setAuto] = useState(true);
  const isEnd = view.phase === 'roundEnd' || view.phase === 'matchEnd';
  const attackMine = view.phase === 'attack' && view.attacker === view.me;
  const showGuessPalette = view.attacker !== null && view.attacker !== view.me && !isEnd;
  const role = (seat: Seat) =>
    view.attacker === null ? undefined : view.attacker === seat ? '进攻方' : '防守方';
  useEffect(() => {
    setDeclaration(null);
    setGuess(null);
  }, [view.eventId, view.phase]);
  useEffect(() => {
    if (!attackMine || pending || !auto) return;
    // Each draw and discard is a distinct server action. Stop for a win or legal kan.
    const action: RoomAction | null = view.actions.canDraw
      ? { type: 'draw' }
      : view.actions.canTsumo || view.actions.kans.length
        ? null
        : me.drawnIndex !== null && view.actions.discardIndices.includes(me.drawnIndex)
          ? { type: 'discard', index: me.drawnIndex }
          : null;
    if (!action) return;
    const timer = window.setTimeout(() => void onAction(action), fast ? 430 : 1100);
    return () => window.clearTimeout(timer);
  }, [
    attackMine,
    pending,
    auto,
    view.eventId,
    fast,
    onAction,
    view.actions.canDraw,
    view.actions.canTsumo,
    view.actions.kans.length,
    me.drawnIndex,
  ]);
  const eligible =
    declaration === 'riichi'
      ? view.actions.riichiIndices
      : declaration === 'tenpai'
        ? view.actions.tenpaiIndices
        : view.actions.discardIndices;
  const discard = (index: number) => {
    if (!eligible.includes(index) || pending) return;
    playTileSound(sound);
    void onAction({
      type: 'discard',
      index,
      ...(declaration ? { declare: declaration } : {}),
    });
  };
  const guessedTiles = new Set(view.guesses.map((g) => g.tile));
  let instruction = '等待对手操作…';
  if (view.phase === 'race')
    instruction = myTurn ? '轮到你了 · 点击手牌打出' : '对手正在摸打 · 观察牌河';
  if (view.phase === 'response')
    instruction = view.actions.canPass ? '可以鸣牌，或点击「过」继续' : '等待对手确认鸣牌';
  if (view.phase === 'guess')
    instruction = view.actions.canGuess
      ? `第 ${view.guessesThisBatch + 1} 次猜牌 · 选一种你认为的听口`
      : '对手正在猜你的听口';
  if (attackMine)
    instruction = view.actions.canTsumo
      ? '可以自摸！也可扣牌放过，继续争取更高分。'
      : `五张进攻 · 本轮还可摸 ${view.attackDrawsLeft} 张`;
  if (view.phase === 'attack' && !attackMine) instruction = '对手逐张摸切中 · 观察新出现的牌';
  if (declaration)
    instruction = `${declaration === 'riichi' ? '立直' : '听牌'}宣言 · 请选择亮起的牌打出`;
  return (
    <main className="game-main">
      <div className="game-workspace">
        <section className="mahjong-table" aria-label="双人麻将牌桌">
          <div className="table-grain" />
          <div className="table-corner corner-tl" />
          <div className="table-corner corner-tr" />
          <div className="table-corner corner-bl" />
          <div className="table-corner corner-br" />
          <div className="opponent-area">
            <PlayerBadge
              player={opponent}
              opponent
              active={view.turn === otherSeat}
              role={role(otherSeat)}
            />
            <div className="opponent-hand">
              {opponent.hand
                ? opponent.hand.map((tile, i) => (
                    <Tile key={i} code={tile} small drawn={i === opponent.drawnIndex} />
                  ))
                : Array.from({ length: opponent.concealedCount }, (_, i) => (
                    <Tile key={i} back small />
                  ))}
              <Melds player={opponent} />
            </div>
          </div>
          <div className="rivers-area">
            <River player={opponent} opponent revealed={isEnd} />
            <div className="table-center">
              <div className="center-side">
                <span>宝牌指示</span>
                <div className="dora-tiles">
                  {view.dora.map((d, i) => (
                    <Tile key={i} code={d} tiny />
                  ))}
                </div>
              </div>
              <div className="compass">
                <span className="compass-top">東</span>
                <div>
                  <small>东风 · 第 {view.round} 局</small>
                  <b>
                    {view.remaining}
                    <span>枚</span>
                  </b>
                  <small>{PHASE_NAMES[view.phase]}</small>
                </div>
                <span className="compass-bottom">西</span>
              </div>
              <div className="center-side center-right">
                <span>立直供托</span>
                <strong>
                  <i className="riichi-stick" /> {view.riichiPot.toLocaleString()}
                </strong>
                <span className="dice">
                  {view.dice.map((d, i) => (
                    <span key={i}>{['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][d]}</span>
                  ))}
                </span>
              </div>
            </div>
            <River player={me} revealed={isEnd} />
          </div>
          <div className="table-watermark">
            天听<span>TENPAI CLUB</span>
          </div>
          <div className="me-area">
            <PlayerBadge player={me} active={myTurn} role={role(view.me)} />
            <Melds player={me} />
          </div>
          <div className="table-legend">
            <span>
              <i className="legend-solid" /> 手切
            </span>
            <span>
              <i className="legend-muted" /> 摸切
            </span>
            <span>横牌：立直</span>
          </div>
        </section>
        <section className="hand-panel">
          <div className="hand-instruction">
            <span className={`status-dot ${myTurn ? '' : 'idle-dot'}`} />
            {instruction}
            <span className="hand-turn-count">第 {me.draws} / 18 巡</span>
          </div>
          {showGuessPalette ? (
            <div className="guess-palette" aria-label="选择猜测的听牌">
              <div className="guess-palette-heading">
                <b>看破听口</b>
                <span>
                  {view.actions.canGuess ? '每轮两种 · 逐次确认' : '进攻方摸切中 · 等待下一轮'}
                </span>
              </div>
              {['m', 'p', 's', 'z'].map((suit) => (
                <div className="guess-suit" key={suit}>
                  <span>
                    {({ m: '万', p: '筒', s: '索', z: '字' } as Record<string, string>)[suit]}
                  </span>
                  {TILE_TYPES.filter((t) => t[0] === suit).map((tile) => (
                    <Tile
                      key={tile}
                      code={tile}
                      small
                      selected={guess === tile}
                      disabled={pending || !view.actions.canGuess || guessedTiles.has(tile)}
                      onClick={() => {
                        playTileSound(sound);
                        setGuess(tile);
                      }}
                    />
                  ))}
                </div>
              ))}
              {guess && (
                <div className="guess-confirm">
                  <span>
                    确认猜 <b>{tileName(guess)}</b>？
                  </span>
                  <button
                    className="button button-primary"
                    disabled={pending}
                    onClick={() => void onAction({ type: 'guess', tile: guess })}
                  >
                    确认猜牌
                  </button>
                  <button className="text-button" onClick={() => setGuess(null)}>
                    重选
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="my-hand" aria-label="你的手牌">
                {(me.hand ?? []).map((tile, i) => (
                  <Tile
                    key={`${i}-${tile}`}
                    code={tile}
                    drawn={i === me.drawnIndex}
                    selected={!!declaration && eligible.includes(i)}
                    disabled={pending || !eligible.includes(i)}
                    onClick={eligible.includes(i) ? () => discard(i) : undefined}
                    className={!eligible.includes(i) && eligible.length ? 'tile-ineligible' : ''}
                  />
                ))}
                {!me.hand?.length && <span className="empty-note">手牌将于开局后发放</span>}
              </div>
              <div className="action-bar">
                {view.actions.riichiIndices.length > 0 && (
                  <button
                    className={`action-button action-riichi ${declaration === 'riichi' ? 'action-selected' : ''}`}
                    disabled={pending}
                    onClick={() => {
                      setDeclaration(declaration === 'riichi' ? null : 'riichi');
                    }}
                  >
                    <i className="riichi-stick" /> 立直 <small>−1 棒</small>
                  </button>
                )}
                {view.actions.tenpaiIndices.length > 0 && (
                  <button
                    className={`action-button ${declaration === 'tenpai' ? 'action-selected' : ''}`}
                    disabled={pending}
                    onClick={() => setDeclaration(declaration === 'tenpai' ? null : 'tenpai')}
                  >
                    宣告听牌
                  </button>
                )}
                <CallChoices
                  options={view.actions.calls}
                  type="call"
                  onAction={onAction}
                  pending={pending}
                />
                <CallChoices
                  options={view.actions.kans}
                  type="kan"
                  onAction={onAction}
                  pending={pending}
                />
                {view.actions.canPass && (
                  <button
                    className="action-button"
                    disabled={pending}
                    onClick={() => onAction({ type: 'pass' })}
                  >
                    过
                  </button>
                )}
                {view.actions.canTsumo && (
                  <>
                    <button
                      className="action-button action-tsumo"
                      disabled={pending}
                      onClick={() => {
                        void onAction({ type: 'tsumo' });
                      }}
                    >
                      自摸
                    </button>
                    {attackMine && me.drawnIndex !== null && (
                      <button
                        className="action-button"
                        disabled={pending}
                        onClick={() => onAction({ type: 'discard', index: me.drawnIndex! })}
                      >
                        放过 · 扣牌
                      </button>
                    )}
                  </>
                )}
                {attackMine && view.actions.canDraw && !auto && (
                  <button
                    className="action-button"
                    disabled={pending}
                    onClick={() => onAction({ type: 'draw' })}
                  >
                    摸下一张
                  </button>
                )}
                {!view.actions.discardIndices.length &&
                  !view.actions.canPass &&
                  !view.actions.canTsumo &&
                  !view.actions.canNext &&
                  !attackMine && (
                    <span className="waiting-indicator">
                      <i />
                      <i />
                      <i /> 等待对手
                    </span>
                  )}
                {attackMine && (
                  <div className="auto-controls">
                    <label>
                      <input
                        type="checkbox"
                        checked={auto}
                        onChange={(e) => setAuto(e.target.checked)}
                      />{' '}
                      逐张自动摸切
                    </label>
                    <button className={fast ? 'speed-active' : ''} onClick={() => setFast(!fast)}>
                      {fast ? '2×' : '1×'}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
      <aside className="game-sidebar">
        <div className="timer-card">
          <span className="eyebrow">MATCH TIME</span>
          <strong className={view.deadline <= now ? 'time-expired' : ''}>
            {formatTime(view.deadline, now, room.durationMinutes * 60)}
          </strong>
          <span>
            {view.deadline <= now
              ? '时间已到 · 本局打完后结算'
              : `整场 ${room.durationMinutes} 分钟`}
          </span>
        </div>
        <div className="phase-card">
          <div className="sidebar-title">
            <span>本局进程</span>
            <small>ROUND {String(view.round).padStart(2, '0')}</small>
          </div>
          <ol>
            {[
              {
                phases: ['race', 'response'],
                title: '抢先听牌',
                text: '先宣告者获得进攻权',
              },
              { phases: ['guess'], title: '看破听口', text: '每次猜两种牌' },
              {
                phases: ['attack'],
                title: '五张进攻',
                text: '逐张摸切，只争自摸',
              },
            ].map((step, i) => (
              <li
                className={step.phases.includes(view.phase) ? 'step-current' : ''}
                key={step.title}
              >
                <span>{String(i + 1).padStart(2, '0')}</span>
                <div>
                  <b>{step.title}</b>
                  <small>{step.text}</small>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="guess-history">
          <div className="sidebar-title">
            <span>猜牌记录</span>
            <small>{view.guesses.length} TILES</small>
          </div>
          {view.guesses.length ? (
            <div className="guess-history-tiles">
              {view.guesses.map((g, i) => (
                <div key={i} className={g.hit ? 'guess-hit' : ''}>
                  <Tile code={g.tile} small />
                  <span>{g.hit ? '命中' : `第 ${g.batch} 轮 · 未中`}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="guess-history-empty">
              <span>読</span>
              <p>
                听牌宣告后
                <br />
                猜过的牌将在这里同步
              </p>
            </div>
          )}
        </div>
        <div className="event-card" aria-live="polite">
          <span className="eyebrow">TABLE LOG</span>
          <p>{view.lastEvent}</p>
          <span>判定与牌墙由服务端同步</span>
        </div>
      </aside>
      {isEnd && view.result && (
        <div className="modal-backdrop result-backdrop">
          <section
            className="result-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="result-title"
          >
            <span className="eyebrow">
              {view.phase === 'matchEnd' ? 'MATCH COMPLETE' : 'ROUND COMPLETE'}
            </span>
            <div className="result-stamp">{view.result.reason === 'tsumo' ? '自摸' : '流局'}</div>
            <h2 id="result-title">
              {view.phase === 'matchEnd'
                ? me.score === opponent.score
                  ? '平分秋色'
                  : me.score > opponent.score
                    ? '这一场，你赢了。'
                    : '好对手，下次再战。'
                : view.result.reason === 'tsumo'
                  ? `${view.players[view.result.winner!].name} 自摸和牌`
                  : view.result.reason === 'guess'
                    ? '听口，被看破。'
                    : '本局流局'}
            </h2>
            <p>{view.result.message}</p>
            {view.result.score && (
              <div className="score-result">
                <strong>
                  +{view.result.score.points.toLocaleString()}
                  <small>点</small>
                </strong>
                <span>
                  {view.result.score.title} · {view.result.score.han} 番 {view.result.score.fu} 符
                </span>
                <div className="yaku-list">
                  {view.result.score.yaku.map((y, i) => (
                    <span key={i}>
                      {y.name} <b>{y.han}</b>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="result-waits">
              <span>本局听口</span>
              {view.result.waits.map((tile, i) => (
                <Tile key={i} code={tile} small />
              ))}
            </div>
            <div className="result-scores">
              {view.players.map((p, i) => (
                <div key={i}>
                  <span>{p.name}</span>
                  <b>
                    {p.score.toLocaleString()}
                    <small>点</small>
                  </b>
                </div>
              ))}
            </div>
            {view.attacker !== null && view.players[view.attacker].hand && (
              <div className="result-hand">
                <span>进攻方亮牌</span>
                <div>
                  {view.players[view.attacker].hand!.map((tile, i) => (
                    <Tile
                      key={i}
                      code={tile}
                      tiny
                      drawn={i === view.players[view.attacker!].drawnIndex}
                    />
                  ))}
                </div>
              </div>
            )}
            {view.actions.canNext && view.phase !== 'matchEnd' && (
              <button
                className="button button-primary"
                disabled={pending}
                onClick={() => onAction({ type: 'next' })}
              >
                继续下一局 · 掷骰
                <Icon name="arrow" />
              </button>
            )}
            {view.phase === 'matchEnd' &&
              (room.hostSeat === room.seat ? (
                <button
                  className="button button-primary"
                  disabled={pending}
                  onClick={() => onAction({ type: 'reset' })}
                >
                  返回房间 · 准备下一场 <Icon name="arrow" />
                </button>
              ) : (
                <p className="result-waiting">等待房主返回房间，或点击右上角「离席」。</p>
              ))}
          </section>
        </div>
      )}
    </main>
  );
}
