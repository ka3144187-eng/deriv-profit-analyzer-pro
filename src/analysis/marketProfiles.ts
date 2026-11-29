/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SettledContract } from '../types/strategy';

export interface MarketCalibrationProfile {
  symbol: string;
  label: string;
  tickIntervalSeconds: number;
  bayesianPriorStrength: number; // Higher = stronger shrinkage toward theoretical baseline
  minSampleForValidation: number;
  safetyMarginZ: number; // Uncertainty deduction multiplier (e.g. 0.84 = ~80% lower bound)
  regimeDivergenceLimitPct: number; // Max acceptable short- vs long-term distribution drift
  notes: string;
}

const MARKET_CALIBRATION_PROFILES: Record<string, MarketCalibrationProfile> = {
  '1HZ10V': {
    symbol: '1HZ10V',
    label: 'Volatility 10 (1s) Index',
    tickIntervalSeconds: 1,
    bayesianPriorStrength: 75,
    minSampleForValidation: 100,
    safetyMarginZ: 0.9,
    regimeDivergenceLimitPct: 16.0,
    notes: '1-second low-volatility synthetic index; calibrated with stronger Bayesian shrinkage against short-window noise.',
  },
  '1HZ25V': {
    symbol: '1HZ25V',
    label: 'Volatility 25 (1s) Index',
    tickIntervalSeconds: 1,
    bayesianPriorStrength: 75,
    minSampleForValidation: 100,
    safetyMarginZ: 0.9,
    regimeDivergenceLimitPct: 16.5,
    notes: '1-second medium-low volatility synthetic index; requires sustained multi-window agreement.',
  },
  '1HZ50V': {
    symbol: '1HZ50V',
    label: 'Volatility 50 (1s) Index',
    tickIntervalSeconds: 1,
    bayesianPriorStrength: 70,
    minSampleForValidation: 100,
    safetyMarginZ: 0.85,
    regimeDivergenceLimitPct: 17.5,
    notes: '1-second balanced volatility index; validates persistence across short/medium/long windows.',
  },
  '1HZ75V': {
    symbol: '1HZ75V',
    label: 'Volatility 75 (1s) Index',
    tickIntervalSeconds: 1,
    bayesianPriorStrength: 80,
    minSampleForValidation: 120,
    safetyMarginZ: 0.95,
    regimeDivergenceLimitPct: 17.0,
    notes: '1-second high-dispersion synthetic index; stricter uncertainty penalty due to rapid digit variance.',
  },
  '1HZ100V': {
    symbol: '1HZ100V',
    label: 'Volatility 100 (1s) Index',
    tickIntervalSeconds: 1,
    bayesianPriorStrength: 80,
    minSampleForValidation: 120,
    safetyMarginZ: 0.95,
    regimeDivergenceLimitPct: 18.0,
    notes: '1-second highest-volatility continuous index; enforces strict safety margin and regime-shift gating.',
  },
  R_10: {
    symbol: 'R_10',
    label: 'Volatility 10 Index',
    tickIntervalSeconds: 2,
    bayesianPriorStrength: 60,
    minSampleForValidation: 80,
    safetyMarginZ: 0.85,
    regimeDivergenceLimitPct: 17.0,
    notes: '2-second Volatility 10 index; independent digit-distribution calibration.',
  },
  R_25: {
    symbol: 'R_25',
    label: 'Volatility 25 Index',
    tickIntervalSeconds: 2,
    bayesianPriorStrength: 60,
    minSampleForValidation: 80,
    safetyMarginZ: 0.85,
    regimeDivergenceLimitPct: 17.5,
    notes: '2-second Volatility 25 index; independent digit-distribution calibration.',
  },
  R_50: {
    symbol: 'R_50',
    label: 'Volatility 50 Index',
    tickIntervalSeconds: 2,
    bayesianPriorStrength: 65,
    minSampleForValidation: 90,
    safetyMarginZ: 0.85,
    regimeDivergenceLimitPct: 18.0,
    notes: '2-second Volatility 50 index; calibrated for multi-window stability.',
  },
  R_75: {
    symbol: 'R_75',
    label: 'Volatility 75 Index',
    tickIntervalSeconds: 2,
    bayesianPriorStrength: 70,
    minSampleForValidation: 100,
    safetyMarginZ: 0.9,
    regimeDivergenceLimitPct: 18.0,
    notes: '2-second Volatility 75 index; high variance requiring strict out-of-sample verification.',
  },
  R_100: {
    symbol: 'R_100',
    label: 'Volatility 100 Index',
    tickIntervalSeconds: 2,
    bayesianPriorStrength: 70,
    minSampleForValidation: 100,
    safetyMarginZ: 0.9,
    regimeDivergenceLimitPct: 18.5,
    notes: '2-second Volatility 100 index; calibrated against rapid clustering & runs.',
  },
};

export function getMarketCalibrationProfile(symbol: string): MarketCalibrationProfile {
  const key = symbol.toUpperCase();
  if (MARKET_CALIBRATION_PROFILES[key]) {
    return MARKET_CALIBRATION_PROFILES[key];
  }
  const is1s = key.includes('1HZ') || key.includes('1S');
  return {
    symbol: key,
    label: key,
    tickIntervalSeconds: is1s ? 1 : 2,
    bayesianPriorStrength: is1s ? 75 : 65,
    minSampleForValidation: 100,
    safetyMarginZ: 0.9,
    regimeDivergenceLimitPct: 18.0,
    notes: `Independent calibration profile for ${key}.`,
  };
}

export interface MarketBarrierPerformanceRecord {
  marketSymbol: string;
  contractType: string;
  barrierOrTarget: number | null;
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPnL: number;
  totalStake: number;
  averagePayout: number;
  averageEV: number;
  currentLossStreak: number;
  maxLossStreak: number;
  lastUpdated: number;
}

export function computeMarketBarrierPerformance(
  contracts: SettledContract[]
): MarketBarrierPerformanceRecord[] {
  const settled = contracts
    .filter((c) => c.status !== 'PENDING')
    .sort((a, b) => (a.settledAt ?? a.createdAt) - (b.settledAt ?? b.createdAt));

  const map = new Map<string, SettledContract[]>();
  for (const c of settled) {
    const key = `${c.marketSymbol}|${c.contractType}|${c.targetOrBarrier ?? 'none'}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(c);
  }

  const records: MarketBarrierPerformanceRecord[] = [];
  map.forEach((list) => {
    const sample = list[0];
    let wins = 0;
    let losses = 0;
    let netPnL = 0;
    let totalStake = 0;
    let totalPayout = 0;
    let totalEV = 0;
    let currLossStreak = 0;
    let maxLossStreak = 0;

    for (const c of list) {
      totalStake += c.stake;
      totalPayout += c.payout;
      netPnL += c.profit;
      totalEV += c.expectedValue ?? 0;
      if (c.status === 'WON') {
        wins++;
        currLossStreak = 0;
      } else {
        losses++;
        currLossStreak++;
        if (currLossStreak > maxLossStreak) {
          maxLossStreak = currLossStreak;
        }
      }
    }

    const total = list.length;
    records.push({
      marketSymbol: sample.marketSymbol,
      contractType: sample.contractType,
      barrierOrTarget: sample.targetOrBarrier,
      totalTrades: total,
      wins,
      losses,
      winRatePct: total > 0 ? Math.round((wins / total) * 1000) / 10 : 0,
      netPnL: Math.round(netPnL * 100) / 100,
      totalStake: Math.round(totalStake * 100) / 100,
      averagePayout: total > 0 ? Math.round((totalPayout / total) * 100) / 100 : 0,
      averageEV: total > 0 ? Math.round((totalEV / total) * 1000) / 1000 : 0,
      currentLossStreak: currLossStreak,
      maxLossStreak,
      lastUpdated: list[list.length - 1]?.settledAt ?? Date.now(),
    });
  });

  return records.sort((a, b) => b.totalTrades - a.totalTrades);
}
