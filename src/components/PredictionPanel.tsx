import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  Award,
  BarChart3,
  Binary,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  HelpCircle,
  Info,
  Layers,
  Loader2,
  Percent,
  Radio,
  Scale,
  Shield,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  XCircle,
  Copy,
  Check,
  ShieldCheck,
  ShieldAlert,
  Play,
  Zap,
} from 'lucide-react';
import { AnalysisStatus, PredictionResult, StrategyPairKey, ValidationTier } from '../types/strategy';
import { TickStreamStatus } from '../types/deriv';
import { DerivBotVerifier } from './DerivBotVerifier';
import { ExactTradeConfigurationCard } from './ExactTradeConfigurationCard';

interface PredictionPanelProps {
  result: PredictionResult | null;
  status: AnalysisStatus;
  activeStrategyKey: StrategyPairKey;
  tickStreamStatus?: TickStreamStatus;
  onSimulateDemoTrade?: () => void;
  isSimulating?: boolean;
  onRefreshSignal?: () => void;
}

export const PredictionPanel: React.FC<PredictionPanelProps> = ({
  result,
  status,
  activeStrategyKey,
  tickStreamStatus,
  onSimulateDemoTrade,
  isSimulating = false,
  onRefreshSignal,
}) => {
  // If fetching history
  if (status === 'FETCHING_HISTORY') {
    return (
      <div className="bg-slate-900 border border-sky-900/40 rounded-xl p-8 text-center">
        <div className="w-12 h-12 rounded-full bg-sky-950/60 border border-sky-800/60 text-sky-400 mx-auto flex items-center justify-center mb-3">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
        <h3 className="text-base font-bold text-sky-300 tracking-wide font-mono">
          FETCHING MARKET TICKS...
        </h3>
        <p className="text-xs text-slate-400 max-w-md mx-auto mt-1.5 leading-relaxed">
          Retrieving genuine historical tick stream from Deriv public WebSocket endpoint.
        </p>
      </div>
    );
  }

  // If strategy changed and does not match result, or no analysis available
  if (!result || status === 'IDLE' || result.strategyKey !== activeStrategyKey) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center">
        <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-400 mx-auto flex items-center justify-center mb-3">
          <BarChart3 className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold text-white tracking-wide">
          {result && result.strategyKey !== activeStrategyKey
            ? `AWAITING DATA FOR ${activeStrategyKey.replace('_', ' / ')}`
            : 'NO ANALYSIS AVAILABLE'}
        </h3>
        <p className="text-xs text-slate-400 max-w-md mx-auto mt-1.5 leading-relaxed">
          Select an active Deriv market and contract strategy pair, then press{' '}
          <strong className="text-emerald-400 font-mono">START ANALYSIS</strong> to begin
          statistical evaluation on genuine market ticks.
        </p>
      </div>
    );
  }

  // If sample data is insufficient
  if (!result.isSufficientData || result.status === 'INSUFFICIENT_DATA') {
    return (
      <div className="bg-slate-900 border border-amber-900/40 rounded-xl p-8 text-center">
        <div className="w-12 h-12 rounded-full bg-amber-950/60 border border-amber-800/60 text-amber-400 mx-auto flex items-center justify-center mb-3">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold text-amber-300 tracking-wide font-mono">
          INSUFFICIENT DATA
        </h3>
        <p className="text-xs text-slate-300 max-w-md mx-auto mt-1.5 leading-relaxed">
          {result.recommendationDetail}
        </p>
        <div className="mt-4 inline-flex items-center gap-2 px-3 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-400">
          <span>Sample Collected: {result.sampleSize} ticks</span>
          <span aria-hidden="true">&middot;</span>
          <span>Required Minimum: {result.minRequiredSample} ticks</span>
        </div>
      </div>
    );
  }

  const {
    nextDigitForecast,
    recommendedContract,
    contractTargetOrBarrier,
    historicalEmpiricalFrequency,
    validationAccuracy,
    sampleSize,
    uncertainty,
    signalStatusText,
    digitStats,
    priceStats,
    barrierEvaluations,
    rankedOverUnderRows,
    matchesRows,
    matchesDiagnostics,
    bestObservedCandidate,
    statisticallyValidatedSignal,
    authoritativeRecommendation,
    multiWindowMetrics,
    walkForwardMetrics,
    payoutMetrics,
    userParameters,
    strategyCategory,
    requestedSampleSize = result.userParameters?.sampleSizeTarget ?? sampleSize,
    actualSampleSizeReceived = sampleSize,
    analyzedAt,
  } = result;

  const isDigit = strategyCategory === 'digits';

  const [isCopied, setIsCopied] = React.useState(false);
  const [showAll16Points, setShowAll16Points] = React.useState(false);

  const renderValidationTierBadge = (tier?: ValidationTier) => {
    switch (tier) {
      case 'OUT_OF_SAMPLE_VALIDATED':
        return (
          <span className="text-xs sm:text-sm font-mono font-black px-3.5 py-1.5 rounded-lg border flex items-center gap-2 bg-emerald-950 text-emerald-300 border-emerald-500 shadow-lg shadow-emerald-950/50">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>OUT-OF-SAMPLE VALIDATED</span>
          </span>
        );
      case 'PROMISING_CANDIDATE':
        return (
          <span className="text-xs sm:text-sm font-mono font-black px-3.5 py-1.5 rounded-lg border flex items-center gap-2 bg-cyan-950 text-cyan-300 border-cyan-500 shadow-lg shadow-cyan-950/50">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span>PROMISING CANDIDATE</span>
          </span>
        );
      case 'BEST_OBSERVED_CANDIDATE':
        return (
          <span className="text-xs sm:text-sm font-mono font-black px-3.5 py-1.5 rounded-lg border flex items-center gap-2 bg-indigo-950 text-indigo-300 border-indigo-500 shadow-lg shadow-indigo-950/50">
            <Sparkles className="w-4 h-4 text-indigo-400" />
            <span>BEST OBSERVED CANDIDATE</span>
          </span>
        );
      case 'NO_QUALIFIED_OPPORTUNITY':
      default:
        return (
          <span className="text-xs sm:text-sm font-mono font-black px-3.5 py-1.5 rounded-lg border flex items-center gap-2 bg-slate-900 text-slate-300 border-slate-700 shadow-lg shadow-slate-950/50">
            <ShieldAlert className="w-4 h-4 text-slate-400" />
            <span>NO QUALIFIED OPPORTUNITY</span>
          </span>
        );
    }
  };

  const handleCopyParameters = React.useCallback(() => {
    if (!authoritativeRecommendation) return;
    const r = authoritativeRecommendation;
    const text = [
      '=========================================',
      'DERIV PROFIT ANALYZER PRO — CONTRACT SPEC',
      '=========================================',
      `Market: ${r.market_symbol} (${r.market_name})`,
      `Market Category: ${r.market_category}`,
      `Contract Family: ${r.contract_family}`,
      `Trade Type: ${r.contract_type}`,
      `Direction: ${r.recommended_direction}`,
      `Prediction / Barrier: ${r.prediction_value}`,
      `Duration: ${r.duration_value} ${r.duration_unit}`,
      `Stake: $${r.stake.toFixed(2)}`,
      `Expected Payout: $${r.expected_payout.toFixed(2)} (Net Profit: +$${r.expected_profit.toFixed(2)})`,
      `Estimated Win Rate: ${r.estimated_probability.toFixed(1)}%`,
      `Break-Even Rate: ${r.break_even_probability.toFixed(1)}%`,
      `Expected Value (EV): ${r.payout_metrics.expectedValue >= 0 ? '+' : ''}$${r.payout_metrics.expectedValue.toFixed(3)}/trade`,
      `Validation Verdict: ${r.validation_verdict}`,
      `Status Note: ${r.status_explanation}`,
      '=========================================',
    ].join('\n');

    navigator.clipboard.writeText(text).then(() => {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2500);
    });
  }, [authoritativeRecommendation]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl divide-y divide-slate-800/80">
      {/* Header Banner: Application Analysis & Session Status */}
      <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-900 via-slate-900 to-slate-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 font-bold">
              Statistical Analysis Engine &middot; Real-Time Output
            </span>
            <span className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {new Date(analyzedAt).toLocaleTimeString()}
            </span>
            {tickStreamStatus && (
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                  tickStreamStatus.status === 'ACTIVE'
                    ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800'
                    : tickStreamStatus.status === 'SUBSCRIBING'
                    ? 'bg-sky-950/80 text-sky-300 border-sky-800 animate-pulse'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                Stream: {tickStreamStatus.status}
                {tickStreamStatus.tickAgeSeconds !== null && (
                  <span className="ml-1 text-slate-400">({tickStreamStatus.tickAgeSeconds}s ago)</span>
                )}
              </span>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
            {result.symbol} &middot; {result.strategyKey.replace('_', ' / ')}
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-xs font-mono font-bold px-3 py-1 rounded-md border ${
              status === 'STOPPED'
                ? 'bg-amber-950/80 text-amber-300 border-amber-800/60'
                : status === 'LIVE_UPDATING'
                ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800/60'
                : result.status === 'ACTIVE'
                ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800/60'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            }`}
          >
            {status === 'STOPPED' ? 'SESSION STOPPED (FROZEN)' : signalStatusText}
          </span>
        </div>
      </div>

      {/* SECTION 0: AUTHORITATIVE RECOMMENDATION & MODEL VALIDATION (Deep Intelligence Upgrade) */}
      {authoritativeRecommendation && (
        <div className="p-4 sm:p-6 bg-slate-950/95 border-b border-slate-800 space-y-6">
          {/* EXACT TRADE CONFIGURATION CARD (EXACT TRADE MATCHING MODE) */}
          <ExactTradeConfigurationCard
            recommendation={authoritativeRecommendation}
            onRefreshSignal={onRefreshSignal}
            onSimulateDemoTrade={onSimulateDemoTrade}
            isSimulating={isSimulating}
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-[10px] font-mono uppercase tracking-widest text-sky-400 font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Authoritative Recommendation &amp; Model Validation Engine
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-950 border border-sky-800 text-sky-300">
                  3-Fold Walk-Forward &middot; Bonferroni Corrected
                </span>
                {authoritativeRecommendation.market_regime && (
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                      authoritativeRecommendation.market_regime.isRegimeShiftWarning
                        ? 'bg-amber-950/80 text-amber-300 border-amber-800'
                        : 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60'
                    }`}
                  >
                    Regime: {authoritativeRecommendation.market_regime.regimeLabel}
                  </span>
                )}
              </div>
              <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight flex flex-wrap items-center gap-2">
                <span>Final Decision:</span>
                {authoritativeRecommendation.model_status === 'VALIDATED' ? (
                  <span className="text-emerald-400 font-mono">
                    {authoritativeRecommendation.prediction_value}
                  </span>
                ) : (
                  <span className="text-amber-300 font-mono">
                    NO TRADE{' '}
                    <span className="text-sm font-semibold text-slate-400">
                      (Top Lean: {authoritativeRecommendation.prediction_value})
                    </span>
                  </span>
                )}
              </h3>
            </div>

            {/* 4-Tier Validation Status Badge */}
            <div className="flex items-center gap-2 shrink-0">
              {renderValidationTierBadge(authoritativeRecommendation.validation_tier)}
            </div>
          </div>

          {/* Validation Verdict & Rationale Explanation */}
          <div
            className={`p-3.5 rounded-lg border mb-5 text-xs font-sans leading-relaxed flex items-start gap-3 ${
              authoritativeRecommendation.validation_tier === 'OUT_OF_SAMPLE_VALIDATED'
                ? 'bg-emerald-950/40 border-emerald-800/80 text-emerald-200'
                : authoritativeRecommendation.validation_tier === 'PROMISING_CANDIDATE'
                ? 'bg-cyan-950/40 border-cyan-800/80 text-cyan-200'
                : authoritativeRecommendation.validation_tier === 'BEST_OBSERVED_CANDIDATE'
                ? 'bg-indigo-950/40 border-indigo-800/80 text-indigo-200'
                : 'bg-slate-900/90 border-slate-700/80 text-slate-300'
            }`}
          >
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-current" />
            <div className="space-y-1">
              <p>
                <strong>Scientific Validation Status ({authoritativeRecommendation.validation_tier}):</strong>{' '}
                {authoritativeRecommendation.status_explanation}
              </p>
              {authoritativeRecommendation.validation_tier !== 'OUT_OF_SAMPLE_VALIDATED' && (
                <p className="text-[11px] opacity-90">
                  <strong>Risk Advisory:</strong> Even though this is the highest statistical probability option observed in the historical sample, it does not meet all independent out-of-sample edge and significance tests. Never treat an unvalidated candidate as a certainty.
                </p>
              )}
            </div>
          </div>

          {/* 6 Primary Key Fields Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mb-5 font-mono text-xs">
            {/* 1. Market */}
            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
              <span className="text-[10px] text-slate-500 block uppercase">1. Market</span>
              <span className="text-white font-bold block truncate">{authoritativeRecommendation.market_symbol}</span>
              <span className="text-[10px] text-slate-400 block truncate">{authoritativeRecommendation.market_name}</span>
            </div>

            {/* 2. Contract */}
            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
              <span className="text-[10px] text-slate-500 block uppercase">2. Trade Type</span>
              <span className="text-sky-300 font-bold block">{authoritativeRecommendation.contract_type}</span>
              <span className="text-[10px] text-slate-400 block">{authoritativeRecommendation.contract_family} Family</span>
            </div>

            {/* 3. Prediction Value */}
            <div className="p-3 rounded-lg bg-slate-900 border border-emerald-900/60 bg-emerald-950/20">
              <span className="text-[10px] text-emerald-400 block uppercase">3. Prediction Value</span>
              <span className="text-emerald-300 text-sm font-black block">{authoritativeRecommendation.prediction_value}</span>
              <span className="text-[10px] text-slate-400 block">{authoritativeRecommendation.duration_value} {authoritativeRecommendation.duration_unit} duration</span>
            </div>

            {/* 4. Empirical Frequency */}
            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
              <span className="text-[10px] text-slate-500 block uppercase">4. Historical Win%</span>
              <span className="text-white font-bold block">{authoritativeRecommendation.estimated_probability.toFixed(1)}%</span>
              <span className="text-[10px] text-slate-400 block">Sample: {authoritativeRecommendation.source_tick_count} ticks</span>
            </div>

            {/* 5. Break-Even Rate */}
            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
              <span className="text-[10px] text-slate-500 block uppercase">5. Break-Even Rate</span>
              <span className="text-amber-300 font-bold block">{authoritativeRecommendation.break_even_probability.toFixed(1)}%</span>
              <span className="text-[10px] text-slate-400 block">Payout: {authoritativeRecommendation.payout_metrics.payoutMultiplier}x</span>
            </div>

            {/* 6. Expected Value */}
            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
              <span className="text-[10px] text-slate-500 block uppercase">6. Expected Value</span>
              <span
                className={`font-black text-sm block ${
                  authoritativeRecommendation.payout_metrics.isPositiveEV ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {authoritativeRecommendation.payout_metrics.isPositiveEV ? '+' : ''}$
                {authoritativeRecommendation.payout_metrics.expectedValue.toFixed(3)}
              </span>
              <span className="text-[10px] text-slate-400 block">per $1.00 stake</span>
            </div>
          </div>

          {/* DEDICATED INTELLIGENCE MODULES: 2-COLUMN GRID */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-5">
            {/* MODULE 1: CONSECUTIVE-LOSS REDUCTION & RISK GUARDIAN */}
            {authoritativeRecommendation.loss_streak_analysis && (
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3 font-mono text-xs">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="font-bold text-white uppercase flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    Consecutive-Loss Reduction Guardian
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded font-bold border ${
                      authoritativeRecommendation.loss_streak_analysis.isGuardianSuspended
                        ? 'bg-rose-950 text-rose-300 border-rose-800 animate-pulse'
                        : 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60'
                    }`}
                  >
                    {authoritativeRecommendation.loss_streak_analysis.isGuardianSuspended
                      ? 'PROTECTIVE COOLDOWN ACTIVE'
                      : 'MONITORING STREAKS'}
                  </span>
                </div>

                {/* Key Loss Streak Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase">Loss Limit</span>
                    <span className="font-bold text-amber-300">
                      {authoritativeRecommendation.loss_streak_analysis.consecutiveLossLimit} losses
                    </span>
                  </div>
                  <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase">Max Historical</span>
                    <span className="font-bold text-rose-400">
                      {authoritativeRecommendation.loss_streak_analysis.longestHistoricalLosingStreak} losses
                    </span>
                  </div>
                  <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase">Average Streak</span>
                    <span className="font-bold text-slate-300">
                      {authoritativeRecommendation.loss_streak_analysis.averageHistoricalLosingStreak} losses
                    </span>
                  </div>
                  <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase">Recent Streak</span>
                    <span
                      className={`font-bold ${
                        authoritativeRecommendation.loss_streak_analysis.recentLosingStreak > 0
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {authoritativeRecommendation.loss_streak_analysis.recentLosingStreak} losses
                    </span>
                  </div>
                </div>

                {/* Loss Streak Distribution Histogram Table */}
                {authoritativeRecommendation.loss_streak_analysis.streakDistribution.length > 0 && (
                  <div className="overflow-x-auto pt-1">
                    <span className="text-[10px] text-slate-400 block mb-1">
                      Historical Loss Streak Frequency &amp; Theoretical Geometric Probabilities:
                    </span>
                    <table className="w-full text-left text-[11px]">
                      <thead className="text-[10px] text-slate-500 uppercase border-b border-slate-800">
                        <tr>
                          <th className="pb-1">Streak</th>
                          <th className="pb-1">Occurrences</th>
                          <th className="pb-1">Observed %</th>
                          <th className="pb-1 text-right">Geometric Theoretical %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 text-slate-300">
                        {authoritativeRecommendation.loss_streak_analysis.streakDistribution.slice(0, 5).map((s) => (
                          <tr key={s.streakLength} className="hover:bg-slate-800/30">
                            <td className="py-1 font-bold text-white">{s.streakLength} in a row</td>
                            <td className="py-1 text-slate-400">{s.count} times</td>
                            <td className="py-1 text-slate-300 font-mono">{s.observedProbabilityPct}%</td>
                            <td className="py-1 text-right text-slate-400 font-mono">{s.theoreticalProbabilityPct}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Anti-Martingale Rule Banner */}
                <div className="p-2.5 rounded bg-rose-950/40 border border-rose-900/60 text-[11px] text-rose-300 font-sans flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <p>{authoritativeRecommendation.loss_streak_analysis.antiMartingaleRule}</p>
                </div>
              </div>
            )}

            {/* MODULE 2: MARKET CONDITION & REGIME DETECTION */}
            {authoritativeRecommendation.market_regime && (
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3 font-mono text-xs">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="font-bold text-white uppercase flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-sky-400" />
                    Market Condition &amp; Regime Detection
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded font-bold border ${
                      authoritativeRecommendation.market_regime.isRegimeShiftWarning
                        ? 'bg-amber-950 text-amber-300 border-amber-800 animate-pulse'
                        : 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60'
                    }`}
                  >
                    {authoritativeRecommendation.market_regime.status}
                  </span>
                </div>

                {/* Regime Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase">Chi-Square &chi;&sup2;</span>
                    <span className="font-bold text-slate-300">
                      {authoritativeRecommendation.market_regime.chiSquareStat.toFixed(2)}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase">P-Value</span>
                    <span className="font-bold text-sky-300">
                      {authoritativeRecommendation.market_regime.chiSquarePValue.toFixed(3)}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase">Entropy (Bits)</span>
                    <span className="font-bold text-emerald-400">
                      {authoritativeRecommendation.market_regime.entropy.toFixed(3)}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase">Recent Drift</span>
                    <span
                      className={`font-bold ${
                        authoritativeRecommendation.market_regime.isRegimeShiftWarning
                          ? 'text-rose-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {authoritativeRecommendation.market_regime.recentVsLongTermDivergence.toFixed(1)}%
                    </span>
                  </div>
                </div>

                {/* Regime Condition Rationale */}
                <div className="p-2.5 rounded bg-slate-950/60 border border-slate-800 text-[11px] text-slate-300 font-sans">
                  <p>
                    <strong>Regime Assessment:</strong> {authoritativeRecommendation.market_regime.explanation}
                  </p>
                </div>

                {authoritativeRecommendation.market_regime.isRegimeShiftWarning && (
                  <div className="p-2.5 rounded bg-amber-950/50 border border-amber-800/80 text-[11px] text-amber-200 font-sans flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Regime Transition Warning:</p>
                      <p className="mt-0.5">
                        Recent tick frequency diverges sharply from the long-term baseline. Models trained on historical data are prone to false edges during regime transitions.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* MODULE 3 & 4: 3-FOLD WALK-FORWARD BACKTEST & MULTI-WINDOW HORIZON STABILITY */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-5">
            {/* 3-Fold Walk-Forward Cross-Validation */}
            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="font-bold text-white uppercase flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-amber-400" />
                  3-Fold Chronological Walk-Forward Backtest
                </span>
                <span className="text-[10px] text-slate-400">
                  Bonferroni Z: {authoritativeRecommendation.walk_forward_metrics.bonferroniAdjustedZThreshold.toFixed(2)}
                </span>
              </div>

              {authoritativeRecommendation.walk_forward_metrics.folds &&
              authoritativeRecommendation.walk_forward_metrics.folds.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="text-[10px] text-slate-500 uppercase border-b border-slate-800">
                      <tr>
                        <th className="pb-1.5">Fold</th>
                        <th className="pb-1.5">In-Sample%</th>
                        <th className="pb-1.5">Out-Sample%</th>
                        <th className="pb-1.5">Out EV ($)</th>
                        <th className="pb-1.5">Max Loss</th>
                        <th className="pb-1.5 text-right">Verdict</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 text-slate-300">
                      {authoritativeRecommendation.walk_forward_metrics.folds.map((f) => (
                        <tr key={f.foldNumber} className="hover:bg-slate-800/30">
                          <td className="py-1.5 font-bold text-white">Fold #{f.foldNumber}</td>
                          <td className="py-1.5 text-slate-400">{f.inSampleWinRate.toFixed(1)}%</td>
                          <td
                            className={`py-1.5 font-bold ${
                              f.outOfSampleWinRate > authoritativeRecommendation.break_even_probability
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {f.outOfSampleWinRate.toFixed(1)}%
                          </td>
                          <td className="py-1.5 font-mono">
                            <span className={f.outOfSampleEV > 0 ? 'text-emerald-400' : 'text-rose-400'}>
                              {f.outOfSampleEV > 0 ? '+' : ''}${f.outOfSampleEV.toFixed(3)}
                            </span>
                          </td>
                          <td className="py-1.5 text-slate-400">{f.maxLossStreak} losses</td>
                          <td className="py-1.5 text-right">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                f.passedFold
                                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                  : 'bg-rose-950 text-rose-300 border border-rose-800'
                              }`}
                            >
                              {f.passedFold ? 'PASSED' : 'FAILED'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-slate-500 text-center py-4">Accumulating ticks for fold validation...</div>
              )}

              {/* Overall Out-Of-Sample Benchmark Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center pt-1 border-t border-slate-800">
                <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                  <span className="text-[10px] text-slate-500 block uppercase">In-Sample Win%</span>
                  <span className="font-bold text-slate-300">
                    {authoritativeRecommendation.walk_forward_metrics.inSampleWinRate.toFixed(1)}%
                  </span>
                </div>
                <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                  <span className="text-[10px] text-slate-500 block uppercase">Out-Of-Sample%</span>
                  <span
                    className={`font-bold ${
                      authoritativeRecommendation.walk_forward_metrics.baselineComparison.beatsBreakEven
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {authoritativeRecommendation.walk_forward_metrics.outOfSampleWinRate.toFixed(1)}%
                  </span>
                </div>
                <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                  <span className="text-[10px] text-slate-500 block uppercase">Test Net P&amp;L</span>
                  <span
                    className={`font-bold ${
                      authoritativeRecommendation.walk_forward_metrics.outOfSamplePnL >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {authoritativeRecommendation.walk_forward_metrics.outOfSamplePnL >= 0 ? '+' : ''}$
                    {authoritativeRecommendation.walk_forward_metrics.outOfSamplePnL.toFixed(2)}
                  </span>
                </div>
                <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                  <span className="text-[10px] text-slate-500 block uppercase">Max Drawdown</span>
                  <span className="font-bold text-amber-300">
                    -${authoritativeRecommendation.walk_forward_metrics.maxDrawdown.toFixed(2)}
                  </span>
                </div>
              </div>
              <p className="text-[10px] text-slate-500 font-sans">
                Disclosure: Historical and out-of-sample walk-forward accuracy do not guarantee future prediction accuracy.
              </p>
            </div>

            {/* Multi-Window Horizon Stability (100, 250, 500, 1000, 2000, 5000 ticks) */}
            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="font-bold text-white uppercase flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-sky-400" />
                  Multi-Window Horizon Stability (100t - 5000t)
                </span>
                <span className="text-[10px] text-slate-400">Cross-Horizon Edge</span>
              </div>

              {authoritativeRecommendation.multi_window_metrics.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="text-[10px] text-slate-500 uppercase border-b border-slate-800">
                      <tr>
                        <th className="pb-1.5">Window</th>
                        <th className="pb-1.5">Sample</th>
                        <th className="pb-1.5">Win Rate</th>
                        <th className="pb-1.5">Edge vs Baseline</th>
                        <th className="pb-1.5 text-right">Z-Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 text-slate-300">
                      {authoritativeRecommendation.multi_window_metrics.map((w, idx) => (
                        <tr key={idx} className="hover:bg-slate-800/30">
                          <td className="py-1.5 font-bold text-white">{w.windowSize} ticks</td>
                          <td className="py-1.5 text-slate-400">{w.sampleCount}</td>
                          <td className="py-1.5 font-bold text-emerald-400">{w.empiricalWinRate.toFixed(1)}%</td>
                          <td className="py-1.5">
                            <span className={w.excessEdge >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                              {w.excessEdge >= 0 ? '+' : ''}{w.excessEdge.toFixed(1)}%
                            </span>
                          </td>
                          <td className="py-1.5 text-right text-sky-300">{w.zScore.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-slate-500 text-center py-4">Accumulating multi-window ticks...</div>
              )}

              {/* Bonferroni Multi-Comparison Advisory */}
              <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800 text-[11px] text-slate-400 font-sans space-y-0.5">
                <div className="flex items-center justify-between font-mono">
                  <span>Raw Full-Sample Z-Score:</span>
                  <span className="text-sky-300 font-bold">{authoritativeRecommendation.walk_forward_metrics.rawZScore.toFixed(2)}</span>
                </div>
                <div className="flex items-center justify-between font-mono">
                  <span>Bonferroni Required Critical Z:</span>
                  <span className="text-amber-300 font-bold">{authoritativeRecommendation.walk_forward_metrics.bonferroniAdjustedZThreshold.toFixed(2)}</span>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  Corrects for multi-parameter screening (p-hacking prevention across target digits and barrier comparisons).
                </p>
              </div>
            </div>
          </div>

          {/* ALL 16 SPECIFICATION POINTS AUDIT PANEL (Collapsible) */}
          {authoritativeRecommendation.all_16_points_summary && (
            <div className="mb-5 rounded-xl bg-slate-900 border border-slate-800 overflow-hidden font-mono text-xs">
              <button
                type="button"
                onClick={() => setShowAll16Points((prev) => !prev)}
                className="w-full px-4 py-3 bg-slate-850 hover:bg-slate-800 transition-colors flex items-center justify-between text-left cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <span className="font-bold text-white uppercase tracking-wide">
                    Comprehensive 16-Point Recommendation Audit Log
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-sky-950 border border-sky-800 text-sky-300">
                    Full Specification
                  </span>
                </div>
                <div className="flex items-center gap-1 text-slate-400 text-xs">
                  <span>{showAll16Points ? 'Hide Details' : 'View All 16 Points'}</span>
                  {showAll16Points ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </div>
              </button>

              {showAll16Points && (
                <div className="p-4 bg-slate-950/80 border-t border-slate-800 divide-y divide-slate-800/60">
                  {Object.entries(authoritativeRecommendation.all_16_points_summary).map(([key, val]) => (
                    <div key={key} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px]">
                      <span className="text-slate-400 font-semibold">{key}:</span>
                      <span className="text-white font-mono">{String(val)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Deriv Bot Parameter Match Verifier & 1-Click Copy */}
          <DerivBotVerifier
            recommendation={authoritativeRecommendation}
            onCopyParameters={handleCopyParameters}
            isCopied={isCopied}
          />
        </div>
      )}

      {/* PROMINENT DUAL OUTPUT CARDS: CARD A & CARD B */}
      <div className="p-4 sm:p-6 bg-slate-950/70 border-b border-slate-800">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* CARD A: BEST OBSERVED STATISTICAL CANDIDATE */}
          <div className="p-5 rounded-xl bg-slate-900 border border-slate-700/80 shadow-lg flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-teal-500 via-emerald-400 to-cyan-500" />
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-400 font-bold">
                    CARD A: BEST OBSERVED CANDIDATE
                  </span>
                </div>
                {bestObservedCandidate && (
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold border ${
                      bestObservedCandidate.signalClassification === 'STRONG STATISTICAL BIAS'
                        ? 'bg-emerald-950 text-emerald-300 border-emerald-700/80'
                        : bestObservedCandidate.signalClassification === 'MODERATE STATISTICAL LEAN'
                        ? 'bg-sky-950 text-sky-300 border-sky-700/80'
                        : bestObservedCandidate.signalClassification === 'WEAK STATISTICAL LEAN'
                        ? 'bg-amber-950 text-amber-300 border-amber-800/70'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {bestObservedCandidate.signalClassification}
                  </span>
                )}
              </div>

              {bestObservedCandidate ? (
                <div>
                  <div className="flex flex-wrap items-baseline gap-2 mb-2">
                    <span className="text-2xl sm:text-3xl font-black font-mono text-white tracking-tight">
                      {bestObservedCandidate.candidateName}
                    </span>
                    <span className="text-xl sm:text-2xl font-black font-mono text-emerald-400">
                      {bestObservedCandidate.historicalFrequency.toFixed(1)}%
                    </span>
                    <span className="text-xs font-mono text-slate-400">
                      ({bestObservedCandidate.winningCount} / {bestObservedCandidate.sampleSize} ticks)
                    </span>
                  </div>

                  {/* Quantitative Stats Matrix */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 my-3 p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 text-xs font-mono">
                    <div>
                      <span className="text-[10px] text-slate-500 block uppercase">Theoretical</span>
                      <span className="text-slate-300 font-bold">{bestObservedCandidate.theoreticalFrequency.toFixed(1)}%</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block uppercase">Excess Edge</span>
                      <span
                        className={`font-bold ${
                          bestObservedCandidate.excessEdge > 0 ? 'text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {bestObservedCandidate.excessEdge > 0 ? '+' : ''}
                        {bestObservedCandidate.excessEdge.toFixed(1)}%
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block uppercase">Raw Z-Score</span>
                      <span className="text-sky-300 font-bold">{bestObservedCandidate.rawZScore.toFixed(3)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block uppercase">95% CI</span>
                      <span className="text-slate-300 font-bold">
                        [{bestObservedCandidate.confidenceInterval.lowerBound.toFixed(1)}%, {bestObservedCandidate.confidenceInterval.upperBound.toFixed(1)}%]
                      </span>
                    </div>
                  </div>

                  {/* Trading Status Bar */}
                  <div className="flex items-center justify-between p-2 rounded bg-slate-950/50 border border-slate-800/80 mb-2">
                    <span className="text-[10px] font-mono text-slate-400 uppercase font-semibold">
                      TRADING STATUS:
                    </span>
                    <span
                      className={`text-xs font-mono font-extrabold px-2.5 py-0.5 rounded ${
                        bestObservedCandidate.tradingStatus === 'ACTIVE STATISTICAL EDGE'
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/80'
                          : 'bg-amber-950/70 text-amber-300 border border-amber-800/60'
                      }`}
                    >
                      {bestObservedCandidate.tradingStatus}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed font-sans mt-2">
                    {bestObservedCandidate.explanation}
                  </p>
                </div>
              ) : (
                <div className="text-xs text-slate-400 font-mono">
                  Calculating best candidate from tick stream...
                </div>
              )}
            </div>

            <div className="mt-4 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500 flex items-center justify-between">
              <span>Always displays top observed sample outcome</span>
              <span>Sample: {actualSampleSizeReceived} ticks (Target: {requestedSampleSize})</span>
            </div>
          </div>

          {/* CARD B: STATISTICALLY VALIDATED TRADING SIGNAL */}
          <div className="p-5 rounded-xl bg-slate-900 border border-slate-700/80 shadow-lg flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-sky-500 via-indigo-500 to-emerald-500" />
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-sky-400 shrink-0" />
                  <span className="text-[11px] font-mono uppercase tracking-wider text-sky-400 font-bold">
                    CARD B: STATISTICALLY VALIDATED SIGNAL
                  </span>
                </div>
                {statisticallyValidatedSignal && (
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold border ${
                      statisticallyValidatedSignal.hasValidSignal
                        ? 'bg-emerald-950 text-emerald-300 border-emerald-700/80'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    {statisticallyValidatedSignal.hasValidSignal ? 'VALIDATED' : 'STRICT FILTER'}
                  </span>
                )}
              </div>

              {statisticallyValidatedSignal ? (
                <div>
                  <div className="flex flex-wrap items-baseline gap-2 mb-2">
                    <span
                      className={`text-2xl sm:text-3xl font-black font-mono tracking-tight ${
                        statisticallyValidatedSignal.hasValidSignal ? 'text-emerald-400' : 'text-slate-300'
                      }`}
                    >
                      {statisticallyValidatedSignal.contractName}
                    </span>
                  </div>

                  {/* Trading Status Bar */}
                  <div className="flex items-center justify-between p-2 rounded bg-slate-950/50 border border-slate-800/80 mb-3">
                    <span className="text-[10px] font-mono text-slate-400 uppercase font-semibold">
                      SIGNAL CLASSIFICATION:
                    </span>
                    <span
                      className={`text-xs font-mono font-extrabold px-2.5 py-0.5 rounded ${
                        statisticallyValidatedSignal.hasValidSignal
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/80'
                          : 'bg-slate-800 text-slate-300 border border-slate-700'
                      }`}
                    >
                      {statisticallyValidatedSignal.statusText}
                    </span>
                  </div>

                  {/* Scientific Reason Box */}
                  <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 text-xs space-y-1.5">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold flex items-center gap-1">
                      {statisticallyValidatedSignal.hasValidSignal ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      <span>Scientific Evaluation &amp; Reason</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed font-sans">
                      {statisticallyValidatedSignal.reason}
                    </p>
                    {statisticallyValidatedSignal.details && (
                      <p className="text-slate-400 text-[11px] leading-relaxed pt-1 border-t border-slate-800/60 font-mono">
                        {statisticallyValidatedSignal.details}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-400 font-mono">
                  Evaluating statistical significance criteria...
                </div>
              )}
            </div>

            <div className="mt-4 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500 flex items-center justify-between">
              <span>Strict scientific criteria required</span>
              <span>Historical frequency &ne; future guarantee</span>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 1: EIGHT SPECIFIED LABELED OUTPUT PANELS (A through H) */}
      <div className="p-4 sm:p-6 bg-slate-950/40">
        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-1.5">
          <Scale className="w-4 h-4 text-emerald-400" />
          <span>Core Output Specifications (A &ndash; H)</span>
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* A. NEXT-DIGIT FORECAST */}
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                  A. NEXT-DIGIT FORECAST
                </span>
                <span
                  className={`text-[9px] font-mono px-1.5 py-0.5 rounded font-bold ${
                    nextDigitForecast.hasForecast
                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/60'
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}
                >
                  {nextDigitForecast.hasForecast ? 'VALIDATED' : 'INDEPENDENT'}
                </span>
              </div>

              {nextDigitForecast.hasForecast && nextDigitForecast.predictedDigit !== null ? (
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold font-mono text-emerald-400">
                      Digit [{nextDigitForecast.predictedDigit}]
                    </span>
                    <span className="text-xs font-mono text-slate-300">
                      ({((nextDigitForecast.estimatedProbability || 0) * 100).toFixed(1)}% prob)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Walk-forward accuracy: {nextDigitForecast.validationAccuracy}% (vs 10% baseline)
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-sm font-mono font-bold text-slate-300 leading-snug">
                    NO RELIABLE NEXT-DIGIT FORECAST
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Digits behave as independent random events. Historical frequencies do not
                    guarantee terminal digit outcomes.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500">
              Not linked to Differs/Matches target
            </div>
          </div>

          {/* B. RECOMMENDED CONTRACT */}
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                  B. RECOMMENDED CONTRACT
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800/60 font-bold">
                  MODEL
                </span>
              </div>

              <div className="text-xl sm:text-2xl font-black text-emerald-400 font-mono tracking-tight leading-tight">
                {recommendedContract}
              </div>

              <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                {result.recommendationDetail}
              </p>
            </div>

            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500">
              Contract choice based on empirical sample
            </div>
          </div>

          {/* C. CONTRACT TARGET DIGIT OR BARRIER */}
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                  C. TARGET DIGIT / BARRIER
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60 font-bold">
                  PARAMETER
                </span>
              </div>

              <div className="text-sm sm:text-base font-bold text-white font-mono leading-snug">
                {contractTargetOrBarrier}
              </div>

              <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                {result.strategyKey === 'MATCHES_DIFFERS'
                  ? 'Target digit defines the contract condition (Differs wins on all 9 other digits).'
                  : result.strategyKey === 'OVER_UNDER'
                  ? 'Barrier defines the boundary threshold (strictly Over or strictly Under).'
                  : 'Contract boundary condition for market evaluation.'}
              </p>
            </div>

            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500">
              Contract parameter, not next-digit forecast
            </div>
          </div>

          {/* D. HISTORICAL EMPIRICAL FREQUENCY */}
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                  D. EMPIRICAL FREQUENCY
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-teal-950 text-teal-300 border border-teal-800/60 font-bold">
                  HISTORICAL
                </span>
              </div>

              <div className="flex items-baseline gap-2">
                <span className="text-2xl sm:text-3xl font-extrabold font-mono text-white tabular-nums">
                  {historicalEmpiricalFrequency.primaryPercentage.toFixed(1)}%
                </span>
                <span className="text-xs font-mono text-slate-400">
                  ({historicalEmpiricalFrequency.primaryCount}/{historicalEmpiricalFrequency.totalSample} ticks)
                </span>
              </div>

              <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                {historicalEmpiricalFrequency.description}
              </p>
            </div>

            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500">
              Observed sample frequency &middot; Not a guarantee
            </div>
          </div>

          {/* E. VALIDATION ACCURACY */}
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                  E. VALIDATION ACCURACY
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-bold">
                  OUT-OF-SAMPLE
                </span>
              </div>

              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold font-mono text-white tabular-nums">
                  {validationAccuracy.accuracyPercentage.toFixed(1)}%
                </span>
                <span className="text-xs font-mono text-slate-400">
                  (Baseline: {validationAccuracy.baselinePercentage.toFixed(1)}%)
                </span>
              </div>

              <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                {validationAccuracy.description}
              </p>
            </div>

            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500">
              Walk-forward tested on market ticks
            </div>
          </div>

          {/* F. SAMPLE SIZE */}
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                  F. SAMPLE SIZE (N)
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-bold">
                  SAMPLE
                </span>
              </div>

              <div className="text-2xl sm:text-3xl font-extrabold font-mono text-white tabular-nums">
                {actualSampleSizeReceived}{' '}
                <span className="text-xs font-sans font-normal text-slate-400">ticks received</span>
              </div>

              <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                Actual received from Deriv WebSocket: <strong className="text-white font-mono">{actualSampleSizeReceived}</strong> ticks. Requested target window: <strong className="text-slate-300 font-mono">{requestedSampleSize}</strong> ticks.
              </p>
            </div>

            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500">
              Target: {requestedSampleSize} ticks &middot; Min req: {result.minRequiredSample}
            </div>
          </div>

          {/* G. UNCERTAINTY */}
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                  G. UNCERTAINTY &amp; CI
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-bold">
                  95% CI
                </span>
              </div>

              <div className="text-xl font-bold font-mono text-white tabular-nums">
                &plusmn;{uncertainty.marginOfErrorPercentage.toFixed(1)}% MoE
              </div>

              <div className="text-[11px] font-mono text-emerald-400 mt-1">
                95% CI: [{uncertainty.lowerBoundPercentage.toFixed(1)}%,{' '}
                {uncertainty.upperBoundPercentage.toFixed(1)}%]
              </div>

              <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
                Standard error: {(uncertainty.standardError * 100).toFixed(2)}%
              </p>
            </div>

            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500">
              Normal / Wilson score approximation
            </div>
          </div>

          {/* H. SIGNAL STATUS */}
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                  H. SIGNAL STATUS
                </span>
                <span
                  className={`text-[9px] font-mono px-1.5 py-0.5 rounded font-bold ${
                    result.status === 'ACTIVE'
                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/60'
                      : 'bg-amber-950 text-amber-300 border border-amber-700/60'
                  }`}
                >
                  {result.status}
                </span>
              </div>

              <div className="text-lg font-black font-mono text-white tracking-tight">
                {signalStatusText}
              </div>

              <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                {result.status === 'ACTIVE'
                  ? 'Statistically evaluated sample meets sample size and stability criteria.'
                  : result.status === 'NO_RELIABLE_SIGNAL'
                  ? 'Sample distributions align with expected random distribution without actionable edge.'
                  : 'Observation is subject to high statistical uncertainty.'}
              </p>
            </div>

            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500">
              Real-time statistical validation state
            </div>
          </div>
        </div>
      </div>

      {/* EVEN / ODD PARITY BREAKDOWN PANEL */}
      {result.strategyKey === 'EVEN_ODD' && digitStats && (
        <div className="p-4 sm:p-6 bg-slate-950/40 border-b border-slate-800">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wide flex items-center gap-1.5">
                <Binary className="w-4 h-4 text-emerald-400" />
                <span>Even / Odd Parity Empirical Breakdown</span>
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Full sample parity distribution, unrounded z-score test vs 50.0% theoretical baseline, and trading edge qualification.
              </p>
            </div>
            {digitStats.currentStreak.type && (
              <span className="text-xs font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-800/60 px-2.5 py-1 rounded">
                Current Parity Streak: {digitStats.currentStreak.length}x {digitStats.currentStreak.type}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Even Stats */}
            <div
              className={`p-4 rounded-xl border ${
                bestObservedCandidate?.candidateName === 'EVEN'
                  ? 'bg-slate-900 border-cyan-800/80 shadow-md ring-1 ring-cyan-500/20'
                  : 'bg-slate-900/60 border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-mono uppercase text-cyan-400 font-bold">
                  EVEN (0, 2, 4, 6, 8)
                </span>
                {bestObservedCandidate?.candidateName === 'EVEN' && (
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60 font-bold">
                    TOP LEAN
                  </span>
                )}
              </div>
              <div className="text-2xl font-black font-mono text-white tabular-nums">
                {digitStats.evenPercentage.toFixed(1)}%
              </div>
              <div className="text-xs font-mono text-slate-400 mt-0.5">
                {digitStats.evenCount} / {sampleSize} ticks
              </div>
              <div className="mt-2 pt-2 border-t border-slate-800 text-[10px] font-mono text-slate-400">
                Baseline: 50.0% ({Math.abs(digitStats.evenPercentage - 50.0) >= 0.05 ? `${digitStats.evenPercentage > 50 ? '+' : ''}${(digitStats.evenPercentage - 50.0).toFixed(1)}%` : '0.0%'} diff)
              </div>
            </div>

            {/* Odd Stats */}
            <div
              className={`p-4 rounded-xl border ${
                bestObservedCandidate?.candidateName === 'ODD'
                  ? 'bg-slate-900 border-amber-800/80 shadow-md ring-1 ring-amber-500/20'
                  : 'bg-slate-900/60 border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-mono uppercase text-amber-400 font-bold">
                  ODD (1, 3, 5, 7, 9)
                </span>
                {bestObservedCandidate?.candidateName === 'ODD' && (
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800/60 font-bold">
                    TOP LEAN
                  </span>
                )}
              </div>
              <div className="text-2xl font-black font-mono text-white tabular-nums">
                {digitStats.oddPercentage.toFixed(1)}%
              </div>
              <div className="text-xs font-mono text-slate-400 mt-0.5">
                {digitStats.oddCount} / {sampleSize} ticks
              </div>
              <div className="mt-2 pt-2 border-t border-slate-800 text-[10px] font-mono text-slate-400">
                Baseline: 50.0% ({Math.abs(digitStats.oddPercentage - 50.0) >= 0.05 ? `${digitStats.oddPercentage > 50 ? '+' : ''}${(digitStats.oddPercentage - 50.0).toFixed(1)}%` : '0.0%'} diff)
              </div>
            </div>

            {/* Statistical Test (Unrounded Z-Score) */}
            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
              <span className="text-[11px] font-mono uppercase text-slate-400 font-bold block mb-1.5">
                SIGNIFICANCE TEST (Z)
              </span>
              <div className="text-xl font-black font-mono text-sky-400 tabular-nums">
                z = {bestObservedCandidate ? bestObservedCandidate.rawZScore.toFixed(3) : '0.000'}
              </div>
              <div className="text-xs font-mono text-slate-400 mt-0.5">
                Threshold: z &ge; 1.960 (&alpha; = 0.05)
              </div>
              <div className="mt-2 pt-2 border-t border-slate-800 text-[10px] font-mono text-slate-400">
                {bestObservedCandidate && bestObservedCandidate.rawZScore >= 1.960
                  ? 'Exceeds critical z (p < 0.05)'
                  : 'Below critical z (within random walk)'}
              </div>
            </div>

            {/* Trading Status Decision */}
            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-mono uppercase text-slate-400 font-bold block mb-1.5">
                  DECISION SUMMARY
                </span>
                <div
                  className={`text-sm font-extrabold font-mono ${
                    statisticallyValidatedSignal?.hasValidSignal ? 'text-emerald-400' : 'text-slate-300'
                  }`}
                >
                  {statisticallyValidatedSignal?.hasValidSignal
                    ? `VALIDATED ${statisticallyValidatedSignal.contractName}`
                    : 'NO RELIABLE SIGNAL'}
                </div>
                <div className="text-[11px] font-mono text-slate-400 mt-1">
                  Status: {bestObservedCandidate?.tradingStatus ?? 'EVALUATING'}
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-800 text-[10px] font-mono text-slate-500">
                Sample: {actualSampleSizeReceived} ticks analyzed
              </div>
            </div>
          </div>

          {result.evenOddDiagnostics && (
            <div className="mt-4 space-y-3">
              <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-slate-200 font-bold">
                    Multi-Window Even / Odd Analysis (Last 100 · 250 · 500 Live Ticks)
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    Brier: {result.evenOddDiagnostics.brierModel.toFixed(4)} vs Baseline {result.evenOddDiagnostics.brierBaseline.toFixed(4)} · LB Q={result.evenOddDiagnostics.ljungBoxStat.toFixed(2)} (p={result.evenOddDiagnostics.ljungBoxPValue.toFixed(3)}) · Runs Z={result.evenOddDiagnostics.runsTestZ.toFixed(2)}
                  </span>
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800">
                      <tr>
                        <th className="py-2 px-2.5">Window</th>
                        <th className="py-2 px-2.5 text-right">Available</th>
                        <th className="py-2 px-2.5 text-right">Even</th>
                        <th className="py-2 px-2.5 text-right">Odd</th>
                        <th className="py-2 px-2.5 text-right">Z-Score</th>
                        <th className="py-2 px-2.5 text-right">Max Streaks (E / O)</th>
                        <th className="py-2 px-2.5 text-right">P(E|E) / P(O|O)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                      {result.evenOddDiagnostics.windows.map((w) => (
                        <tr key={w.windowSize} className="hover:bg-slate-800/40">
                          <td className="py-2 px-2.5 font-bold text-white">Last {w.windowSize} ticks</td>
                          <td className="py-2 px-2.5 text-right text-slate-300">
                            {w.availableCount}/{w.windowSize}
                          </td>
                          <td className="py-2 px-2.5 text-right text-cyan-300">
                            {w.evenCount} ({w.evenPct.toFixed(1)}%)
                          </td>
                          <td className="py-2 px-2.5 text-right text-amber-300">
                            {w.oddCount} ({w.oddPct.toFixed(1)}%)
                          </td>
                          <td className="py-2 px-2.5 text-right text-sky-300 font-bold">
                            {w.zScore >= 0 ? '+' : ''}
                            {w.zScore.toFixed(2)}
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-300">
                            {w.maxEvenStreak}x / {w.maxOddStreak}x
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-300">
                            {w.pEvenAfterEvenPct.toFixed(1)}% / {w.pOddAfterOddPct.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="text-[11px] text-slate-400 mt-2.5 leading-relaxed">
                  {result.evenOddDiagnostics.gamblersFallacyNotice}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: DETAILED 10-DIGIT ANALYSIS MATRIX (0-9) FOR DIGIT MODELS */}
      {isDigit && digitStats && digitStats.detailedDigits && digitStats.detailedDigits.length > 0 && (
        <div className="p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wide">
                Comprehensive 10-Digit Distribution Matrix (0&ndash;9)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Evaluates overall frequency, recent-window vs longer-window stability, and Differs
                non-occurrence.
              </p>
            </div>
            {digitStats.currentStreak.type && (
              <span className="text-xs font-mono text-emerald-400 shrink-0">
                Current Parity Streak: {digitStats.currentStreak.length}x {digitStats.currentStreak.type}
              </span>
            )}
          </div>

          <div className="overflow-x-auto no-scrollbar -mx-4 sm:mx-0 px-4 sm:px-0">
            <table className="w-full min-w-[700px] text-left border-collapse text-xs font-mono">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                  <th className="py-2 px-2 font-bold">Digit</th>
                  <th className="py-2 px-2 font-bold text-right">Count</th>
                  <th className="py-2 px-2 font-bold text-right">Overall Freq %</th>
                  <th className="py-2 px-2 font-bold text-right">Recent Window %</th>
                  <th className="py-2 px-2 font-bold text-right">Longer Window %</th>
                  <th className="py-2 px-2 font-bold text-right">Differs Non-Occurrence %</th>
                  <th className="py-2 px-2 font-bold text-right">Stability</th>
                  <th className="py-2 px-2 font-bold text-right">MoE (&plusmn;)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {digitStats.detailedDigits.map((row) => {
                  const isUserTarget = userParameters.targetDigit === row.digit;
                  const isRecommendedDiff = result.recommendedDiffersTarget === row.digit;
                  const isLast = digitStats.lastDigit === row.digit;

                  return (
                    <tr
                      key={row.digit}
                      className={`hover:bg-slate-800/50 transition-colors ${
                        isUserTarget
                          ? 'bg-cyan-950/30'
                          : isRecommendedDiff
                          ? 'bg-emerald-950/30'
                          : ''
                      }`}
                    >
                      <td className="py-2 px-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-extrabold text-white text-sm">
                            {row.digit}
                          </span>
                          <span
                            className={`text-[9px] px-1 rounded ${
                              row.digit % 2 === 0
                                ? 'bg-cyan-950 text-cyan-400 border border-cyan-800/40'
                                : 'bg-amber-950 text-amber-400 border border-amber-800/40'
                            }`}
                          >
                            {row.digit % 2 === 0 ? 'EVEN' : 'ODD'}
                          </span>
                          {isUserTarget && (
                            <span className="text-[9px] px-1 rounded bg-cyan-900 text-cyan-200 font-bold">
                              User Target
                            </span>
                          )}
                          {isRecommendedDiff && (
                            <span className="text-[9px] px-1 rounded bg-emerald-900 text-emerald-200 font-bold">
                              Optimal Differs
                            </span>
                          )}
                          {isLast && (
                            <span className="text-[9px] px-1 rounded bg-slate-800 text-slate-300">
                              Last Tick
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right text-slate-300 tabular-nums">
                        {row.frequency}x
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-white tabular-nums">
                        {row.frequencyPercentage.toFixed(1)}%
                      </td>
                      <td className="py-2 px-2 text-right text-slate-300 tabular-nums">
                        {row.recentWindowPercentage.toFixed(1)}%
                      </td>
                      <td className="py-2 px-2 text-right text-slate-400 tabular-nums">
                        {row.longerWindowPercentage.toFixed(1)}%
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-emerald-400 tabular-nums">
                        {row.differsFrequencyPercentage.toFixed(1)}%
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        <span
                          className={`${
                            row.stability >= 0.85
                              ? 'text-emerald-400 font-bold'
                              : row.stability >= 0.7
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {Math.round(row.stability * 100)}%
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right text-slate-400 tabular-nums">
                        &plusmn;{row.marginOfError.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 2B: DEDICATED MATCHES (DIGITMATCH) VALIDATION GATE & 10-DIGIT MATRIX */}
      {result.strategyKey === 'MATCHES_DIFFERS' && matchesDiagnostics && (
        <div className="p-4 sm:p-6 bg-slate-950/35 border-b border-slate-800 space-y-5">
          {/* Explicit Matches Status Banner */}
          <div
            className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              matchesDiagnostics.matchesStatus === 'VALIDATED_MATCHES_OPPORTUNITY'
                ? 'bg-emerald-950/50 border-emerald-600/60 text-emerald-200'
                : 'bg-amber-950/40 border-amber-700/60 text-amber-200'
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {matchesDiagnostics.matchesStatus === 'VALIDATED_MATCHES_OPPORTUNITY' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
                )}
                <span className="text-sm sm:text-base font-black font-mono tracking-wide uppercase">
                  {matchesDiagnostics.statusHeadline}
                </span>
              </div>
              <p className="text-xs leading-relaxed opacity-90 font-sans">
                {matchesDiagnostics.rejectionSummary}
              </p>
              <p className="text-[11px] font-mono text-slate-300/90">
                {matchesDiagnostics.gamblersFallacyNotice}
              </p>
            </div>
            <div className="shrink-0 text-right font-mono text-xs space-y-1">
              <span className="inline-block px-2.5 py-1 rounded bg-slate-950/80 border border-slate-700 text-slate-200 font-bold">
                {matchesDiagnostics.proposalVerifiedCount} Live DIGITMATCH Quotes
              </span>
              {matchesDiagnostics.lastObservedDigit !== null && (
                <div className="text-[11px] text-slate-400">
                  Last Tick Digit: <strong className="text-white">[{matchesDiagnostics.lastObservedDigit}]</strong>
                </div>
              )}
            </div>
          </div>

          {/* Quantitative Matches Diagnostics + Risk Guardian */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3 font-mono text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                <span className="font-bold text-amber-300 uppercase flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-amber-400" />
                  Matches (DIGITMATCH) Statistical Gate
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300">
                  {matchesDiagnostics.marketCalibrationProfile}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                  <span className="text-[9px] text-slate-500 block uppercase">Model vs B/E</span>
                  <span className="font-bold text-white">
                    {matchesDiagnostics.modelWinProbabilityPct.toFixed(1)}%
                  </span>
                  <span className="text-[9px] text-amber-300 block">
                    B/E: {matchesDiagnostics.breakEvenProbabilityPct.toFixed(1)}%
                  </span>
                </div>
                <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                  <span className="text-[9px] text-slate-500 block uppercase">Safe Prob (-MoE)</span>
                  <span className="font-bold text-sky-300">
                    {matchesDiagnostics.conservativeWinProbabilityPct.toFixed(1)}%
                  </span>
                  <span className="text-[9px] text-slate-400 block">
                    -{matchesDiagnostics.safetyMarginPct.toFixed(1)}% margin
                  </span>
                </div>
                <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                  <span className="text-[9px] text-slate-500 block uppercase">Quoted Payout</span>
                  <span className="font-bold text-amber-300">
                    ${matchesDiagnostics.quotedPayout.toFixed(2)}
                  </span>
                  <span className="text-[9px] text-slate-400 block">
                    {matchesDiagnostics.payoutMultiplier.toFixed(2)}x
                  </span>
                </div>
                <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                  <span className="text-[9px] text-slate-500 block uppercase">OOS Unseen</span>
                  <span
                    className={`font-bold ${
                      matchesDiagnostics.oosWinRatePct > matchesDiagnostics.breakEvenProbabilityPct
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {matchesDiagnostics.oosWinRatePct.toFixed(1)}%
                  </span>
                  <span className="text-[9px] text-slate-400 block">
                    {matchesDiagnostics.oosCorrectPredictions}/{matchesDiagnostics.oosTotalPredictions} hits
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                {matchesDiagnostics.methodSignals.map((m) => (
                  <div
                    key={m.methodName}
                    className="p-2 rounded bg-slate-950/70 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                  >
                    <div>
                      <div className="text-[11px] font-bold text-slate-200">
                        {m.methodName}
                      </div>
                      <div className="text-[10px] text-slate-400 font-sans">{m.summary}</div>
                    </div>
                    <div className="text-sm font-black text-sky-300 shrink-0">
                      {m.estimatedProbPct.toFixed(1)}%
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {result.riskGuardianState && (
              <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3 font-mono text-xs flex flex-col justify-between">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2 mb-3">
                    <span className="font-bold text-white uppercase flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      Non-Martingale Risk Guardian
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-bold border ${
                        result.riskGuardianState.isSuspended
                          ? 'bg-rose-950 text-rose-300 border-rose-700 animate-pulse'
                          : 'bg-emerald-950/70 text-emerald-300 border-emerald-700/70'
                      }`}
                    >
                      {result.riskGuardianState.isSuspended ? 'TRADING SUSPENDED' : 'RISK LIMITS OK'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center mb-3">
                    <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                      <span className="text-[9px] text-slate-500 block uppercase">Fixed Stake</span>
                      <span className="font-bold text-emerald-400">
                        ${result.riskGuardianState.recommendedStake.toFixed(2)}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                      <span className="text-[9px] text-slate-500 block uppercase">Loss Streak</span>
                      <span className="font-bold text-white">
                        {result.riskGuardianState.consecutiveLosses} / {result.riskGuardianState.consecutiveLossLimit}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                      <span className="text-[9px] text-slate-500 block uppercase">Daily P&amp;L</span>
                      <span
                        className={`font-bold ${
                          result.riskGuardianState.dailyNetPnL >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {result.riskGuardianState.dailyNetPnL >= 0 ? '+' : '-'}$
                        {Math.abs(result.riskGuardianState.dailyNetPnL).toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="p-2.5 rounded bg-emerald-950/30 border border-emerald-900/60 text-[11px] text-emerald-300 font-sans">
                  {result.riskGuardianState.antiMartingaleNotice}
                </div>
              </div>
            )}
          </div>

          {/* All 10 Digits DIGITMATCH Ranked Gate Table */}
          {matchesRows && matchesRows.length > 0 && (
            <div className="overflow-x-auto no-scrollbar -mx-4 sm:mx-0 px-4 sm:px-0">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wide">
                  DIGITMATCH Validation Matrix (All 10 Digits 0&ndash;9)
                </h3>
                <span className="text-[10px] font-mono text-slate-400">
                  Ranked by Conservative EV &amp; Out-of-Sample Unseen Validation
                </span>
              </div>
              <table className="w-full min-w-[960px] text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                    <th className="py-2 px-2 font-bold">Rank</th>
                    <th className="py-2 px-2 font-bold">Digit</th>
                    <th className="py-2 px-2 font-bold text-right">Raw / Short %</th>
                    <th className="py-2 px-2 font-bold text-right">Model Prob</th>
                    <th className="py-2 px-2 font-bold text-right">Safe Prob</th>
                    <th className="py-2 px-2 font-bold text-right">Deriv Payout</th>
                    <th className="py-2 px-2 font-bold text-right">Break-Even</th>
                    <th className="py-2 px-2 font-bold text-right">Exp Net ($)</th>
                    <th className="py-2 px-2 font-bold text-right">OOS Win %</th>
                    <th className="py-2 px-2 font-bold text-right">Raw Z</th>
                    <th className="py-2 px-2 font-bold text-right">Validation Gate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {matchesRows.map((m) => {
                    const isUserTarget = userParameters.targetDigit === m.digit;
                    return (
                      <tr
                        key={m.digit}
                        className={`hover:bg-slate-800/50 transition-colors ${
                          m.isValidated
                            ? 'bg-emerald-950/40 ring-1 ring-emerald-500/40'
                            : isUserTarget
                            ? 'bg-cyan-950/20'
                            : ''
                        }`}
                      >
                        <td className="py-2 px-2 font-bold text-slate-400">#{m.rank}</td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-black text-white text-sm">[{m.digit}]</span>
                            {isUserTarget && (
                              <span className="text-[9px] px-1 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60 font-bold">
                                Selected
                              </span>
                            )}
                            {m.isProposalQuoted && m.barrierMatchesDigit && (
                              <span className="text-[8px] px-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold">
                                QUOTE OK
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-slate-300">
                          {m.empiricalPct.toFixed(1)}% / {m.shortWindowPct.toFixed(1)}%
                        </td>
                        <td className="py-2 px-2 text-right font-bold text-white tabular-nums">
                          {m.modelProbabilityPct.toFixed(1)}%
                        </td>
                        <td className="py-2 px-2 text-right text-sky-300 tabular-nums">
                          {m.conservativeProbabilityPct.toFixed(1)}%
                        </td>
                        <td className="py-2 px-2 text-right text-amber-300 font-bold tabular-nums">
                          ${m.quotedPayout.toFixed(2)} ({m.payoutMultiplier.toFixed(2)}x)
                        </td>
                        <td className="py-2 px-2 text-right text-slate-300 tabular-nums">
                          {m.breakEvenPct.toFixed(1)}%
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">
                          <span className={m.expectedValue > 0 ? 'text-emerald-400 font-bold' : 'text-rose-400'}>
                            {m.expectedValue >= 0 ? '+' : ''}${m.expectedValue.toFixed(3)}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">
                          <span
                            className={
                              m.oosWinRatePct > m.breakEvenPct ? 'text-emerald-400 font-bold' : 'text-slate-300'
                            }
                          >
                            {m.oosWinRatePct.toFixed(1)}% ({m.oosWins}/{m.oosTotal})
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right text-sky-300 tabular-nums">
                          {m.rawZScore.toFixed(2)}
                        </td>
                        <td className="py-2 px-2 text-right">
                          {m.isValidated ? (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/60">
                              VALIDATED
                            </span>
                          ) : (
                            <span
                              className="text-[10px] text-slate-400 inline-block max-w-[160px] truncate"
                              title={m.rejectionReason}
                            >
                              {m.rejectionReason}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: DEDICATED OVER / UNDER DEEP DIAGNOSTICS & RANKED COMPARISON TABLE */}
      {result.strategyKey === 'OVER_UNDER' && (
        <div className="p-4 sm:p-6 bg-slate-950/30 space-y-5">
          {/* Risk Guardian & Deep Over/Under Statistical Diagnostics */}
          {(result.overUnderDiagnostics || result.riskGuardianState) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Deep Multi-Method & Market Calibration Card */}
              {result.overUnderDiagnostics && (
                <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3 font-mono text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                    <span className="font-bold text-emerald-300 uppercase flex items-center gap-1.5">
                      <Zap className="w-4 h-4 text-emerald-400" />
                      Over/Under Quantitative Ensemble
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300">
                      {result.overUnderDiagnostics.proposalVerifiedCount} Live Deriv Quotes
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-400">
                    Calibration: <strong className="text-white">{result.overUnderDiagnostics.marketCalibrationProfile}</strong>
                  </div>

                  {/* 4 Weighted Analytical Methods */}
                  <div className="space-y-1.5">
                    {result.overUnderDiagnostics.methodSignals.map((m) => (
                      <div
                        key={m.methodName}
                        className="p-2 rounded bg-slate-950/70 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                      >
                        <div>
                          <div className="text-[11px] font-bold text-slate-200">
                            {m.methodName}{' '}
                            <span className="text-emerald-400">({Math.round(m.weight * 100)}%)</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-sans">{m.summary}</div>
                        </div>
                        <div className="text-sm font-black text-sky-300 shrink-0">
                          {m.estimatedWinProbPct.toFixed(1)}%
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Independence, Clustering & OOS Summary Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-center">
                    <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                      <span className="text-[9px] text-slate-500 block uppercase">Ljung-Box Q</span>
                      <span className="font-bold text-white">
                        {result.overUnderDiagnostics.ljungBoxStat.toFixed(2)}
                      </span>
                      <span className="text-[9px] text-slate-400 block">
                        p={result.overUnderDiagnostics.ljungBoxPValue.toFixed(3)}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                      <span className="text-[9px] text-slate-500 block uppercase">Runs Z / Clust</span>
                      <span className="font-bold text-sky-300">
                        {result.overUnderDiagnostics.runsTestZ.toFixed(2)}
                      </span>
                      <span className="text-[9px] text-slate-400 block">
                        ratio {result.overUnderDiagnostics.clusteringRatio.toFixed(2)}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                      <span className="text-[9px] text-slate-500 block uppercase">Safety Margin</span>
                      <span className="font-bold text-amber-300">
                        -{result.overUnderDiagnostics.safetyMarginPct.toFixed(1)}%
                      </span>
                      <span className="text-[9px] text-slate-400 block">
                        Cons: {result.overUnderDiagnostics.conservativeWinProbabilityPct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                      <span className="text-[9px] text-slate-500 block uppercase">OOS Record</span>
                      <span className="font-bold text-emerald-400">
                        {result.overUnderDiagnostics.oosCorrectPredictions}/{result.overUnderDiagnostics.oosTotalPredictions}
                      </span>
                      <span className="text-[9px] text-slate-400 block">
                        {result.overUnderDiagnostics.oosWinRatePct.toFixed(1)}% · {result.overUnderDiagnostics.oosNetPnL >= 0 ? '+' : ''}${result.overUnderDiagnostics.oosNetPnL.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Smart Non-Martingale Risk Guardian */}
              {result.riskGuardianState && (
                <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3 font-mono text-xs flex flex-col justify-between">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2 mb-3">
                      <span className="font-bold text-white uppercase flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        Non-Martingale Risk Guardian
                      </span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded font-bold border ${
                          result.riskGuardianState.isSuspended
                            ? 'bg-rose-950 text-rose-300 border-rose-700 animate-pulse'
                            : 'bg-emerald-950/70 text-emerald-300 border-emerald-700/70'
                        }`}
                      >
                        {result.riskGuardianState.isSuspended ? 'TRADING SUSPENDED' : 'RISK LIMITS OK'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center mb-3">
                      <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                        <span className="text-[9px] text-slate-500 block uppercase">Fixed Stake</span>
                        <span className="font-bold text-emerald-400">
                          ${result.riskGuardianState.recommendedStake.toFixed(2)}
                        </span>
                      </div>
                      <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                        <span className="text-[9px] text-slate-500 block uppercase">Loss Streak</span>
                        <span
                          className={`font-bold ${
                            result.riskGuardianState.consecutiveLosses >= result.riskGuardianState.consecutiveLossLimit
                              ? 'text-rose-400'
                              : 'text-white'
                          }`}
                        >
                          {result.riskGuardianState.consecutiveLosses} / {result.riskGuardianState.consecutiveLossLimit}
                        </span>
                      </div>
                      <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                        <span className="text-[9px] text-slate-500 block uppercase">Daily P&amp;L</span>
                        <span
                          className={`font-bold ${
                            result.riskGuardianState.dailyNetPnL >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {result.riskGuardianState.dailyNetPnL >= 0 ? '+' : '-'}$
                          {Math.abs(result.riskGuardianState.dailyNetPnL).toFixed(2)}
                        </span>
                        <span className="text-[9px] text-slate-500 block">
                          Cap: -${result.riskGuardianState.maxDailyLoss.toFixed(0)}
                        </span>
                      </div>
                      <div className="p-2 rounded bg-slate-950/60 border border-slate-800">
                        <span className="text-[9px] text-slate-500 block uppercase">Active Exposure</span>
                        <span className="font-bold text-slate-200">
                          ${result.riskGuardianState.activeExposure.toFixed(2)} / ${result.riskGuardianState.maxExposure.toFixed(0)}
                        </span>
                      </div>
                      <div className="p-2 rounded bg-slate-950/60 border border-slate-800 col-span-2">
                        <span className="text-[9px] text-slate-500 block uppercase">Session Trades Today</span>
                        <span className="font-bold text-slate-200">
                          {result.riskGuardianState.sessionTradeCount} / {result.riskGuardianState.maxSessionTrades}
                        </span>
                      </div>
                    </div>

                    {result.riskGuardianState.isSuspended && (
                      <div className="p-2.5 rounded bg-rose-950/60 border border-rose-800 text-[11px] text-rose-200 font-sans mb-2">
                        <strong>Suspension Triggered:</strong>{' '}
                        {result.riskGuardianState.suspensionReasons.join(' ')}
                      </div>
                    )}
                  </div>

                  <div className="p-2.5 rounded bg-emerald-950/30 border border-emerald-900/60 text-[11px] text-emerald-300 font-sans">
                    {result.riskGuardianState.antiMartingaleNotice}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div>
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-emerald-400" />
                <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wide">
                  Ranked Over / Under Comparison Table (All 18 Evaluated Options)
                </h3>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Ranked strictly by Conservative Expected Value, OOS validation, and live Deriv quoted payouts across Over 0&ndash;8 and Under 1&ndash;9 (digit == barrier loses on both).
              </p>
            </div>
            {bestObservedCandidate && (
              <span className="text-xs font-mono text-emerald-400 bg-emerald-950/80 border border-emerald-800/80 px-2.5 py-1 rounded shrink-0">
                Top Candidate: {bestObservedCandidate.candidateName} ({bestObservedCandidate.historicalFrequency.toFixed(1)}%)
              </span>
            )}
          </div>

          {rankedOverUnderRows && rankedOverUnderRows.length > 0 ? (
            <div className="overflow-x-auto no-scrollbar -mx-4 sm:mx-0 px-4 sm:px-0">
              <table className="w-full min-w-[980px] text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                    <th className="py-2 px-2 font-bold">Rank</th>
                    <th className="py-2 px-2 font-bold">Contract</th>
                    <th className="py-2 px-2 font-bold text-right">Wins / N</th>
                    <th className="py-2 px-2 font-bold text-right">Model Prob</th>
                    <th className="py-2 px-2 font-bold text-right">Deriv Payout</th>
                    <th className="py-2 px-2 font-bold text-right">Break-Even</th>
                    <th className="py-2 px-2 font-bold text-right">Exp Net ($)</th>
                    <th className="py-2 px-2 font-bold text-right">OOS Win %</th>
                    <th className="py-2 px-2 font-bold text-right">Raw Z</th>
                    <th className="py-2 px-2 font-bold text-right">Validation Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {rankedOverUnderRows.map((r) => {
                    const isRankOne = r.rank === 1;
                    const isSelectedBarrier = userParameters.barrierDigit === r.barrier;
                    const modelProb = r.modelProbability ?? r.empiricalFrequency;
                    const consProb = r.conservativeProbability ?? modelProb;
                    const ev = r.expectedValue ?? 0;
                    const consEv = r.conservativeEV ?? ev;

                    return (
                      <tr
                        key={`${r.direction}_${r.barrier}`}
                        className={`hover:bg-slate-800/50 transition-colors ${
                          r.isSignificant
                            ? 'bg-emerald-950/40 ring-1 ring-emerald-500/40'
                            : isRankOne
                            ? 'bg-slate-900/80'
                            : isSelectedBarrier
                            ? 'bg-cyan-950/20'
                            : ''
                        }`}
                      >
                        <td className="py-2 px-2 font-bold">
                          {isRankOne ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-emerald-900 text-emerald-200 font-extrabold">
                              ★ #1
                            </span>
                          ) : (
                            <span className="text-slate-400">#{r.rank}</span>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`font-black ${
                                r.direction === 'OVER' ? 'text-emerald-400' : 'text-teal-400'
                              }`}
                            >
                              {r.direction} {r.barrier}
                            </span>
                            {r.isProposalQuoted && (
                              <span className="text-[8px] px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold">
                                LIVE QUOTE
                              </span>
                            )}
                            {isSelectedBarrier && (
                              <span className="text-[9px] px-1 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60 font-bold">
                                Selected
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">
                          <div className="font-bold text-white">
                            {r.winningCount}/{r.sampleSize}
                          </div>
                          <div className="text-[10px] text-rose-400/90">Eq: {r.equalCount}x</div>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">
                          <div className="font-black text-white">{modelProb.toFixed(1)}%</div>
                          <div className="text-[10px] text-slate-400">
                            Safe: {consProb.toFixed(1)}%
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">
                          <div className="font-bold text-amber-300">
                            ${(r.quotedPayout ?? r.payoutMultiplier ?? 1.9).toFixed(2)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {(r.payoutMultiplier ?? 1.9).toFixed(2)}x
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right text-slate-300 tabular-nums">
                          {(r.breakEvenFrequency ?? 50).toFixed(1)}%
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">
                          <div
                            className={`font-bold ${
                              ev > 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {ev >= 0 ? '+' : ''}${ev.toFixed(3)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Safe: {consEv >= 0 ? '+' : ''}${consEv.toFixed(3)}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">
                          <div
                            className={`font-bold ${
                              (r.outOfSampleWinRate ?? 0) > (r.breakEvenFrequency ?? 50)
                                ? 'text-emerald-400'
                                : 'text-slate-300'
                            }`}
                          >
                            {(r.outOfSampleWinRate ?? r.empiricalFrequency).toFixed(1)}%
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {r.outOfSampleWins ?? 0}/{r.outOfSampleTotal ?? 0}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-sky-300 tabular-nums">
                          {r.rawZScore.toFixed(2)}
                        </td>
                        <td className="py-2 px-2 text-right">
                          {r.isSignificant ? (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/60">
                              VALIDATED TRADE
                            </span>
                          ) : (
                            <span
                              className="text-[10px] text-slate-400 inline-block max-w-[140px] truncate"
                              title={r.significanceReason}
                            >
                              {consEv <= 0 ? 'Unprofitable / Margin' : 'Rejected (No Edge)'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : barrierEvaluations && barrierEvaluations.length > 0 ? (
            <div className="overflow-x-auto no-scrollbar -mx-4 sm:mx-0 px-4 sm:px-0">
              <table className="w-full min-w-[750px] text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                    <th className="py-2 px-2 font-bold">Barrier</th>
                    <th className="py-2 px-2 font-bold text-right">Over (Recent / Total)</th>
                    <th className="py-2 px-2 font-bold text-right">Theo Over</th>
                    <th className="py-2 px-2 font-bold text-right">Under (Recent / Total)</th>
                    <th className="py-2 px-2 font-bold text-right">Theo Under</th>
                    <th className="py-2 px-2 font-bold text-right">Equal (Loss Both)</th>
                    <th className="py-2 px-2 font-bold text-right">Max Edge / Z-Score</th>
                    <th className="py-2 px-2 font-bold text-right">Model Evaluation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {barrierEvaluations.map((b) => {
                    const isUserBarrier = userParameters.barrierDigit === b.barrier;
                    const isOptimal = result.recommendedBarrier?.barrier === b.barrier;
                    const maxAdv = Math.max(b.overAdvantage, b.underAdvantage);
                    const maxZ = Math.max(b.overZScore, b.underZScore);

                    return (
                      <tr
                        key={b.barrier}
                        className={`hover:bg-slate-800/50 transition-colors ${
                          isUserBarrier
                            ? 'bg-cyan-950/30'
                            : isOptimal
                            ? 'bg-emerald-950/30'
                            : ''
                        }`}
                      >
                        <td className="py-2 px-2 font-bold text-white">
                          <div className="flex items-center gap-1.5">
                            <span>Barrier [{b.barrier}]</span>
                            {isUserBarrier && (
                              <span className="text-[9px] px-1 rounded bg-cyan-900 text-cyan-200">
                                Selected
                              </span>
                            )}
                            {isOptimal && (
                              <span className="text-[9px] px-1 rounded bg-emerald-900 text-emerald-200">
                                Optimal
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-bold text-emerald-400 tabular-nums">
                          <span>{b.overRecentPercentage.toFixed(1)}%</span>
                          <span className="text-slate-500 font-normal"> / </span>
                          <span>{b.overPercentage.toFixed(1)}%</span>
                        </td>
                        <td className="py-2 px-2 text-right text-slate-400 tabular-nums">
                          {b.overTheoretical.toFixed(1)}%
                        </td>
                        <td className="py-2 px-2 text-right font-bold text-teal-400 tabular-nums">
                          <span>{b.underRecentPercentage.toFixed(1)}%</span>
                          <span className="text-slate-500 font-normal"> / </span>
                          <span>{b.underPercentage.toFixed(1)}%</span>
                        </td>
                        <td className="py-2 px-2 text-right text-slate-400 tabular-nums">
                          {b.underTheoretical.toFixed(1)}%
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">
                          <span className="text-rose-400 font-bold">{b.equalCount}x</span>
                          <span className="text-slate-500 text-[10px]"> ({b.equalPercentage.toFixed(1)}%)</span>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">
                          <span
                            className={
                              maxAdv > 0 ? 'text-emerald-400 font-bold' : 'text-slate-500'
                            }
                          >
                            {maxAdv > 0 ? '+' : ''}
                            {maxAdv.toFixed(1)}%
                          </span>
                          <span className="text-slate-500 text-[10px] block">
                            z: {maxZ.toFixed(2)}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right">
                          {b.isSignificant ? (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/60">
                              EDGE: {b.recommendedDirection}
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-500">
                              Normal Noise
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] font-mono text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span>&bull; In Deriv Over/Under contracts, tick ending with digit exactly equal to barrier is a loss for both Over and Under.</span>
            <span>&bull; Significance threshold: adjusted raw z &ge; 2.240 (p &lt; 0.025 multiple comparisons across 18 tests, N &ge; 50).</span>
          </div>
        </div>
      )}

      {/* SECTION 4: PRICE MOMENTUM DIAGNOSTICS FOR PRICE MODELS */}
      {!isDigit && priceStats && (
        <div className="p-4 sm:p-6 bg-slate-950/30">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wide">
              Continuous Price Momentum Diagnostics
            </h3>
            {priceStats.currentStreak.type && (
              <span className="text-xs font-mono text-emerald-400">
                Directional Streak: {priceStats.currentStreak.length}x {priceStats.currentStreak.type}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-slate-900 border border-slate-800 rounded-lg">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
                Up-Tick vs Down-Tick
              </span>
              <span className="text-sm font-mono font-bold text-white tabular-nums mt-0.5 block">
                {(priceStats.upRatio * 100).toFixed(1)}% Up / {(priceStats.downRatio * 100).toFixed(1)}% Down
              </span>
            </div>

            <div className="p-3 bg-slate-900 border border-slate-800 rounded-lg">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
                Tick RSI (14)
              </span>
              <span
                className={`text-sm font-mono font-bold tabular-nums mt-0.5 block ${
                  priceStats.rsi >= 53
                    ? 'text-emerald-400'
                    : priceStats.rsi <= 47
                    ? 'text-rose-400'
                    : 'text-slate-300'
                }`}
              >
                {priceStats.rsi} ({priceStats.rsi >= 53 ? 'Bullish' : priceStats.rsi <= 47 ? 'Bearish' : 'Neutral'})
              </span>
            </div>

            <div className="p-3 bg-slate-900 border border-slate-800 rounded-lg">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
                EMA Slope (5 vs 20)
              </span>
              <span className="text-sm font-mono font-bold text-white tabular-nums mt-0.5 block">
                {priceStats.emaShort > priceStats.emaLong ? 'Bullish Crossover' : 'Bearish Crossover'}
              </span>
            </div>

            <div className="p-3 bg-slate-900 border border-slate-800 rounded-lg">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block">
                Tick Velocity
              </span>
              <span className="text-sm font-mono font-bold text-white tabular-nums mt-0.5 block">
                {priceStats.tickVelocity} pips / tick
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Statistical Disclosure */}
      <div className="p-4 bg-slate-950/80 border-t border-slate-800 text-[11px] text-slate-400 flex items-start gap-2.5">
        <Shield className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-slate-200">Statistical Notice &amp; Risk Disclosure:</strong> Empirical
          frequencies and model recommendations are calculated strictly from genuine Deriv market tick
          data. Historical empirical performance does not guarantee future outcomes. Target digits and
          barriers represent contractual boundaries, not deterministic forecasts. Trading derivatives
          involves significant financial risk.
        </p>
      </div>
    </div>
  );
};
