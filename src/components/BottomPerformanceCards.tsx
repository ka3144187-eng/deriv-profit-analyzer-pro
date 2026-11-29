/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { CheckCircle2, Clock, Globe, ShieldAlert, Sparkles, TrendingUp } from 'lucide-react';
import { DerivSymbol, DerivTick } from '../types/deriv';
import { AnalysisStatus, PredictionResult, ValidationTier } from '../types/strategy';

interface BottomPerformanceCardsProps {
  symbols: DerivSymbol[];
  predictionResult: PredictionResult | null;
  analysisStatus: AnalysisStatus;
  latestTick: DerivTick | null;
  totalTicksReceived: number;
}

export const BottomPerformanceCards: React.FC<BottomPerformanceCardsProps> = ({
  symbols,
  predictionResult,
  analysisStatus,
  latestTick,
  totalTicksReceived,
}) => {
  const rec = predictionResult?.authoritativeRecommendation;
  const tier: ValidationTier | 'MONITORING' = rec?.validation_tier || 'MONITORING';

  const getTierDisplay = () => {
    switch (tier) {
      case 'OUT_OF_SAMPLE_VALIDATED':
        return {
          label: 'TIER 1 VALIDATED',
          desc: 'High Statistical Edge',
          color: 'text-emerald-400 bg-emerald-950/60 border-emerald-500/40',
        };
      case 'PROMISING_CANDIDATE':
        return {
          label: 'TIER 2 PROMISING',
          desc: 'Favorable Edge',
          color: 'text-teal-400 bg-teal-950/60 border-teal-500/40',
        };
      case 'BEST_OBSERVED_CANDIDATE':
        return {
          label: 'TIER 3 BEST OBSERVED',
          desc: 'Empirical Leaning',
          color: 'text-amber-400 bg-amber-950/60 border-amber-500/40',
        };
      case 'NO_QUALIFIED_OPPORTUNITY':
        return {
          label: 'FILTERED / NO EDGE',
          desc: 'Below Min Threshold',
          color: 'text-rose-400 bg-rose-950/60 border-rose-500/40',
        };
      case 'MONITORING':
      default:
        return {
          label: analysisStatus === 'IDLE' ? 'READY TO SCAN' : 'EVALUATING',
          desc: 'Awaiting Opportunity',
          color: 'text-slate-400 bg-slate-900 border-slate-800',
        };
    }
  };

  const tierInfo = getTierDisplay();

  const formattedTime = latestTick?.epoch
    ? new Date(latestTick.epoch * 1000).toLocaleTimeString()
    : new Date().toLocaleTimeString();

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
      {/* Card 1: Markets Found */}
      <div className="bg-slate-900/80 border border-slate-800/80 rounded-xl p-3.5 sm:p-4 relative overflow-hidden group hover:border-slate-700 transition-colors shadow-lg shadow-black/40">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-mono">
            MARKETS FOUND
          </span>
          <div className="w-7 h-7 rounded-lg bg-emerald-950/60 border border-emerald-800/50 flex items-center justify-center text-emerald-400">
            <Globe className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-2xl sm:text-3xl font-extrabold text-white font-mono">
            {symbols.length}
          </span>
          <span className="text-[11px] text-emerald-400 font-medium">Verified Live</span>
        </div>
        <p className="text-[10px] text-slate-500 mt-1">Deriv active public symbols</p>
      </div>

      {/* Card 2: Opportunity Signal */}
      <div className="bg-slate-900/80 border border-slate-800/80 rounded-xl p-3.5 sm:p-4 relative overflow-hidden group hover:border-slate-700 transition-colors shadow-lg shadow-black/40">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-mono">
            OPPORTUNITY SIGNAL
          </span>
          <div className="w-7 h-7 rounded-lg bg-amber-950/60 border border-amber-800/50 flex items-center justify-center text-amber-400">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="flex items-baseline gap-1.5 truncate">
          <span
            className={`text-lg sm:text-xl font-extrabold font-mono truncate ${
              rec && rec.model_status !== 'VALIDATED' ? 'text-amber-300' : 'text-white'
            }`}
          >
            {rec
              ? rec.model_status === 'VALIDATED'
                ? rec.prediction_value
                : 'NO TRADE'
              : analysisStatus === 'IDLE'
              ? 'STANDBY'
              : 'ANALYZING'}
          </span>
        </div>
        <p className="text-[10px] text-slate-500 mt-1 truncate">
          {rec
            ? rec.model_status === 'VALIDATED'
              ? `${rec.estimated_probability.toFixed(1)}% win rate (EV: +$${rec.payout_metrics.expectedValue.toFixed(3)})`
              : `Top lean: ${rec.prediction_value} (${rec.estimated_probability.toFixed(1)}%)`
            : 'Select market & start scan'}
        </p>
      </div>

      {/* Card 3: Validation Status */}
      <div className="bg-slate-900/80 border border-slate-800/80 rounded-xl p-3.5 sm:p-4 relative overflow-hidden group hover:border-slate-700 transition-colors shadow-lg shadow-black/40">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-mono">
            VALIDATION STATUS
          </span>
          <div className="w-7 h-7 rounded-lg bg-slate-800/80 border border-slate-700 flex items-center justify-center text-slate-300">
            {tier === 'NO_QUALIFIED_OPPORTUNITY' ? (
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
            ) : tier === 'OUT_OF_SAMPLE_VALIDATED' || tier === 'PROMISING_CANDIDATE' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <TrendingUp className="w-3.5 h-3.5 text-slate-400" />
            )}
          </div>
        </div>
        <div>
          <span
            className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${tierInfo.color}`}
          >
            {tierInfo.label}
          </span>
        </div>
        <p className="text-[10px] text-slate-500 mt-1">{tierInfo.desc}</p>
      </div>

      {/* Card 4: Analysis Time / Last Tick */}
      <div className="bg-slate-900/80 border border-slate-800/80 rounded-xl p-3.5 sm:p-4 relative overflow-hidden group hover:border-slate-700 transition-colors shadow-lg shadow-black/40">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-mono">
            LAST TICK / TIME
          </span>
          <div className="w-7 h-7 rounded-lg bg-sky-950/60 border border-sky-800/50 flex items-center justify-center text-sky-400">
            <Clock className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-lg sm:text-2xl font-extrabold text-white font-mono">
            {formattedTime}
          </span>
        </div>
        <p className="text-[10px] text-slate-500 mt-1 font-mono">
          {totalTicksReceived > 0 ? `${totalTicksReceived} ticks received` : 'Awaiting feed'}
        </p>
      </div>
    </div>
  );
};
