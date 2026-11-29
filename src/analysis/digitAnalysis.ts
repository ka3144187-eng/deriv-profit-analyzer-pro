/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BestObservedCandidate,
  ConfidenceMetrics,
  DetailedDigitAnalysis,
  DigitStats,
  NextDigitForecast,
  PredictionResult,
  RiskGuardianState,
  StrategyPairKey,
  StrategyParameters,
} from '../types/strategy';
import { DerivSymbol, ProposalContractDetails } from '../types/deriv';
import { runDedicatedOverUnderEngine, evaluateAllOverUnderBarriers } from './overUnderEngine';
import { runDedicatedMatchesDiffersEngine } from './matchesEngine';
import { runDedicatedEvenOddEngine } from './evenOddEngine';
import { normalCdf, twoTailedPValue } from './causalUtils';
import {
  extractLastDigit,
  formatQuoteExact,
  normalizePipSize,
} from './digitExtraction';

export { extractLastDigit, formatQuoteExact, normalizePipSize, normalCdf, twoTailedPValue };
export { evaluateAllOverUnderBarriers as evaluateOverUnderBarriers };

/**
 * Computes 95% confidence interval using normal approximation for proportion.
 */
export function calculateConfidence(p: number, n: number): ConfidenceMetrics {
  if (n <= 0) {
    return {
      confidenceLevel: 95,
      marginOfError: 0,
      lowerBound: 0,
      upperBound: 0,
      standardError: 0,
      zScore: 1.96,
    };
  }

  const safeP = Math.max(0.001, Math.min(0.999, p));
  const se = Math.sqrt((safeP * (1 - safeP)) / n);
  const z = 1.96; // 95% confidence
  const margin = z * se;

  return {
    confidenceLevel: 95,
    marginOfError: Math.round(margin * 1000) / 1000,
    lowerBound: Math.max(0, Math.round((safeP - margin) * 1000) / 1000),
    upperBound: Math.min(1, Math.round((safeP + margin) * 1000) / 1000),
    standardError: Math.round(se * 10000) / 10000,
    zScore: z,
  };
}

/**
 * Computes detailed statistical analysis for all 10 digits (0-9)
 */
export function computeDetailedDigitAnalysis(digits: number[]): DetailedDigitAnalysis[] {
  const n = digits.length;
  if (n === 0) return [];

  // Recent window: last 30% of sample or min 15 ticks
  const recentWindowSize = Math.min(30, Math.max(10, Math.floor(n / 3)));
  const olderWindowSize = n - recentWindowSize;

  const recentDigits = digits.slice(-recentWindowSize);
  const olderDigits = digits.slice(0, olderWindowSize);

  const results: DetailedDigitAnalysis[] = [];

  for (let d = 0; d <= 9; d++) {
    const totalCount = digits.filter((x) => x === d).length;
    const recentCount = recentDigits.filter((x) => x === d).length;
    const olderCount = olderDigits.filter((x) => x === d).length;

    const totalPct = (totalCount / n) * 100;
    const recentPct = recentWindowSize > 0 ? (recentCount / recentWindowSize) * 100 : 0;
    const olderPct = olderWindowSize > 0 ? (olderCount / olderWindowSize) * 100 : totalPct;

    // Stability: difference between recent and longer window proportions (1 = perfectly stable)
    const drift = Math.abs(recentPct - olderPct) / 100;
    const stability = Math.max(0, Math.round((1 - drift) * 100) / 100);

    const se = Math.sqrt(((totalPct / 100) * (1 - totalPct / 100)) / n) || 0.01;
    const marginOfError = Math.round(1.96 * se * 1000) / 10;

    results.push({
      digit: d,
      frequency: totalCount,
      frequencyPercentage: Math.round(totalPct * 10) / 10,
      recentWindowFrequency: recentCount,
      recentWindowPercentage: Math.round(recentPct * 10) / 10,
      longerWindowFrequency: olderCount,
      longerWindowPercentage: Math.round(olderPct * 10) / 10,
      differsFrequencyPercentage: Math.round((100 - totalPct) * 10) / 10,
      stability,
      marginOfError,
    });
  }

  return results;
}

/**
 * Evaluates an independent next-digit forecasting method with out-of-sample validation.
 */
export function evaluateNextDigitForecast(digits: number[]): NextDigitForecast {
  const n = digits.length;
  const baseline = 10.0; // 1 in 10 random chance

  if (n < 40) {
    return {
      hasForecast: false,
      predictedDigit: null,
      estimatedProbability: null,
      sampleSize: n,
      confidence: null,
      validationAccuracy: null,
      baselineAccuracy: baseline,
      modelMethod: 'Lag-1 Conditional Transition Matrix',
      statusMessage: 'NO RELIABLE NEXT-DIGIT FORECAST',
      detail: `Sample size (${n} ticks) is insufficient for out-of-sample walk-forward validation (minimum 40 ticks required).`,
    };
  }

  // Build transition counts: transitions[prev][next]
  const transitions: number[][] = Array.from({ length: 10 }, () => Array(10).fill(0));
  for (let i = 1; i < n; i++) {
    const prev = digits[i - 1];
    const curr = digits[i];
    transitions[prev][curr]++;
  }

  // Walk-forward out-of-sample validation test
  const startTrain = 20;
  let validationHits = 0;
  let validationSteps = 0;

  for (let t = startTrain; t < n - 1; t++) {
    const prev = digits[t];
    const actualNext = digits[t + 1];

    const subTransitions: number[] = Array(10).fill(0);
    for (let k = 1; k <= t; k++) {
      if (digits[k - 1] === prev) {
        subTransitions[digits[k]]++;
      }
    }

    const totalPrevOccurrences = subTransitions.reduce((a, b) => a + b, 0);
    if (totalPrevOccurrences > 0) {
      let bestCandidate = 0;
      let maxCount = -1;
      for (let j = 0; j <= 9; j++) {
        if (subTransitions[j] > maxCount) {
          maxCount = subTransitions[j];
          bestCandidate = j;
        }
      }

      if (bestCandidate === actualNext) {
        validationHits++;
      }
      validationSteps++;
    }
  }

  const validationAccuracy =
    validationSteps > 0 ? Math.round((validationHits / validationSteps) * 1000) / 10 : baseline;

  const pVal = validationAccuracy / 100;
  const seVal = Math.sqrt((0.1 * 0.9) / Math.max(1, validationSteps));
  const zScore = (pVal - 0.1) / (seVal || 0.01);

  const lastDigit = digits[digits.length - 1];
  const row = transitions[lastDigit];
  const rowTotal = row.reduce((a, b) => a + b, 0);

  let bestNextDigit = 0;
  let maxCount = -1;
  for (let j = 0; j <= 9; j++) {
    if (row[j] > maxCount) {
      maxCount = row[j];
      bestNextDigit = j;
    }
  }

  const conditionalProb = rowTotal > 0 ? maxCount / rowTotal : 0.1;
  const conf = calculateConfidence(conditionalProb, rowTotal || n);

  const isReliable = zScore >= 1.96 && validationAccuracy > 15.0 && n >= 60;

  if (!isReliable) {
    return {
      hasForecast: false,
      predictedDigit: null,
      estimatedProbability: Math.round(conditionalProb * 1000) / 1000,
      sampleSize: n,
      confidence: conf,
      validationAccuracy,
      baselineAccuracy: baseline,
      modelMethod: 'Lag-1 Conditional Transition Matrix',
      statusMessage: 'NO RELIABLE NEXT-DIGIT FORECAST',
      detail: `Out-of-sample validation accuracy is ${validationAccuracy.toFixed(1)}% (random chance baseline: ${baseline.toFixed(1)}%, z-score: ${zScore.toFixed(2)}). Digit sequence exhibits no statistically significant next-step predictability.`,
    };
  }

  return {
    hasForecast: true,
    predictedDigit: bestNextDigit,
    estimatedProbability: Math.round(conditionalProb * 1000) / 1000,
    sampleSize: n,
    confidence: conf,
    validationAccuracy,
    baselineAccuracy: baseline,
    modelMethod: 'Lag-1 Conditional Transition Matrix',
    statusMessage: `STATISTICALLY VALIDATED NEXT-DIGIT CANDIDATE: [${bestNextDigit}]`,
    detail: `Validated via walk-forward testing: ${validationAccuracy.toFixed(1)}% accuracy across ${validationSteps} out-of-sample ticks (z-score: ${zScore.toFixed(2)} vs 10% baseline).`,
  };
}

/**
 * Computes full digit statistics and basic metrics
 */
export function computeDigitStats(prices: number[], pipSize: number): DigitStats {
  const digitCounts: Record<number, number> = {
    0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0,
  };

  if (prices.length === 0) {
    return {
      digitCounts,
      lastDigit: null,
      evenCount: 0,
      oddCount: 0,
      evenPercentage: 0,
      oddPercentage: 0,
      currentStreak: { type: null, length: 0 },
      mostFrequentDigit: null,
      leastFrequentDigit: null,
      detailedDigits: [],
    };
  }

  const digits = prices.map((p) => extractLastDigit(p, pipSize));
  let evenCount = 0;
  let oddCount = 0;

  digits.forEach((d) => {
    digitCounts[d] = (digitCounts[d] || 0) + 1;
    if (d % 2 === 0) evenCount++;
    else oddCount++;
  });

  const total = digits.length;
  const evenPercentage = total > 0 ? (evenCount / total) * 100 : 0;
  const oddPercentage = total > 0 ? (oddCount / total) * 100 : 0;

  // Streak calculation
  let streakType: 'EVEN' | 'ODD' | null = null;
  let streakLength = 0;

  if (digits.length > 0) {
    const latest = digits[digits.length - 1];
    streakType = latest % 2 === 0 ? 'EVEN' : 'ODD';
    for (let i = digits.length - 1; i >= 0; i--) {
      const isEven = digits[i] % 2 === 0;
      if ((streakType === 'EVEN' && isEven) || (streakType === 'ODD' && !isEven)) {
        streakLength++;
      } else {
        break;
      }
    }
  }

  let mostFreq: number | null = null;
  let leastFreq: number | null = null;
  let maxC = -1;
  let minC = Infinity;

  for (let d = 0; d <= 9; d++) {
    const count = digitCounts[d];
    if (count > maxC) {
      maxC = count;
      mostFreq = d;
    }
    if (count < minC) {
      minC = count;
      leastFreq = d;
    }
  }

  const detailedDigits = computeDetailedDigitAnalysis(digits);

  return {
    digitCounts,
    lastDigit: digits.length > 0 ? digits[digits.length - 1] : null,
    evenCount,
    oddCount,
    evenPercentage: Math.round(evenPercentage * 10) / 10,
    oddPercentage: Math.round(oddPercentage * 10) / 10,
    currentStreak: { type: streakType, length: streakLength },
    mostFrequentDigit: mostFreq,
    leastFrequentDigit: leastFreq,
    detailedDigits,
  };
}



/**
 * Analyzes digit-based contracts: EVEN/ODD, MATCHES/DIFFERS, OVER/UNDER.
 * Fully overhauled to enforce positive expected value, walk-forward out-of-sample validation,
 * exact Deriv contract specifications, and capital protection.
 */
export function analyzeDigitStrategy(
  strategyKey: StrategyPairKey,
  symbol: string,
  prices: number[],
  pipSize: number,
  params: StrategyParameters,
  marketInfo?: DerivSymbol | null,
  options?: {
    quotedProposals?: Record<string, ProposalContractDetails>;
    riskGuardianState?: RiskGuardianState;
    fullPrices?: number[];
  }
): PredictionResult {
  const minRequiredSample = 30;
  const sample = prices.slice(-params.sampleSizeTarget);
  const sampleSize = sample.length;
  const now = Date.now();

  const digitStats = computeDigitStats(sample, pipSize);
  const digits = sample.map((p) => extractLastDigit(p, pipSize));

  // Independent Next-Digit Forecast
  const nextDigitForecast = evaluateNextDigitForecast(digits);

  if (sampleSize < minRequiredSample) {
    return {
      hasAnalysis: false,
      isSufficientData: false,
      status: 'INSUFFICIENT_DATA',
      strategyKey,
      strategyCategory: 'digits',
      symbol,
      sampleSize,
      minRequiredSample,
      analyzedAt: now,
      nextDigitForecast,
      recommendedContract: 'INSUFFICIENT DATA',
      contractTargetOrBarrier: `Target/Barrier: ${params.targetDigit} (User Parameter)`,
      historicalEmpiricalFrequency: {
        primaryPercentage: 0,
        primaryCount: 0,
        totalSample: sampleSize,
        description: `Collected ${sampleSize} of ${minRequiredSample} minimum required ticks.`,
      },
      validationAccuracy: {
        accuracyPercentage: 0,
        baselinePercentage: 10,
        isReliable: false,
        description: 'Insufficient sample to validate statistical models.',
      },
      uncertainty: {
        marginOfErrorPercentage: 0,
        lowerBoundPercentage: 0,
        upperBoundPercentage: 0,
        confidenceLevel: 95,
        standardError: 0,
      },
      signalStatusText: 'INSUFFICIENT DATA',
      recommendation: null,
      recommendedSide: null,
      recommendationDetail: `Insufficient data: ${sampleSize} ticks collected (minimum ${minRequiredSample} required for statistical validity).`,
      calculatedProbability: null,
      confidence: null,
      userParameters: params,
      digitStats,
    };
  }

  // =========================================================================
  // 1. DEDICATED EVEN / ODD PARITY ENGINE
  // =========================================================================
  if (strategyKey === 'EVEN_ODD') {
    const fullDigits =
      options?.fullPrices && options.fullPrices.length >= sample.length
        ? options.fullPrices.map((p) => extractLastDigit(p, pipSize))
        : digits;
    return runDedicatedEvenOddEngine({
      symbol,
      digits,
      fullDigits,
      params,
      marketInfo,
      digitStats,
      nextDigitForecast,
      quotedProposals: options?.quotedProposals,
      riskGuardianState: options?.riskGuardianState,
    });
  }

  // =========================================================================
  // 2. DEDICATED MATCHES / DIFFERS VALIDATION ENGINE
  // =========================================================================
  if (strategyKey === 'MATCHES_DIFFERS') {
    return runDedicatedMatchesDiffersEngine({
      symbol,
      digits,
      params,
      marketInfo,
      digitStats,
      nextDigitForecast,
      quotedProposals: options?.quotedProposals,
      riskGuardianState: options?.riskGuardianState,
    });
  }

  // =========================================================================
  // 3. DEDICATED OVER / UNDER STRATEGY ENGINE
  // =========================================================================
  if (strategyKey === 'OVER_UNDER') {
    return runDedicatedOverUnderEngine({
      symbol,
      digits,
      params,
      marketInfo,
      digitStats,
      nextDigitForecast,
      quotedProposals: options?.quotedProposals,
      riskGuardianState: options?.riskGuardianState,
    });
  }

  // Fallback for any unknown strategy key
  return {
    hasAnalysis: false,
    isSufficientData: false,
    status: 'NO_ANALYSIS',
    strategyKey,
    strategyCategory: 'digits',
    symbol,
    sampleSize,
    minRequiredSample,
    analyzedAt: now,
    nextDigitForecast,
    recommendedContract: 'UNKNOWN STRATEGY',
    contractTargetOrBarrier: '',
    historicalEmpiricalFrequency: {
      primaryPercentage: 0,
      primaryCount: 0,
      totalSample: sampleSize,
      description: 'Strategy not supported in digit engine.',
    },
    validationAccuracy: {
      accuracyPercentage: 0,
      baselinePercentage: 10,
      isReliable: false,
      description: '',
    },
    uncertainty: {
      marginOfErrorPercentage: 0,
      lowerBoundPercentage: 0,
      upperBoundPercentage: 0,
      confidenceLevel: 95,
      standardError: 0,
    },
    signalStatusText: 'UNKNOWN',
    recommendation: null,
    recommendedSide: null,
    recommendationDetail: 'Unknown digit strategy key.',
    calculatedProbability: null,
    confidence: null,
    userParameters: params,
    digitStats,
  };
}
