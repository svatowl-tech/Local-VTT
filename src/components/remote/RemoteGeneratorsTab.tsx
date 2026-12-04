import React, { memo, useState } from 'react';
import {
  Dices,
  Skull,
  User,
  Package,
  Gem,
  Compass,
  Store,
  Shield,
  Wand2,
  RefreshCw,
} from 'lucide-react';
import { MapItem } from '../../types';
import {
  EquipmentRawData,
  LootRawData,
  MagicItemRawData,
  MonsterRawData,
  NpcRawData,
  StationaryShopRawData,
  TravelingMerchantRawData,
  TreasureRawData,
} from '../../types/generatorTypes';
import { monsterGeneratorService } from '../../services/monsterGeneratorService';
import { spatialDiceService, DiceRollResult } from '../../services/spatialDiceService';
import { audioEngine } from '../../services/audioEngine';
import { MonsterCardView } from '../generators/MonsterCardView';
import { NpcCardView } from '../generators/NpcCardView';
import { LootCardView } from '../generators/LootCardView';
import { TreasureCardView } from '../generators/TreasureCardView';
import { TravelingMerchantView } from '../generators/TravelingMerchantView';
import { StationaryShopView } from '../generators/StationaryShopView';
import { EquipmentCardView } from '../generators/EquipmentCardView';
import { MagicItemCardView } from '../generators/MagicItemCardView';
import { AudioPlaybackTarget } from './RemoteMusicTab';

type GeneratorKind =
  | 'dice'
  | 'monster'
  | 'npc'
  | 'loot'
  | 'treasure'
  | 'merchant'
  | 'shop'
  | 'equipment'
  | 'magic';

interface Props {
  onImportMapItem?: (item: MapItem) => void;
  audioTarget: AudioPlaybackTarget;
}

const GENERATOR_TABS: {
  id: GeneratorKind;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'dice', label: 'Кубики', icon: Dices },
  { id: 'monster', label: 'Монстр', icon: Skull },
  { id: 'npc', label: 'NPC', icon: User },
  { id: 'loot', label: 'Лут', icon: Package },
  { id: 'treasure', label: 'Сокровища', icon: Gem },
  { id: 'merchant', label: 'Торговец', icon: Compass },
  { id: 'shop', label: 'Лавка', icon: Store },
  { id: 'equipment', label: 'Экипировка', icon: Shield },
  { id: 'magic', label: 'Магия', icon: Wand2 },
];

const QUICK_DICE = ['1d4', '1d6', '1d8', '1d10', '1d12', '1d20', '1d100'];

export const RemoteGeneratorsTab: React.FC<Props> = memo(
  ({ onImportMapItem, audioTarget }) => {
    const [activeKind, setActiveKind] = useState<GeneratorKind>('dice');
    const [toastMsg, setToastMsg] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    // Dice state
    const [diceExpression, setDiceExpression] = useState('1d20');
    const [diceModifier, setDiceModifier] = useState(0);
    const [diceHistory, setDiceHistory] = useState<
      Array<{ id: string; expr: string; result: DiceRollResult }>
    >([]);

    // Monster options & result
    const [monsterCr, setMonsterCr] = useState('random');
    const [monsterFamily, setMonsterFamily] = useState('random');
    const [monsterData, setMonsterData] = useState<MonsterRawData | null>(null);

    // NPC options & result
    const [npcLevel, setNpcLevel] = useState('random');
    const [npcAttitude, setNpcAttitude] = useState('random');
    const [npcData, setNpcData] = useState<{ raw: NpcRawData; text: string } | null>(null);

    // Loot options & result
    const [lootType, setLootType] = useState('humanoid');
    const [lootRichness, setLootRichness] = useState('random');
    const [lootData, setLootData] = useState<{ raw: LootRawData; text: string } | null>(null);

    // Treasure options & result
    const [treasureLevel, setTreasureLevel] = useState('3');
    const [treasureData, setTreasureData] = useState<{
      raw: TreasureRawData;
      text: string;
    } | null>(null);

    // Traveling Merchant
    const [merchantData, setMerchantData] = useState<{
      raw: TravelingMerchantRawData;
      text: string;
    } | null>(null);

    // Stationary Shop
    const [shopWealth, setShopWealth] = useState('modest');
    const [shopData, setShopData] = useState<{
      raw: StationaryShopRawData;
      text: string;
    } | null>(null);

    // Equipment
    const [equipCategory, setEquipCategory] = useState('random');
    const [equipData, setEquipData] = useState<{
      raw: EquipmentRawData;
      text: string;
    } | null>(null);

    // Magic Items
    const [magicRarity, setMagicRarity] = useState('random');
    const [magicSchool, setMagicSchool] = useState('random');
    const [magicData, setMagicData] = useState<{
      raw: MagicItemRawData;
      text: string;
    } | null>(null);

    const showToast = (msg: string) => {
      setToastMsg(msg);
      setTimeout(() => {
        setToastMsg((prev) => (prev === msg ? null : prev));
      }, 2600);
    };

    const triggerDiceSound = () => {
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'playSfx', sfx: 'dice' });
      } else {
        audioEngine.playSoundEffect('dice');
      }
    };

    const handleRollDice = async (expr: string, mod: number) => {
      const clean = expr.trim() || '1d20';
      setIsLoading(true);
      setErrorMsg(null);
      try {
        triggerDiceSound();
        const result = await spatialDiceService.roll(clean, mod);
        setDiceHistory((prev) =>
          [{ id: `${Date.now()}-${Math.random()}`, expr: clean, result }, ...prev].slice(0, 6)
        );
      } catch {
        setErrorMsg('Не удалось выполнить бросок кубика.');
      } finally {
        setIsLoading(false);
      }
    };

    const handleGenerate = async () => {
      setIsLoading(true);
      setErrorMsg(null);

      try {
        if (activeKind === 'monster') {
          const generated = monsterGeneratorService.generateMonster({
            cr: monsterCr,
            family: monsterFamily,
            element: 'random',
            role: 'random',
            size: 'random',
            environment: 'random',
          });
          setMonsterData(generated);
          return;
        }

        let endpoint = '';
        if (activeKind === 'npc') {
          const q = new URLSearchParams({
            race: 'random',
            classType: 'random',
            gender: 'random',
            level: npcLevel,
            profession: 'random',
            socialStatus: 'random',
            ageGroup: 'random',
            attitude: npcAttitude,
          });
          endpoint = `/api/npc/generate?${q.toString()}`;
        } else if (activeKind === 'loot') {
          const q = new URLSearchParams({
            type: lootType,
            tier: 'random',
            richness: lootRichness,
          });
          endpoint = `/api/loot/generate?${q.toString()}`;
        } else if (activeKind === 'treasure') {
          const q = new URLSearchParams({
            level: treasureLevel,
            theme: 'random',
            container: 'random',
            trap: 'random',
          });
          endpoint = `/api/treasure/generate?${q.toString()}`;
        } else if (activeKind === 'merchant') {
          const q = new URLSearchParams({
            archetype: 'random',
            region: 'random',
            itemCount: 'random',
            priceTier: 'random',
            attitude: 'random',
            race: 'random',
          });
          endpoint = `/api/traveling-merchant/generate?${q.toString()}`;
        } else if (activeKind === 'shop') {
          const q = new URLSearchParams({
            shopType: 'random',
            wealthTier: shopWealth,
            district: 'random',
            inventorySize: 'random',
            qualityTier: 'random',
            ownerTemper: 'random',
          });
          endpoint = `/api/stationary-shop/generate?${q.toString()}`;
        } else if (activeKind === 'equipment') {
          const q = new URLSearchParams({
            category: equipCategory,
            hasProperties: 'random',
            quality: 'random',
            material: 'random',
            originStyle: 'random',
            priceBudget: 'random',
            propertyType: 'random',
          });
          endpoint = `/api/equipment/generate?${q.toString()}`;
        } else if (activeKind === 'magic') {
          const q = new URLSearchParams({
            school: magicSchool,
            itemType: 'random',
            rarity: magicRarity,
            attunementFilter: 'random',
            chargesStyle: 'random',
            hasQuirk: 'random',
          });
          endpoint = `/api/magic-item/generate?${q.toString()}`;
        }

        if (!endpoint) return;

        const res = await fetch(endpoint);
        const data = await res.json();
        if (!res.ok || !data.success || !data.raw) {
          setErrorMsg(data?.error || 'Сервер генерации вернул ошибку.');
          return;
        }

        const text = String(data.text || '');
        if (activeKind === 'npc') setNpcData({ raw: data.raw, text });
        if (activeKind === 'loot') setLootData({ raw: data.raw, text });
        if (activeKind === 'treasure') setTreasureData({ raw: data.raw, text });
        if (activeKind === 'merchant') setMerchantData({ raw: data.raw, text });
        if (activeKind === 'shop') setShopData({ raw: data.raw, text });
        if (activeKind === 'equipment') setEquipData({ raw: data.raw, text });
        if (activeKind === 'magic') setMagicData({ raw: data.raw, text });
      } catch {
        setErrorMsg('Ошибка связи с сервером при генерации.');
      } finally {
        setIsLoading(false);
      }
    };

    const renderOptions = () => {
      if (activeKind === 'monster') {
        return (
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-zinc-400 space-y-1">
              <span>Опасность (CR)</span>
              <select
                value={monsterCr}
                onChange={(e) => setMonsterCr(e.target.value)}
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
              >
                <option value="random">Случайно</option>
                <option value="1/4">CR 1/4</option>
                <option value="1/2">CR 1/2</option>
                <option value="1">CR 1</option>
                <option value="3">CR 3</option>
                <option value="5">CR 5</option>
                <option value="8">CR 8</option>
                <option value="12">CR 12</option>
                <option value="16">CR 16</option>
              </select>
            </label>
            <label className="text-xs text-zinc-400 space-y-1">
              <span>Тип существа</span>
              <select
                value={monsterFamily}
                onChange={(e) => setMonsterFamily(e.target.value)}
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
              >
                <option value="random">Случайно</option>
                <option value="beast">Зверь</option>
                <option value="undead">Нежить</option>
                <option value="fiend">Исчадие</option>
                <option value="dragon">Дракон</option>
                <option value="aberration">Аберрация</option>
                <option value="construct">Конструкт</option>
                <option value="humanoid">Гуманоид</option>
                <option value="elemental">Элементаль</option>
              </select>
            </label>
          </div>
        );
      }

      if (activeKind === 'npc') {
        return (
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-zinc-400 space-y-1">
              <span>Уровень</span>
              <select
                value={npcLevel}
                onChange={(e) => setNpcLevel(e.target.value)}
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
              >
                <option value="random">Случайно</option>
                <option value="1">1 ур.</option>
                <option value="3">3 ур.</option>
                <option value="5">5 ур.</option>
                <option value="8">8 ур.</option>
                <option value="12">12 ур.</option>
              </select>
            </label>
            <label className="text-xs text-zinc-400 space-y-1">
              <span>Настрой</span>
              <select
                value={npcAttitude}
                onChange={(e) => setNpcAttitude(e.target.value)}
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
              >
                <option value="random">Случайно</option>
                <option value="friendly">Дружелюбный</option>
                <option value="neutral">Нейтральный</option>
                <option value="suspicious">Подозрительный</option>
                <option value="hostile">Враждебный</option>
              </select>
            </label>
          </div>
        );
      }

      if (activeKind === 'loot') {
        return (
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-zinc-400 space-y-1">
              <span>Источник</span>
              <select
                value={lootType}
                onChange={(e) => setLootType(e.target.value)}
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
              >
                <option value="humanoid">Гуманоид</option>
                <option value="beast">Зверь / монстр</option>
                <option value="undead">Нежить</option>
                <option value="chest">Сундук / тайник</option>
              </select>
            </label>
            <label className="text-xs text-zinc-400 space-y-1">
              <span>Ценность</span>
              <select
                value={lootRichness}
                onChange={(e) => setLootRichness(e.target.value)}
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
              >
                <option value="random">Случайно</option>
                <option value="poor">Бедная</option>
                <option value="standard">Обычная</option>
                <option value="rich">Богатая</option>
              </select>
            </label>
          </div>
        );
      }

      if (activeKind === 'treasure') {
        return (
          <label className="block text-xs text-zinc-400 space-y-1">
            <span>Уровень сокровищницы (CR)</span>
            <select
              value={treasureLevel}
              onChange={(e) => setTreasureLevel(e.target.value)}
              className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
            >
              <option value="1">CR 1–4 (Начальный)</option>
              <option value="5">CR 5–10 (Средний)</option>
              <option value="11">CR 11–16 (Высокий)</option>
              <option value="17">CR 17+ (Легендарный)</option>
            </select>
          </label>
        );
      }

      if (activeKind === 'shop') {
        return (
          <label className="block text-xs text-zinc-400 space-y-1">
            <span>Достаток лавки</span>
            <select
              value={shopWealth}
              onChange={(e) => setShopWealth(e.target.value)}
              className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
            >
              <option value="poor">Бедная</option>
              <option value="modest">Скромная</option>
              <option value="wealthy">Богатая</option>
              <option value="luxury">Элитная</option>
            </select>
          </label>
        );
      }

      if (activeKind === 'equipment') {
        return (
          <label className="block text-xs text-zinc-400 space-y-1">
            <span>Категория экипировки</span>
            <select
              value={equipCategory}
              onChange={(e) => setEquipCategory(e.target.value)}
              className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
            >
              <option value="random">Случайно</option>
              <option value="weapon">Оружие</option>
              <option value="armor">Броня и щиты</option>
              <option value="gear">Снаряжение</option>
            </select>
          </label>
        );
      }

      if (activeKind === 'magic') {
        return (
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-zinc-400 space-y-1">
              <span>Школа магии</span>
              <select
                value={magicSchool}
                onChange={(e) => setMagicSchool(e.target.value)}
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
              >
                <option value="random">Любая школа</option>
                <option value="evocation">Воплощение</option>
                <option value="abjuration">Ограждение</option>
                <option value="necromancy">Некромантия</option>
                <option value="illusion">Иллюзия</option>
                <option value="divination">Прорицание</option>
                <option value="transmutation">Преобразование</option>
                <option value="conjuration">Вызов</option>
                <option value="enchantment">Очарование</option>
              </select>
            </label>
            <label className="text-xs text-zinc-400 space-y-1">
              <span>Редкость</span>
              <select
                value={magicRarity}
                onChange={(e) => setMagicRarity(e.target.value)}
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-sm text-zinc-100"
              >
                <option value="random">Случайно</option>
                <option value="Common">Обычный</option>
                <option value="Uncommon">Необычный</option>
                <option value="Rare">Редкий</option>
                <option value="Very Rare">Очень редкий</option>
                <option value="Legendary">Легендарный</option>
              </select>
            </label>
          </div>
        );
      }

      return null;
    };

    return (
      <div className="space-y-3.5">
        {toastMsg && (
          <div className="bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 px-3 py-2 rounded-xl text-xs font-semibold">
            {toastMsg}
          </div>
        )}

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {GENERATOR_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeKind === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveKind(tab.id);
                  setErrorMsg(null);
                }}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center space-x-1.5 shrink-0 transition-colors ${
                  active
                    ? 'bg-amber-500 text-zinc-950 border-amber-400'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeKind === 'dice' ? (
          <div className="space-y-3.5">
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3.5 space-y-3">
              <div className="grid grid-cols-4 gap-2">
                {QUICK_DICE.map((die) => (
                  <button
                    key={die}
                    type="button"
                    onClick={() => {
                      setDiceExpression(die);
                      handleRollDice(die, diceModifier);
                    }}
                    className="min-h-[48px] rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 font-mono font-bold text-sm text-amber-300 active:scale-95"
                  >
                    {die.replace('1', '')}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleRollDice('2d20', diceModifier)}
                  className="min-h-[48px] rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 font-mono font-bold text-xs text-amber-200 active:scale-95"
                >
                  2d20
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={diceExpression}
                  onChange={(e) => setDiceExpression(e.target.value)}
                  placeholder="Напр. 2d6"
                  className="flex-1 min-w-0 min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-3 font-mono text-sm text-zinc-100"
                />
                <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setDiceModifier((m) => m - 1)}
                    className="w-10 h-11 font-bold text-zinc-300 hover:bg-zinc-800"
                  >
                    -
                  </button>
                  <span className="w-10 text-center font-mono text-xs font-bold tabular-nums text-zinc-100">
                    {diceModifier >= 0 ? `+${diceModifier}` : diceModifier}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDiceModifier((m) => m + 1)}
                    className="w-10 h-11 font-bold text-zinc-300 hover:bg-zinc-800"
                  >
                    +
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleRollDice(diceExpression, diceModifier)}
                disabled={isLoading}
                className="w-full min-h-[48px] rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-sm flex items-center justify-center space-x-2 active:scale-[0.98]"
              >
                <Dices className="w-4 h-4" />
                <span>Бросить {diceExpression}</span>
              </button>
            </div>

            {diceHistory.length > 0 && (
              <div className="space-y-2">
                {diceHistory.map((item, idx) => (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-3.5 flex items-center justify-between ${
                      idx === 0
                        ? 'bg-amber-500/12 border-amber-500/60'
                        : 'bg-zinc-900/80 border-zinc-800'
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-xs font-mono text-zinc-400">
                        {item.result.formatted}
                      </div>
                      {(item.result.isCrit || item.result.isFumble) && (
                        <div
                          className={`text-xs font-bold ${
                            item.result.isCrit ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {item.result.isCrit ? 'Критический успех (20)' : 'Критический провал (1)'}
                        </div>
                      )}
                    </div>
                    <div className="text-2xl font-black font-mono tabular-nums text-amber-300 pl-3">
                      {item.result.total}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3.5 space-y-3">
              {renderOptions()}

              <button
                type="button"
                onClick={handleGenerate}
                disabled={isLoading}
                className="w-full min-h-[48px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 font-bold text-sm flex items-center justify-center space-x-2 active:scale-[0.98]"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                <span>{isLoading ? 'Генерация...' : 'Сгенерировать'}</span>
              </button>

              {errorMsg && (
                <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-xl px-3 py-2">
                  {errorMsg}
                </div>
              )}
            </div>

            {activeKind === 'monster' && monsterData && (
              <MonsterCardView
                monster={monsterData}
                onImportMapItem={onImportMapItem}
                onShowToast={showToast}
              />
            )}

            {activeKind === 'npc' && npcData && (
              <NpcCardView
                npc={npcData.raw}
                rawText={npcData.text}
                onImportMapItem={onImportMapItem}
                onShowToast={showToast}
              />
            )}

            {activeKind === 'loot' && lootData && (
              <LootCardView
                loot={lootData.raw}
                rawText={lootData.text}
                onImportMapItem={onImportMapItem}
                onShowToast={showToast}
              />
            )}

            {activeKind === 'treasure' && treasureData && (
              <TreasureCardView
                treasure={treasureData.raw}
                rawText={treasureData.text}
                onImportMapItem={onImportMapItem}
                onShowToast={showToast}
              />
            )}

            {activeKind === 'merchant' && merchantData && (
              <TravelingMerchantView
                merchant={merchantData.raw}
                rawText={merchantData.text}
                onShowToast={showToast}
              />
            )}

            {activeKind === 'shop' && shopData && (
              <StationaryShopView
                shop={shopData.raw}
                rawText={shopData.text}
                onShowToast={showToast}
              />
            )}

            {activeKind === 'equipment' && equipData && (
              <EquipmentCardView
                equipment={equipData.raw}
                rawText={equipData.text}
                onShowToast={showToast}
              />
            )}

            {activeKind === 'magic' && magicData && (
              <MagicItemCardView
                magicData={magicData.raw}
                rawText={magicData.text}
                onShowToast={showToast}
              />
            )}
          </div>
        )}
      </div>
    );
  }
);
