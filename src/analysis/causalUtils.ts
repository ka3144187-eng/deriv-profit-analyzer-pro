/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { EvidenceStrictness, StrategyParameters } from '../types/strategy';

export function resolveEvidenceRequirements(
  params: Pick<StrategyParameters, 'evidenceStrictness' | 'minEvidenceZ' | 'minExpectedValue' | 'stake'>,
  baseZ: number,
  baseMinSample: number
): {
  minZ: number;
  minSample: number;
  minEV: number;
  strictness: EvidenceStrictness;
} {
  const strictness: EvidenceStrictness = params.evidenceStrictness ?? 'STANDARD';
  const stake = Math.max(0.35, params.stake ?? 1.0);
  const overrideZ = params.minEvidenceZ ?? 0;

  if (strictness === 'CONSERVATIVE') {
    return {
      strictness,
      minZ: Math.max(2.65, baseZ, overrideZ),
      minSample: Math.max(500, baseMinSample),
      minEV: Math.max(0.04, params.minExpectedValue ?? 0.04) * stake,
    };
  }
  if (strictness === 'STRICT') {
    return {
      strictness,
      minZ: Math.max(2.4, baseZ, overrideZ),
      minSample: Math.max(250, baseMinSample),
      minEV: Math.max(0.025, params.minExpectedValue ?? 0.025) * stake,
    };
  }
  return {
    strictness,
    minZ: Math.max(baseZ, overrideZ),
    minSample: baseMinSample,
    minEV: Math.max(0.005, params.minExpectedValue ?? 0.015) * stake,
  };
}

export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

export function twoTailedPValue(rawZ: number): number {
  return Math.max(0.0001, Math.min(1.0, 2 * (1 - normalCdf(Math.abs(rawZ)))));
}

export function wilsonInterval(
  wins: number,
  n: number
): { lower: number; upper: number; moe: number } {
  if (n <= 0) return { lower: 0, upper: 100, moe: 50 };
  const p = wins / n;
  const z = 1.96;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const margin =
    (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  const lower = Math.max(0, Math.round((center - margin) * 1000) / 10);
  const upper = Math.min(100, Math.round((center + margin) * 1000) / 10);
  return {
    lower,
    upper,
    moe: Math.round(margin * 1000) / 10,
  };
}

/**
 * Computes lag-1 / lag-2 autocorrelation and Ljung-Box Q statistic on binary or numeric series.
 */
export function computeAutocorrelationAndLjungBox(series: number[]): {
  lag1: number;
  lag2: number;
  qStat: number;
  pValue: number;
} {
  const n = series.length;
  if (n < 15) {
    return { lag1: 0, lag2: 0, qStat: 0, pValue: 1 };
  }
  let sum = 0;
  for (let i = 0; i < n; i++) sum += series[i];
  const mean = sum / n;

  let denom = 0;
  for (let i = 0; i < n; i++) {
    const d = series[i] - mean;
    denom += d * d;
  }
  if (denom <= 1e-12) {
    return { lag1: 0, lag2: 0, qStat: 0, pValue: 1 };
  }

  let num1 = 0;
  for (let i = 1; i < n; i++) {
    num1 += (series[i] - mean) * (series[i - 1] - mean);
  }
  let num2 = 0;
  for (let i = 2; i < n; i++) {
    num2 += (series[i] - mean) * (series[i - 2] - mean);
  }

  const r1 = num1 / denom;
  const r2 = num2 / denom;
  const qStat = n * (n + 2) * ((r1 * r1) / (n - 1) + (r2 * r2) / (n - 2));
  const pValue = Math.max(0.0001, Math.min(1.0, Math.exp(-qStat / 2)));

  return {
    lag1: Math.round(r1 * 1000) / 1000,
    lag2: Math.round(r2 * 1000) / 1000,
    qStat: Math.round(qStat * 100) / 100,
    pValue: Math.round(pValue * 1000) / 1000,
  };
}

/**
 * Wald-Wolfowitz Runs Test on binary outcome series (0/1).
 */
export function computeRunsTest(series: number[]): {
  runsZ: number;
  clusteringRatio: number;
} {
  const n = series.length;
  if (n < 15) return { runsZ: 0, clusteringRatio: 1 };

  let n1 = 0;
  let n0 = 0;
  let runs = 1;
  for (let i = 0; i < n; i++) {
    if (series[i] === 1) n1++;
    else n0++;
    if (i > 0 && series[i] !== series[i - 1]) {
      runs++;
    }
  }

  if (n1 === 0 || n0 === 0) return { runsZ: 0, clusteringRatio: 1 };

  const expectedRuns = (2 * n1 * n0) / n + 1;
  const varianceRuns = (2 * n1 * n0 * (2 * n1 * n0 - n)) / (n * n * (n - 1));
  const sdRuns = varianceRuns > 0 ? Math.sqrt(varianceRuns) : 1;
  const runsZ = sdRuns > 0 ? (runs - expectedRuns) / sdRuns : 0;
  const clusteringRatio = expectedRuns > 0 ? runs / expectedRuns : 1;

  return {
    runsZ: Math.round(runsZ * 100) / 100,
    clusteringRatio: Math.round(clusteringRatio * 1000) / 1000,
  };
}

export interface CausalBinaryOOSResult {
  oosTotal: number;
  oosWins: number;
  oosWinRatePct: number;
  oosEV: number;
  oosNetPnL: number;
  maxOOSLossStreak: number;
  brierModel: number;
  brierBaseline: number;
  trainSliceZ: number;
  foldsPassed: number;
}

/**
 * Strictly causal O(N) walk-forward backtest on a binary series:
 * At each unseen index t in [trainSplit .. n - horizonOffset], probability p_t is computed
 * using ONLY prefix outcomes [0 .. t - 1] with multi-window Beta-Binomial shrinkage.
 * Zero look-ahead data from [t .. n - 1] ever enters p_t or trainSliceZ.
 */
export function evaluateCausalBinaryWalkForward(input: {
  series: number[];
  pTheo: number;
  kappa: number;
  quotedPayout: number;
  effectiveStake: number;
  breakEvenPct: number;
  horizonTicks?: number;
}): CausalBinaryOOSResult {
  const {
    series,
    pTheo,
    kappa,
    quotedPayout,
    effectiveStake,
    breakEvenPct,
    horizonTicks = 1,
  } = input;

  const n = series.length;
  const horizonOffset = Math.max(1, horizonTicks);
  const trainSplit = Math.max(20, Math.floor(n * 0.6));

  if (n < trainSplit + horizonOffset) {
    return {
      oosTotal: 0,
      oosWins: 0,
      oosWinRatePct: pTheo * 100,
      oosEV: 0,
      oosNetPnL: 0,
      maxOOSLossStreak: 0,
      brierModel: pTheo * (1 - pTheo),
      brierBaseline: pTheo * (1 - pTheo),
      trainSliceZ: 0,
      foldsPassed: 0,
    };
  }

  // Prefix sum array for O(1) slice sums strictly up to t - 1
  const prefix = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + series[i];
  }

  // Training-slice Z-score strictly on [0 .. trainSplit - 1]
  const trainWins = prefix[trainSplit];
  const seTrain = Math.sqrt((pTheo * (1 - pTheo)) / trainSplit);
  const trainSliceZ = seTrain > 0 ? (trainWins / trainSplit - pTheo) / seTrain : 0;

  let oosTotal = 0;
  let oosWins = 0;
  let oosPnL = 0;
  let currLossStreak = 0;
  let maxOOSLossStreak = 0;
  let sqErrModel = 0;
  let sqErrBase = 0;

  const netWin = quotedPayout - effectiveStake;

  for (let t = trainSplit; t <= n - horizonOffset; t++) {
    // Prefix available before entering at t: [0 .. t - 1]
    const availLen = t;
    const longWins = prefix[availLen];
    const shortN = Math.min(80, Math.max(20, Math.floor(availLen * 0.25)));
    const shortWins = prefix[availLen] - prefix[availLen - shortN];

    const pLong = (longWins + kappa * pTheo) / (availLen + kappa);
    const pShort = (shortWins + 0.35 * kappa * pTheo) / (shortN + 0.35 * kappa);
    const agreement =
      (shortWins / shortN - pTheo) * (longWins / availLen - pTheo) >= 0 ? 1.0 : 0.6;
    const pCausal = pTheo + (0.35 * pShort + 0.65 * pLong - pTheo) * agreement;

    // Outcome settles at t + horizonOffset - 1 (for horizon=1, digits[t])
    const y = series[t + horizonOffset - 1];
    oosTotal++;
    sqErrModel += (pCausal - y) * (pCausal - y);
    sqErrBase += (pTheo - y) * (pTheo - y);

    if (y === 1) {
      oosWins++;
      oosPnL += netWin;
      currLossStreak = 0;
    } else {
      oosPnL -= effectiveStake;
      currLossStreak++;
      if (currLossStreak > maxOOSLossStreak) {
        maxOOSLossStreak = currLossStreak;
      }
    }
  }

  const oosWinRatePct = oosTotal > 0 ? Math.round((oosWins / oosTotal) * 1000) / 10 : pTheo * 100;
  const oosEV =
    oosTotal > 0
      ? Math.round(((oosWins / oosTotal) * quotedPayout - effectiveStake) * 1000) / 1000
      : 0;

  // 3-fold causal chronological consistency check
  const foldBoundaries = [
    [0.5, 0.68],
    [0.68, 0.84],
    [0.84, 1.0],
  ];
  let foldsPassed = 0;
  for (const [startR, endR] of foldBoundaries) {
    const sIdx = Math.floor(n * startR);
    const eIdx = Math.floor(n * endR);
    const segLen = eIdx - sIdx;
    if (sIdx >= 15 && segLen >= 10) {
      const segWins = prefix[eIdx] - prefix[sIdx];
      const segRate = (segWins / segLen) * 100;
      if (segRate > breakEvenPct) {
        foldsPassed++;
      }
    }
  }

  return {
    oosTotal,
    oosWins,
    oosWinRatePct,
    oosEV,
    oosNetPnL: Math.round(oosPnL * 100) / 100,
    maxOOSLossStreak,
    brierModel: oosTotal > 0 ? Math.round((sqErrModel / oosTotal) * 100000) / 100000 : 0.25,
    brierBaseline: oosTotal > 0 ? Math.round((sqErrBase / oosTotal) * 100000) / 100000 : 0.25,
    trainSliceZ: Math.round(trainSliceZ * 1000) / 1000,
    foldsPassed,
  };
}
