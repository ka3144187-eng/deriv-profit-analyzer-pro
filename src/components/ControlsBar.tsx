/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Activity, AlertCircle, Loader2, Play, Radar, Square } from 'lucide-react';
import { AnalysisStatus } from '../types/strategy';

interface ControlsBarProps {
  status: AnalysisStatus;
  isStarting: boolean;
  onStart: () => void;
  onStop: () => void;
  hasMarketSelected: boolean;
  isStrategySupported: boolean;
  sampleCount: number;
  sampleTarget: number;
  onOpenScanner?: () => void;
}

export const ControlsBar: React.FC<ControlsBarProps> = ({
  status,
  isStarting,
  onStart,
  onStop,
  hasMarketSelected,
  isStrategySupported,
  sampleCount,
  sampleTarget,
  onOpenScanner,
}) => {
  const isRunning =
    status === 'FETCHING_HISTORY' || status === 'ANALYZING' || status === 'LIVE_UPDATING';
  const isStartDisabled = isRunning || isStarting || !hasMarketSelected || !isStrategySupported;
  const isStopDisabled = !isRunning;

  const getStatusBadge = () => {
    switch (status) {
      case 'FETCHING_HISTORY':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-mono font-bold bg-sky-950/80 text-sky-300 border border-sky-500/50 shadow-[0_0_10px_rgba(56,189,248,0.25)]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            RETRIEVING TICKS
          </span>
        );
      case 'ANALYZING':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-mono font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-500/50 shadow-[0_0_10px_rgba(52,211,153,0.3)]">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            DEEP SCANNING
          </span>
        );
      case 'LIVE_UPDATING':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-mono font-bold bg-emerald-950/90 text-emerald-300 border border-emerald-400/60 shadow-[0_0_12px_rgba(52,211,153,0.4)]">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            LIVE TICK MONITOR
          </span>
        );
      case 'STOPPED':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-mono font-bold bg-amber-950/80 text-amber-300 border border-amber-500/50">
            <span className="w-2 h-2 rounded-full bg-amber-400" />
            SCAN STOPPED
          </span>
        );
      case 'IDLE':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-mono font-bold bg-slate-900 text-slate-400 border border-slate-700/80">
            <span className="w-2 h-2 rounded-full bg-slate-500" />
            STANDBY / IDLE
          </span>
        );
    }
  };

  return (
    <div className="relative rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900/90 to-slate-950 border border-slate-800/90 p-3 sm:p-4 shadow-xl shadow-black/50 overflow-hidden">
      {/* Subtle Glowing Trim Line */}
      <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-emerald-500/40 to-transparent" />

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        {/* Left: Engine State & Sample Horizon */}
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 items-center justify-center text-emerald-400 shadow-inner shrink-0">
            <Activity className="w-5 h-5 text-emerald-400" />
          </div>

          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest font-mono">
                ENGINE STATE
              </span>
              <span className="text-slate-600">·</span>
              <span className="text-[11px] text-amber-300 font-medium">
                AK Statistical Engine
              </span>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              {getStatusBadge()}

              {(status === 'ANALYZING' || status === 'LIVE_UPDATING') && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900/90 border border-slate-800 text-xs font-mono font-bold text-slate-200">
                  <span className="text-emerald-400">{sampleCount}</span>
                  <span className="text-slate-500">/</span>
                  <span>{sampleTarget}</span>
                  <span className="text-[10px] text-slate-400 font-normal">ticks</span>
                </div>
              )}

              {!hasMarketSelected && (
                <span className="inline-flex items-center gap-1 text-[11px] text-amber-400 font-mono">
                  <AlertCircle className="w-3 h-3" />
                  Select a market from the left panel to scan
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right: SCAN BEST OPPORTUNITY & START SCAN & STOP SCAN Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* SCAN ALL MARKETS MODAL TRIGGER */}
          {onOpenScanner && (
            <button
              type="button"
              onClick={onOpenScanner}
              className="flex-1 sm:flex-none min-h-[50px] px-4 py-2.5 rounded-xl text-xs font-bold font-mono uppercase tracking-wider transition-all duration-200 flex items-center justify-center gap-2 bg-gradient-to-r from-amber-500/20 via-zinc-900 to-amber-500/10 hover:from-amber-500/30 hover:to-amber-500/20 text-amber-300 border border-amber-500/40 shadow-[0_0_15px_rgba(245,158,11,0.2)] active:scale-[0.98] cursor-pointer"
              title="Scan across 10 Volatility indices & multiple contract strategies"
            >
              <Radar className="w-4 h-4 text-amber-400" />
              <span>SCAN BEST OPPORTUNITY</span>
            </button>
          )}

          {/* START SCAN BUTTON - High prominence emerald glow */}
          <button
            type="button"
            disabled={isStartDisabled}
            onClick={onStart}
            className={`flex-1 sm:flex-none min-h-[50px] min-w-[170px] px-6 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold uppercase tracking-wider transition-all duration-200 touch-manipulation select-none pointer-events-auto flex items-center justify-center gap-2.5 cursor-pointer ${
              isStartDisabled
                ? 'bg-slate-900/90 text-slate-600 cursor-not-allowed border border-slate-800'
                : 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 active:scale-[0.98] text-slate-950 font-black shadow-[0_0_24px_rgba(16,185,129,0.45)] hover:shadow-[0_0_32px_rgba(16,185,129,0.65)] border border-emerald-300/40'
            }`}
          >
            {status === 'FETCHING_HISTORY' || isStarting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-slate-950" />
                <span>FETCHING TICKS...</span>
              </>
            ) : status === 'ANALYZING' ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-slate-950" />
                <span>ANALYZING...</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current stroke-[2.5]" />
                <span className="tracking-widest">START SCAN</span>
              </>
            )}
          </button>

          {/* STOP SCAN BUTTON - Glowing red outline & solid active */}
          <button
            type="button"
            disabled={isStopDisabled}
            onClick={onStop}
            className={`flex-1 sm:flex-none min-h-[50px] min-w-[140px] px-5 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold uppercase tracking-wider transition-all duration-200 touch-manipulation select-none pointer-events-auto flex items-center justify-center gap-2 cursor-pointer ${
              isStopDisabled
                ? 'bg-slate-900/40 text-slate-700 cursor-not-allowed border border-slate-800/60'
                : 'bg-rose-950/80 hover:bg-rose-900 text-rose-300 hover:text-white border border-rose-500/60 shadow-[0_0_18px_rgba(244,63,94,0.3)] hover:shadow-[0_0_24px_rgba(244,63,94,0.5)] active:scale-[0.98]'
            }`}
          >
            <Square className="w-4 h-4 fill-current" />
            <span className="tracking-widest">STOP SCAN</span>
          </button>
        </div>
      </div>
    </div>
  );
};
