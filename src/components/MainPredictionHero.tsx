/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertTriangle, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import { ConnectionStatus, DerivAPIError, DerivSymbol } from '../types/deriv';
import { AnalysisStatus, PredictionResult, StrategyPairKey } from '../types/strategy';

interface MainPredictionHeroProps {
  result: PredictionResult | null;
  status: AnalysisStatus;
  connectionStatus: ConnectionStatus;
  activeStrategyKey: StrategyPairKey;
  selectedSymbol: DerivSymbol | null;
  apiError: DerivAPIError | null;
  sampleCount: number;
  onStartScan?: () => void;
}

export const MainPredictionHero: React.FC<MainPredictionHeroProps> = ({
  result,
  status,
  connectionStatus,
  activeStrategyKey,
  selectedSymbol,
  apiError,
  sampleCount,
  onStartScan,
}) => {
  const isConnected = connectionStatus === 'CONNECTED';
  const isStopped = status === 'STOPPED';
  const isFetching = status === 'FETCHING_HISTORY';
  const hasMatchingResult = Boolean(
    result && result.strategyKey === activeStrategyKey && result.isSufficientData
  );
  const rec = hasMatchingResult ? result?.authoritativeRecommendation : undefined;
  const isSuspended = Boolean(result?.riskGuardianState?.isSuspended);
  const isValidated = Boolean(
    isConnected &&
      !isStopped &&
      hasMatchingResult &&
      rec?.model_status === 'VALIDATED' &&
      result?.status === 'ACTIVE' &&
      !isSuspended
  );

  const marketLabel =
    selectedSymbol?.symbol ?? rec?.market_symbol ?? result?.symbol ?? 'NO MARKET';
  const marketDisplayName =
    selectedSymbol?.display_name ?? rec?.market_name ?? 'Select Deriv Market';
  const evidenceGate = result?.userParameters?.evidenceStrictness ?? 'STANDARD';
  const ticksAnalyzed =
    hasMatchingResult && result ? result.actualSampleSizeReceived ?? result.sampleSize : sampleCount;
  const updatedTime =
    hasMatchingResult && result?.analyzedAt
      ? new Date(result.analyzedAt).toLocaleTimeString()
      : '--:--:--';

  // Determine hero display figure and sub-label
  let heroFigure = 'AWAITING SCAN';
  let heroSubLabel = 'Press START SCAN to stream live Deriv ticks and evaluate all gates.';
  let heroToneClass = 'text-slate-300';
  let contractTypeDisplay = activeStrategyKey.replace('_', ' / ');
  let probDisplay = '--';
  let breakEvenDisplay = '--';
  let statusTagText: string = status;

  if (!isConnected) {
    heroFigure = 'CONNECTION HALTED';
    heroSubLabel =
      apiError?.message ||
      'Live Deriv WebSocket disconnected — prediction generation halted to prevent stale or cached signals.';
    heroToneClass = 'text-rose-400';
    statusTagText = 'DISCONNECTED';
  } else if (isStopped) {
    heroFigure = 'SCAN STOPPED';
    heroSubLabel =
      'Live tick subscription stopped by user. Press START SCAN to fetch fresh live market ticks.';
    heroToneClass = 'text-amber-300';
    statusTagText = 'STOPPED';
  } else if (isFetching) {
    heroFigure = 'FETCHING LIVE TICKS';
    heroSubLabel = `Retrieving fresh ${marketLabel} tick history and live Deriv proposals...`;
    heroToneClass = 'text-sky-300';
    statusTagText = 'FETCHING';
  } else if (!hasMatchingResult || !result || !rec) {
    heroFigure = 'AWAITING SCAN';
    heroSubLabel =
      result && !result.isSufficientData
        ? result.recommendationDetail
        : `Ready to analyse ${marketLabel} (${activeStrategyKey.replace('_', ' / ')}). Press START SCAN.`;
    heroToneClass = 'text-slate-200';
    statusTagText = 'IDLE';
  } else {
    contractTypeDisplay = rec.contract_type;
    probDisplay = `${rec.estimated_probability.toFixed(1)}%`;
    breakEvenDisplay = `${rec.break_even_probability.toFixed(1)}%`;

    if (isValidated) {
      heroToneClass = 'text-emerald-400';
      statusTagText = 'VALIDATED';

      if (activeStrategyKey === 'EVEN_ODD') {
        const dir = rec.recommended_direction.toUpperCase();
        heroFigure = dir.includes('EVEN') ? 'EVEN' : 'ODD';
        heroSubLabel = `Parity Prediction (not a single 0–9 digit) · ${rec.contract_type} · ${rec.duration_value}t`;
      } else if (activeStrategyKey === 'MATCHES_DIFFERS') {
        const digit = rec.target_digit ?? result.matchesDiagnostics?.selectedTargetDigit;
        heroFigure = digit !== null && digit !== undefined ? String(digit) : 'NO TRADE';
        heroSubLabel =
          rec.contract_type === 'DIGITMATCH'
            ? `Digit ${digit} — DIGITMATCH Target (${rec.duration_value}t)`
            : `Digit ${digit} — DIGITDIFF Barrier (${rec.duration_value}t)`;
      } else if (activeStrategyKey === 'OVER_UNDER') {
        const barrier = rec.barrier ?? result.recommendedBarrier?.barrier;
        heroFigure = barrier !== null && barrier !== undefined ? String(barrier) : 'NO TRADE';
        heroSubLabel = `${rec.recommended_direction} Barrier ${barrier} (${rec.contract_type}, ${rec.duration_value}t)`;
      } else {
        heroFigure = rec.recommended_direction;
        heroSubLabel = `${rec.prediction_value} · ${rec.duration_value} ${rec.duration_unit}`;
      }
    } else {
      heroFigure = 'NO TRADE';
      heroToneClass = isSuspended ? 'text-rose-400' : 'text-amber-300';
      statusTagText = isSuspended ? 'RISK SUSPENDED' : 'FILTERED';
      const leanNote =
        rec.prediction_value && rec.prediction_value !== 'NO TRADE'
          ? `Best observed lean: ${rec.prediction_value} (${rec.estimated_probability.toFixed(1)}% vs ${rec.break_even_probability.toFixed(1)}% break-even). `
          : '';
      heroSubLabel = `${leanNote}${rec.status_explanation}`;
    }
  }

  return (
    <section
      aria-label="Main Prediction Display"
      className="bg-slate-900/95 border border-slate-800 rounded-xl p-4 sm:p-5 shadow-xl shadow-black/30"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Left: Focal MAIN PREDICTION Readout */}
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
            <span className="font-bold text-slate-200 flex items-center gap-1.5">
              {isValidated ? (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : !isConnected || isSuspended ? (
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              )}
              <span>MAIN PREDICTION</span>
            </span>
            <span aria-hidden="true">&middot;</span>
            <span className="text-slate-300">{marketLabel}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="text-slate-300">{contractTypeDisplay}</span>
            <span aria-hidden="true">&middot;</span>
            <span
              className={`font-bold ${
                isValidated
                  ? 'text-emerald-400'
                  : !isConnected || isSuspended
                  ? 'text-rose-400'
                  : 'text-amber-300'
              }`}
            >
              {statusTagText}
            </span>
          </div>

          <div className="flex flex-wrap items-baseline gap-3 sm:gap-4">
            <div
              data-testid="main-prediction-value"
              className={`font-mono font-black tracking-tight tabular-nums leading-none ${
                heroFigure.length === 1
                  ? 'text-5xl sm:text-6xl'
                  : 'text-3xl sm:text-4xl'
              } ${heroToneClass}`}
            >
              {heroFigure}
            </div>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
              {heroSubLabel}
            </p>
          </div>
        </div>

        {/* Right: Structured Summary Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 shrink-0 font-mono tabular-nums">
          <div className="px-3 py-2 rounded-lg bg-slate-950/80 border border-slate-800">
            <span className="text-[10px] text-slate-500 uppercase block">Market</span>
            <span className="text-xs font-bold text-white block truncate" title={marketDisplayName}>
              {marketLabel}
            </span>
          </div>

          <div className="px-3 py-2 rounded-lg bg-slate-950/80 border border-slate-800">
            <span className="text-[10px] text-slate-500 uppercase block">Contract</span>
            <span className="text-xs font-bold text-sky-300 block truncate">
              {contractTypeDisplay}
            </span>
          </div>

          <div className="px-3 py-2 rounded-lg bg-slate-950/80 border border-slate-800">
            <span className="text-[10px] text-slate-500 uppercase block">Est. Win / B/E</span>
            <span className="text-xs font-bold text-emerald-400 block">
              {probDisplay}{' '}
              <span className="text-slate-400 font-normal">/ {breakEvenDisplay}</span>
            </span>
          </div>

          <div className="px-3 py-2 rounded-lg bg-slate-950/80 border border-slate-800">
            <span className="text-[10px] text-slate-500 uppercase block">Ticks · Gate</span>
            <span className="text-xs font-bold text-white block">
              {ticksAnalyzed}t · {evidenceGate}
            </span>
          </div>

          <div className="px-3 py-2 rounded-lg bg-slate-950/80 border border-slate-800 col-span-2 sm:col-span-1 flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] text-slate-500 uppercase block">Updated</span>
              <span className="text-xs font-bold text-slate-200 block">{updatedTime}</span>
            </div>
            {(!hasMatchingResult || isStopped) && isConnected && onStartScan && (
              <button
                type="button"
                onClick={onStartScan}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>START</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
