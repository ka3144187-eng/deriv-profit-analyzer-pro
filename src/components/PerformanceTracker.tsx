/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  Clock,
  History,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  XCircle,
  BarChart2,
  Layers,
  Filter,
  Info,
} from 'lucide-react';
import { CalibrationBucket, ForwardPredictionRecord, SettledContract } from '../types/strategy';
import { formatQuoteExact } from '../analysis/digitExtraction';

interface PerformanceTrackerProps {
  contracts: SettledContract[];
  onClearHistory: () => void;
  onSimulateDemoTrade: () => void;
  isSimulating: boolean;
  canTrade: boolean;
  forwardPredictions?: ForwardPredictionRecord[];
  onClearForwardPredictions?: () => void;
}

type TabType =
  | 'OVERVIEW'
  | 'FORWARD_CALIBRATION'
  | 'BY_SYMBOL'
  | 'BY_CONTRACT'
  | 'BY_BARRIER_DURATION'
  | 'MATCHES_AUDIT'
  | 'LOG';

interface BreakdownRow {
  groupKey: string;
  label: string;
  total: number;
  wins: number;
  losses: number;
  winRate: number;
  totalPayout: number;
  netProfit: number;
  expectedProfit: number;
  maxLossStreak: number;
  ciLower: number;
  ciUpper: number;
  isStatisticallySignificant: boolean; // >= 200
}

export const PerformanceTracker: React.FC<PerformanceTrackerProps> = ({
  contracts,
  onClearHistory,
  onSimulateDemoTrade,
  isSimulating,
  canTrade,
  forwardPredictions = [],
  onClearForwardPredictions,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('OVERVIEW');

  // Filter settled vs pending
  const settledList = useMemo(() => {
    return contracts.filter((c) => c.status !== 'PENDING');
  }, [contracts]);

  const pendingList = useMemo(() => {
    return contracts.filter((c) => c.status === 'PENDING');
  }, [contracts]);

  // Overall performance calculations
  const stats = useMemo(() => {
    const total = settledList.length;
    if (total === 0) {
      return {
        total: 0,
        wins: 0,
        losses: 0,
        winRate: 0,
        totalPayout: 0,
        totalStaked: 0,
        netProfit: 0,
        expectedNetProfit: 0,
        expectedVsActualDiff: 0,
        maxDrawdown: 0,
        maxConsecutiveLosses: 0,
        profitFactor: 0,
        avgPayout: 0,
        ciLower: 0,
        ciUpper: 0,
        isSufficientSample: false,
      };
    }

    const wins = settledList.filter((c) => c.status === 'WON').length;
    const losses = settledList.filter((c) => c.status === 'LOST').length;
    const winRate = Math.round((wins / total) * 1000) / 10;
    const totalPayout =
      Math.round(
        settledList.reduce((acc, c) => acc + (c.status === 'WON' ? c.payout : 0), 0) * 100
      ) / 100;
    const totalStaked =
      Math.round(settledList.reduce((acc, c) => acc + c.stake, 0) * 100) / 100;
    const netProfit = Math.round(settledList.reduce((acc, c) => acc + c.profit, 0) * 100) / 100;

    // Expected net profit using stored contract EV (or fallback to payout * estProb - stake)
    const expectedNetProfit =
      Math.round(
        settledList.reduce((acc, c) => {
          if (c.expectedValue !== undefined) return acc + c.expectedValue;
          const pEst =
            c.estimatedProbability !== undefined
              ? c.estimatedProbability / 100
              : c.payout > 0
              ? c.stake / c.payout
              : 0.5;
          return acc + (pEst * c.payout - c.stake);
        }, 0) * 100
      ) / 100;
    const expectedVsActualDiff = Math.round((netProfit - expectedNetProfit) * 100) / 100;
    const avgPayout =
      Math.round((settledList.reduce((acc, c) => acc + c.payout, 0) / total) * 100) / 100;

    // 95% Wilson Score Interval
    const p = wins / total;
    const z = 1.96;
    const denom = 1 + (z * z) / total;
    const center = (p + (z * z) / (2 * total)) / denom;
    const margin = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denom;
    const ciLower = Math.max(0, Math.round((center - margin) * 1000) / 10);
    const ciUpper = Math.min(100, Math.round((center + margin) * 1000) / 10);

    let peak = 0;
    let equity = 0;
    let maxDrawdown = 0;
    let currLosses = 0;
    let maxLosses = 0;
    let grossWin = 0;
    let grossLoss = 0;

    const sorted = [...settledList].sort((a, b) => (a.settledAt ?? 0) - (b.settledAt ?? 0));
    sorted.forEach((c) => {
      equity += c.profit;
      if (equity > peak) peak = equity;
      const dd = peak - equity;
      if (dd > maxDrawdown) maxDrawdown = dd;

      if (c.status === 'LOST') {
        currLosses++;
        if (currLosses > maxLosses) maxLosses = currLosses;
        grossLoss += Math.abs(c.profit);
      } else {
        currLosses = 0;
        grossWin += c.profit;
      }
    });

    const profitFactor = grossLoss > 0 ? Math.round((grossWin / grossLoss) * 100) / 100 : grossWin > 0 ? 999 : 0;

    return {
      total,
      wins,
      losses,
      winRate,
      totalPayout,
      totalStaked,
      netProfit,
      expectedNetProfit,
      expectedVsActualDiff,
      maxDrawdown: Math.round(maxDrawdown * 100) / 100,
      maxConsecutiveLosses: maxLosses,
      profitFactor,
      avgPayout,
      ciLower,
      ciUpper,
      isSufficientSample: total >= 200,
    };
  }, [settledList]);

  // Helper function to build group breakdown
  const buildBreakdown = (getKey: (c: SettledContract) => string, getLabel: (c: SettledContract) => string): BreakdownRow[] => {
    const map = new Map<string, { label: string; contracts: SettledContract[] }>();

    settledList.forEach((c) => {
      const key = getKey(c);
      if (!map.has(key)) {
        map.set(key, { label: getLabel(c), contracts: [] });
      }
      map.get(key)!.contracts.push(c);
    });

    const rows: BreakdownRow[] = [];
    map.forEach(({ label, contracts: grp }, groupKey) => {
      const total = grp.length;
      const wins = grp.filter((c) => c.status === 'WON').length;
      const losses = grp.filter((c) => c.status === 'LOST').length;
      const winRate = Math.round((wins / total) * 1000) / 10;
      const totalPayout =
        Math.round(
          grp.reduce((acc, c) => acc + (c.status === 'WON' ? c.payout : 0), 0) * 100
        ) / 100;
      const netProfit = Math.round(grp.reduce((acc, c) => acc + c.profit, 0) * 100) / 100;
      const expectedProfit =
        Math.round(
          grp.reduce((acc, c) => {
            if (c.expectedValue !== undefined) return acc + c.expectedValue;
            const pEst =
              c.estimatedProbability !== undefined
                ? c.estimatedProbability / 100
                : c.payout > 0
                ? c.stake / c.payout
                : 0.5;
            return acc + (pEst * c.payout - c.stake);
          }, 0) * 100
        ) / 100;

      let currL = 0;
      let maxL = 0;
      const ordered = [...grp].sort((a, b) => (a.settledAt ?? 0) - (b.settledAt ?? 0));
      for (const c of ordered) {
        if (c.status === 'LOST') {
          currL++;
          if (currL > maxL) maxL = currL;
        } else {
          currL = 0;
        }
      }

      const p = wins / total;
      const z = 1.96;
      const denom = 1 + (z * z) / total;
      const center = (p + (z * z) / (2 * total)) / denom;
      const margin = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denom;

      rows.push({
        groupKey,
        label,
        total,
        wins,
        losses,
        winRate,
        totalPayout,
        netProfit,
        expectedProfit,
        maxLossStreak: maxL,
        ciLower: Math.max(0, Math.round((center - margin) * 1000) / 10),
        ciUpper: Math.min(100, Math.round((center + margin) * 1000) / 10),
        isStatisticallySignificant: total >= 200,
      });
    });

    // Sort by total trades descending
    return rows.sort((a, b) => b.total - a.total);
  };

  // Performance Breakdowns
  const bySymbolRows = useMemo(() => {
    return buildBreakdown(
      (c) => c.marketSymbol,
      (c) => `${c.marketName || c.marketSymbol} (${c.marketSymbol})`
    );
  }, [settledList]);

  const byContractRows = useMemo(() => {
    return buildBreakdown(
      (c) => c.contractType,
      (c) => c.contractType
    );
  }, [settledList]);

  const byBarrierDurationRows = useMemo(() => {
    return buildBreakdown(
      (c) =>
        `${c.contractType}_${c.barrierString ?? c.targetOrBarrier ?? 'none'}_${c.durationTicks}${c.durationUnit ?? 't'}`,
      (c) =>
        `${c.contractType} ${
          c.barrierString
            ? `[${c.barrierString}${c.barrier2String ? `/${c.barrier2String}` : ''}]`
            : c.targetOrBarrier !== null && c.targetOrBarrier !== undefined
            ? `[${c.targetOrBarrier}]`
            : ''
        } · ${c.durationTicks}${c.durationUnit ?? 't'}`
    );
  }, [settledList]);

  // Dedicated Matches (DIGITMATCH) market-by-market audit
  const matchesAudit = useMemo(() => {
    const matchesContracts = settledList.filter(
      (c) => c.contractType.toUpperCase() === 'DIGITMATCH'
    );
    const total = matchesContracts.length;
    const wins = matchesContracts.filter((c) => c.status === 'WON').length;
    const losses = total - wins;
    const winRate = total > 0 ? Math.round((wins / total) * 1000) / 10 : 0;
    const netProfit = Math.round(matchesContracts.reduce((a, c) => a + c.profit, 0) * 100) / 100;
    const avgPayout =
      total > 0
        ? Math.round((matchesContracts.reduce((a, c) => a + c.payout, 0) / total) * 100) / 100
        : 0;
    const barrierVerifiedCount = matchesContracts.filter(
      (c) =>
        c.barrierAccurate !== false &&
        (c.proposalBarrier === undefined || c.proposalBarrier === String(c.targetOrBarrier))
    ).length;
    const barrierAccuracyPct =
      total > 0 ? Math.round((barrierVerifiedCount / total) * 1000) / 10 : 100;

    let maxLossStreak = 0;
    let currentLossStreak = 0;
    const sorted = [...matchesContracts].sort((a, b) => (a.settledAt ?? 0) - (b.settledAt ?? 0));
    for (const c of sorted) {
      if (c.status === 'LOST') {
        currentLossStreak++;
        if (currentLossStreak > maxLossStreak) maxLossStreak = currentLossStreak;
      } else {
        currentLossStreak = 0;
      }
    }

    const byMarketMap = new Map<string, SettledContract[]>();
    for (const c of sorted) {
      const list = byMarketMap.get(c.marketSymbol) ?? [];
      list.push(c);
      byMarketMap.set(c.marketSymbol, list);
    }

    const byMarket = Array.from(byMarketMap.entries()).map(([symbol, list]) => {
      const mTotal = list.length;
      const mWins = list.filter((x) => x.status === 'WON').length;
      const mNet = Math.round(list.reduce((a, x) => a + x.profit, 0) * 100) / 100;
      const mAvgPayout = Math.round((list.reduce((a, x) => a + x.payout, 0) / mTotal) * 100) / 100;
      const mBarrierOk = list.filter((x) => x.barrierAccurate !== false).length;
      let mStreak = 0;
      let mMaxStreak = 0;
      for (const x of list) {
        if (x.status === 'LOST') {
          mStreak++;
          if (mStreak > mMaxStreak) mMaxStreak = mStreak;
        } else {
          mStreak = 0;
        }
      }
      return {
        symbol,
        name: list[0]?.marketName || symbol,
        total: mTotal,
        wins: mWins,
        losses: mTotal - mWins,
        winRate: Math.round((mWins / mTotal) * 1000) / 10,
        netProfit: mNet,
        avgPayout: mAvgPayout,
        barrierAccuracyPct: Math.round((mBarrierOk / mTotal) * 1000) / 10,
        maxLossStreak: mMaxStreak,
        currentLossStreak: mStreak,
      };
    });

    return {
      total,
      wins,
      losses,
      winRate,
      netProfit,
      avgPayout,
      barrierAccuracyPct,
      maxLossStreak,
      currentLossStreak,
      byMarket,
      recentContracts: matchesContracts.slice(0, 25),
    };
  }, [settledList]);

  // Live Forward Prediction & Probability Calibration metrics
  const forwardStats = useMemo(() => {
    const settled = forwardPredictions.filter((f) => f.status !== 'PENDING');
    const pending = forwardPredictions.filter((f) => f.status === 'PENDING');
    const total = settled.length;
    const wins = settled.filter((f) => f.status === 'WON').length;
    const losses = total - wins;
    const winRate = total > 0 ? Math.round((wins / total) * 1000) / 10 : 0;

    let currentLossStreak = 0;
    let maxLossStreak = 0;
    const ordered = [...settled].sort((a, b) => (a.settledAt ?? 0) - (b.settledAt ?? 0));
    for (const item of ordered) {
      if (item.status === 'LOST') {
        currentLossStreak++;
        if (currentLossStreak > maxLossStreak) maxLossStreak = currentLossStreak;
      } else {
        currentLossStreak = 0;
      }
    }

    let brierSum = 0;
    let baselineBrierSum = 0;
    let meanPredSum = 0;
    for (const item of settled) {
      const p = Math.max(0, Math.min(1, item.estimatedProbability / 100));
      const y = item.status === 'WON' ? 1 : 0;
      brierSum += (p - y) * (p - y);
      const pBase =
        item.breakEvenProbability > 0
          ? Math.max(0.01, Math.min(0.99, item.breakEvenProbability / 100))
          : 0.5;
      baselineBrierSum += (pBase - y) * (pBase - y);
      meanPredSum += item.estimatedProbability;
    }
    const brierScore = total > 0 ? Math.round((brierSum / total) * 10000) / 10000 : 0;
    const baselineBrier = total > 0 ? Math.round((baselineBrierSum / total) * 10000) / 10000 : 0;
    const meanPredictedPct = total > 0 ? Math.round((meanPredSum / total) * 10) / 10 : 0;

    const bucketDefs = [
      { label: '<20%', min: 0, max: 20 },
      { label: '20-40%', min: 20, max: 40 },
      { label: '40-60%', min: 40, max: 60 },
      { label: '60-80%', min: 60, max: 80 },
      { label: '>80%', min: 80, max: 101 },
    ];
    const calibrationBuckets: CalibrationBucket[] = bucketDefs.map((b) => {
      const grp = settled.filter(
        (x) => x.estimatedProbability >= b.min && x.estimatedProbability < b.max
      );
      const count = grp.length;
      const gWins = grp.filter((x) => x.status === 'WON').length;
      const avgPredictedPct =
        count > 0
          ? Math.round((grp.reduce((a, x) => a + x.estimatedProbability, 0) / count) * 10) / 10
          : 0;
      const actualWinPct = count > 0 ? Math.round((gWins / count) * 1000) / 10 : 0;
      return {
        label: b.label,
        rangeMin: b.min,
        rangeMax: b.max,
        count,
        wins: gWins,
        avgPredictedPct,
        actualWinPct,
        calibrationGapPct: count > 0 ? Math.round((actualWinPct - avgPredictedPct) * 10) / 10 : 0,
      };
    });

    const groupForward = (keyFn: (r: ForwardPredictionRecord) => string) => {
      const m = new Map<string, ForwardPredictionRecord[]>();
      for (const r of settled) {
        const k = keyFn(r);
        const list = m.get(k) ?? [];
        list.push(r);
        m.set(k, list);
      }
      return Array.from(m.entries())
        .map(([key, list]) => {
          const w = list.filter((x) => x.status === 'WON').length;
          return {
            key,
            total: list.length,
            wins: w,
            losses: list.length - w,
            winRate: Math.round((w / list.length) * 1000) / 10,
            meanPredPct:
              Math.round(
                (list.reduce((a, x) => a + x.estimatedProbability, 0) / list.length) * 10
              ) / 10,
          };
        })
        .sort((a, b) => b.total - a.total);
    };

    return {
      total,
      pendingCount: pending.length,
      wins,
      losses,
      winRate,
      currentLossStreak,
      maxLossStreak,
      brierScore,
      baselineBrier,
      meanPredictedPct,
      calibrationBuckets,
      byMarket: groupForward((r) => r.marketSymbol),
      byContract: groupForward((r) => r.contractType),
      recent: forwardPredictions.slice(0, 30),
    };
  }, [forwardPredictions]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl mt-6">
      {/* Header Bar with Allan Kibet Signature Identity */}
      <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 font-bold">
              Exact Outcome Verification Engine
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-800/80 text-emerald-300">
              200-Observation Significance Rule
            </span>
          </div>
          <h3 className="text-lg sm:text-xl font-black text-white tracking-tight flex items-center gap-2 font-mono">
            <Activity className="w-5 h-5 text-emerald-400" />
            <span>Actual Performance & Verification Ledger</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Strict outcome tracking on genuine live ticks. Never marks contracts as won until final exit tick settlement.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onSimulateDemoTrade}
            disabled={!canTrade || isSimulating}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono text-xs font-bold transition-all ${
              canTrade && !isSimulating
                ? 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 shadow-[0_0_15px_rgba(16,185,129,0.3)]'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>SIMULATE TRADE ($1)</span>
          </button>

          {contracts.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 font-mono text-xs transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Metrics Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-6 divide-x divide-y sm:divide-y-0 divide-slate-800 border-b border-slate-800 bg-slate-950/70 font-mono text-center">
        <div className="p-3">
          <span className="text-[10px] text-slate-500 block uppercase">Settled Trades</span>
          <span className="text-base font-bold text-white">{stats.total}</span>
          <span className="text-[10px] text-amber-400/80 block mt-0.5">
            ({pendingList.length} pending)
          </span>
        </div>

        <div className="p-3">
          <span className="text-[10px] text-slate-500 block uppercase">Win Rate (95% CI)</span>
          <span
            className={`text-base font-bold ${
              stats.winRate >= 52
                ? 'text-emerald-400'
                : stats.winRate < 48 && stats.total > 0
                ? 'text-rose-400'
                : 'text-slate-300'
            }`}
          >
            {stats.total > 0 ? `${stats.winRate.toFixed(1)}%` : '--'}
          </span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            [{stats.ciLower}%, {stats.ciUpper}%]
          </span>
        </div>

        <div className="p-3">
          <span className="text-[10px] text-slate-500 block uppercase">Net Profit / Loss</span>
          <span
            className={`text-base font-bold ${
              stats.netProfit > 0
                ? 'text-emerald-400'
                : stats.netProfit < 0
                ? 'text-rose-400'
                : 'text-slate-300'
            }`}
          >
            {stats.netProfit >= 0 ? `+$${stats.netProfit.toFixed(2)}` : `-$${Math.abs(stats.netProfit).toFixed(2)}`}
          </span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            {stats.wins}W / {stats.losses}L
          </span>
        </div>

        <div className="p-3">
          <span className="text-[10px] text-slate-500 block uppercase">Expected vs Actual</span>
          <span
            className={`text-base font-bold ${
              stats.expectedVsActualDiff >= 0 ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {stats.expectedVsActualDiff >= 0 ? '+' : ''}${stats.expectedVsActualDiff.toFixed(2)}
          </span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            Exp: ${stats.expectedNetProfit.toFixed(2)}
          </span>
        </div>

        <div className="p-3">
          <span className="text-[10px] text-slate-500 block uppercase">Max Loss Streak</span>
          <span
            className={`text-base font-bold ${
              stats.maxConsecutiveLosses >= 3 ? 'text-rose-400' : 'text-slate-300'
            }`}
          >
            {stats.maxConsecutiveLosses} in a row
          </span>
          <span className="text-[10px] text-slate-500 block mt-0.5">Anti-Martingale Rule</span>
        </div>

        <div className="p-3">
          <span className="text-[10px] text-slate-500 block uppercase">Sample Significance</span>
          <span
            className={`text-xs font-bold px-1.5 py-0.5 rounded inline-block mt-1 ${
              stats.isSufficientSample
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
            }`}
          >
            {stats.isSufficientSample ? 'ROBUST (≥200)' : `${stats.total}/200 OBS`}
          </span>
          <span className="text-[9px] text-slate-500 block mt-1">
            {stats.isSufficientSample ? 'Statistically Sound' : 'Preliminary Phase'}
          </span>
        </div>
      </div>

      {/* 200-Observation Statistical Notice */}
      <div className="p-3 bg-slate-950/90 border-b border-slate-800 flex items-start gap-2.5 text-xs text-slate-400">
        <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed font-sans">
          <strong className="text-amber-300">Statistical Significance Threshold:</strong> Per quantitative research
          standards, at least <strong className="text-white">200 demo observations</strong> per contract configuration are
          required before treating observed win rates or P&amp;L as statistically reliable. Until 200 trades are completed,
          results are marked preliminary and wide binomial confidence intervals apply.
        </p>
      </div>

      {/* Breakdown Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-3 bg-slate-950 border-b border-slate-800 text-xs font-mono">
        <button
          type="button"
          onClick={() => setActiveTab('OVERVIEW')}
          className={`px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition ${
            activeTab === 'OVERVIEW'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Overview &amp; Drawdown
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('FORWARD_CALIBRATION')}
          className={`px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition ${
            activeTab === 'FORWARD_CALIBRATION'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Live Accuracy &amp; Calibration ({forwardStats.total})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('BY_SYMBOL')}
          className={`px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition ${
            activeTab === 'BY_SYMBOL'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          By Symbol ({bySymbolRows.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('BY_CONTRACT')}
          className={`px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition ${
            activeTab === 'BY_CONTRACT'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          By Contract Type ({byContractRows.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('BY_BARRIER_DURATION')}
          className={`px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition ${
            activeTab === 'BY_BARRIER_DURATION'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          By Barrier &amp; Duration ({byBarrierDurationRows.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('MATCHES_AUDIT')}
          className={`px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition ${
            activeTab === 'MATCHES_AUDIT'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Matches Accuracy ({matchesAudit.total})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('LOG')}
          className={`px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition ${
            activeTab === 'LOG'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Trade Log ({contracts.length})
        </button>
      </div>

      {/* Tab Contents */}
      <div className="p-4">
        {/* TAB 1: OVERVIEW & DRAWDOWN */}
        {activeTab === 'OVERVIEW' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono tabular-nums">
              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800">
                <span className="text-[11px] text-slate-400 uppercase">Total Settled Payout</span>
                <div className="text-xl font-black text-amber-300 mt-1">
                  ${stats.totalPayout.toFixed(2)}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Staked: ${stats.totalStaked.toFixed(2)}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800">
                <span className="text-[11px] text-slate-400 uppercase">Profit Factor</span>
                <div className="text-xl font-black text-white mt-1">
                  {stats.profitFactor > 0 ? stats.profitFactor.toFixed(2) : '--'}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">Gross Win / Gross Loss</div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800">
                <span className="text-[11px] text-slate-400 uppercase">Avg Quoted Payout</span>
                <div className="text-xl font-black text-cyan-300 mt-1">
                  {stats.avgPayout > 0 ? `$${stats.avgPayout.toFixed(2)}` : '--'}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">Mean payout per contract</div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800">
                <span className="text-[11px] text-slate-400 uppercase">Max Drawdown</span>
                <div className="text-xl font-black text-rose-300 mt-1">
                  {stats.maxDrawdown > 0 ? `-$${stats.maxDrawdown.toFixed(2)}` : '$0.00'}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">Largest recorded equity drop</div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 col-span-2 sm:col-span-1">
                <span className="text-[11px] text-slate-400 uppercase">95% Win Rate CI</span>
                <div className="text-lg font-black text-emerald-400 mt-1">
                  [{stats.ciLower}%, {stats.ciUpper}%]
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">True statistical band</div>
              </div>
            </div>

            {contracts.length === 0 && (
              <div className="p-8 text-center text-slate-500 text-xs font-mono rounded-lg border border-slate-800 bg-slate-950/40">
                No demo trades recorded yet. Click &quot;SIMULATE TRADE ($1)&quot; above to simulate the current authoritative recommendation against genuine live ticks.
              </div>
            )}
          </div>
        )}

        {/* TAB 1B: LIVE FORWARD PREDICTION ACCURACY & PROBABILITY CALIBRATION */}
        {activeTab === 'FORWARD_CALIBRATION' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                Every validated prediction is recorded automatically before subsequent live ticks arrive and settled against exact Deriv tick quotes. Historical &amp; forward accuracy do not guarantee future accuracy.
              </p>
              {forwardPredictions.length > 0 && onClearForwardPredictions && (
                <button
                  type="button"
                  onClick={onClearForwardPredictions}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Clear Log</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 font-mono tabular-nums text-center">
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Settled</span>
                <span className="text-base font-bold text-white">{forwardStats.total}</span>
                <span className="text-[10px] text-amber-300 block">
                  {forwardStats.pendingCount} pending
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Wins / Losses</span>
                <span className="text-base font-bold text-white">
                  {forwardStats.wins}W / {forwardStats.losses}L
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Forward Win %</span>
                <span className="text-base font-bold text-emerald-400">
                  {forwardStats.total > 0 ? `${forwardStats.winRate.toFixed(1)}%` : '--'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Pred vs Actual</span>
                <span className="text-sm font-bold text-sky-300">
                  {forwardStats.total > 0
                    ? `${forwardStats.meanPredictedPct.toFixed(1)}% / ${forwardStats.winRate.toFixed(1)}%`
                    : '--'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Brier Score</span>
                <span className="text-sm font-bold text-white">
                  {forwardStats.total > 0 ? forwardStats.brierScore.toFixed(4) : '--'}
                </span>
                <span className="text-[10px] text-slate-500 block">
                  Base: {forwardStats.total > 0 ? forwardStats.baselineBrier.toFixed(4) : '--'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Loss Streak</span>
                <span className="text-sm font-bold text-rose-400">
                  {forwardStats.currentLossStreak} (Max {forwardStats.maxLossStreak})
                </span>
              </div>
            </div>

            {/* Calibration Reliability Buckets */}
            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800">
                  <tr>
                    <th className="p-2.5">Predicted Prob Bucket</th>
                    <th className="p-2.5 text-right">Predictions</th>
                    <th className="p-2.5 text-right">Wins</th>
                    <th className="p-2.5 text-right">Mean Predicted %</th>
                    <th className="p-2.5 text-right">Actual Win %</th>
                    <th className="p-2.5 text-right">Calibration Gap</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                  {forwardStats.calibrationBuckets.map((b) => (
                    <tr key={b.label} className="hover:bg-slate-800/40">
                      <td className="p-2.5 font-bold text-white">{b.label}</td>
                      <td className="p-2.5 text-right text-slate-300">{b.count}</td>
                      <td className="p-2.5 text-right text-slate-300">{b.wins}</td>
                      <td className="p-2.5 text-right text-sky-300">
                        {b.count > 0 ? `${b.avgPredictedPct.toFixed(1)}%` : '--'}
                      </td>
                      <td className="p-2.5 text-right text-emerald-400 font-bold">
                        {b.count > 0 ? `${b.actualWinPct.toFixed(1)}%` : '--'}
                      </td>
                      <td
                        className={`p-2.5 text-right font-bold ${
                          b.calibrationGapPct >= 0 ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {b.count > 0
                          ? `${b.calibrationGapPct >= 0 ? '+' : ''}${b.calibrationGapPct.toFixed(1)}%`
                          : '--'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Breakdown by Market & Contract Type */}
            {(forwardStats.byMarket.length > 0 || forwardStats.byContract.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800">
                      <tr>
                        <th className="p-2">Market</th>
                        <th className="p-2 text-right">Count</th>
                        <th className="p-2 text-right">W / L</th>
                        <th className="p-2 text-right">Win %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                      {forwardStats.byMarket.map((m) => (
                        <tr key={m.key}>
                          <td className="p-2 font-bold text-white">{m.key}</td>
                          <td className="p-2 text-right text-slate-300">{m.total}</td>
                          <td className="p-2 text-right text-slate-300">
                            {m.wins}/{m.losses}
                          </td>
                          <td className="p-2 text-right text-emerald-400 font-bold">
                            {m.winRate.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800">
                      <tr>
                        <th className="p-2">Contract Type</th>
                        <th className="p-2 text-right">Count</th>
                        <th className="p-2 text-right">W / L</th>
                        <th className="p-2 text-right">Win %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                      {forwardStats.byContract.map((c) => (
                        <tr key={c.key}>
                          <td className="p-2 font-bold text-white">{c.key}</td>
                          <td className="p-2 text-right text-slate-300">{c.total}</td>
                          <td className="p-2 text-right text-slate-300">
                            {c.wins}/{c.losses}
                          </td>
                          <td className="p-2 text-right text-emerald-400 font-bold">
                            {c.winRate.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Recent Forward Predictions */}
            {forwardStats.recent.length > 0 ? (
              <div className="overflow-x-auto max-h-64 overflow-y-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800 sticky top-0">
                    <tr>
                      <th className="p-2.5">Time</th>
                      <th className="p-2.5">Market</th>
                      <th className="p-2.5">Contract</th>
                      <th className="p-2.5">Prediction</th>
                      <th className="p-2.5 text-right">Est. Prob</th>
                      <th className="p-2.5">Entry &rarr; Exit</th>
                      <th className="p-2.5 text-right">Outcome</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                    {forwardStats.recent.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-800/40">
                        <td className="p-2.5 text-slate-400">
                          {new Date(r.createdAt).toLocaleTimeString()}
                        </td>
                        <td className="p-2.5 font-bold text-white">{r.marketSymbol}</td>
                        <td className="p-2.5 text-sky-300">{r.contractType}</td>
                        <td className="p-2.5 font-bold text-slate-200">{r.predictionValue}</td>
                        <td className="p-2.5 text-right text-slate-300">
                          {r.estimatedProbability.toFixed(1)}%
                        </td>
                        <td className="p-2.5 text-slate-300">
                          {formatQuoteExact(r.entryPrice, r.pipSize)}
                          {r.exitPrice !== undefined
                            ? ` → ${formatQuoteExact(r.exitPrice, r.pipSize)} [${r.exitDigit ?? '-'}]`
                            : ` (${r.ticksRemaining}t left)`}
                        </td>
                        <td className="p-2.5 text-right font-bold">
                          {r.status === 'WON' ? (
                            <span className="text-emerald-400">WON</span>
                          ) : r.status === 'LOST' ? (
                            <span className="text-rose-400">LOST</span>
                          ) : (
                            <span className="text-amber-300">PENDING</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-6 text-center text-slate-500 text-xs font-mono rounded-lg border border-slate-800 bg-slate-950/40">
                No forward validated predictions recorded yet. Validated ACTIVE predictions are automatically logged before subsequent live ticks settle them.
              </div>
            )}
          </div>
        )}

        {/* TAB 2: BY SYMBOL */}
        {activeTab === 'BY_SYMBOL' && (
          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800">
                <tr>
                  <th className="p-2.5">Symbol</th>
                  <th className="p-2.5 text-right">Trades</th>
                  <th className="p-2.5 text-right">Win Rate</th>
                  <th className="p-2.5 text-right">Total Payout</th>
                  <th className="p-2.5 text-right">Exp. Profit</th>
                  <th className="p-2.5 text-right">Net Profit</th>
                  <th className="p-2.5 text-right">Max Streak</th>
                  <th className="p-2.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                {bySymbolRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500">
                      No settled trades by symbol yet.
                    </td>
                  </tr>
                ) : (
                  bySymbolRows.map((r) => (
                    <tr key={r.groupKey} className="hover:bg-slate-800/40 transition">
                      <td className="p-2.5 text-white font-bold">{r.label}</td>
                      <td className="p-2.5 text-right text-slate-300 font-bold">{r.total}</td>
                      <td className="p-2.5 text-right text-emerald-400 font-bold">
                        {r.winRate.toFixed(1)}%
                      </td>
                      <td className="p-2.5 text-right text-amber-300 font-bold">
                        ${r.totalPayout.toFixed(2)}
                      </td>
                      <td className="p-2.5 text-right text-cyan-300">
                        {r.expectedProfit >= 0 ? `+$${r.expectedProfit.toFixed(2)}` : `-$${Math.abs(r.expectedProfit).toFixed(2)}`}
                      </td>
                      <td
                        className={`p-2.5 text-right font-bold ${
                          r.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {r.netProfit >= 0 ? `+$${r.netProfit.toFixed(2)}` : `-$${Math.abs(r.netProfit).toFixed(2)}`}
                      </td>
                      <td className="p-2.5 text-right text-rose-300">{r.maxLossStreak}L</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`text-[9px] px-2 py-0.5 rounded font-bold ${
                            r.isStatisticallySignificant
                              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          {r.isStatisticallySignificant ? 'ROBUST (≥200)' : `PRELIM (${r.total}/200)`}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: BY CONTRACT TYPE */}
        {activeTab === 'BY_CONTRACT' && (
          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800">
                <tr>
                  <th className="p-2.5">Contract Type</th>
                  <th className="p-2.5 text-right">Trades</th>
                  <th className="p-2.5 text-right">Win Rate</th>
                  <th className="p-2.5 text-right">Total Payout</th>
                  <th className="p-2.5 text-right">Exp. Profit</th>
                  <th className="p-2.5 text-right">Net Profit</th>
                  <th className="p-2.5 text-right">Max Streak</th>
                  <th className="p-2.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                {byContractRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500">
                      No settled trades by contract type yet.
                    </td>
                  </tr>
                ) : (
                  byContractRows.map((r) => (
                    <tr key={r.groupKey} className="hover:bg-slate-800/40 transition">
                      <td className="p-2.5 text-white font-bold">{r.label}</td>
                      <td className="p-2.5 text-right text-slate-300 font-bold">{r.total}</td>
                      <td className="p-2.5 text-right text-emerald-400 font-bold">
                        {r.winRate.toFixed(1)}%
                      </td>
                      <td className="p-2.5 text-right text-amber-300 font-bold">
                        ${r.totalPayout.toFixed(2)}
                      </td>
                      <td className="p-2.5 text-right text-cyan-300">
                        {r.expectedProfit >= 0 ? `+$${r.expectedProfit.toFixed(2)}` : `-$${Math.abs(r.expectedProfit).toFixed(2)}`}
                      </td>
                      <td
                        className={`p-2.5 text-right font-bold ${
                          r.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {r.netProfit >= 0 ? `+$${r.netProfit.toFixed(2)}` : `-$${Math.abs(r.netProfit).toFixed(2)}`}
                      </td>
                      <td className="p-2.5 text-right text-rose-300">{r.maxLossStreak}L</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`text-[9px] px-2 py-0.5 rounded font-bold ${
                            r.isStatisticallySignificant
                              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          {r.isStatisticallySignificant ? 'ROBUST (≥200)' : `PRELIM (${r.total}/200)`}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4: BY BARRIER & DURATION */}
        {activeTab === 'BY_BARRIER_DURATION' && (
          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800">
                <tr>
                  <th className="p-2.5">Configuration (Barrier &amp; Duration)</th>
                  <th className="p-2.5 text-right">Trades</th>
                  <th className="p-2.5 text-right">Win Rate</th>
                  <th className="p-2.5 text-right">Total Payout</th>
                  <th className="p-2.5 text-right">Exp. Profit</th>
                  <th className="p-2.5 text-right">Net Profit</th>
                  <th className="p-2.5 text-right">Max Streak</th>
                  <th className="p-2.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                {byBarrierDurationRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500">
                      No settled trades by barrier and duration yet.
                    </td>
                  </tr>
                ) : (
                  byBarrierDurationRows.map((r) => (
                    <tr key={r.groupKey} className="hover:bg-slate-800/40 transition">
                      <td className="p-2.5 text-white font-bold">{r.label}</td>
                      <td className="p-2.5 text-right text-slate-300 font-bold">{r.total}</td>
                      <td className="p-2.5 text-right text-emerald-400 font-bold">
                        {r.winRate.toFixed(1)}%
                      </td>
                      <td className="p-2.5 text-right text-amber-300 font-bold">
                        ${r.totalPayout.toFixed(2)}
                      </td>
                      <td className="p-2.5 text-right text-cyan-300">
                        {r.expectedProfit >= 0 ? `+$${r.expectedProfit.toFixed(2)}` : `-$${Math.abs(r.expectedProfit).toFixed(2)}`}
                      </td>
                      <td
                        className={`p-2.5 text-right font-bold ${
                          r.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {r.netProfit >= 0 ? `+$${r.netProfit.toFixed(2)}` : `-$${Math.abs(r.netProfit).toFixed(2)}`}
                      </td>
                      <td className="p-2.5 text-right text-rose-300">{r.maxLossStreak}L</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`text-[9px] px-2 py-0.5 rounded font-bold ${
                            r.isStatisticallySignificant
                              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          {r.isStatisticallySignificant ? 'ROBUST (≥200)' : `PRELIM (${r.total}/200)`}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4B: MATCHES ACCURACY & BARRIER AUDIT */}
        {activeTab === 'MATCHES_AUDIT' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 font-mono text-center">
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Matches Trades</span>
                <span className="text-base font-bold text-white">{matchesAudit.total}</span>
                <span className="text-[10px] text-slate-400 block">
                  {matchesAudit.wins}W / {matchesAudit.losses}L
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Win Rate</span>
                <span className="text-base font-bold text-emerald-400">
                  {matchesAudit.total > 0 ? `${matchesAudit.winRate.toFixed(1)}%` : '--'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Net P&amp;L</span>
                <span
                  className={`text-base font-bold ${
                    matchesAudit.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {matchesAudit.netProfit >= 0 ? '+' : '-'}${Math.abs(matchesAudit.netProfit).toFixed(2)}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Avg Payout</span>
                <span className="text-base font-bold text-amber-300">
                  {matchesAudit.total > 0 ? `$${matchesAudit.avgPayout.toFixed(2)}` : '--'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Barrier Accuracy</span>
                <span className="text-base font-bold text-sky-300">
                  {matchesAudit.barrierAccuracyPct.toFixed(1)}%
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
                <span className="text-[10px] text-slate-500 block uppercase">Loss Streak</span>
                <span className="text-base font-bold text-rose-400">
                  {matchesAudit.currentLossStreak} (Max {matchesAudit.maxLossStreak})
                </span>
              </div>
            </div>

            {matchesAudit.byMarket.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800">
                    <tr>
                      <th className="p-2.5">Volatility Market</th>
                      <th className="p-2.5 text-right">Trades</th>
                      <th className="p-2.5 text-right">Correct / Wrong</th>
                      <th className="p-2.5 text-right">Win Rate</th>
                      <th className="p-2.5 text-right">Avg Payout</th>
                      <th className="p-2.5 text-right">Barrier Acc.</th>
                      <th className="p-2.5 text-right">Max Streak</th>
                      <th className="p-2.5 text-right">Net P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                    {matchesAudit.byMarket.map((m) => (
                      <tr key={m.symbol} className="hover:bg-slate-800/40">
                        <td className="p-2.5 text-white font-bold">
                          {m.name} ({m.symbol})
                        </td>
                        <td className="p-2.5 text-right text-slate-300">{m.total}</td>
                        <td className="p-2.5 text-right text-slate-300">
                          <span className="text-emerald-400">{m.wins}</span> /{' '}
                          <span className="text-rose-400">{m.losses}</span>
                        </td>
                        <td className="p-2.5 text-right text-emerald-400 font-bold">
                          {m.winRate.toFixed(1)}%
                        </td>
                        <td className="p-2.5 text-right text-amber-300">${m.avgPayout.toFixed(2)}</td>
                        <td className="p-2.5 text-right text-sky-300">{m.barrierAccuracyPct.toFixed(1)}%</td>
                        <td className="p-2.5 text-right text-rose-400">{m.maxLossStreak}</td>
                        <td
                          className={`p-2.5 text-right font-bold ${
                            m.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {m.netProfit >= 0 ? '+' : '-'}${Math.abs(m.netProfit).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {matchesAudit.recentContracts.length > 0 ? (
              <div className="overflow-x-auto max-h-64 overflow-y-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800 sticky top-0">
                    <tr>
                      <th className="p-2.5">Market</th>
                      <th className="p-2.5 text-center">Predicted Digit</th>
                      <th className="p-2.5 text-center">Actual Exit Digit</th>
                      <th className="p-2.5">Exit Quote</th>
                      <th className="p-2.5 text-center">Barrier Check</th>
                      <th className="p-2.5 text-right">Payout</th>
                      <th className="p-2.5 text-center">Outcome</th>
                      <th className="p-2.5 text-right">Net P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                    {matchesAudit.recentContracts.map((c) => {
                      const pred = c.predictedDigit ?? c.targetOrBarrier;
                      const barrierOk =
                        c.barrierAccurate !== false &&
                        (c.proposalBarrier === undefined || c.proposalBarrier === String(pred));
                      return (
                        <tr key={c.id} className="hover:bg-slate-800/40">
                          <td className="p-2.5 font-bold text-white">{c.marketSymbol}</td>
                          <td className="p-2.5 text-center font-bold text-amber-300">
                            {pred ?? '--'}
                          </td>
                          <td className="p-2.5 text-center font-bold text-sky-300">
                            {c.exitLastDigit ?? '--'}
                          </td>
                          <td className="p-2.5 text-slate-300">
                            {c.exitPrice !== undefined
                              ? formatQuoteExact(c.exitPrice, c.pipSize ?? 2)
                              : '--'}
                          </td>
                          <td className="p-2.5 text-center">
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                barrierOk
                                  ? 'bg-emerald-500/20 text-emerald-400'
                                  : 'bg-rose-500/20 text-rose-400'
                              }`}
                            >
                              {barrierOk ? `MATCH (${c.proposalBarrier ?? pred})` : `MISMATCH (${c.proposalBarrier})`}
                            </span>
                          </td>
                          <td className="p-2.5 text-right text-amber-300">${c.payout.toFixed(2)}</td>
                          <td className="p-2.5 text-center">
                            <span
                              className={`font-bold ${
                                c.status === 'WON' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {c.status === 'WON' ? 'CORRECT' : 'WRONG'}
                            </span>
                          </td>
                          <td
                            className={`p-2.5 text-right font-bold ${
                              c.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {c.profit >= 0 ? '+' : '-'}${Math.abs(c.profit).toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-6 text-center text-slate-500 text-xs font-mono rounded-lg border border-slate-800 bg-slate-950/40">
                No settled DIGITMATCH trades logged yet. Matches trades record predicted digit, exact exit digit, barrier accuracy, payout, and streaks per volatility market.
              </div>
            )}
          </div>
        )}

        {/* TAB 5: TRADE LOG */}
        {activeTab === 'LOG' && (
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold text-slate-300 uppercase tracking-wider font-mono">
                Settled &amp; Pending Trades ({contracts.length})
              </span>
              {pendingList.length > 0 && (
                <span className="text-xs font-mono text-amber-300 animate-pulse flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>{pendingList.length} trade awaiting tick completion...</span>
                </span>
              )}
            </div>

            {contracts.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs font-mono rounded-lg border border-slate-800 bg-slate-950/40">
                No demo trades recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-72 overflow-y-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase border-b border-slate-800 sticky top-0">
                    <tr>
                      <th className="p-2.5">Time</th>
                      <th className="p-2.5">Market</th>
                      <th className="p-2.5">Contract</th>
                      <th className="p-2.5">Entry Quote</th>
                      <th className="p-2.5">Exit Quote</th>
                      <th className="p-2.5">Stake</th>
                      <th className="p-2.5">Result</th>
                      <th className="p-2.5 text-right">Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                    {contracts.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="p-2.5 text-slate-400 text-[11px]">
                          {new Date(c.createdAt).toLocaleTimeString()}
                        </td>
                        <td className="p-2.5 font-bold text-white">{c.marketSymbol}</td>
                        <td className="p-2.5">
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">
                            {c.contractType} {c.predictionValue}
                          </span>
                        </td>
                        <td className="p-2.5 text-slate-300">
                          {formatQuoteExact(c.entryPrice, c.pipSize ?? 2)}
                          {c.entryLastDigit !== undefined && (
                            <span className="text-slate-500 ml-1">[{c.entryLastDigit}]</span>
                          )}
                        </td>
                        <td className="p-2.5 text-slate-300">
                          {c.exitPrice !== undefined ? (
                            <>
                              {formatQuoteExact(c.exitPrice, c.pipSize ?? 2)}
                              {c.exitLastDigit !== undefined && (
                                <span className="text-slate-500 ml-1">[{c.exitLastDigit}]</span>
                              )}
                            </>
                          ) : (
                            <span className="text-amber-400">Waiting ({c.ticksRemaining}t)</span>
                          )}
                        </td>
                        <td className="p-2.5 text-slate-400">${c.stake.toFixed(2)}</td>
                        <td className="p-2.5">
                          {c.status === 'WON' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> WON
                            </span>
                          ) : c.status === 'LOST' ? (
                            <span className="inline-flex items-center gap-1 text-rose-400 font-bold">
                              <XCircle className="w-3.5 h-3.5" /> LOST
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-400 font-bold animate-pulse">
                              <Clock className="w-3.5 h-3.5" /> PENDING
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 text-right font-bold">
                          {c.status === 'WON' ? (
                            <span className="text-emerald-400">+${c.profit.toFixed(2)}</span>
                          ) : c.status === 'LOST' ? (
                            <span className="text-rose-400">-${Math.abs(c.profit).toFixed(2)}</span>
                          ) : (
                            <span className="text-slate-500">--</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
