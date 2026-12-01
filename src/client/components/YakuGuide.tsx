import { useEffect, useMemo, useRef, useState } from 'react';
import { Tile, tileName } from '../tiles';
import { GuideDialog } from './GuideDialog';
import { exampleTiles, YAKU, YAKU_TIERS, type YakuEntry } from './yaku-data';

function HanLabel({ entry }: { entry: YakuEntry }) {
  if (entry.han >= 13) return <>{entry.han === 26 ? '双倍役满' : '役满'}</>;
  return <>{entry.han} 番{entry.openHan !== undefined ? ' · 副露 ' + entry.openHan + ' 番' : ''}</>;
}
function Example({ entry }: { entry: YakuEntry }) {
  const tiles = entry.example.flatMap(exampleTiles);
  return (
    <div className="yaku-example">
      <span className="yaku-example-label">示例牌</span>
      <div className="yaku-example-hand" role="img" aria-label={'示例牌：' + tiles.map(tileName).join('、')}>
        {entry.example.map((group, index) => (
          <span className="yaku-tile-group" key={index} aria-hidden="true">
            {exampleTiles(group).map((code, tileIndex) => <Tile code={code} key={tileIndex} tiny />)}
          </span>
        ))}
      </div>
      <p>{entry.note}</p>
    </div>
  );
}

export function YakuGuide({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [tier, setTier] = useState(0);
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => { results.current?.scrollTo({ top: 0 }); }, [query, tier]);
  const visible = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return YAKU.filter((entry) => (!tier || entry.han === tier) &&
      (!term || [entry.name, entry.description, entry.note, entry.aliases, entry.closedOnly ? '门清' : '副露']
        .filter(Boolean).join(' ').toLocaleLowerCase().includes(term)));
  }, [query, tier]);
  return (
    <GuideDialog title="役种查询" subtitle="从低番到高番，结合牌例学习和牌条件。" kind="yaku" onClose={onClose}>
      <div className="yaku-tools">
        <label className="yaku-search">
          <span>查找役种</span>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="名称或条件，如三暗刻、门清" />
        </label>
        <div className="yaku-tier-filters" role="group" aria-label="按番数筛选">
          <button type="button" aria-pressed={tier === 0} onClick={() => setTier(0)}>全部</button>
          {YAKU_TIERS.map((group) => (
            <button type="button" key={group.value} aria-pressed={tier === group.value} onClick={() => setTier(group.value)}>{group.label}</button>
          ))}
        </div>
      </div>
      <div ref={results} className="guide-scroll yaku-scroll" tabIndex={0} aria-label="役种列表">
        <aside className="guide-note yaku-primer">
          <p><b>先看门清，再看番数。</b>门清指未吃、碰、明杠，暗杠不破坏门清。顺子是同花色连续三张，刻子是三张相同牌，雀头是一对牌，幺九牌是一、九及全部字牌。</p>
          <p>按门清时的番数升序排列，副露减番会另行标注；未标「门清限定」且不减番的役，可副露成立。役满与双倍役满放在最后，不按普通番数相加。牌例展示完成形，具体和牌条件见下方说明；不同役可以复合，但上下位役不重复计算。</p>
          <p>双人模式仅可自摸，河底捞鱼、抢杠等荣和役用于四人模式。</p>
        </aside>
        <p className="yaku-count" role="status">找到 {visible.length} 种役种</p>
        {visible.length === 0 ? (
          <div className="yaku-empty">
            <h3>没有找到对应役种</h3>
            <p>试试更短的名称，或切换至「全部」。</p>
            <button type="button" onClick={() => { setQuery(''); setTier(0); }}>显示全部役种</button>
          </div>
        ) : YAKU_TIERS.map((group) => {
          const entries = visible.filter((entry) => entry.han === group.value);
          if (!entries.length) return null;
          return (
            <section className="yaku-tier" key={group.value} aria-labelledby={'yaku-tier-' + group.value}>
              <h3 id={'yaku-tier-' + group.value}>{group.label}<span>{entries.length} 种</span></h3>
              <div className="yaku-grid">
                {entries.map((entry) => (
                  <article className="yaku-card" key={entry.id}>
                    <header><h4>{entry.name}</h4><span className="yaku-han"><HanLabel entry={entry} /></span></header>
                    <div className="yaku-tags">
                      {entry.closedOnly && <span>门清限定</span>}
                      {entry.fourOnly && <span>四人模式</span>}
                    </div>
                    <p className="yaku-description">{entry.description}</p>
                    <Example entry={entry} />
                  </article>
                ))}
              </div>
            </section>
          );
        })}
        <aside className="guide-note yaku-extras">
          <h3>加番与特殊结算</h3>
          <p><b>宝牌、赤宝牌、里宝牌：</b>每张各加 1 番，但它们本身不是役，只有宝牌仍不能和牌。例如指示牌为三万，则四万为宝牌；风牌按东→南→西→北→东循环，三元牌按白→发→中→白循环。赤五本身加 1 番；只有立直和牌才看里宝牌。</p>
          <p><b>流局满贯：</b>四人模式荒牌流局时，自己的弃牌全部为幺九牌，且没有任何弃牌被鸣走，可按满贯自摸结算。例如整局只打出一万、九筒、东、白等牌。这是流局时的特殊结算，不要求手牌组成和牌形，双人模式不适用。</p>
          <p><b>累计役满：</b>普通役与宝牌合计达到 13 番时按累计役满结算；这不是一种独立役。本游戏不使用古役，双倍役满与多个役满可按实际条件计算。</p>
        </aside>
      </div>
    </GuideDialog>
  );
}
