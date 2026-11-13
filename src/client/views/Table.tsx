import { useCallback, useEffect, useRef, useState } from 'react';
import type { CallOption, GameView, PlayerView, Seat } from '../../game/types';
import type { RoomAction, RoomInfo } from '../contracts';
import { Tile, TILE_TYPES, tileName } from '../tiles';
import { playTileSound } from '../audio';

const PHASE_NAMES: Record<GameView['phase'], string> = {
  race: '抢听',
  response: '鸣牌',
  guess: '猜牌',
  attack: '进攻',
  roundEnd: '本局结束',
  matchEnd: '比赛结束',
};
const CALL_NAMES: Record<CallOption['type'], string> = {
  chi: '吃',
  pon: '碰',
  kan: '明杠',
  ankan: '暗杠',
  kakan: '加杠',
};
type CallGroup = 'chi' | 'pon' | 'kan';
interface ActionOption {
  option: CallOption;
  action: 'call' | 'kan';
}

function formatTime(deadline: number, now: number, maxSeconds: number) {
  const seconds = Math.min(maxSeconds, Math.max(0, Math.ceil((deadline - now) / 1000)));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function PlayerBadge({
  player,
  active,
  mine,
  role,
}: {
  player: PlayerView;
  active: boolean;
  mine?: boolean;
  role?: string;
}) {
  return (
    <div className={`player-badge ${active ? 'player-active' : ''}`}>
      <span className="player-wind">{player.wind}</span>
      <b className="player-name">
        {player.name}
        {mine && <small>（你）</small>}
      </b>
      <span className="player-role">
        {role ?? (player.declared === 'riichi' ? '立直' : player.declared ? '听牌' : '')}
      </span>
      <span className="player-sticks" title="剩余立直棒">
        <i className="riichi-stick" />
        {player.sticks}
      </span>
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
        </div>
      ))}
    </div>
  );
}

function River({
  player,
  opponent,
  revealed,
}: {
  player: PlayerView;
  opponent?: boolean;
  revealed: boolean;
}) {
  return (
    <div className={`river ${opponent ? 'opponent-river' : ''}`}>
      <span className="river-label">{opponent ? '对手牌河' : '你的牌河'}</span>
      <div className="river-grid">
        {player.river.map((discard, i) => {
          const hidden = !revealed && (discard.hidden || discard.tile === 'back');
          return (
            <div
              key={i}
              className={`discard ${discard.tsumogiri ? 'tsumogiri' : 'tedashi'} ${discard.called ? 'discard-called' : ''}`}
              title={
                hidden
                  ? '扣牌 · 放过自摸'
                  : `${tileName(discard.tile)} · ${discard.hidden ? '放过自摸后亮牌' : discard.tsumogiri ? '摸切' : '手切'}${discard.riichi ? ' · 立直' : ''}${discard.called ? ' · 已鸣牌' : ''}`
              }
            >
              <Tile
                code={discard.tile}
                small
                back={hidden}
                rotated={discard.riichi}
                muted={discard.tsumogiri}
              />
              <span className="discard-origin">
                {discard.hidden ? '扣' : discard.called ? '鸣' : discard.tsumogiri ? '摸' : '手'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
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
  onAction: (action: RoomAction) => Promise<void>;
  pending: boolean;
  now: number;
  sound: boolean;
}) {
  const me = view.players[view.me];
  const otherSeat = (1 - view.me) as Seat;
  const opponent = view.players[otherSeat];
  const myTurn = view.turn === view.me;
  const [declaration, setDeclaration] = useState<'riichi' | 'tenpai' | null>(null);
  const [selectedTile, setSelectedTile] = useState<number | null>(null);
  const [guess, setGuess] = useState<string | null>(null);
  const [callGroup, setCallGroup] = useState<CallGroup | null>(null);
  const [fast, setFast] = useState(false);
  const [auto, setAuto] = useState(true);
  const inFlight = useRef(false);
  const isEnd = view.phase === 'roundEnd' || view.phase === 'matchEnd';
  const attackMine = view.phase === 'attack' && view.attacker === view.me;
  const showGuessPalette = view.attacker !== null && view.attacker !== view.me && !isEnd;
  const role = (seat: Seat) =>
    view.attacker === null ? undefined : view.attacker === seat ? '进攻' : '防守';

  // Polling an unchanged snapshot must not clear the user's first tap.
  useEffect(() => {
    setDeclaration(null);
    setSelectedTile(null);
    setGuess(null);
    setCallGroup(null);
  }, [view.eventId, view.phase, view.round]);

  const submit = useCallback(
    async (action: RoomAction) => {
      if (pending || inFlight.current) return;
      inFlight.current = true;
      setSelectedTile(null);
      setGuess(null);
      setCallGroup(null);
      try {
        await onAction(action);
      } finally {
        inFlight.current = false;
      }
    },
    [onAction, pending],
  );

  useEffect(() => {
    if (!attackMine || pending || !auto) return;
    // Each response reveals only one new tile; advance discards the previous
    // non-winning tile and draws the next in one network trip.
    const action: RoomAction | null = view.actions.canDraw
      ? { type: 'draw' }
      : view.actions.canTsumo || view.actions.kans.length || me.drawnIndex === null
        ? null
        : { type: 'advance' };
    if (!action) return;
    const delay = action.type === 'draw' ? (fast ? 100 : 120) : fast ? 180 : 300;
    const timer = window.setTimeout(() => void submit(action), delay);
    return () => window.clearTimeout(timer);
  }, [
    attackMine,
    pending,
    auto,
    fast,
    view.eventId,
    view.actions.canDraw,
    view.actions.canTsumo,
    view.actions.kans.length,
    me.drawnIndex,
    submit,
  ]);

  const eligible =
    declaration === 'riichi'
      ? view.actions.riichiIndices
      : declaration === 'tenpai'
        ? view.actions.tenpaiIndices
        : view.actions.discardIndices;
  const selectDiscard = (index: number) => {
    if (!eligible.includes(index) || pending || inFlight.current) return;
    playTileSound(sound);
    if (selectedTile !== index) {
      setSelectedTile(index);
      return;
    }
    void submit({ type: 'discard', index, ...(declaration ? { declare: declaration } : {}) });
  };
  const selectGuess = (tile: string) => {
    if (pending || !view.actions.canGuess || inFlight.current) return;
    playTileSound(sound);
    if (guess !== tile) {
      setGuess(tile);
      return;
    }
    void submit({ type: 'guess', tile });
  };
  const guessedTiles = new Set(view.guesses.map((item) => item.tile));
  const groups: Record<CallGroup, ActionOption[]> = { chi: [], pon: [], kan: [] };
  for (const option of view.actions.calls)
    groups[option.type === 'chi' ? 'chi' : option.type === 'pon' ? 'pon' : 'kan'].push({
      option,
      action: 'call',
    });
  for (const option of view.actions.kans) groups.kan.push({ option, action: 'kan' });
  const chooseGroup = (group: CallGroup) => {
    const options = groups[group];
    setSelectedTile(null);
    setDeclaration(null);
    if (options.length === 1)
      void submit({ type: options[0]!.action, option: options[0]!.option.id });
    else setCallGroup(callGroup === group ? null : group);
  };
  const toggleDeclaration = (kind: 'riichi' | 'tenpai') => {
    setDeclaration(declaration === kind ? null : kind);
    setSelectedTile(null);
    setCallGroup(null);
  };

  let instruction = '等待对手';
  if (view.phase === 'race' && myTurn)
    instruction = selectedTile === null ? '点牌选中，再点同一张打出' : '再点选中的牌打出';
  if (view.phase === 'response')
    instruction = view.actions.canPass ? '选择吃、碰、杠，或过' : '等待对手鸣牌';
  if (showGuessPalette)
    instruction = view.actions.canGuess
      ? `第 ${view.guessesThisBatch + 1} 猜 · ${guess ? '再点选中的牌提交' : '点牌选中，再点同一张猜牌'}`
      : '对手逐张摸切中';
  if (view.phase === 'guess' && !showGuessPalette) instruction = '等待对手猜牌';
  if (attackMine)
    instruction = view.actions.canTsumo
      ? '可以自摸，或扣牌放过'
      : view.actions.kans.length
        ? '可以暗杠；也可点摸入牌两次放过'
        : `逐张进攻 · 剩余 ${view.attackDrawsLeft} 张`;
  if (declaration)
    instruction = `${declaration === 'riichi' ? '立直' : '听牌'} · 点亮牌选中，再点打出`;
  if (isEnd) instruction = '本局结束';

  return (
    <main className={`game-main ${showGuessPalette ? 'defending-table' : ''}`}>
      <section className="mahjong-table" aria-label="双人麻将牌桌">
        <div className="table-statusbar">
          <b>东 {view.round} 局</b>
          <span>{PHASE_NAMES[view.phase]}</span>
          <span>余 {view.remaining}</span>
          <span className="dora-label">宝牌</span>
          <div className="dora-tiles">
            {view.dora.map((tile, i) => (
              <Tile key={i} code={tile} tiny />
            ))}
          </div>
          <span className="table-pot" title="立直供托">
            <i className="riichi-stick" />
            {view.riichiPot}
          </span>
          <time
            className={view.deadline <= now ? 'time-expired' : ''}
            title={
              view.deadline <= now
                ? '限时已到，本局继续打完'
                : `总限时 ${room.durationMinutes} 分钟`
            }
          >
            {formatTime(view.deadline, now, room.durationMinutes * 60)}
          </time>
        </div>
        <div className="opponent-area">
          <PlayerBadge player={opponent} active={view.turn === otherSeat} role={role(otherSeat)} />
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
          <River player={me} revealed={isEnd} />
        </div>
        <div className="me-area">
          <PlayerBadge player={me} active={myTurn} mine role={role(view.me)} />
          <Melds player={me} />
        </div>
      </section>

      <aside className="guess-history" aria-label="双方同步的猜牌记录">
        <b>已猜 {view.guesses.length}</b>
        <div className="guess-history-tiles">
          {view.guesses.map((item, i) => (
            <div
              key={i}
              className={item.hit ? 'guess-hit' : ''}
              title={`第 ${item.batch} 轮 · ${item.hit ? '命中' : '未中'}`}
            >
              <Tile code={item.tile} small />
              <small>{item.hit ? '中' : item.batch}</small>
            </div>
          ))}
        </div>
        {!view.guesses.length && <span className="empty-note">尚未猜牌</span>}
        <span className="river-key">
          手：手切
          <br />
          摸：摸切
          <br />
          横牌：立直
        </span>
      </aside>

      <section className="hand-panel">
        <div className="hand-instruction" aria-live="polite">
          <span>{instruction}</span>
          <small>{showGuessPalette ? `第 ${view.guessBatch} 轮` : `${me.draws} / 18 巡`}</small>
          {attackMine && (
            <div className="auto-controls">
              <label>
                <input
                  type="checkbox"
                  checked={auto}
                  onChange={(event) => setAuto(event.target.checked)}
                />
                自动摸切
              </label>
              <button
                type="button"
                className={fast ? 'speed-active' : ''}
                onClick={() => setFast(!fast)}
              >
                {fast ? '快速' : '常速'}
              </button>
            </div>
          )}
        </div>
        {showGuessPalette ? (
          <div className="guess-palette" aria-label="全部三十四种牌，点同一张两次猜牌">
            {TILE_TYPES.map((tile) => (
              <Tile
                key={tile}
                code={tile}
                selected={guess === tile}
                disabled={pending || !view.actions.canGuess || guessedTiles.has(tile)}
                className={guessedTiles.has(tile) ? 'tile-guessed' : ''}
                label={`${tileName(tile)}${guessedTiles.has(tile) ? '，已猜过' : guess === tile ? '，再次点击猜牌' : '，点击选中'}`}
                onClick={() => selectGuess(tile)}
              />
            ))}
          </div>
        ) : (
          <>
            <div className="action-bar">
              {view.actions.riichiIndices.length > 0 && (
                <button
                  className={`action-button ${declaration === 'riichi' ? 'action-selected' : ''}`}
                  disabled={pending}
                  onClick={() => toggleDeclaration('riichi')}
                >
                  立直
                </button>
              )}
              {view.actions.tenpaiIndices.length > 0 && (
                <button
                  className={`action-button ${declaration === 'tenpai' ? 'action-selected' : ''}`}
                  disabled={pending}
                  onClick={() => toggleDeclaration('tenpai')}
                >
                  听牌
                </button>
              )}
              {(['chi', 'pon', 'kan'] as CallGroup[])
                .filter((group) => groups[group].length > 0)
                .map((group) => (
                  <button
                    key={group}
                    className={`action-button ${callGroup === group ? 'action-selected' : ''}`}
                    disabled={pending}
                    onClick={() => chooseGroup(group)}
                  >
                    {{ chi: '吃', pon: '碰', kan: '杠' }[group]}
                  </button>
                ))}
              {view.actions.canPass && (
                <button
                  className="action-button"
                  disabled={pending}
                  onClick={() => void submit({ type: 'pass' })}
                >
                  过
                </button>
              )}
              {view.actions.canTsumo && (
                <button
                  className="action-button action-tsumo"
                  disabled={pending}
                  onClick={() => void submit({ type: 'tsumo' })}
                >
                  自摸
                </button>
              )}
              {view.actions.canTsumo && attackMine && me.drawnIndex !== null && (
                <button
                  className="action-button"
                  disabled={pending}
                  onClick={() => void submit({ type: 'discard', index: me.drawnIndex! })}
                >
                  扣牌放过
                </button>
              )}
              {attackMine && view.actions.canDraw && !auto && (
                <button
                  className="action-button"
                  disabled={pending}
                  onClick={() => void submit({ type: 'draw' })}
                >
                  摸牌
                </button>
              )}
              {(declaration || selectedTile !== null || callGroup) && (
                <button
                  className="action-button action-cancel"
                  disabled={pending}
                  onClick={() => {
                    setDeclaration(null);
                    setSelectedTile(null);
                    setCallGroup(null);
                  }}
                >
                  取消
                </button>
              )}
              {callGroup && groups[callGroup].length > 1 && (
                <div className="call-options" role="group" aria-label="选择鸣牌组合">
                  <b>选择组合</b>
                  {groups[callGroup].map(({ option, action }) => (
                    <button
                      key={option.id}
                      className="call-choice"
                      disabled={pending}
                      aria-label={`${CALL_NAMES[option.type]} ${option.tiles.map(tileName).join('、')}`}
                      onClick={() => void submit({ type: action, option: option.id })}
                    >
                      <span>{CALL_NAMES[option.type]}</span>
                      <span className="call-choice-tiles">
                        {option.tiles.map((tile, i) => (
                          <Tile key={i} code={tile} small />
                        ))}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="my-hand" aria-label="你的手牌，点同一张两次打出">
              {(me.hand ?? []).map((tile, i) => (
                <Tile
                  key={`${i}-${tile}`}
                  code={tile}
                  drawn={i === me.drawnIndex}
                  selected={selectedTile === i}
                  disabled={pending || !eligible.includes(i)}
                  onClick={() => selectDiscard(i)}
                  label={`${tileName(tile)}${selectedTile === i ? '，再次点击打出' : ''}`}
                  className={`${!eligible.includes(i) && eligible.length ? 'tile-ineligible' : ''} ${declaration && eligible.includes(i) ? 'tile-eligible' : ''}`}
                />
              ))}
            </div>
          </>
        )}
      </section>

      {isEnd && view.result && (
        <div className="modal-backdrop result-backdrop">
          <section
            className="result-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="result-title"
          >
            <h2 id="result-title">
              {view.phase === 'matchEnd'
                ? me.score === opponent.score
                  ? '比赛结束 · 平局'
                  : me.score > opponent.score
                    ? '比赛结束 · 你获胜'
                    : '比赛结束 · 对手获胜'
                : view.result.reason === 'tsumo'
                  ? `${view.players[view.result.winner!].name} 自摸`
                  : '本局流局'}
            </h2>
            <p>{view.result.message}</p>
            {view.result.score && (
              <div className="score-result">
                <strong>+{view.result.score.points.toLocaleString()} 点</strong>
                <span>
                  {view.result.score.title} · {view.result.score.han} 番 {view.result.score.fu} 符
                </span>
                <div className="yaku-list">
                  {view.result.score.yaku.map((item, i) => (
                    <span key={i}>
                      {item.name} {item.han}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {!!view.result.waits.length && (
              <div className="result-waits">
                <span>听口</span>
                {view.result.waits.map((tile, i) => (
                  <Tile key={i} code={tile} small />
                ))}
              </div>
            )}
            <div className="result-scores">
              {view.players.map((player, i) => (
                <div key={i}>
                  <span>{player.name}</span>
                  <b>{player.score.toLocaleString()} 点</b>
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
                <Melds player={view.players[view.attacker]} />
              </div>
            )}
            {view.actions.canNext && view.phase !== 'matchEnd' && (
              <button
                className="button button-primary"
                disabled={pending}
                onClick={() => void submit({ type: 'next' })}
              >
                下一局 · 掷骰
              </button>
            )}
            {view.phase === 'matchEnd' &&
              (room.hostSeat === room.seat ? (
                <button
                  className="button button-primary"
                  disabled={pending}
                  onClick={() => void submit({ type: 'reset' })}
                >
                  返回房间
                </button>
              ) : (
                <p>等待房主返回房间。</p>
              ))}
          </section>
        </div>
      )}
    </main>
  );
}
