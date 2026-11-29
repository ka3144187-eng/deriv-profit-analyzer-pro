/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Crown, RefreshCw, Sparkles, Terminal, Wifi, Zap } from 'lucide-react';
import { ConnectionStatus } from '../types/deriv';
import { AKLogo } from './AKLogo';

interface HeaderProps {
  connectionStatus: ConnectionStatus;
  pingLatency: number | null;
  showDiagnostics: boolean;
  onToggleDiagnostics: () => void;
  onReconnect: () => void;
  symbolsCount?: number;
  lastTickEpoch?: number | null;
}

export const Header: React.FC<HeaderProps> = ({
  connectionStatus,
  pingLatency,
  showDiagnostics,
  onToggleDiagnostics,
  onReconnect,
  symbolsCount = 0,
  lastTickEpoch = null,
}) => {
  const [currentTime, setCurrentTime] = useState<string>('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toTimeString().split(' ')[0] + ' UTC'
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const getStatusBadge = () => {
    switch (connectionStatus) {
      case 'CONNECTED':
        return {
          bg: 'bg-emerald-950/70 border-emerald-500/40 text-emerald-300',
          dot: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]',
          label: 'CONNECTED',
        };
      case 'RECONNECTING':
        return {
          bg: 'bg-amber-950/70 border-amber-500/40 text-amber-300',
          dot: 'bg-amber-400 animate-ping',
          label: 'RECONNECTING',
        };
      case 'DISCONNECTED':
      default:
        return {
          bg: 'bg-rose-950/70 border-rose-500/40 text-rose-300',
          dot: 'bg-rose-400',
          label: 'DISCONNECTED',
        };
    }
  };

  const statusStyle = getStatusBadge();

  return (
    <header className="relative border-b border-emerald-900/30 bg-gradient-to-b from-[#02070f] via-[#050e18] to-[#030810] sticky top-0 z-40 backdrop-blur-md shadow-xl shadow-black/60 overflow-hidden">
      {/* Decorative Candlestick Background Motif */}
      <div className="absolute inset-0 pointer-events-none opacity-[0.07] overflow-hidden flex items-center justify-around">
        <svg
          viewBox="0 0 1200 120"
          className="w-full h-full object-cover"
          preserveAspectRatio="none"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Subtle Candlestick bars in background */}
          <line x1="80" y1="20" x2="80" y2="100" stroke="#10b981" strokeWidth="1" />
          <rect x="74" y="35" width="12" height="45" fill="#10b981" rx="1" />

          <line x1="160" y1="15" x2="160" y2="95" stroke="#10b981" strokeWidth="1" />
          <rect x="154" y="25" width="12" height="50" fill="#10b981" rx="1" />

          <line x1="240" y1="30" x2="240" y2="110" stroke="#f43f5e" strokeWidth="1" />
          <rect x="234" y="45" width="12" height="40" fill="#f43f5e" rx="1" />

          <line x1="320" y1="10" x2="320" y2="85" stroke="#10b981" strokeWidth="1" />
          <rect x="314" y="20" width="12" height="45" fill="#10b981" rx="1" />

          <line x1="420" y1="35" x2="420" y2="115" stroke="#f59e0b" strokeWidth="1" />
          <rect x="414" y="50" width="12" height="35" fill="#f59e0b" rx="1" />

          <line x1="520" y1="15" x2="520" y2="95" stroke="#10b981" strokeWidth="1" />
          <rect x="514" y="30" width="12" height="50" fill="#10b981" rx="1" />

          <line x1="620" y1="25" x2="620" y2="105" stroke="#10b981" strokeWidth="1" />
          <rect x="614" y="40" width="12" height="45" fill="#10b981" rx="1" />

          <line x1="720" y1="10" x2="720" y2="85" stroke="#f43f5e" strokeWidth="1" />
          <rect x="714" y="20" width="12" height="38" fill="#f43f5e" rx="1" />

          <line x1="820" y1="30" x2="820" y2="110" stroke="#10b981" strokeWidth="1" />
          <rect x="814" y="45" width="12" height="50" fill="#10b981" rx="1" />

          <line x1="940" y1="20" x2="940" y2="95" stroke="#10b981" strokeWidth="1" />
          <rect x="934" y="30" width="12" height="42" fill="#10b981" rx="1" />

          <line x1="1060" y1="15" x2="1060" y2="90" stroke="#f59e0b" strokeWidth="1" />
          <rect x="1054" y="28" width="12" height="45" fill="#f59e0b" rx="1" />
        </svg>
      </div>

      {/* Top Gold & Emerald Precision Accent Line */}
      <div className="h-[2px] w-full bg-gradient-to-r from-emerald-500 via-amber-400 to-emerald-500 opacity-80" />

      {/* Main Header Container */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
          {/* Left: Allan Kibet Brand Identity Zone */}
          <div className="flex items-center gap-3 sm:gap-4">
            {/* AK Monogram Emblem */}
            <div className="shrink-0">
              <AKLogo size="md" showLabel={false} />
            </div>

            {/* Platform Branding Titles */}
            <div className="flex flex-col">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-xl lg:text-2xl font-extrabold tracking-tight text-white flex items-center gap-1.5 font-sans">
                  <span>DERIV PROFIT ANALYZER</span>
                  <span className="bg-gradient-to-r from-emerald-400 via-teal-300 to-emerald-400 bg-clip-text text-transparent drop-shadow-[0_0_8px_rgba(52,211,153,0.5)]">
                    PRO
                  </span>
                </h1>

                {/* Signature Tag */}
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-500/15 via-amber-500/25 to-emerald-500/20 border border-amber-500/30 text-[10px] font-extrabold text-amber-300 uppercase tracking-widest shadow-sm">
                  <Sparkles className="w-2.5 h-2.5 text-amber-400" />
                  <span>BY ALLAN KIBET</span>
                </div>
              </div>

              {/* Tagline & Status Subtitle */}
              <div className="flex items-center gap-2 text-[11px] sm:text-xs text-slate-400 tracking-wide mt-0.5">
                <span className="text-emerald-400/90 font-medium tracking-wider">
                  Analyse • Predict • Trade Smarter
                </span>
                <span className="text-slate-600 hidden sm:inline">|</span>
                <span className="text-slate-400 hidden sm:inline text-[11px] font-mono">
                  Official Deriv Public WebSocket
                </span>
              </div>
            </div>
          </div>

          {/* Right: Allan Kibet Founder Profile & Real-time Live Status Bar */}
          <div className="flex flex-wrap items-center justify-between md:justify-end gap-2 sm:gap-3">
            {/* Allan Kibet Profile Badge */}
            <div className="hidden sm:inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-gradient-to-r from-slate-900/90 via-slate-800/80 to-slate-900/90 border border-amber-500/30 shadow-md shadow-amber-950/20">
              <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-amber-600 to-amber-300 flex items-center justify-center text-slate-950 shadow-sm">
                <Crown className="w-3.5 h-3.5 fill-current text-slate-950" />
              </div>
              <div className="text-left leading-tight">
                <div className="text-[11px] font-bold text-amber-200 uppercase tracking-wider">
                  ALLAN KIBET
                </div>
                <div className="text-[9px] text-emerald-400 font-mono font-medium">
                  Signature Edition
                </div>
              </div>
            </div>

            {/* Deriv Connection Status Pill */}
            <div
              className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-lg text-xs font-mono font-semibold border shadow-inner ${statusStyle.bg}`}
              title={`Deriv WebSocket Connection: ${connectionStatus}`}
            >
              <span className={`w-2 h-2 rounded-full ${statusStyle.dot}`} />
              <span className="tracking-wider">{statusStyle.label}</span>
              {connectionStatus === 'CONNECTED' && pingLatency !== null && (
                <span className="text-slate-400 text-[10px] hidden sm:inline border-l border-slate-700/60 pl-2">
                  {pingLatency}ms
                </span>
              )}
            </div>

            {/* Active Markets Loaded Count */}
            {symbolsCount > 0 && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono text-emerald-400 bg-emerald-950/40 border border-emerald-800/40">
                <Zap className="w-3 h-3 text-emerald-400" />
                <span className="font-bold">{symbolsCount}</span>
                <span className="text-[10px] text-slate-400 hidden xs:inline">Markets</span>
              </div>
            )}

            {/* Live UTC Clock / Last Tick Indicator */}
            <div className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono text-slate-300 bg-slate-900/90 border border-slate-800">
              <Wifi className="w-3 h-3 text-emerald-400" />
              <span>{currentTime}</span>
              {lastTickEpoch && (
                <span className="text-[10px] text-slate-500 border-l border-slate-800 pl-1.5">
                  Tick {lastTickEpoch % 10000}
                </span>
              )}
            </div>

            {/* Diagnostics Panel Toggle */}
            <button
              onClick={onToggleDiagnostics}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-medium flex items-center gap-1.5 border transition-all cursor-pointer ${
                showDiagnostics
                  ? 'bg-emerald-950/90 text-emerald-200 border-emerald-600 shadow-sm shadow-emerald-950/60'
                  : 'text-slate-400 hover:text-white bg-slate-900/90 border-slate-800 hover:border-slate-700'
              }`}
              title="Toggle Deriv WebSocket Diagnostics"
              aria-label="Diagnostics"
            >
              <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Diagnostics</span>
            </button>

            {/* Manual WebSocket Reconnect */}
            <button
              onClick={onReconnect}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white bg-slate-900/90 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 transition-colors cursor-pointer"
              title="Reconnect Deriv WebSocket"
              aria-label="Reconnect"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
