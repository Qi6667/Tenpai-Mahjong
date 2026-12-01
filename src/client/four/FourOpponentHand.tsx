import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { FourPlayerView } from '../../game/four/types';
import { Tile } from '../tiles';

interface Motion {
  before: FourPlayerView;
  after: FourPlayerView;
  index: number;
  river: number;
  tile: string;
  tsumogiri: boolean;
}
export function FourOpponentHand({
  player,
  round,
  rotation,
  animated = true,
}: {
  player: FourPlayerView;
  round: number;
  rotation: number;
  animated?: boolean;
}) {
  const handRef = useRef<HTMLDivElement>(null);
  const previous = useRef({ player, round });
  const latest = useRef(player);
  latest.current = player;
  const queue = useRef<Motion[]>([]);
  const [motion, setMotion] = useState<Motion | null>(null);
  const [held, setHeld] = useState<Motion | null>(null);
  const [flight, setFlight] = useState<CSSProperties | null>(null);
  const active = useRef<Motion | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const holdTimer = useRef<number | undefined>(undefined);
  const hidden = useRef(new Set<Element>());
  const next = useCallback(() => {
    window.clearTimeout(holdTimer.current);
    setHeld(null);
    const item = queue.current.shift() ?? null;
    active.current = item;
    setMotion(item);
    setFlight(null);
  }, []);
  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = { player, round };
    if (!animated || old.round !== round || player.river.length < old.player.river.length) {
      window.clearTimeout(timer.current);
      window.clearTimeout(holdTimer.current);
      queue.current = [];
      active.current = null;
      hidden.current.forEach((element) => element.classList.remove('four-discard-queued'));
      hidden.current.clear();
      setMotion(null);
      setHeld(null);
      setFlight(null);
      return;
    }
    if (player.river.length > old.player.river.length) {
      player.river.slice(old.player.river.length).forEach((discard, i) => {
        const size = Math.max(
          player.concealedCount - (player.drawnIndex === null ? 0 : 1) + 1,
          discard.fromIndex + 1,
        );
        const drawn = discard.tsumogiri
          ? discard.fromIndex
          : old.player.melds.length !== player.melds.length
            ? null
            : (old.player.drawnIndex ?? (player.draws > old.player.draws ? size - 1 : null));
        queue.current.push({
          before: { ...old.player, concealedCount: size, drawnIndex: drawn, hand: null },
          after: player,
          index: discard.fromIndex,
          river: old.player.river.length + i,
          tile: discard.tile,
          tsumogiri: discard.tsumogiri,
        });
      });
      const scope = handRef.current?.closest('.four-board');
      for (const item of queue.current) {
        const target = scope?.querySelector(
          `[data-four-river="${player.seat}"] [data-four-discard="${item.river}"]`,
        );
        if (target) {
          target.classList.add('four-discard-queued');
          hidden.current.add(target);
        }
      }
      if (!active.current) next();
    } else if (
      old.player.draws !== player.draws ||
      old.player.melds.length !== player.melds.length
    ) {
      if (!active.current) {
        window.clearTimeout(holdTimer.current);
        setHeld(null);
      }
    }
  }, [player, round, animated, next]);
  useLayoutEffect(() => {
    if (!motion) return;
    const source = handRef.current?.querySelector<HTMLElement>(
      `[data-four-hand="${motion.index}"]`,
    );
    const target = handRef.current
      ?.closest('.four-board')
      ?.querySelector<HTMLElement>(
        `[data-four-river="${player.seat}"] [data-four-discard="${motion.river}"] .tile`,
      );
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (source && target && !reduced) {
      const from = source.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      const width = source.offsetWidth;
      const height = source.offsetHeight;
      const angle = rotation + (target.classList.contains('tile-rotated') ? 90 : 0);
      setFlight({
        left: from.left + from.width / 2,
        top: from.top + from.height / 2,
        width,
        height,
        '--four-flight-x': `${to.left + to.width / 2 - from.left - from.width / 2}px`,
        '--four-flight-y': `${to.top + to.height / 2 - from.top - from.height / 2}px`,
        '--four-flight-from': `${rotation}deg`,
        '--four-flight-to': `${angle}deg`,
        '--four-flight-scale': `${(rotation % 180 ? to.height : to.width) / width}`,
      } as CSSProperties);
    }
    timer.current = window.setTimeout(
      () => {
        target?.closest('[data-four-discard]')?.classList.remove('four-discard-queued');
        if (target?.parentElement) hidden.current.delete(target.parentElement);
        active.current = null;
        setMotion(null);
        setFlight(null);
        const current = latest.current;
        if (
          !queue.current.length &&
          !motion.tsumogiri &&
          motion.before.drawnIndex !== null &&
          current.drawnIndex === null &&
          current.concealedCount === motion.before.concealedCount - 1 &&
          current.river.length === motion.river + 1
        ) {
          setHeld(motion);
          holdTimer.current = window.setTimeout(next, 1100);
        } else next();
      },
      reduced ? 0 : 190,
    );
    return () => window.clearTimeout(timer.current);
  }, [motion, rotation, player.seat, next]);
  useLayoutEffect(
    () => () => {
      window.clearTimeout(timer.current);
      window.clearTimeout(holdTimer.current);
      hidden.current.forEach((element) => element.classList.remove('four-discard-queued'));
    },
    [],
  );
  const visible = motion?.before ?? held?.before ?? player;
  const gap = motion?.index ?? held?.index;
  const order = Array.from({ length: visible.concealedCount }, (_, i) => i);
  if (visible.drawnIndex !== null && order.includes(visible.drawnIndex)) {
    order.splice(order.indexOf(visible.drawnIndex), 1);
    order.push(visible.drawnIndex);
  }
  return (
    <>
      <div className="four-concealed" ref={handRef} aria-label={`${player.name}的手牌`}>
        {order.map((index) => (
          <span
            key={index}
            data-four-hand={index}
            className={`four-hand-slot ${index === visible.drawnIndex ? 'four-separated' : ''} ${index === gap ? 'four-vacant' : ''}`}
          >
            <Tile code={visible.hand?.[index]} back={!visible.hand} small />
          </span>
        ))}
      </div>
      {motion &&
        flight &&
        createPortal(
          <div className="four-tile-flight" style={flight} aria-hidden="true">
            <Tile code={motion.tile} small />
          </div>,
          document.body,
        )}
    </>
  );
}
