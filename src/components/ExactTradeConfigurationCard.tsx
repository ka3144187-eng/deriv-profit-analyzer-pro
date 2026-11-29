/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { AuthoritativeRecommendation } from '../types/strategy';
import {
  ShieldCheck,
  ShieldAlert,
  Clock,
  Copy,
  Check,
  AlertTriangle,
  Zap,
  TrendingUp,
  Percent,
  Layers,
  Sparkles,
  Info,
  RefreshCw,
} from 'lucide-react';

interface ExactTradeConfigurationCardProps {
  recommendation: AuthoritativeRecommendation;
  onRefreshSignal?: () => void;
  onSimulateDemoTrade?: () => void;
  isSimulating?: boolean;
}

export const ExactTradeConfigurationCard: React.FC<ExactTradeConfigurationCardProps> = ({
  recommendation,
  onRefreshSignal,
  onSimulateDemoTrade,
  isSimulating = false,
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  const exactConfig = recommendation.exact_trade_configuration;
  const proposalDetails = recommendation.proposal_details;
  const signalExpiration = recommendation.signal_expiration;

  // Signal Countdown state (45 seconds TTL)
  const initialSecondsRemaining = signalExpiration
    ? Math.max(0, Math.round((signalExpiration.expiresAt - Date.now()) / 1000))
    : 45;

  const [secondsRemaining, setSecondsRemaining] = useState<number>(initialSecondsRemaining);

  useEffect(() => {
    setSecondsRemaining(initialSecondsRemaining);
  }, [recommendation.analysis_timestamp, initialSecondsRemaining]);

  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [recommendation.analysis_timestamp]);

  const isExpired = secondsRemaining === 0 || signalExpiration?.isExpired;
  const isProposalVerified = proposalDetails?.isVerified ?? exactConfig?.isProposalVerified ?? false;
  const isValidatedTrade = recommendation.model_status === 'VALIDATED';
  const isGuardianSuspended = recommendation.loss_streak_analysis?.isGuardianSuspended ?? false;

  const handleCopyText = async () => {
    if (!exactConfig) return;
    const text = [
      `=== DERIV EXACT TRADE CONFIGURATION ===`,
      `Owner/Engine: ALLAN KIBET SIGNATURE EDITION`,
      `Decision: ${isValidatedTrade ? 'QUALIFIED TRADE' : 'NO TRADE — STAND ASIDE'}`,
      `Market Symbol: ${exactConfig.marketSymbol} (${exactConfig.marketName})`,
      `Trade Type: ${exactConfig.contractType} (${exactConfig.contractTypeHuman})`,
      `Direction: ${exactConfig.direction}`,
      `Prediction/Barrier: ${exactConfig.barrierDisplay}`,
      `Duration: ${exactConfig.duration} ${exactConfig.durationUnitCode} (${exactConfig.durationUnit})`,
      `Stake: $${exactConfig.stake.toFixed(2)} USD`,
      `Actual Broker Payout: $${exactConfig.actualPayout.toFixed(2)} (${exactConfig.payoutMultiplier}x)`,
      `Expected Value (EV): ${exactConfig.expectedValue >= 0 ? '+' : ''}$${exactConfig.expectedValue.toFixed(3)}/trade`,
      `Estimated Win Probability: ${exactConfig.estimatedWinProbability.toFixed(1)}%`,
      `Break-Even Probability: ${exactConfig.breakEvenProbability.toFixed(1)}%`,
      `Proposal Verified: ${isProposalVerified ? 'YES (Deriv API ID: ' + (proposalDetails?.proposalId || exactConfig.proposalId || 'N/A') + ')' : 'NO / STAND ASIDE'}`,
      `Validation Verdict: ${recommendation.validation_verdict}`,
      `Timestamp: ${new Date(exactConfig.dataTimestamp).toISOString()}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.warn('Clipboard copy error:', e);
    }
  };

  const handleCopyJson = async () => {
    if (!exactConfig) return;
    const obj = {
      engine: 'Allan Kibet Signature Edition',
      decision: isValidatedTrade ? 'TRADE' : 'NO_TRADE',
      market_symbol: exactConfig.marketSymbol,
      market_name: exactConfig.marketName,
      contract_type: exactConfig.contractType,
      direction: exactConfig.direction,
      barrier: exactConfig.barrierOrTarget,
      duration: exactConfig.duration,
      duration_unit: exactConfig.durationUnitCode,
      stake: exactConfig.stake,
      payout: exactConfig.actualPayout,
      expected_value: exactConfig.expectedValue,
      win_probability: exactConfig.estimatedWinProbability,
      break_even_rate: exactConfig.breakEvenProbability,
      proposal_id: proposalDetails?.proposalId || exactConfig.proposalId || null,
      proposal_verified: isProposalVerified,
      timestamp: exactConfig.dataTimestamp,
    };

    try {
      await navigator.clipboard.writeText(JSON.stringify(obj, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch (e) {
      console.warn('Clipboard copy error:', e);
    }
  };

  return (
    <div
      className={`rounded-2xl border-2 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 overflow-hidden transition-all ${
        isGuardianSuspended
          ? 'border-rose-500/60 shadow-[0_0_30px_rgba(244,63,94,0.2)]'
          : isValidatedTrade
          ? 'border-emerald-500/50 shadow-[0_0_35px_rgba(16,185,129,0.22)]'
          : 'border-amber-500/40 shadow-[0_0_25px_rgba(245,158,11,0.12)]'
      }`}
    >
      {/* Top Banner: Personal Branding & Mode Indicator */}
      <div className="bg-gradient-to-r from-emerald-950 via-slate-900 to-emerald-950 px-4 sm:px-6 py-3 border-b border-emerald-500/30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-400">
            <Zap className="w-4 h-4 text-emerald-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-black tracking-widest text-white uppercase font-mono">
                EXACT TRADE CONFIGURATION
              </span>
              <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded font-mono font-bold">
                EXACT MATCHING MODE
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Validated against official Deriv broker contract specifications &amp; live proposals
            </p>
          </div>
        </div>

        {/* Live Proposal Verification Status Pill */}
        <div className="flex items-center gap-2">
          {isProposalVerified ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-mono font-bold shadow-[0_0_12px_rgba(16,185,129,0.3)]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              DERIV PROPOSAL VERIFIED
            </span>
          ) : proposalDetails?.rejectionReason ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-xs font-mono font-bold">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
              PROPOSAL REJECTED
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-mono font-bold">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              PROPOSAL PENDING
            </span>
          )}
        </div>
      </div>

      {/* Unambiguous NO TRADE / STAND ASIDE Warning Strip */}
      {!isValidatedTrade && (
        <div
          className={`px-4 sm:px-6 py-3 border-b flex items-start gap-2.5 text-xs ${
            isGuardianSuspended
              ? 'bg-rose-950/70 border-rose-500/40 text-rose-200'
              : 'bg-amber-950/60 border-amber-500/40 text-amber-200'
          }`}
        >
          <AlertTriangle
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              isGuardianSuspended ? 'text-rose-400' : 'text-amber-400'
            }`}
          />
          <div>
            <div className="font-mono font-black uppercase tracking-wider">
              {isGuardianSuspended
                ? 'NO TRADE — RISK GUARDIAN SUSPENDED'
                : 'STAND ASIDE / NO TRADE — CANDIDATE SHOWN BELOW FOR INSPECTION ONLY'}
            </div>
            <p className="text-[11px] opacity-90 mt-0.5">{recommendation.status_explanation}</p>
          </div>
        </div>
      )}

      {/* Signal Expiration Countdown Bar */}
      <div className="bg-slate-950 px-4 sm:px-6 py-2.5 border-b border-slate-800/80 flex items-center justify-between text-xs font-mono">
        <div className="flex items-center gap-2">
          <Clock className={`w-3.5 h-3.5 ${isExpired ? 'text-rose-400' : 'text-amber-400 animate-spin'}`} />
          <span className="text-slate-400">Signal Validity:</span>
          {isExpired ? (
            <span className="text-rose-400 font-bold uppercase tracking-wider flex items-center gap-1">
              SIGNAL EXPIRED — RE-EVALUATION REQUIRED
            </span>
          ) : (
            <span className="text-emerald-300 font-bold">
              ACTIVE ({secondsRemaining}s remaining)
            </span>
          )}
        </div>

        {onRefreshSignal && (
          <button
            onClick={onRefreshSignal}
            className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-emerald-400 hover:bg-slate-900 px-2 py-0.5 rounded transition"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Re-evaluate</span>
          </button>
        )}
      </div>

      {/* Main Trade Parameters Grid */}
      <div className="p-4 sm:p-6 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {/* 1. Market Symbol */}
          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase font-mono">Market Symbol</div>
            <div className="text-sm sm:text-base font-black text-white font-mono mt-1">
              {recommendation.market_symbol}
            </div>
            <div className="text-[10px] text-slate-400 truncate mt-0.5">
              {recommendation.market_name}
            </div>
          </div>

          {/* 2. Contract Type */}
          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase font-mono">Trade Type</div>
            <div className="text-sm sm:text-base font-black text-amber-300 font-mono mt-1">
              {recommendation.contract_type}
            </div>
            <div className="text-[10px] text-slate-400 truncate mt-0.5">
              {exactConfig?.contractTypeHuman ?? recommendation.recommended_direction}
            </div>
          </div>

          {/* 3. Prediction / Barrier */}
          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase font-mono">Prediction / Barrier</div>
            <div className="text-sm sm:text-base font-black text-emerald-400 font-mono mt-1">
              {recommendation.prediction_value}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              {recommendation.barrier !== null
                ? `Barrier: ${recommendation.barrier}`
                : recommendation.target_digit !== null
                ? `Target: ${recommendation.target_digit}`
                : 'Parity / Price'}
            </div>
          </div>

          {/* 4. Duration */}
          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase font-mono">Duration</div>
            <div className="text-sm sm:text-base font-black text-white font-mono mt-1">
              {recommendation.duration_value}{' '}
              {recommendation.duration_unit === 'ticks'
                ? 't'
                : recommendation.duration_unit === 'minutes'
                ? 'm'
                : 's'}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              {recommendation.duration_unit}
            </div>
          </div>

          {/* 5. Actual Payout */}
          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase font-mono">Actual Broker Payout</div>
            <div className="text-sm sm:text-base font-black text-amber-400 font-mono mt-1">
              ${(exactConfig?.actualPayout ?? recommendation.expected_payout).toFixed(2)}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
              Net Profit: +${(exactConfig?.actualNetProfit ?? recommendation.expected_profit).toFixed(2)}
            </div>
          </div>

          {/* 6. Expected Value (EV) */}
          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase font-mono">Expected Value (EV)</div>
            <div
              className={`text-sm sm:text-base font-black font-mono mt-1 ${
                (exactConfig?.expectedValue ?? recommendation.payout_metrics.expectedValue) > 0
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            >
              {(exactConfig?.expectedValue ?? recommendation.payout_metrics.expectedValue) >= 0 ? '+' : ''}$
              {(exactConfig?.expectedValue ?? recommendation.payout_metrics.expectedValue).toFixed(3)}
              <span className="text-[10px] font-normal text-slate-500">/t</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              B/E: {(exactConfig?.breakEvenProbability ?? recommendation.break_even_probability).toFixed(1)}%
            </div>
          </div>
        </div>

        {/* Statistical Confidence vs Probability Matrix */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Metric Box 1: Win Probability */}
          <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-slate-400 font-mono uppercase">Estimated Win Probability</div>
              <div className="text-lg font-black text-white font-mono mt-0.5">
                {recommendation.estimated_probability.toFixed(1)}%
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Break-even hurdle: {recommendation.break_even_probability.toFixed(1)}% (Margin: +{(recommendation.estimated_probability - recommendation.break_even_probability).toFixed(1)}%)
              </div>
            </div>
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
              <Percent className="w-5 h-5" />
            </div>
          </div>

          {/* Metric Box 2: Statistical Confidence */}
          <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-slate-400 font-mono uppercase">Statistical Confidence</div>
              <div className="text-lg font-black text-amber-300 font-mono mt-0.5">
                Z-Score: {recommendation.walk_forward_metrics.rawZScore.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                95% CI: [{exactConfig?.confidenceInterval95.lower ?? '0.0'}%, {exactConfig?.confidenceInterval95.upper ?? '100.0'}%]
              </div>
            </div>
            <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>

          {/* Metric Box 3: Validation Verdict */}
          <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-slate-400 font-mono uppercase">Validation Verdict</div>
              <div
                className={`text-sm sm:text-base font-black font-mono mt-0.5 ${
                  recommendation.validation_verdict === 'VALIDATED FOR TRADING'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              >
                {recommendation.validation_verdict}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Status: {recommendation.validation_tier.replace(/_/g, ' ')}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-slate-800 text-slate-400">
              <Layers className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* Statistical Distinction Note Banner */}
        <div className="p-3 rounded-lg bg-slate-950/90 border border-slate-800 flex items-start gap-2.5 text-xs text-slate-400">
          <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="text-slate-200">Confidence vs Probability Note:</strong> Estimated Win Probability (
            {recommendation.estimated_probability.toFixed(1)}%) represents the historical empirical frequency of this
            outcome. Statistical Confidence (Z = {recommendation.walk_forward_metrics.rawZScore.toFixed(2)}) measures the
            mathematical likelihood that this observed edge is real and not binomial random sampling noise.
          </p>
        </div>

        {/* Deriv Broker Proposal Details Ledger */}
        {proposalDetails && (
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 font-mono text-xs">
            <div className="flex items-center justify-between text-slate-400 text-[11px]">
              <span className="font-bold text-slate-300">DERIV BROKER PROPOSAL TERMS:</span>
              <span>{proposalDetails.verifiedAt ? new Date(proposalDetails.verifiedAt).toLocaleTimeString() : 'N/A'}</span>
            </div>
            {proposalDetails.isVerified ? (
              <div className="space-y-1">
                <div className="text-slate-300 text-[11px] leading-relaxed">
                  <span className="text-slate-500">Longcode: </span>
                  {proposalDetails.longcode || 'Win contract payout if condition is met at contract expiration.'}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 text-[10px] text-slate-400">
                  <span>Proposal ID: <strong className="text-emerald-300">{proposalDetails.proposalId || 'N/A'}</strong></span>
                  <span>Spot: <strong className="text-white">{proposalDetails.spot ?? 'N/A'}</strong></span>
                  <span>Ask Stake: <strong className="text-white">${proposalDetails.askPrice?.toFixed(2) ?? '1.00'}</strong></span>
                  <span>Gross Payout: <strong className="text-amber-300">${proposalDetails.payout?.toFixed(2) ?? '1.95'}</strong></span>
                  {proposalDetails.verifiedBarrier !== undefined && (
                    <span>
                      Barrier Check:{' '}
                      <strong className={proposalDetails.barrierMatchesRecommendation !== false ? 'text-emerald-300' : 'text-rose-400'}>
                        &quot;{proposalDetails.verifiedBarrier}&quot; ({proposalDetails.barrierMatchesRecommendation !== false ? 'Verified' : 'Mismatch'})
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-rose-400 text-xs">
                Proposal Rejection: {proposalDetails.rejectionReason || 'Deriv API did not accept these contract parameters.'}
              </div>
            )}
          </div>
        )}

        {/* Action Controls: Copy Configuration & Demo Execution */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              onClick={handleCopyText}
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs font-mono uppercase tracking-wider flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(16,185,129,0.3)] transition"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied Specs!' : 'Copy Exact Settings'}</span>
            </button>

            <button
              onClick={handleCopyJson}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs font-mono uppercase tracking-wider flex items-center gap-1.5 transition"
              title="Copy JSON Payload for Deriv Bot"
            >
              {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>JSON</span>
            </button>
          </div>

          {onSimulateDemoTrade && (
            <button
              onClick={onSimulateDemoTrade}
              disabled={isSimulating || isExpired}
              className="w-full sm:w-auto px-4 py-2 rounded-xl bg-slate-800 hover:bg-emerald-950 text-emerald-300 border border-emerald-500/30 font-bold text-xs font-mono uppercase tracking-wider flex items-center justify-center gap-2 transition disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              <span>{isSimulating ? 'Executing Demo Trade...' : 'Simulate In Demo Tracker'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
