/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Check, Layers, ShieldAlert, Sliders } from 'lucide-react';
import { STRATEGY_PAIRS } from '../analysis/analyzer';
import { EvidenceStrictness, StrategyPairKey, StrategyParameters } from '../types/strategy';

interface StrategySelectorProps {
  selectedStrategy: StrategyPairKey;
  onSelectStrategy: (key: StrategyPairKey) => void;
  supportedStrategies: Set<StrategyPairKey>;
  parameters: StrategyParameters;
  onUpdateParameters: (params: Partial<StrategyParameters>) => void;
  disabled?: boolean;
}

export const StrategySelector: React.FC<StrategySelectorProps> = ({
  selectedStrategy,
  onSelectStrategy,
  supportedStrategies,
  parameters,
  onUpdateParameters,
  disabled = false,
}) => {
  const currentStrategyConfig = STRATEGY_PAIRS.find((s) => s.key === selectedStrategy);

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 sm:p-5">
      <div className="flex items-center justify-between mb-3">
        <label className="text-xs font-semibold text-slate-300 tracking-wide uppercase flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-emerald-400" />
          <span>Paired Strategy Selection</span>
        </label>
        <span className="text-[11px] text-slate-400 font-mono">
          <strong className="text-emerald-400 font-bold">{supportedStrategies.size}</strong> of {STRATEGY_PAIRS.length} supported
        </span>
      </div>

      {/* Paired strategies grid with touch-manipulation and responsive layout */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        {STRATEGY_PAIRS.map((strat) => {
          const isSupported = supportedStrategies.has(strat.key);
          const isSelected = selectedStrategy === strat.key;
          const isDigit = strat.category === 'digits';

          return (
            <button
              key={strat.key}
              type="button"
              disabled={disabled || !isSupported}
              onClick={() => onSelectStrategy(strat.key)}
              title={
                !isSupported
                  ? 'This contract pair is not available for the selected market on Deriv.'
                  : strat.description
              }
              className={`min-h-[64px] p-2.5 sm:p-3 rounded-lg border text-left transition-all relative flex flex-col justify-between touch-manipulation select-none active:scale-[0.98] cursor-pointer ${
                isSelected
                  ? 'bg-emerald-950/60 border-emerald-500 text-white ring-1 ring-emerald-500/50 shadow-md shadow-emerald-950/40'
                  : !isSupported
                  ? 'opacity-40 cursor-not-allowed bg-slate-950/40 border-slate-900 text-slate-600'
                  : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white active:bg-slate-850'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span
                    className={`text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded font-bold ${
                      isDigit
                        ? 'bg-cyan-950 text-cyan-300 border border-cyan-800/40'
                        : 'bg-indigo-950 text-indigo-300 border border-indigo-800/40'
                    }`}
                  >
                    {isDigit ? 'Digit' : 'Price'}
                  </span>
                  {isSelected ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400 stroke-[3]" />
                  ) : !isSupported ? (
                    <span className="text-[9px] text-slate-500 font-mono">N/A</span>
                  ) : null}
                </div>
                <div className="font-bold text-xs sm:text-sm tracking-tight text-white mt-1">
                  {strat.label}
                </div>
              </div>

              <div className="text-[10px] text-slate-400 font-mono mt-2 truncate">
                {strat.sideAName} / {strat.sideBName}
              </div>
            </button>
          );
        })}
      </div>

      {/* Contextual Strategy Parameters Toolbar */}
      <div className="mt-4 pt-3.5 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Dynamic Parameter 1: Target Digit (for MATCHES / DIFFERS) */}
        {currentStrategyConfig?.requiresTargetDigit && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-300 font-medium whitespace-nowrap">
              Target Digit:
            </span>
            <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  disabled={disabled}
                  onClick={() => onUpdateParameters({ targetDigit: digit })}
                  className={`w-8 h-8 sm:w-7 sm:h-7 rounded text-xs font-mono font-bold transition-colors touch-manipulation select-none active:scale-95 ${
                    parameters.targetDigit === digit
                      ? 'bg-emerald-500 text-slate-950 shadow-md font-black'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700 active:bg-slate-700'
                  }`}
                >
                  {digit}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Dynamic Parameter 2: Barrier Digit (for OVER / UNDER) */}
        {currentStrategyConfig?.requiresBarrierDigit && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-300 font-medium whitespace-nowrap">
              Barrier Digit:
            </span>
            <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((barrier) => (
                <button
                  key={barrier}
                  type="button"
                  disabled={disabled}
                  onClick={() => onUpdateParameters({ barrierDigit: barrier })}
                  className={`w-8 h-8 sm:w-7 sm:h-7 rounded text-xs font-mono font-bold transition-colors touch-manipulation select-none active:scale-95 ${
                    parameters.barrierDigit === barrier
                      ? 'bg-emerald-500 text-slate-950 shadow-md font-black'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700 active:bg-slate-700'
                  }`}
                >
                  {barrier}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Consecutive Loss Limit & Sample Size Target Toolbar */}
        <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
          {/* Consecutive-Loss Guardian Limit */}
          <div className="flex items-center gap-1.5">
            <span
              className="text-xs text-rose-300/90 font-medium flex items-center gap-1 whitespace-nowrap"
              title="Configurable maximum consecutive loss limit before guardian activates protective cooldown"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
              <span>Loss Limit:</span>
            </span>
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
              {[2, 3, 4, 5].map((limit) => (
                <button
                  key={limit}
                  type="button"
                  disabled={disabled}
                  onClick={() => onUpdateParameters({ consecutiveLossLimit: limit })}
                  className={`min-h-[28px] px-2 py-0.5 rounded text-xs font-mono font-bold transition-colors touch-manipulation active:scale-95 ${
                    (parameters.consecutiveLossLimit ?? 3) === limit
                      ? 'bg-rose-950 text-rose-300 font-black border border-rose-800 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title={`Trigger protective cooldown after ${limit} consecutive losses`}
                >
                  {limit}x
                </button>
              ))}
            </div>
          </div>

          {/* Tick-Based Cooldown Duration */}
          <div className="flex items-center gap-1.5">
            <span
              className="text-xs text-amber-300/90 font-medium whitespace-nowrap"
              title="Market ticks to pause after hitting consecutive loss limit or rolling win-rate deterioration"
            >
              Cooldown:
            </span>
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
              {[5, 10, 20].map((ticks) => (
                <button
                  key={ticks}
                  type="button"
                  disabled={disabled}
                  onClick={() => onUpdateParameters({ cooldownTicks: ticks })}
                  className={`min-h-[28px] px-2 py-0.5 rounded text-xs font-mono font-bold transition-colors touch-manipulation active:scale-95 ${
                    (parameters.cooldownTicks ?? 10) === ticks
                      ? 'bg-amber-950 text-amber-300 font-black border border-amber-800 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title={`Pause new entries for ${ticks} market ticks after Risk Guardian trigger`}
                >
                  {ticks}t
                </button>
              ))}
            </div>
          </div>

          {/* Sample Size Target Selector */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400 font-medium flex items-center gap-1 whitespace-nowrap">
              <Sliders className="w-3.5 h-3.5 text-slate-500" />
              <span>Sample:</span>
            </span>
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
              {[100, 250, 500, 1000, 2000, 5000].map((size) => (
                <button
                  key={size}
                  type="button"
                  disabled={disabled}
                  onClick={() => onUpdateParameters({ sampleSizeTarget: size })}
                  className={`min-h-[28px] px-2.5 py-0.5 rounded text-xs font-mono font-semibold transition-colors touch-manipulation active:scale-95 ${
                    parameters.sampleSizeTarget === size
                      ? 'bg-slate-800 text-emerald-400 font-bold border border-slate-700 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {size >= 1000 ? `${size / 1000}k` : `${size}`}t
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Universal Contract Pricing, Duration & Non-Martingale Risk Controls */}
      <div className="mt-3 pt-3 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-3">
        {/* Fixed Stake */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-slate-300 font-mono whitespace-nowrap">
            Fixed Stake:
          </span>
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
            {[0.5, 1, 2, 5].map((amt) => (
              <button
                key={amt}
                type="button"
                disabled={disabled}
                onClick={() => onUpdateParameters({ stake: amt })}
                className={`min-h-[26px] px-2 py-0.5 rounded text-[11px] font-mono tabular-nums font-bold transition-colors cursor-pointer ${
                  (parameters.stake ?? 1) === amt
                    ? 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Fixed stake only — Martingale disabled"
              >
                ${amt}
              </button>
            ))}
          </div>
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-800/60 text-emerald-400">
            NO MARTINGALE
          </span>
        </div>

        {/* Contract Duration (Ticks / Intraday) */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-slate-300 font-mono whitespace-nowrap">
            Duration:
          </span>
          {selectedStrategy === 'ENDS_IN_OUT' ? (
            <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono font-bold text-cyan-300">
              2m intraday (Deriv min)
            </span>
          ) : (
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
              {[1, 2, 3, 5].map((dur) => {
                const effectiveDur =
                  selectedStrategy === 'HIGHER_LOWER' || selectedStrategy === 'TOUCH_NOTOUCH'
                    ? Math.max(5, parameters.durationTicks ?? 5)
                    : (parameters.durationTicks ?? 1);
                const isMinLocked =
                  (selectedStrategy === 'HIGHER_LOWER' || selectedStrategy === 'TOUCH_NOTOUCH') &&
                  dur < 5;
                return (
                  <button
                    key={dur}
                    type="button"
                    disabled={disabled || isMinLocked}
                    onClick={() => onUpdateParameters({ durationTicks: dur })}
                    className={`min-h-[26px] px-2 py-0.5 rounded text-[11px] font-mono tabular-nums font-bold transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                      effectiveDur === dur
                        ? 'bg-cyan-950 text-cyan-300 border border-cyan-700'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title={
                      isMinLocked
                        ? `${selectedStrategy.replace('_', '/')} requires at least 5 ticks on Deriv`
                        : `Evaluate ${dur}-tick contract duration`
                    }
                  >
                    {dur}t
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Daily Loss Cap */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-amber-300/90 font-mono whitespace-nowrap">
            Daily Loss Cap:
          </span>
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
            {[5, 15, 25, 50].map((cap) => (
              <button
                key={cap}
                type="button"
                disabled={disabled}
                onClick={() => onUpdateParameters({ maxDailyLoss: cap })}
                className={`min-h-[26px] px-2 py-0.5 rounded text-[11px] font-mono tabular-nums font-bold transition-colors cursor-pointer ${
                  (parameters.maxDailyLoss ?? 15) === cap
                    ? 'bg-amber-950 text-amber-300 border border-amber-700'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                ${cap}
              </button>
            ))}
          </div>
        </div>

        {/* User-Configurable Minimum Evidence Requirement */}
        <div className="flex items-center gap-1.5">
          <span
            className="text-[11px] text-sky-300/90 font-mono whitespace-nowrap"
            title="Controls minimum sample size, z-score threshold, and positive EV hurdle required before emitting a validated signal"
          >
            Min Evidence:
          </span>
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
            {(
              [
                { key: 'STANDARD', label: 'Standard', hint: 'Standard Bonferroni Z & base min sample' },
                { key: 'STRICT', label: 'Strict (z≥2.4, 250t+)', hint: 'Requires >=250 ticks, z>=2.40, and higher EV margin' },
                { key: 'CONSERVATIVE', label: 'Conservative (z≥2.65, 500t+)', hint: 'Requires >=500 ticks, z>=2.65, and >=4% EV margin' },
              ] as Array<{ key: EvidenceStrictness; label: string; hint: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                disabled={disabled}
                onClick={() => onUpdateParameters({ evidenceStrictness: opt.key })}
                title={opt.hint}
                className={`min-h-[26px] px-2 py-0.5 rounded text-[11px] font-mono font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  (parameters.evidenceStrictness ?? 'STANDARD') === opt.key
                    ? 'bg-sky-950 text-sky-300 border border-sky-700'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
