/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { PredictionResult } from '../types/strategy';
import { Activity, CheckCircle2, AlertTriangle, ShieldAlert, Zap, HelpCircle } from 'lucide-react';

interface LiveDiagnosticsCardProps {
  symbol: string;
  marketName: string;
  connectionStatus: 'connected' | 'disconnected' | 'connecting' | 'error';
  tickStreamStatus: {
    isSubscribed: boolean;
    tickCount: number;
    lastTickTime: number | null;
    error?: string | null;
  };
  predictionResult: PredictionResult | null;
}

export const LiveDiagnosticsCard: React.FC<LiveDiagnosticsCardProps> = ({
  symbol,
  marketName,
  connectionStatus,
  tickStreamStatus,
  predictionResult,
}) => {
  const rec = predictionResult?.authoritativeRecommendation;
  const payout = rec?.payout_metrics;
  const walkForward = rec?.walk_forward_metrics;
  const bestCandidate = predictionResult?.bestObservedCandidate;

  const isConnected = connectionStatus === 'connected';
  const tickCount = tickStreamStatus.tickCount;
  const lastTickAgo = tickStreamStatus.lastTickTime
    ? Math.max(0, Math.round((Date.now() - tickStreamStatus.lastTickTime) / 1000))
    : null;

  // Data quality
  let dataQualityStatus = 'IDLE';
  let dataQualityColor = 'text-zinc-500';
  if (!isConnected) {
    dataQualityStatus = 'DISCONNECTED';
    dataQualityColor = 'text-rose-400';
  } else if (tickStreamStatus.isSubscribed && tickCount > 0) {
    if (lastTickAgo !== null && lastTickAgo <= 3) {
      dataQualityStatus = 'EXCELLENT (REAL-TIME)';
      dataQualityColor = 'text-emerald-400';
    } else if (lastTickAgo !== null && lastTickAgo <= 10) {
      dataQualityStatus = 'NORMAL (SLOW TICKS)';
      dataQualityColor = 'text-amber-400';
    } else {
      dataQualityStatus = 'STALE (>10s DELAY)';
      dataQualityColor = 'text-rose-400';
    }
  }

  // Tier styling
  const tier = rec?.validation_tier ?? 'NO_QUALIFIED_OPPORTUNITY';
  const getTierBadge = () => {
    switch (tier) {
      case 'OUT_OF_SAMPLE_VALIDATED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-bold font-mono">
            <CheckCircle2 className="w-3.5 h-3.5" />
            TIER 1 · OUT-OF-SAMPLE VALIDATED
          </span>
        );
      case 'PROMISING_CANDIDATE':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-teal-500/20 text-teal-400 border border-teal-500/30 text-xs font-bold font-mono">
            <Zap className="w-3.5 h-3.5" />
            TIER 2 · PROMISING CANDIDATE (POSITIVE EV)
          </span>
        );
      case 'BEST_OBSERVED_CANDIDATE':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-500/20 text-amber-400 border border-amber-500/30 text-xs font-bold font-mono">
            <AlertTriangle className="w-3.5 h-3.5" />
            TIER 3 · BEST OBSERVED CANDIDATE (UNVALIDATED)
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-bold font-mono">
            <ShieldAlert className="w-3.5 h-3.5" />
            TIER 4 · NO QUALIFIED EDGE
          </span>
        );
    }
  };

  return (
    <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-5 backdrop-blur-md shadow-lg relative overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 mb-4 border-b border-zinc-800/80 gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <Activity className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
                Live Audit & Diagnostic System
              </h3>
              <span className="text-[10px] bg-zinc-800 text-zinc-400 px-2 py-0.5 rounded border border-zinc-700">
                Independent Market Engine
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              Active Market: <strong className="text-zinc-200">{marketName} ({symbol})</strong> · Strategy:{' '}
              <strong className="text-zinc-200">{predictionResult?.strategyKey ?? 'N/A'}</strong>
            </p>
          </div>
        </div>

        <div>{getTierBadge()}</div>
      </div>

      {/* Grid of Diagnostics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
        {/* Metric 1: Connection & Tick Stream */}
        <div className="bg-zinc-950/60 p-3 rounded-lg border border-zinc-800/60">
          <div className="text-[11px] text-zinc-400 font-mono uppercase">WebSocket Feed</div>
          <div className="flex items-center gap-1.5 mt-1">
            <span
              className={`w-2 h-2 rounded-full ${
                isConnected ? 'bg-emerald-400 shadow-[0_0_8px_#10b981]' : 'bg-rose-500'
              }`}
            />
            <span className="text-xs font-bold text-zinc-200 font-mono">
              {isConnected ? 'LIVE FEED' : 'OFFLINE'}
            </span>
          </div>
          <div className={`text-[10px] font-mono mt-0.5 ${dataQualityColor}`}>{dataQualityStatus}</div>
        </div>

        {/* Metric 2: Live Tick Count */}
        <div className="bg-zinc-950/60 p-3 rounded-lg border border-zinc-800/60">
          <div className="text-[11px] text-zinc-400 font-mono uppercase">Live Ticks Received</div>
          <div className="text-sm font-bold text-white font-mono mt-1">
            {predictionResult?.sampleSize ?? tickCount} ticks
          </div>
          <div className="text-[10px] text-zinc-500 font-mono mt-0.5">
            {lastTickAgo !== null ? `${lastTickAgo}s since tick` : 'Waiting stream'}
          </div>
        </div>

        {/* Metric 3: Best Candidate & Target */}
        <div className="bg-zinc-950/60 p-3 rounded-lg border border-zinc-800/60">
          <div className="text-[11px] text-zinc-400 font-mono uppercase">Candidate / Barrier</div>
          <div className="text-sm font-bold text-emerald-400 font-mono mt-1 truncate">
            {bestCandidate?.candidateName ?? rec?.prediction_value ?? 'N/A'}
          </div>
          <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
            {rec?.barrier !== null && rec?.barrier !== undefined
              ? `Barrier: ${rec.barrier}`
              : rec?.target_digit !== null && rec?.target_digit !== undefined
              ? `Target Digit: ${rec.target_digit}`
              : 'Spot Parity'}
          </div>
        </div>

        {/* Metric 4: Empirical vs Theoretical */}
        <div className="bg-zinc-950/60 p-3 rounded-lg border border-zinc-800/60">
          <div className="text-[11px] text-zinc-400 font-mono uppercase">Empirical vs Theo</div>
          <div className="text-sm font-bold text-white font-mono mt-1">
            {bestCandidate ? `${bestCandidate.historicalFrequency.toFixed(1)}%` : '0.0%'}
          </div>
          <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
            Theo: {bestCandidate?.theoreticalFrequency.toFixed(1) ?? '50.0'}%
          </div>
        </div>

        {/* Metric 5: Payout & Break-Even */}
        <div className="bg-zinc-950/60 p-3 rounded-lg border border-zinc-800/60">
          <div className="text-[11px] text-zinc-400 font-mono uppercase">Deriv Payout & B/E</div>
          <div className="text-sm font-bold text-amber-400 font-mono mt-1">
            {payout ? `${payout.payoutMultiplier}x` : '1.95x'}
          </div>
          <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
            Break-Even: {payout ? `${payout.breakEvenProbability.toFixed(1)}%` : '51.3%'}
          </div>
        </div>

        {/* Metric 6: Expected Value (EV) */}
        <div className="bg-zinc-950/60 p-3 rounded-lg border border-zinc-800/60">
          <div className="text-[11px] text-zinc-400 font-mono uppercase">Expected Value (EV)</div>
          <div
            className={`text-sm font-bold font-mono mt-1 ${
              payout && payout.expectedValue > 0
                ? 'text-emerald-400'
                : payout && payout.expectedValue < 0
                ? 'text-rose-400'
                : 'text-zinc-400'
            }`}
          >
            {payout ? `${payout.expectedValue >= 0 ? '+' : ''}$${payout.expectedValue.toFixed(3)}` : '$0.000'}
            <span className="text-[10px] font-normal text-zinc-500">/t</span>
          </div>
          <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
            OOS EV: {walkForward ? `${walkForward.outOfSampleEV >= 0 ? '+' : ''}$${walkForward.outOfSampleEV.toFixed(3)}` : 'N/A'}
          </div>
        </div>
      </div>

      {/* Audit & Exact Rejection / Validation Rationale Box */}
      <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 text-zinc-400">
            <HelpCircle className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-bold text-zinc-200 uppercase font-mono">
                Statistical Decision Audit:
              </span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded font-mono ${
                  rec?.validation_verdict === 'VALIDATED FOR TRADING'
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                    : 'bg-zinc-800 text-zinc-300 border border-zinc-700'
                }`}
              >
                {rec?.validation_verdict ?? 'ANALYZING MARKET DATA'}
              </span>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed font-sans">
              {rec?.status_explanation ||
                predictionResult?.statisticallyValidatedSignal?.reason ||
                'Accumulating market ticks to conduct independent walk-forward validation.'}
            </p>
            {walkForward?.rejectionReason && (
              <p className="text-[11px] text-zinc-400 mt-1 font-mono">
                <strong className="text-zinc-300">Detailed Math Diagnostic:</strong> {walkForward.rejectionReason}
              </p>
            )}
            <div className="mt-2 pt-2 border-t border-zinc-800/80 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-400">
              <span>
                Regime Drift: <strong className="text-zinc-200">{walkForward?.marketRegime.recentVsLongTermDivergence.toFixed(1) ?? '0.0'}%</strong> ({walkForward?.marketRegime.regimeLabel ?? 'STABLE'})
              </span>
              <span>
                Bonferroni Z: <strong className="text-zinc-200">{walkForward?.rawZScore.toFixed(2) ?? '0.00'}</strong> / {walkForward?.bonferroniAdjustedZThreshold.toFixed(2) ?? '1.96'}
              </span>
              <span>
                Consecutive Loss Limit: <strong className="text-zinc-200">{walkForward?.lossStreakAnalysis.consecutiveLossLimit ?? 3}</strong> (Max observed: {walkForward?.lossStreakAnalysis.longestHistoricalLosingStreak ?? 0})
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
