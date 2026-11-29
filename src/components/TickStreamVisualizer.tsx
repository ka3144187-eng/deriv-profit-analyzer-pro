/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ArrowDown, ArrowUp, Eye, Minus, LineChart } from 'lucide-react';
import { extractLastDigit, formatQuoteExact, normalizePipSize } from '../analysis/digitExtraction';
import { DerivTick } from '../types/deriv';
import { StrategyCategory } from '../types/strategy';

interface TickStreamVisualizerProps {
  ticks: DerivTick[];
  pipSize: number;
  strategyCategory: StrategyCategory;
  isStreaming: boolean;
}

export const TickStreamVisualizer: React.FC<TickStreamVisualizerProps> = ({
  ticks,
  pipSize,
  strategyCategory,
  isStreaming,
}) => {
  if (ticks.length === 0) {
    return null;
  }

  // Last 50 ticks for the sparkline
  const sparklineTicks = ticks.slice(-60);
  const quotes = sparklineTicks.map((t) => t.quote);
  const minPrice = Math.min(...quotes);
  const maxPrice = Math.max(...quotes);
  const range = maxPrice - minPrice || 1;

  // SVG dimensions
  const svgWidth = 600;
  const svgHeight = 120;
  const paddingY = 16;
  const usableHeight = svgHeight - paddingY * 2;

  // Generate SVG path points
  const points = quotes.map((q, i) => {
    const x = (i / (quotes.length - 1 || 1)) * svgWidth;
    const y = svgHeight - paddingY - ((q - minPrice) / range) * usableHeight;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const pathD = points.length > 0 ? `M ${points.join(' L ')}` : '';
  const areaD =
    points.length > 0
      ? `M ${points[0]} L ${points.join(' L ')} L ${svgWidth},${svgHeight} L 0,${svgHeight} Z`
      : '';

  // Last 8 ticks for the live inspection strip
  const recentSlice = ticks.slice(-8).reverse();

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <LineChart className="w-4 h-4 text-emerald-400" />
          <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wide">
            Genuine Deriv Tick Stream Visualizer
          </h3>
          {isStreaming && (
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          )}
        </div>
        <span className="text-[11px] font-mono text-slate-400">
          Showing last {sparklineTicks.length} ticks · pip: {pipSize}
        </span>
      </div>

      {/* SVG Tick Sparkline */}
      <div className="bg-slate-950 rounded-lg p-3 border border-slate-800/80 relative overflow-hidden mb-4">
        <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 mb-1">
          <span>High: {maxPrice.toFixed(pipSize)}</span>
          <span>Low: {minPrice.toFixed(pipSize)}</span>
        </div>

        <div className="w-full h-24 overflow-hidden relative">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-full preserve-3d"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="tickGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            {areaD && <path d={areaD} fill="url(#tickGradient)" />}
            {pathD && (
              <path
                d={pathD}
                fill="none"
                stroke="#10b981"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {/* Last tick pulse circle */}
            {points.length > 0 && (
              <circle
                cx={points[points.length - 1].split(',')[0]}
                cy={points[points.length - 1].split(',')[1]}
                r="4"
                fill="#34d399"
                className="animate-ping"
              />
            )}
          </svg>
        </div>
      </div>

      {/* Recent Ticks Table / Strip */}
      <div>
        <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-2">
          Live Tick Inspection Feed
        </span>
        <div className="overflow-x-auto no-scrollbar">
          <div className="min-w-[600px] grid grid-cols-8 gap-2">
            {recentSlice.map((tick, idx) => {
              const prev = recentSlice[idx + 1];
              const diff = prev ? tick.quote - prev.quote : 0;
              const safePip = normalizePipSize(tick.pip_size ?? pipSize);
              const quoteForDisplay = tick.display_quote ?? formatQuoteExact(tick.quote, safePip);
              const lastDigit = extractLastDigit(quoteForDisplay, safePip);
              const isEven = lastDigit % 2 === 0;

              return (
                <div
                  key={`${tick.epoch}-${tick.quote}-${idx}`}
                  className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800/80 text-center"
                >
                  <div className="text-[10px] font-mono text-slate-500 tabular-nums">
                    {new Date(tick.epoch * 1000).toISOString().substr(14, 8)}
                  </div>
                  <div className="font-mono text-xs font-bold text-white tabular-nums mt-1">
                    {quoteForDisplay}
                  </div>

                  {/* Contextual Metric based on strategy */}
                  <div className="mt-1 flex items-center justify-center gap-1">
                    {strategyCategory === 'digits' ? (
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-bold ${
                          isEven
                            ? 'bg-cyan-950 text-cyan-300 border border-cyan-800/40'
                            : 'bg-amber-950 text-amber-300 border border-amber-800/40'
                        }`}
                      >
                        {lastDigit} ({isEven ? 'E' : 'O'})
                      </span>
                    ) : (
                      <span
                        className={`text-[10px] font-mono px-1 py-0.5 rounded flex items-center ${
                          diff > 0
                            ? 'text-emerald-400 bg-emerald-950/50'
                            : diff < 0
                            ? 'text-rose-400 bg-rose-950/50'
                            : 'text-slate-400 bg-slate-900'
                        }`}
                      >
                        {diff > 0 ? (
                          <ArrowUp className="w-3 h-3" />
                        ) : diff < 0 ? (
                          <ArrowDown className="w-3 h-3" />
                        ) : (
                          <Minus className="w-3 h-3" />
                        )}
                        {Math.abs(diff).toFixed(pipSize)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
