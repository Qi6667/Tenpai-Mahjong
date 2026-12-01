import { useState } from 'react';
import type { FourMode } from '../../game/four/types';
import { GuideDialog } from './GuideDialog';

type GuideMode = FourMode | 'duel';
const MODES: { id: GuideMode; label: string; caption: string }[] = [
  { id: 'duel', label: '双人麻将', caption: '抢先听牌 · 猜牌攻防' },
  { id: 'standard', label: '常规麻将', caption: '四人日麻 · 个人竞赛' },
  { id: 'team', label: '组队麻将', caption: '相邻组队 · 半庄争胜' },
  { id: 'challenge', label: '闯关麻将', caption: '两队竞速 · 共过五关' },
];

const DUEL_RULES = [
  ['抢先听牌，成为进攻方', '双方轮流摸打，可以吃、碰、杠。宣告听牌时，门清自动立直，副露只宣布听牌；立直不消耗点棒。至少有一个听口在普通自摸时有役，宝牌不能代替役。不能假听或振听，允许空听；双方各摸满 18 巡仍无人宣告则流局。'],
  ['两次猜牌，五张进攻', '防守方依次猜两种牌，猜中任意听口就亮牌流局。都猜错后，进攻方逐张连摸五张；手牌与听口锁定，可跳过低分自摸，五张结束后再开始一轮猜牌。允许符合限制、不改变听口的暗杠。'],
  ['只计自摸，分数只加不减', '和牌者获得四人日麻的自摸总额加分，对手不扣分。场风固定为东，庄家自风为东、闲家为西。只有闲家自摸后换庄；下一局由下一局庄家掷骰开局。本场数和宝牌指示牌显示在桌面。'],
  ['达到目标，或限时结束结算', '房主可设置整场限时、目标点数、出牌限时与赤宝牌。有人达到目标点数立即结束整场；整场限时到达后，已掷骰开局的一局继续打完，再按累计点数判胜负，点数相同则平局。'],
];
const COMMON_FOUR_RULES = [
  ['四人日麻的共同规则', '每人 25,000 点，万、筒、索各有一张赤五，一番缚，允许副露断幺九。支持吃、碰、杠、立直、荣和与自摸；立直支付 1,000 点。宝牌只加番，不能作为和牌所需的役。点数低于 0 即被击飞。'],
  ['听牌、振听与连庄', '门清听牌才可立直；振听时不能荣和，仍可自摸。常规和组队模式中，庄家和牌或荒牌流局时听牌可连庄；闯关模式每局都换庄。荒牌流局按听牌情况支付不听罚符，也可能成立流局满贯。'],
];
const MODE_RULES: Record<FourMode, string[][]> = {
  standard: [
    ['房主决定赛制', '房主可选择东风场或南风场（半庄），每次思考时间可选 20、30、40 或 60 秒。座次随机，每人独立争取点数。'],
    ['按个人点数结算', '到达规定局数，或有人被击飞时结束。按个人点数与座次顺序确定名次；不进入延长场。'],
  ],
  team: [
    ['随机分组，同队相邻', '开局随机安排座次与分组，四人分为甲、乙两队，每队两人且座位相邻。每次思考固定 60 秒，赛制固定为半庄，不能由房主修改。'],
    ['点数分别持有，总分决定队伍胜负', '每位玩家独立持有点数，摸打、鸣牌与点数支付沿用四人日麻规则；同队也按普通规则结算点数。半庄结束比较两名队员的总点数，总分相同为平局。'],
    ['队员被击飞，队伍落败', '任一队员点数低于 0，所在队伍判负。对局中主动离席也会使所在队伍判负。队伍胜负与单人名次分开判断。'],
  ],
  challenge: [
    ['两队合作，比谁先过五关', '随机分为甲、乙两队，每队两人相邻，固定每次思考 60 秒。队伍共享三暗刻、一气通贯、三色同顺、七对子、混全带幺九五个目标；任一队员完成都记入本队进度。'],
    ['成功和牌才算过关', '五项目标可按任意顺序完成，一次和牌可同时完成多个目标，重复完成不重复计数。必须在本次和牌的实际役种中出现目标；例如纯全带幺九不能替代混全带幺九。可通过「役种」查看这五种役的条件和牌例。'],
    ['每局换庄，始终为东风场', '不进行普通半庄的局数结算，不限局数；无论谁和牌或流局，下一局都轮换庄家，场风始终为东。先集齐全部五项目标的队伍获胜，点数领先本身不能提前获胜。'],
    ['仍须防止被击飞', '每人从 25,000 点开始，仍按四人日麻支付点数。任一队员点数低于 0，所在队伍判负；对局中主动离席也判队伍负。若双方同局同时集齐五项，以队伍总点数决定胜负，同分为平局。'],
  ],
};

export function Rules({ onClose, initialMode = 'duel' }: { onClose: () => void; initialMode?: GuideMode }) {
  const [mode, setMode] = useState<GuideMode>(initialMode);
  const selected = MODES.find((entry) => entry.id === mode)!;
  const sections = mode === 'duel' ? DUEL_RULES : [...COMMON_FOUR_RULES, ...MODE_RULES[mode]];
  return (
    <GuideDialog title="麻将规则" subtitle="选择模式，了解玩法与胜负条件。" kind="rules" onClose={onClose}>
      <div className="guide-mode-tabs" role="tablist" aria-label="规则模式">
        {MODES.map((entry, index) => (
          <button
            key={entry.id}
            type="button"
            id={'rules-tab-' + entry.id}
            role="tab"
            aria-selected={mode === entry.id}
            aria-controls="rules-mode-panel"
            tabIndex={mode === entry.id ? 0 : -1}
            onClick={() => setMode(entry.id)}
            onKeyDown={(event) => {
              const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
              if (!offset && event.key !== 'Home' && event.key !== 'End') return;
              event.preventDefault();
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? MODES.length - 1 : (index + offset + MODES.length) % MODES.length;
              setMode(MODES[next].id);
              document.getElementById('rules-tab-' + MODES[next].id)?.focus();
            }}
          >{entry.label}</button>
        ))}
      </div>
      <div className="guide-scroll" id="rules-mode-panel" role="tabpanel" aria-labelledby={'rules-tab-' + mode} key={mode} tabIndex={0}>
        <div className="rules-mode-intro"><h3>{selected.label}</h3><span>{selected.caption}</span></div>
        <ol className="guide-rule-list">
          {sections.map(([heading, explanation]) => (
            <li key={heading}><h4>{heading}</h4><p>{explanation}</p></li>
          ))}
        </ol>
        <aside className="guide-note">
          <h4>操作与牌谱</h4>
          <p>单击选中或取消手牌，双击出牌，也可点「打出」。超时优先摸切，鸣牌后无新摸牌时打出合法手牌。关闭页面不会主动离席，可重新打开回到原座位；对局中点击「离席」会判负。</p>
          <p>在首页「牌谱」中先选模式，再查看对局。牌谱只公开已完成局的明牌回放，未完成局的暗牌不公开。役种名称、番数和示例牌可在「役种」中查询。</p>
        </aside>
      </div>
    </GuideDialog>
  );
}
