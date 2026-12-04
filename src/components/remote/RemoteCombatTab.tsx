import React, { memo, useEffect, useState } from 'react';
import {
  Swords,
  Play,
  Square,
  SkipForward,
  SkipBack,
  Dices,
  Tv,
  UserPlus,
  Trash2,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronUp,
  Plus,
} from 'lucide-react';
import { initiativeEngine, POPULAR_CONDITIONS } from '../../services/initiativeEngine';
import { InitiativeCombatant } from '../../types';

export const RemoteCombatTab: React.FC = memo(() => {
  const [state, setState] = useState(() => initiativeEngine.getState());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addSection, setAddSection] = useState<'players' | 'monsters' | 'custom'>('players');
  const [customName, setCustomName] = useState('');
  const [customHp, setCustomHp] = useState('20');
  const [customAc, setCustomAc] = useState('13');
  const [customInitBonus, setCustomInitBonus] = useState('1');

  useEffect(() => {
    const unsub = initiativeEngine.subscribe(() => {
      setState(initiativeEngine.getState());
    });
    return unsub;
  }, []);

  const { encounter, playerDatabase, monsterDatabase } = state;
  const { combatants, inCombat, round, activeTurnIndex, showToPlayers } = encounter;
  const activeCombatant = combatants[activeTurnIndex];

  const handleAddCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim();
    if (!trimmed) return;
    const hp = Math.max(1, parseInt(customHp, 10) || 10);
    const ac = Math.max(1, parseInt(customAc, 10) || 10);
    const initBonus = parseInt(customInitBonus, 10) || 0;

    initiativeEngine.addCustomCombatant({
      entityId: `custom-${Date.now()}`,
      name: trimmed,
      category: 'monster',
      initiative: 0,
      initBonus,
      currentHp: hp,
      maxHp: hp,
      ac,
      avatar: '⚔️',
      conditions: [],
      isHidden: false,
    });
    setCustomName('');
    setIsAddOpen(false);
  };

  const renderCombatantCard = (c: InitiativeCombatant, idx: number) => {
    const isActive = inCombat && idx === activeTurnIndex;
    const hpPercent = c.maxHp > 0 ? Math.max(0, Math.min(100, (c.currentHp / c.maxHp) * 100)) : 0;
    const isExpanded = expandedId === c.id;
    const isDead = c.currentHp <= 0;

    return (
      <div
        key={c.id}
        className={`rounded-2xl border p-3 transition-colors space-y-2.5 ${
          isActive
            ? 'bg-amber-500/12 border-amber-500 shadow-md shadow-amber-500/10'
            : 'bg-zinc-900/90 border-zinc-800'
        } ${isDead ? 'opacity-65' : ''}`}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpandedId(isExpanded ? null : c.id)}
            className="flex items-center space-x-2.5 min-w-0 flex-1 text-left min-h-[44px]"
          >
            <div className="w-10 h-10 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-center text-lg shrink-0">
              {c.avatar || (c.category === 'player' ? '🛡️' : '👹')}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center space-x-1.5">
                <span className="font-bold text-sm text-zinc-100 truncate">{c.name}</span>
                {isActive && (
                  <span className="text-[10px] font-bold uppercase text-amber-300 bg-amber-500/20 px-1.5 py-0.5 rounded">
                    Ход
                  </span>
                )}
              </div>
              <div className="text-xs text-zinc-400 tabular-nums flex items-center space-x-2">
                <span>КД {c.ac}</span>
                <span>·</span>
                <span>
                  Иниц. {c.initiative} ({c.initBonus >= 0 ? `+${c.initBonus}` : c.initBonus})
                </span>
              </div>
            </div>
          </button>

          <div className="flex items-center space-x-1.5 shrink-0">
            <button
              type="button"
              onClick={() => initiativeEngine.rollInitiativeOne(c.id)}
              className="w-11 h-11 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-amber-400 active:scale-95"
              title="Бросить инициативу"
            >
              <Dices className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setExpandedId(isExpanded ? null : c.id)}
              className="w-11 h-11 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-400"
              aria-label="Подробнее"
            >
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs tabular-nums">
            <span className="text-zinc-400">Хиты</span>
            <span
              className={`font-bold ${
                hpPercent > 50
                  ? 'text-emerald-400'
                  : hpPercent > 20
                  ? 'text-amber-400'
                  : 'text-rose-400'
              }`}
            >
              {c.currentHp} / {c.maxHp}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-zinc-950 overflow-hidden border border-zinc-800">
            <div
              className={`h-full transition-all duration-200 ${
                hpPercent > 50
                  ? 'bg-emerald-500'
                  : hpPercent > 20
                  ? 'bg-amber-500'
                  : 'bg-rose-500'
              }`}
              style={{ width: `${hpPercent}%` }}
            />
          </div>
          <div className="grid grid-cols-6 gap-1.5 pt-1">
            {[-10, -5, -1, 1, 5, 10].map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => initiativeEngine.updateHp(c.id, delta)}
                className={`min-h-[44px] rounded-xl border text-xs font-bold tabular-nums active:scale-95 transition-colors ${
                  delta < 0
                    ? 'bg-rose-950/50 hover:bg-rose-900/60 border-rose-500/30 text-rose-300'
                    : 'bg-emerald-950/50 hover:bg-emerald-900/60 border-emerald-500/30 text-emerald-300'
                }`}
              >
                {delta > 0 ? `+${delta}` : delta}
              </button>
            ))}
          </div>
        </div>

        {c.conditions.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {c.conditions.map((cond) => (
              <button
                key={cond}
                type="button"
                onClick={() => initiativeEngine.toggleCondition(c.id, cond)}
                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-purple-500/15 border border-purple-500/40 text-purple-200 text-xs font-medium"
              >
                {cond} ×
              </button>
            ))}
          </div>
        )}

        {isExpanded && (
          <div className="pt-2 border-t border-zinc-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center space-x-1.5">
                <span className="text-xs text-zinc-400">Инициатива:</span>
                <button
                  type="button"
                  onClick={() => initiativeEngine.setInitiative(c.id, c.initiative - 1)}
                  className="w-10 h-10 rounded-lg bg-zinc-950 border border-zinc-800 font-bold text-sm"
                >
                  -1
                </button>
                <span className="w-9 text-center font-mono font-bold tabular-nums text-sm">
                  {c.initiative}
                </span>
                <button
                  type="button"
                  onClick={() => initiativeEngine.setInitiative(c.id, c.initiative + 1)}
                  className="w-10 h-10 rounded-lg bg-zinc-950 border border-zinc-800 font-bold text-sm"
                >
                  +1
                </button>
              </div>

              <div className="flex items-center space-x-1.5">
                <button
                  type="button"
                  onClick={() =>
                    initiativeEngine.updateCombatant(c.id, { isHidden: !c.isHidden })
                  }
                  className={`min-h-[40px] px-2.5 rounded-lg border text-xs font-semibold flex items-center space-x-1 ${
                    c.isHidden
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                  }`}
                >
                  {c.isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{c.isHidden ? 'Скрыт' : 'Виден'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => initiativeEngine.removeCombatant(c.id)}
                  className="w-10 h-10 rounded-lg bg-rose-950/60 border border-rose-500/30 text-rose-300 flex items-center justify-center"
                  title="Удалить из боя"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-zinc-400 block">Состояния</span>
              <div className="flex flex-wrap gap-1.5">
                {POPULAR_CONDITIONS.map((cond) => {
                  const has = c.conditions.includes(cond);
                  return (
                    <button
                      key={cond}
                      type="button"
                      onClick={() => initiativeEngine.toggleCondition(c.id, cond)}
                      className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                        has
                          ? 'bg-purple-500/25 border-purple-400 text-purple-100'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {cond}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3.5">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs text-zinc-400 font-medium">
              {inCombat ? 'Идет сражение' : 'Подготовка к бою'}
            </div>
            <div className="text-base font-bold text-zinc-100 tabular-nums">
              {inCombat
                ? `Раунд ${round}${activeCombatant ? ` · ${activeCombatant.name}` : ''}`
                : `Участников: ${combatants.length}`}
            </div>
          </div>

          <div className="flex items-center space-x-1.5">
            <button
              type="button"
              onClick={() => initiativeEngine.toggleShowToPlayers()}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center space-x-1.5 ${
                showToPlayers
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-400'
              }`}
            >
              <Tv className="w-4 h-4" />
              <span>На ТВ</span>
            </button>
            <button
              type="button"
              onClick={() => initiativeEngine.rollInitiativeAll()}
              disabled={combatants.length === 0}
              className="min-h-[44px] px-3 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-amber-300 text-xs font-semibold flex items-center space-x-1.5 disabled:opacity-40"
            >
              <Dices className="w-4 h-4" />
              <span>Бросок</span>
            </button>
          </div>
        </div>

        {!inCombat ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => initiativeEngine.startCombat()}
              disabled={combatants.length === 0}
              className="min-h-[48px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 font-bold text-sm flex items-center justify-center space-x-2 active:scale-[0.98]"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Начать бой</span>
            </button>
            <button
              type="button"
              onClick={() => setIsAddOpen((v) => !v)}
              className="min-h-[48px] px-4 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 font-semibold text-sm flex items-center justify-center space-x-2"
            >
              <UserPlus className="w-4 h-4 text-amber-400" />
              <span>Добавить</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => initiativeEngine.prevTurn()}
              className="min-h-[48px] rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-200 active:scale-95"
              aria-label="Предыдущий ход"
            >
              <SkipBack className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => initiativeEngine.nextTurn()}
              className="col-span-2 min-h-[48px] px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-sm flex items-center justify-center space-x-1.5 active:scale-[0.98]"
            >
              <span>След. ход</span>
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => initiativeEngine.endCombat()}
              className="min-h-[48px] rounded-xl bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-200 flex items-center justify-center active:scale-95"
              title="Завершить бой"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          </div>
        )}

        {inCombat && (
          <button
            type="button"
            onClick={() => setIsAddOpen((v) => !v)}
            className="w-full min-h-[44px] rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-semibold flex items-center justify-center space-x-1.5"
          >
            <UserPlus className="w-4 h-4 text-amber-400" />
            <span>{isAddOpen ? 'Скрыть добавление' : 'Добавить участника'}</span>
          </button>
        )}
      </div>

      {isAddOpen && (
        <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-3 space-y-3">
          <div className="grid grid-cols-3 gap-1.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
            <button
              type="button"
              onClick={() => setAddSection('players')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                addSection === 'players' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400'
              }`}
            >
              Игроки
            </button>
            <button
              type="button"
              onClick={() => setAddSection('monsters')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                addSection === 'monsters' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400'
              }`}
            >
              Монстры
            </button>
            <button
              type="button"
              onClick={() => setAddSection('custom')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                addSection === 'custom' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400'
              }`}
            >
              Свой
            </button>
          </div>

          {addSection === 'players' && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  initiativeEngine.addPresentPlayersToEncounter();
                  setIsAddOpen(false);
                }}
                className="w-full min-h-[44px] rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-semibold text-xs"
              >
                Добавить всех присутствующих героев ({playerDatabase.filter((p) => p.isPresent !== false).length})
              </button>
              <div className="grid grid-cols-1 gap-1.5">
                {playerDatabase.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      initiativeEngine.addCustomCombatant({
                        entityId: p.id,
                        name: p.name,
                        category: 'player',
                        initiative: 0,
                        initBonus: p.initBonus,
                        currentHp: p.currentHp,
                        maxHp: p.maxHp,
                        ac: p.ac,
                        avatar: p.avatar,
                        conditions: [],
                        isHidden: false,
                      });
                    }}
                    className="min-h-[44px] px-3 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between text-xs text-zinc-200"
                  >
                    <span className="font-semibold">
                      {p.avatar || '🛡️'} {p.name}
                    </span>
                    <span className="text-zinc-400 tabular-nums">
                      HP {p.currentHp}/{p.maxHp} · КД {p.ac}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {addSection === 'monsters' && (
            <div className="grid grid-cols-1 gap-1.5">
              {monsterDatabase.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => initiativeEngine.addMonsterToEncounter(m.id, 1)}
                  className="min-h-[44px] px-3 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between text-xs text-zinc-200 active:scale-[0.99]"
                >
                  <span className="font-semibold flex items-center space-x-2">
                    <span>{m.avatar || '👹'}</span>
                    <span>{m.name}</span>
                  </span>
                  <span className="text-amber-300 font-semibold flex items-center space-x-1 tabular-nums">
                    <span>HP {m.maxHp} · КД {m.ac}</span>
                    <Plus className="w-4 h-4" />
                  </span>
                </button>
              ))}
            </div>
          )}

          {addSection === 'custom' && (
            <form onSubmit={handleAddCustom} className="space-y-2.5">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Имя существа или врага"
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-3 text-sm text-zinc-100"
              />
              <div className="grid grid-cols-3 gap-2">
                <label className="text-xs text-zinc-400 space-y-1">
                  <span>Хиты</span>
                  <input
                    type="number"
                    value={customHp}
                    onChange={(e) => setCustomHp(e.target.value)}
                    className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100 tabular-nums"
                  />
                </label>
                <label className="text-xs text-zinc-400 space-y-1">
                  <span>КД</span>
                  <input
                    type="number"
                    value={customAc}
                    onChange={(e) => setCustomAc(e.target.value)}
                    className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100 tabular-nums"
                  />
                </label>
                <label className="text-xs text-zinc-400 space-y-1">
                  <span>Бонус</span>
                  <input
                    type="number"
                    value={customInitBonus}
                    onChange={(e) => setCustomInitBonus(e.target.value)}
                    className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100 tabular-nums"
                  />
                </label>
              </div>
              <button
                type="submit"
                className="w-full min-h-[44px] rounded-xl bg-amber-500 text-zinc-950 font-bold text-sm"
              >
                Добавить в бой
              </button>
            </form>
          )}
        </div>
      )}

      {combatants.length === 0 ? (
        <div className="bg-zinc-900/60 border border-dashed border-zinc-800 rounded-2xl p-6 text-center space-y-3">
          <Swords className="w-8 h-8 text-zinc-500 mx-auto" />
          <p className="text-sm text-zinc-400">
            Трекер боя пуст. Добавьте героев или монстров, чтобы управлять ходами с телефона.
          </p>
          <button
            type="button"
            onClick={() => initiativeEngine.addPresentPlayersToEncounter()}
            className="min-h-[44px] px-4 rounded-xl bg-amber-500 text-zinc-950 font-bold text-sm"
          >
            Добавить героев
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {combatants.map((c, idx) => renderCombatantCard(c, idx))}
        </div>
      )}
    </div>
  );
});
