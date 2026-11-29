/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Clock, Hash, TrendingUp } from 'lucide-react';
import { DerivSymbol, DerivTick } from '../types/deriv';
import { StrategyPairConfig } from '../types/strategy';
import { formatQuoteExact, normalizePipSize } from '../analysis/digitExtraction';

interface LiveTickerProps {
  symbol: DerivSymbol | null;
  strategyConfig: StrategyPairConfig;
  latestTick: DerivTick | null;
  prevPrice: number | null;
  totalTicksReceived: number;
}

export const LiveTicker: React.FC<LiveTickerProps> = ({
  symbol,
  strategyConfig,
  latestTick,
  prevPrice,
  totalTicksReceived,
}) => {
  const [flashDirection, setFlashDirection] = useState<'UP' | 'DOWN' | null>(null);

  useEffect(() => {
    if (!latestTick || prevPrice === null) return;
    if (latestTick.quote > prevPrice) {
      setFlashDirection('UP');
    } else if (latestTick.quote < prevPrice) {
      setFlashDirection('DOWN');
    }

    const t = setTimeout(() => {
      setFlashDirection(null);
    }, 600);

    return () => clearTimeout(t);
  }, [latestTick, prevPrice]);

  const pipSize = normalizePipSize(latestTick?.pip_size ?? symbol?.pip ?? 2);
  const formattedPrice =
    latestTick?.display_quote ??
    (latestTick?.quote != null ? formatQuoteExact(latestTick.quote, pipSize) : '--');
  const priceDiff =
    latestTick?.quote != null && prevPrice != null ? latestTick.quote - prevPrice : 0;

  // Format epoch to localized UTC / time with milliseconds
  const formattedTimestamp = latestTick?.epoch
    ? new Date(latestTick.epoch * 1000).toISOString().replace('T', ' ').replace('Z', ' UTC')
    : '--';

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 sm:p-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Selected Market Box */}
        <div>
          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">
            Active Market
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-base sm:text-lg font-bold text-white truncate">
              {symbol ? symbol.display_name : 'No Market Selected'}
            </span>
            {symbol && (
              <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700/60">
                {symbol.symbol}
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-500 truncate block mt-0.5">
            {symbol?.market_display_name || 'Awaiting selection'}
          </span>
        </div>

        {/* Selected Contract Strategy */}
        <div>
          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">
            Strategy Engine
          </span>
          <div className="flex items-center gap-2">
            <span className="text-base sm:text-lg font-bold text-emerald-400 truncate">
              {strategyConfig.label}
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700/60">
              {strategyConfig.category === 'digits' ? 'DIGITS' : 'PRICE'}
            </span>
          </div>
          <span className="text-[11px] text-slate-400 truncate block mt-0.5">
            {strategyConfig.sideAName} vs {strategyConfig.sideBName}
          </span>
        </div>

        {/* Live Market Price with Tick Animation */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Live Market Price
            </span>
            <span className="text-[10px] font-mono text-slate-500">
              pip: {pipSize}
            </span>
          </div>

          <div
            className={`flex items-baseline gap-2 px-2.5 py-1 -mx-2.5 rounded-lg transition-colors duration-300 ${
              flashDirection === 'UP'
                ? 'bg-emerald-950/60 text-emerald-300'
                : flashDirection === 'DOWN'
                ? 'bg-rose-950/60 text-rose-300'
                : 'text-white'
            }`}
          >
            <span className="font-mono text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums">
              {formattedPrice}
            </span>

            {priceDiff !== 0 && (
              <span
                className={`text-xs font-mono font-semibold flex items-center ${
                  priceDiff > 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {priceDiff > 0 ? (
                  <ArrowUp className="w-3.5 h-3.5 stroke-[2.5]" />
                ) : (
                  <ArrowDown className="w-3.5 h-3.5 stroke-[2.5]" />
                )}
                {Math.abs(priceDiff).toFixed(pipSize)}
              </span>
            )}
          </div>
        </div>

        {/* Last Tick Timestamp & Counter */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              <span>Last Tick Time</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              #{totalTicksReceived}
            </span>
          </div>

          <div className="font-mono text-xs text-slate-200 mt-1 tabular-nums truncate">
            {formattedTimestamp}
          </div>
          <span className="text-[11px] text-slate-500 truncate block mt-0.5">
            {latestTick ? 'Live stream synchronized' : 'Awaiting start'}
          </span>
        </div>
      </div>
    </div>
  );
};
