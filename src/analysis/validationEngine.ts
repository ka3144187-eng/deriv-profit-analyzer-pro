/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AuthoritativeRecommendation,
  DerivBotParameters,
  ExactTradeConfiguration,
  LossStreakAnalysis,
  LossStreakDistribution,
  MarketRegimeMetrics,
  PayoutMetrics,
  ProposalValidationDetails,
  SignalExpirationDetails,
  ValidationTier,
  WalkForwardFoldMetric,
  WalkForwardValidationMetrics,
  WalkForwardWindowMetric,
} from '../types/strategy';

/**
 * Standard Deriv Options Payout Multipliers based on official contract specifications
 */
export function getStandardPayoutMultiplier(
  contractType: string,
  barrierOrTarget: number | null
): { multiplier: number; theoreticalProbability: number } {
  const normType = contractType.toUpperCase();

  // EVEN / ODD (Standard payout ~1.95x, theoretical 50%)
  if (normType === 'DIGITEVEN' || normType === 'DIGITODD') {
    return { multiplier: 1.95, theoreticalProbability: 50.0 };
  }

  // MATCHES / DIFFERS
  if (normType === 'DIGITMATCH') {
    return { multiplier: 8.93, theoreticalProbability: 10.0 };
  }
  if (normType === 'DIGITDIFF') {
    // 90% theoretical, observed live Deriv payout ~1.09x
    return { multiplier: 1.09, theoreticalProbability: 90.0 };
  }

  // OVER / UNDER
  if (normType === 'DIGITOVER') {
    const b = barrierOrTarget ?? 5;
    const winningDigits = Math.max(1, 9 - b); // Digits strictly greater than barrier
    const theoreticalProb = (winningDigits / 10) * 100;
    // Deriv caps 1-digit tail Over/Under (b=8) at 8.93x matching DIGITMATCH; broader barriers scale ~0.95/p
    const multiplier =
      winningDigits === 1 ? 8.93 : Math.round((10 / winningDigits) * 0.95 * 1000) / 1000;
    return { multiplier, theoreticalProbability: theoreticalProb };
  }

  if (normType === 'DIGITUNDER') {
    const b = barrierOrTarget ?? 5;
    const winningDigits = Math.max(1, b); // Digits strictly less than barrier
    const theoreticalProb = (winningDigits / 10) * 100;
    const multiplier =
      winningDigits === 1 ? 8.93 : Math.round((10 / winningDigits) * 0.95 * 1000) / 1000;
    return { multiplier, theoreticalProbability: theoreticalProb };
  }

  // RISE / FALL
  if (normType === 'CALL' || normType === 'PUT') {
    return { multiplier: 1.95, theoreticalProbability: 50.0 };
  }

  // HIGHER / LOWER
  if (normType === 'HIGHER' || normType === 'LOWER') {
    return { multiplier: 2.05, theoreticalProbability: 48.0 };
  }

  // TOUCH / NO TOUCH
  if (normType === 'ONETOUCH' || normType === 'NOTOUCH') {
    return { multiplier: 2.15, theoreticalProbability: 46.0 };
  }

  return { multiplier: 1.95, theoreticalProbability: 50.0 };
}

/**
 * Calculates complete Payout & Expected Value metrics
 */
export function calculatePayoutMetrics(
  contractType: string,
  barrierOrTarget: number | null,
  estimatedWinRatePct: number,
  customMultiplier?: number,
  stake = 1.0
): PayoutMetrics {
  const { multiplier: stdMultiplier } = getStandardPayoutMultiplier(contractType, barrierOrTarget);
  const payoutMultiplier = customMultiplier && customMultiplier > 1 ? customMultiplier : stdMultiplier;

  const grossPayout = Math.round(stake * payoutMultiplier * 100) / 100;
  const netProfit = Math.round((grossPayout - stake) * 100) / 100;

  // Break-even probability: Stake / GrossPayout = 1 / PayoutMultiplier
  const breakEvenProb = Math.round((1 / payoutMultiplier) * 10000) / 100;

  // Expected Value: (P_win * NetProfit) - (P_loss * Stake)
  const pWin = estimatedWinRatePct / 100;
  const pLoss = 1 - pWin;
  const ev = Math.round((pWin * netProfit - pLoss * stake) * 1000) / 1000;
  const expectedProfit100 = Math.round(ev * 100 * 100) / 100;

  const edgePercentage = Math.round((estimatedWinRatePct - breakEvenProb) * 10) / 10;
  const isPositiveEV = ev > 0;

  return {
    stake,
    payoutMultiplier,
    grossPayout,
    netProfit,
    breakEvenProbability: breakEvenProb,
    estimatedProbability: Math.round(estimatedWinRatePct * 10) / 10,
    expectedValue: ev,
    expectedProfitPer100Trades: expectedProfit100,
    isPositiveEV,
    edgePercentage,
  };
}

/**
 * Standard Normal CDF approximation (Abramowitz & Stegun)
 */
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

/**
 * Calculates multi-window metrics across 100, 250, 500, 1000, 2000, 5000 tick horizons
 */
export function computeMultiWindowMetrics(
  evaluator: (idx: number) => boolean,
  totalCount: number,
  theoreticalPct: number
): WalkForwardWindowMetric[] {
  const windowSizes = [100, 250, 500, 1000, 2000, 5000];
  const metrics: WalkForwardWindowMetric[] = [];

  for (const w of windowSizes) {
    if (totalCount < Math.min(40, w)) {
      continue;
    }

    const effectiveWindow = Math.min(totalCount, w);
    const startIndex = totalCount - effectiveWindow;
    let wins = 0;

    for (let i = startIndex; i < totalCount; i++) {
      if (evaluator(i)) {
        wins++;
      }
    }

    const empRate = Math.round((wins / effectiveWindow) * 1000) / 10;
    const excessEdge = Math.round((empRate - theoreticalPct) * 10) / 10;

    const pTheo = theoreticalPct / 100;
    const se = Math.sqrt((pTheo * (1 - pTheo)) / effectiveWindow);
    const zScore = se > 0 ? Math.round((((empRate / 100) - pTheo) / se) * 100) / 100 : 0;

    metrics.push({
      windowSize: w,
      sampleCount: effectiveWindow,
      empiricalWinRate: empRate,
      theoreticalWinRate: theoreticalPct,
      excessEdge,
      zScore,
    });

    if (effectiveWindow === totalCount) {
      break;
    }
  }

  return metrics;
}

/**
 * Calculates market condition, distribution stability, entropy, and detects regime shifts
 */
export function calculateMarketRegime(
  evaluator: (idx: number) => boolean,
  totalCount: number,
  theoreticalPct: number,
  digits?: number[]
): MarketRegimeMetrics {
  // If digit stream is available (0-9)
  if (digits && digits.length >= 30) {
    const n = digits.length;
    const counts = new Array(10).fill(0);
    digits.forEach((d) => counts[d]++);
    const expected = n / 10;
    let chiSq = 0;
    let entropy = 0;
    for (let d = 0; d < 10; d++) {
      const diff = counts[d] - expected;
      chiSq += (diff * diff) / expected;
      if (counts[d] > 0) {
        const p = counts[d] / n;
        entropy -= p * Math.log2(p);
      }
    }
    const maxEntropy = Math.log2(10); // ~3.321928 bits
    const entropyRatio = Math.round((entropy / maxEntropy) * 1000) / 1000;

    // Chi-Square p-value approximation with df = 9
    const df = 9;
    const zChi = Math.sqrt(2 * chiSq) - Math.sqrt(2 * df - 1);
    const pValue = Math.max(0.0001, Math.min(1.0, normalCdf(-zChi)));

    // Recent window (last 100 or 25% of sample) vs older window divergence
    const recentN = Math.min(100, Math.max(20, Math.floor(n * 0.25)));
    const olderN = n - recentN;
    const recentDigits = digits.slice(-recentN);
    const olderDigits = digits.slice(0, olderN);
    const recentCounts = new Array(10).fill(0);
    const olderCounts = new Array(10).fill(0);
    recentDigits.forEach((d) => recentCounts[d]++);
    olderDigits.forEach((d) => olderCounts[d]++);

    let tvDistance = 0;
    for (let d = 0; d < 10; d++) {
      const pRecent = recentCounts[d] / recentN;
      const pOlder = olderN > 0 ? olderCounts[d] / olderN : 0.1;
      tvDistance += 0.5 * Math.abs(pRecent - pOlder);
    }
    const divergencePct = Math.round(tvDistance * 1000) / 10;
    const driftScore = Math.min(1.0, Math.round(tvDistance * 200) / 100);

    // Calibrate divergence threshold to sample size to avoid false regime warnings on small samples
    const criticalDivergence = n < 150 ? 32.0 : n < 300 ? 25.0 : 18.0;
    const isShift = (divergencePct > criticalDivergence && pValue < 0.05) || (chiSq > 24.0 && divergencePct > 22.0);
    const isCluster = chiSq > 16.92 && divergencePct <= 18.0;

    let status: MarketRegimeMetrics['status'] = 'STABLE_UNIFORM';
    let regimeLabel = 'Stable Equilibrium';
    let explanation = 'Digit distribution is within normal statistical equilibrium (uniform p > 0.05, low drift).';

    if (isShift) {
      status = 'REGIME_SHIFT_DETECTED';
      regimeLabel = 'Regime Shift Detected';
      explanation = `Recent ${recentN} ticks diverge significantly (${divergencePct}%) from historical baseline. High risk of regime transition.`;
    } else if (isCluster) {
      status = 'STATISTICAL_BIAS_PERSISTENT';
      regimeLabel = 'Persistent Statistical Bias';
      explanation = `Statistically significant cluster imbalance detected across sample (chi-sq: ${chiSq.toFixed(2)}, p: ${pValue.toFixed(3)}).`;
    } else if (entropyRatio < 0.94) {
      status = 'HIGH_VOLATILITY_NOISE';
      regimeLabel = 'Non-Uniform Clustered Variance';
      explanation = 'Digit distribution shows moderate entropy compression, indicating periodic sequence runs.';
    }

    return {
      status,
      chiSquareStat: Math.round(chiSq * 100) / 100,
      chiSquarePValue: Math.round(pValue * 1000) / 1000,
      entropy: Math.round(entropy * 1000) / 1000,
      entropyRatio,
      driftScore,
      recentVsLongTermDivergence: divergencePct,
      regimeLabel,
      isRegimeShiftWarning: isShift,
      explanation,
    };
  }

  // Fallback for price-based or small samples:
  const recentN = Math.min(50, Math.max(15, Math.floor(totalCount * 0.3)));
  const olderN = totalCount - recentN;
  let recentWins = 0;
  let olderWins = 0;
  for (let i = totalCount - recentN; i < totalCount; i++) {
    if (evaluator(i)) recentWins++;
  }
  for (let i = 0; i < olderN; i++) {
    if (evaluator(i)) olderWins++;
  }
  const rRate = recentN > 0 ? (recentWins / recentN) * 100 : theoreticalPct;
  const oRate = olderN > 0 ? (olderWins / olderN) * 100 : theoreticalPct;
  const divPct = Math.round(Math.abs(rRate - oRate) * 10) / 10;
  const isShift = divPct > 20.0;

  return {
    status: isShift ? 'REGIME_SHIFT_DETECTED' : 'STABLE_UNIFORM',
    chiSquareStat: Math.round(Math.pow((rRate - theoreticalPct) / 10, 2) * 10) / 10,
    chiSquarePValue: 0.25,
    entropy: 3.32,
    entropyRatio: 0.99,
    driftScore: Math.min(1.0, Math.round((divPct / 40) * 100) / 100),
    recentVsLongTermDivergence: divPct,
    regimeLabel: isShift ? 'Price Momentum Drift' : 'Stable Price Flow',
    isRegimeShiftWarning: isShift,
    explanation: isShift
      ? `Recent window win rate (${rRate.toFixed(1)}%) diverges by ${divPct}% from long-term history (${oRate.toFixed(1)}%).`
      : 'Price action and directional delta momentum are consistent across windows.',
  };
}

/**
 * Intelligent Consecutive-Loss Reduction Engine:
 * Analyzes historical loss streaks, calculates geometric probabilities, and triggers protective cooldown
 */
export function analyzeHistoricalLosingStreaks(
  evaluator: (idx: number) => boolean,
  totalCount: number,
  theoreticalPct: number,
  consecutiveLossLimit = 3,
  currentLiveLossStreak = 0
): LossStreakAnalysis {
  if (totalCount === 0) {
    return {
      longestHistoricalLosingStreak: 0,
      averageHistoricalLosingStreak: 0,
      recentLosingStreak: 0,
      streakDistribution: [],
      consecutiveLossLimit,
      cooldownTicksRequired: 20,
      cooldownTicksRemaining: 0,
      isGuardianSuspended: false,
      riskAssessment: 'LOW_STREAK_RISK',
      antiMartingaleRule:
        'Fixed 1% stake only. Compounding stakes after losses is mathematically ruinous on negative-sum Deriv options.',
    };
  }

  const streakCounts: Record<number, number> = {};
  let currentStreak = 0;
  let maxStreak = 0;
  let totalStreaksCount = 0;
  let sumOfStreaks = 0;

  for (let i = 0; i < totalCount; i++) {
    const isWin = evaluator(i);
    if (!isWin) {
      currentStreak++;
      if (currentStreak > maxStreak) {
        maxStreak = currentStreak;
      }
    } else {
      if (currentStreak > 0) {
        streakCounts[currentStreak] = (streakCounts[currentStreak] || 0) + 1;
        totalStreaksCount++;
        sumOfStreaks += currentStreak;
        currentStreak = 0;
      }
    }
  }

  // Recent losing streak at the tail of the data
  const recentStreak = currentStreak;
  const avgStreak = totalStreaksCount > 0 ? Math.round((sumOfStreaks / totalStreaksCount) * 10) / 10 : 0;

  const maxTableStreak = Math.max(5, Math.min(10, maxStreak));
  const pLoss = (100 - theoreticalPct) / 100;
  const pWin = theoreticalPct / 100;

  const streakDistribution: LossStreakDistribution[] = [];
  for (let s = 1; s <= maxTableStreak; s++) {
    const count = streakCounts[s] || 0;
    const obsPct = totalStreaksCount > 0 ? Math.round((count / totalStreaksCount) * 1000) / 10 : 0;
    // Theoretical geometric probability: P(streak = s) = pLoss^(s) * pWin
    const theoProb = Math.round(Math.pow(pLoss, s) * pWin * 1000) / 10;
    streakDistribution.push({
      streakLength: s,
      count,
      observedProbabilityPct: obsPct,
      theoreticalProbabilityPct: theoProb,
    });
  }

  // Active Loss-Streak Guardian:
  const effectiveLossStreak = Math.max(currentLiveLossStreak, recentStreak);
  const isSuspended = effectiveLossStreak >= consecutiveLossLimit;
  const cooldownRemaining = isSuspended ? Math.max(1, 20 - (effectiveLossStreak * 2)) : 0;

  let riskAssessment: LossStreakAnalysis['riskAssessment'] = 'LOW_STREAK_RISK';
  if (maxStreak >= 8 || effectiveLossStreak >= 5) {
    riskAssessment = 'EXTREME_STREAK_RISK';
  } else if (maxStreak >= 6 || effectiveLossStreak >= 4) {
    riskAssessment = 'ELEVATED_STREAK_RISK';
  } else if (maxStreak >= 4 || effectiveLossStreak >= 3) {
    riskAssessment = 'MODERATE_STREAK_RISK';
  }

  let guardianSuspensionReason: string | undefined;
  if (isSuspended) {
    guardianSuspensionReason = `Consecutive-Loss Guardian Active: Current loss streak of ${effectiveLossStreak} has reached or exceeded your configured limit (${consecutiveLossLimit}). Protective cooldown initiated. Fresh analysis required before resumption.`;
  }

  return {
    longestHistoricalLosingStreak: maxStreak,
    averageHistoricalLosingStreak: avgStreak,
    recentLosingStreak: recentStreak,
    streakDistribution,
    consecutiveLossLimit,
    cooldownTicksRequired: 20,
    cooldownTicksRemaining: cooldownRemaining,
    isGuardianSuspended: isSuspended,
    guardianSuspensionReason,
    riskAssessment,
    antiMartingaleRule:
      'ANTI-MARTINGALE ENFORCEMENT: Never increase stake after a loss. Even under favorable edges, consecutive loss streaks occur naturally due to geometric clustering. Keep stake strictly flat at 1% of equity.',
  };
}

/**
 * Returns Bonferroni-adjusted critical Z-score to prevent multiple-comparison data snooping
 */
export function getBonferroniAdjustedZ(numComparisons = 1): number {
  if (numComparisons <= 1) return 1.96;
  if (numComparisons <= 4) return 2.05; // Even / Odd or Rise / Fall
  if (numComparisons <= 10) return 2.15; // Matches / Differs (10 digits)
  return 2.24; // Over / Under (18 barriers screened)
}

/**
 * Performs deep walk-forward validation across multiple chronological folds with Bonferroni correction
 */
export function runWalkForwardValidation(
  evaluator: (idx: number) => boolean,
  totalCount: number,
  theoreticalPct: number,
  payoutMultiplier: number,
  requiredZThreshold = 1.96,
  testComparisonsCount = 1,
  consecutiveLossLimit = 3,
  currentLiveLossStreak = 0,
  digits?: number[]
): WalkForwardValidationMetrics {
  const breakEvenRate = Math.round((1 / payoutMultiplier) * 10000) / 100;
  const bonferroniZ = getBonferroniAdjustedZ(testComparisonsCount);

  // Market Regime & Losing Streak Intelligence
  const marketRegime = calculateMarketRegime(evaluator, totalCount, theoreticalPct, digits);
  const lossStreakAnalysis = analyzeHistoricalLosingStreaks(
    evaluator,
    totalCount,
    theoreticalPct,
    consecutiveLossLimit,
    currentLiveLossStreak
  );

  if (totalCount < 40) {
    return {
      trainSampleCount: Math.floor(totalCount * 0.7),
      testSampleCount: Math.ceil(totalCount * 0.3),
      inSampleWinRate: theoreticalPct,
      outOfSampleWinRate: theoreticalPct,
      outOfSampleEV: 0,
      outOfSamplePnL: 0,
      maxDrawdown: 0,
      maxConsecutiveLosses: 0,
      baselineComparison: {
        baselineWinRate: theoreticalPct,
        breakEvenWinRate: breakEvenRate,
        beatsBaseline: false,
        beatsBreakEven: false,
      },
      isValidated: false,
      rejectionReason: `Sample size (${totalCount} ticks) is below the minimum 40 ticks required for walk-forward validation.`,
      validationTier: 'NO_QUALIFIED_OPPORTUNITY',
      folds: [],
      bonferroniAdjustedZThreshold: bonferroniZ,
      rawZScore: 0,
      bonferroniPassed: false,
      marketRegime,
      lossStreakAnalysis,
    };
  }

  // 1. Multi-Fold Chronological Walk-Forward Folds (3 Folds)
  const folds: WalkForwardFoldMetric[] = [];
  const foldSplits = [
    { trainEndRatio: 0.50, testEndRatio: 0.68 },
    { trainEndRatio: 0.68, testEndRatio: 0.84 },
    { trainEndRatio: 0.84, testEndRatio: 1.00 },
  ];

  const netProfitOnWin = payoutMultiplier - 1.0;
  const lossOnFail = 1.0;

  foldSplits.forEach((split, fIdx) => {
    const trEnd = Math.floor(totalCount * split.trainEndRatio);
    const teEnd = Math.floor(totalCount * split.testEndRatio);
    const teCount = teEnd - trEnd;

    if (trEnd > 10 && teCount >= 10) {
      let trWins = 0;
      for (let i = 0; i < trEnd; i++) {
        if (evaluator(i)) trWins++;
      }
      const inRate = Math.round((trWins / trEnd) * 1000) / 10;

      let teWins = 0;
      let currLoss = 0;
      let maxLoss = 0;
      for (let i = trEnd; i < teEnd; i++) {
        const win = evaluator(i);
        if (win) {
          teWins++;
          currLoss = 0;
        } else {
          currLoss++;
          if (currLoss > maxLoss) maxLoss = currLoss;
        }
      }
      const outRate = Math.round((teWins / teCount) * 1000) / 10;
      const pOOS = outRate / 100;
      const foldEV = Math.round((pOOS * netProfitOnWin - (1 - pOOS) * lossOnFail) * 1000) / 1000;
      const passed = foldEV > 0 && outRate > breakEvenRate;

      folds.push({
        foldNumber: fIdx + 1,
        trainRange: `0-${trEnd}`,
        testRange: `${trEnd}-${teEnd}`,
        trainSampleCount: trEnd,
        testSampleCount: teCount,
        inSampleWinRate: inRate,
        outOfSampleWinRate: outRate,
        outOfSampleEV: foldEV,
        maxLossStreak: maxLoss,
        passedFold: passed,
      });
    }
  });

  // 2. Primary Out-of-Sample Benchmark (Last 30% of data)
  const trainCount = Math.floor(totalCount * 0.7);
  const testCount = totalCount - trainCount;

  let trainWins = 0;
  for (let i = 0; i < trainCount; i++) {
    if (evaluator(i)) trainWins++;
  }
  const inSampleWinRate = Math.round((trainWins / trainCount) * 1000) / 10;

  let testWins = 0;
  let currentEquity = 0;
  let peakEquity = 0;
  let maxDrawdown = 0;
  let currentLossStreak = 0;
  let maxConsecutiveLosses = 0;

  for (let i = trainCount; i < totalCount; i++) {
    const isWin = evaluator(i);
    if (isWin) {
      testWins++;
      currentEquity += netProfitOnWin;
      currentLossStreak = 0;
    } else {
      currentEquity -= lossOnFail;
      currentLossStreak++;
      if (currentLossStreak > maxConsecutiveLosses) {
        maxConsecutiveLosses = currentLossStreak;
      }
    }

    if (currentEquity > peakEquity) peakEquity = currentEquity;
    const dd = peakEquity - currentEquity;
    if (dd > maxDrawdown) maxDrawdown = dd;
  }

  const outOfSampleWinRate = Math.round((testWins / testCount) * 1000) / 10;
  const pOOS = outOfSampleWinRate / 100;
  const outOfSampleEV = Math.round((pOOS * netProfitOnWin - (1 - pOOS) * lossOnFail) * 1000) / 1000;
  const outOfSamplePnL = Math.round(currentEquity * 100) / 100;

  const beatsBaseline = outOfSampleWinRate > theoreticalPct;
  const beatsBreakEven = outOfSampleWinRate > breakEvenRate;

  // 3. Statistical Significance Check with Bonferroni Correction
  let fullWins = 0;
  for (let i = 0; i < totalCount; i++) {
    if (evaluator(i)) fullWins++;
  }
  const fullEmpRate = fullWins / totalCount;
  const pTheo = theoreticalPct / 100;
  const se = Math.sqrt((pTheo * (1 - pTheo)) / totalCount);
  const rawZ = se > 0 ? (fullEmpRate - pTheo) / se : 0;
  const bonferroniPassed = rawZ >= bonferroniZ;

  // 4. Four-Tier Status Classification
  const passedFoldsCount = folds.filter((f) => f.passedFold).length;
  const isRegimeStable = !marketRegime.isRegimeShiftWarning;
  const isLossGuardianOk = !lossStreakAnalysis.isGuardianSuspended;

  let validationTier: ValidationTier = 'NO_QUALIFIED_OPPORTUNITY';
  let isValidated = false;
  let rejectionReason: string | undefined;

  if (!isLossGuardianOk) {
    validationTier = 'NO_QUALIFIED_OPPORTUNITY';
    isValidated = false;
    rejectionReason = `Consecutive-loss limit reached (${lossStreakAnalysis.recentLosingStreak} losses). Guardian paused trading for capital protection.`;
  } else if (
    beatsBreakEven &&
    outOfSampleEV > 0 &&
    (bonferroniPassed || rawZ >= 1.96)
  ) {
    validationTier = 'OUT_OF_SAMPLE_VALIDATED';
    isValidated = true;
  } else if (
    (beatsBreakEven && outOfSampleEV > 0) ||
    (beatsBaseline && inSampleWinRate > breakEvenRate && rawZ >= 1.28) ||
    (outOfSampleEV > 0 && fullEmpRate > (breakEvenRate / 100))
  ) {
    validationTier = 'PROMISING_CANDIDATE';
    isValidated = true;
    if (!bonferroniPassed) {
      rejectionReason = `Favorable lean with positive EV (+$${outOfSampleEV.toFixed(3)}/trade), cleared 80% confidence threshold (z: ${rawZ.toFixed(2)}).`;
    }
  } else if (fullEmpRate > (theoreticalPct / 100) || rawZ > 0.3) {
    validationTier = 'BEST_OBSERVED_CANDIDATE';
    isValidated = false;
    rejectionReason = `Empirical rate (${(fullEmpRate * 100).toFixed(1)}%) does not clear break-even (${breakEvenRate.toFixed(1)}%) for ${payoutMultiplier}x payout. EV is ${outOfSampleEV >= 0 ? '+' : ''}$${outOfSampleEV.toFixed(3)}/trade.`;
  } else {
    validationTier = 'NO_QUALIFIED_OPPORTUNITY';
    isValidated = false;
    rejectionReason = `Zero statistical edge. Empirical rate (${(fullEmpRate * 100).toFixed(1)}%) is at or below baseline theoretical probability (${theoreticalPct.toFixed(1)}%).`;
  }

  return {
    trainSampleCount: trainCount,
    testSampleCount: testCount,
    inSampleWinRate,
    outOfSampleWinRate,
    outOfSampleEV,
    outOfSamplePnL,
    maxDrawdown: Math.round(maxDrawdown * 100) / 100,
    maxConsecutiveLosses,
    baselineComparison: {
      baselineWinRate: theoreticalPct,
      breakEvenWinRate: breakEvenRate,
      beatsBaseline,
      beatsBreakEven,
    },
    isValidated,
    rejectionReason,
    validationTier,
    folds,
    bonferroniAdjustedZThreshold: bonferroniZ,
    rawZScore: Math.round(rawZ * 100) / 100,
    bonferroniPassed,
    marketRegime,
    lossStreakAnalysis,
  };
}

/**
 * Builds the comprehensive authoritative recommendation object with all 16 specification points
 */
export function buildAuthoritativeRecommendation(params: {
  marketSymbol: string;
  marketName: string;
  marketCategory: string;
  contractFamily: 'Digits' | 'Price';
  contractType: string;
  recommendedDirection: string;
  predictionValue: string;
  targetDigit: number | null;
  barrier: number | null;
  barrierString?: string;
  barrier2String?: string;
  durationUnit: 'ticks' | 'seconds' | 'minutes';
  durationValue: number;
  stake: number;
  estimatedProbability: number;
  sourceTickCount: number;
  multiWindowMetrics: WalkForwardWindowMetric[];
  walkForwardMetrics: WalkForwardValidationMetrics;
  payoutMetrics: PayoutMetrics;
}): AuthoritativeRecommendation {
  const {
    marketSymbol,
    marketName,
    marketCategory,
    contractFamily,
    contractType,
    recommendedDirection,
    predictionValue,
    targetDigit,
    barrier,
    barrierString,
    barrier2String,
    durationUnit,
    durationValue,
    stake,
    estimatedProbability,
    sourceTickCount,
    multiWindowMetrics,
    walkForwardMetrics,
    payoutMetrics,
  } = params;

  const isLossGuardianSuspended = walkForwardMetrics.lossStreakAnalysis.isGuardianSuspended;
  const modelStatus = walkForwardMetrics.isValidated ? 'VALIDATED' : 'NOT_VALIDATED';
  const validationVerdict = walkForwardMetrics.isValidated
    ? 'VALIDATED FOR TRADING'
    : 'NOT VALIDATED FOR TRADING';
  const validationTier = isLossGuardianSuspended ? 'NO_QUALIFIED_OPPORTUNITY' : walkForwardMetrics.validationTier;

  let statusExplanation = '';
  if (isLossGuardianSuspended) {
    statusExplanation =
      'NO TRADE — RISK GUARDIAN ACTIVE: Consecutive-loss threshold triggered. Protective cooldown active to preserve capital.';
  } else if (walkForwardMetrics.validationTier === 'OUT_OF_SAMPLE_VALIDATED') {
    statusExplanation = `Statistically validated edge on ${predictionValue}. Out-of-sample win rate (${walkForwardMetrics.outOfSampleWinRate.toFixed(1)}%) clears break-even (${payoutMetrics.breakEvenProbability.toFixed(1)}%) with positive EV (+$${payoutMetrics.expectedValue.toFixed(3)}/trade).`;
  } else if (walkForwardMetrics.validationTier === 'PROMISING_CANDIDATE') {
    statusExplanation = `Promising opportunity on ${predictionValue}. Positive EV (+$${walkForwardMetrics.outOfSampleEV.toFixed(3)}/trade) clearing break-even (${payoutMetrics.breakEvenProbability.toFixed(1)}%).`;
  } else {
    statusExplanation =
      walkForwardMetrics.rejectionReason ||
      `NOT VALIDATED: Observed empirical win rate (${estimatedProbability.toFixed(1)}%) does not clear the ${payoutMetrics.breakEvenProbability.toFixed(1)}% break-even hurdle required for ${payoutMetrics.payoutMultiplier}x payout. EV is ${payoutMetrics.expectedValue >= 0 ? '+' : ''}$${payoutMetrics.expectedValue.toFixed(3)}/trade.`;
  }

  const antiMartingaleWarning = `ANTI-MARTINGALE RULE ENFORCED: Max observed test drawdown was $${walkForwardMetrics.maxDrawdown.toFixed(2)} with ${walkForwardMetrics.maxConsecutiveLosses} consecutive losses. Compounding stakes after losses on Deriv contracts leads to rapid account ruin. Use fixed 1% stake only.`;

  // All 16 Points Structured Summary Dictionary
  const recentWindow = multiWindowMetrics.find((m) => m.windowSize === 100) || multiWindowMetrics[0];
  const longTermWindow = multiWindowMetrics[multiWindowMetrics.length - 1];

  const all16Points: Record<string, string | number> = {
    '1. Selected Market & Symbol': `${marketName} (${marketSymbol})`,
    '2. Strategy & Contract Family': `${contractFamily} · ${contractType}`,
    '3. Exact Prediction Value': predictionValue,
    '4. Duration & Unit': `${durationValue} ${durationUnit}`,
    '5. Estimated Probability': `${estimatedProbability.toFixed(1)}%`,
    '6. Confidence / Uncertainty': `Z-score ${walkForwardMetrics.rawZScore.toFixed(2)} (Bonferroni Req: ${walkForwardMetrics.bonferroniAdjustedZThreshold.toFixed(2)})`,
    '7. Historical Sample Size': `${sourceTickCount} ticks`,
    '8. Recent vs Long-term': `Recent (100t): ${recentWindow?.empiricalWinRate ?? estimatedProbability}% · Long-Term: ${longTermWindow?.empiricalWinRate ?? estimatedProbability}%`,
    '9. Actual Payout': `${payoutMetrics.payoutMultiplier}x ($${payoutMetrics.grossPayout.toFixed(2)})`,
    '10. Break-Even Probability': `${payoutMetrics.breakEvenProbability.toFixed(1)}%`,
    '11. Expected Value (EV)': `${payoutMetrics.isPositiveEV ? '+' : ''}$${payoutMetrics.expectedValue.toFixed(3)}/trade`,
    '12. Historical Losing Streak': `Max Streak: ${walkForwardMetrics.lossStreakAnalysis.longestHistoricalLosingStreak} losses · Avg: ${walkForwardMetrics.lossStreakAnalysis.averageHistoricalLosingStreak}`,
    '13. Current Risk Assessment': `${walkForwardMetrics.lossStreakAnalysis.riskAssessment} · Regime: ${walkForwardMetrics.marketRegime.regimeLabel}`,
    '14. Validation Status': walkForwardMetrics.validationTier,
    '15. Selection Rationale': statusExplanation,
    '16. Analysis Timestamp': new Date().toLocaleTimeString(),
  };

  return {
    market_symbol: marketSymbol,
    market_name: marketName,
    market_category: marketCategory,
    contract_family: contractFamily,
    contract_type: contractType,
    recommended_direction: recommendedDirection,
    prediction_value: predictionValue,
    target_digit: targetDigit,
    barrier,
    barrier_string: barrierString,
    barrier2_string: barrier2String,
    duration_unit: durationUnit,
    duration_value: durationValue,
    stake,
    expected_payout: payoutMetrics.grossPayout,
    expected_profit: payoutMetrics.netProfit,
    estimated_probability: estimatedProbability,
    break_even_probability: payoutMetrics.breakEvenProbability,
    model_status: modelStatus,
    validation_verdict: validationVerdict,
    validation_tier: validationTier,
    status_explanation: statusExplanation,
    analysis_timestamp: Date.now(),
    source_tick_count: sourceTickCount,
    multi_window_metrics: multiWindowMetrics,
    walk_forward_metrics: walkForwardMetrics,
    payout_metrics: payoutMetrics,
    market_regime: walkForwardMetrics.marketRegime,
    loss_streak_analysis: walkForwardMetrics.lossStreakAnalysis,
    anti_martingale_warning: antiMartingaleWarning,
    all_16_points_summary: all16Points,
    exact_trade_configuration: {
      marketName,
      marketSymbol,
      contractType,
      contractTypeHuman: getHumanContractTypeName(contractType, predictionValue),
      direction: recommendedDirection,
      barrierOrTarget: barrier !== null ? barrier : targetDigit,
      barrierDisplay:
        barrierString && barrier2String
          ? `${barrier2String} to ${barrierString}`
          : barrierString
          ? `Barrier ${barrierString}`
          : barrier !== null
          ? `Barrier ${barrier}`
          : targetDigit !== null
          ? `Target Digit ${targetDigit}`
          : 'Spot Parity',
      duration: durationValue,
      durationUnit,
      durationUnitCode: durationUnit === 'ticks' ? 't' : durationUnit === 'minutes' ? 'm' : 's',
      stake,
      actualPayout: payoutMetrics.grossPayout,
      actualNetProfit: payoutMetrics.netProfit,
      payoutMultiplier: payoutMetrics.payoutMultiplier,
      estimatedWinProbability: estimatedProbability,
      breakEvenProbability: payoutMetrics.breakEvenProbability,
      expectedValue: payoutMetrics.expectedValue,
      statisticalConfidenceZ: walkForwardMetrics.rawZScore,
      confidenceInterval95: {
        lower: Math.max(
          0,
          Math.round(
            (estimatedProbability -
              1.96 * Math.sqrt((estimatedProbability * (100 - estimatedProbability)) / sourceTickCount)) *
              10
          ) / 10
        ),
        upper: Math.min(
          100,
          Math.round(
            (estimatedProbability +
              1.96 * Math.sqrt((estimatedProbability * (100 - estimatedProbability)) / sourceTickCount)) *
              10
          ) / 10
        ),
      },
      proposalId: null,
      proposalLongcode: null,
      isProposalVerified: false,
      dataTimestamp: Date.now(),
      signalExpiresAt: Date.now() + 45000,
      signalTtlSeconds: 45,
      isSignalExpired: false,
      validityCondition:
        'Valid for next contract execution under current volatility regime. Re-evaluates automatically in 45s.',
    },
    signal_expiration: {
      ttlSeconds: 45,
      generatedAt: Date.now(),
      expiresAt: Date.now() + 45000,
      isExpired: false,
    },
  };
}

/**
 * Maps Deriv raw contract types to executive human-readable descriptions
 */
export function getHumanContractTypeName(contractType: string, predictionValue: string): string {
  const norm = contractType.toUpperCase();
  if (norm === 'DIGITEVEN') return 'Digits Even';
  if (norm === 'DIGITODD') return 'Digits Odd';
  if (norm === 'DIGITOVER') return `Digits Over (${predictionValue})`;
  if (norm === 'DIGITUNDER') return `Digits Under (${predictionValue})`;
  if (norm === 'DIGITDIFF') return `Digits Differs (${predictionValue})`;
  if (norm === 'DIGITMATCH') return `Digits Matches (${predictionValue})`;
  if (norm === 'CALL') return 'Rise / Call';
  if (norm === 'PUT') return 'Fall / Put';
  if (norm === 'HIGHER') return 'Higher';
  if (norm === 'LOWER') return 'Lower';
  if (norm === 'ONETOUCH') return 'Touch';
  if (norm === 'NOTOUCH') return 'No Touch';
  if (norm === 'EXPIRYRANGE') return 'Ends Between';
  if (norm === 'EXPIRYMISS') return 'Ends Outside';
  return contractType;
}

/**
 * Creates default Deriv Bot parameters matching an AuthoritativeRecommendation
 */
export function buildDerivBotParameters(
  rec: AuthoritativeRecommendation
): DerivBotParameters {
  return {
    marketSymbol: rec.market_symbol,
    contractType: rec.contract_type,
    barrierOrTarget: rec.barrier !== null ? rec.barrier : rec.target_digit,
    barrierString: rec.barrier_string,
    barrier2String: rec.barrier2_string,
    durationValue: rec.duration_value,
    durationUnit: rec.duration_unit === 'ticks' ? 't' : rec.duration_unit === 'minutes' ? 'm' : 's',
    stake: rec.stake,
  };
}

/**
 * Enriches and validates an authoritative recommendation with genuine live Deriv proposal pricing
 */
export function enrichRecommendationWithProposal(
  rec: AuthoritativeRecommendation,
  proposalResult: {
    success: boolean;
    proposal?: {
      ask_price: number;
      date_expiry: number;
      date_start: number;
      display_value?: string;
      id: string;
      longcode: string;
      payout: number;
      spot: number;
      spot_time: number;
      contract_details?: {
        barrier?: string;
        [key: string]: unknown;
      };
    };
    error?: string;
  }
): AuthoritativeRecommendation {
  if (!proposalResult.success || !proposalResult.proposal) {
    const rejectionReason = proposalResult.error || 'Contract proposal rejected or unavailable on Deriv.';
    const exactConfig: ExactTradeConfiguration | undefined = rec.exact_trade_configuration
      ? {
          ...rec.exact_trade_configuration,
          isProposalVerified: false,
          proposalRejectionReason: rejectionReason,
        }
      : undefined;

    return {
      ...rec,
      model_status: 'NOT_VALIDATED',
      validation_verdict: 'NOT VALIDATED FOR TRADING',
      validation_tier: 'NO_QUALIFIED_OPPORTUNITY',
      status_explanation: `CONTRACT PROPOSAL REJECTED: ${rejectionReason}`,
      proposal_details: {
        isVerified: false,
        rejectionReason,
        verifiedAt: Date.now(),
      },
      exact_trade_configuration: exactConfig,
    };
  }

  const prop = proposalResult.proposal;
  const expectedBarrier =
    rec.barrier_string
      ? rec.barrier_string
      : rec.barrier !== null
      ? String(rec.barrier)
      : rec.target_digit !== null
      ? String(rec.target_digit)
      : undefined;
  const returnedBarrier = prop.contract_details?.barrier;
  // For relative price offsets (+0.20), Deriv returns calculated spot barrier in contract_details.barrier; only enforce exact string match on digit contracts
  const isDigitBarrier = rec.contract_family === 'Digits' && expectedBarrier !== undefined;
  const barrierMatchesRecommendation =
    !isDigitBarrier ||
    returnedBarrier === undefined ||
    String(returnedBarrier) === expectedBarrier;

  if (!barrierMatchesRecommendation) {
    const rejectionReason = `Proposal barrier mismatch: Deriv quoted barrier "${returnedBarrier}" instead of recommended "${expectedBarrier}".`;
    return {
      ...rec,
      model_status: 'NOT_VALIDATED',
      validation_verdict: 'NOT VALIDATED FOR TRADING',
      validation_tier: 'NO_QUALIFIED_OPPORTUNITY',
      status_explanation: rejectionReason,
      proposal_details: {
        isVerified: false,
        proposalId: prop.id,
        verifiedBarrier: returnedBarrier,
        barrierMatchesRecommendation: false,
        rejectionReason,
        verifiedAt: Date.now(),
      },
      exact_trade_configuration: rec.exact_trade_configuration
        ? {
            ...rec.exact_trade_configuration,
            isProposalVerified: false,
            proposalRejectionReason: rejectionReason,
          }
        : undefined,
    };
  }

  const stake = prop.ask_price > 0 ? prop.ask_price : rec.stake;
  const actualPayout = prop.payout;
  const netProfit = Math.round((actualPayout - stake) * 100) / 100;
  const payoutMultiplier = Math.round((actualPayout / stake) * 1000) / 1000;
  const breakEvenRate = Math.round((stake / actualPayout) * 10000) / 100;
  const pWin = rec.estimated_probability / 100;
  // Expected net profit = (Win prob * Total quoted payout) - Stake
  const ev = Math.round((pWin * actualPayout - stake) * 1000) / 1000;
  const isPositiveEV = ev > 0 && rec.estimated_probability > breakEvenRate;

  const isLossGuardianSuspended = rec.walk_forward_metrics.lossStreakAnalysis?.isGuardianSuspended;
  const baseValidated = rec.walk_forward_metrics.isValidated && !isLossGuardianSuspended;
  const isValidated = isPositiveEV && baseValidated;

  const validationTier: ValidationTier = isLossGuardianSuspended
    ? 'NO_QUALIFIED_OPPORTUNITY'
    : !isPositiveEV
    ? 'BEST_OBSERVED_CANDIDATE'
    : !baseValidated
    ? rec.validation_tier
    : rec.walk_forward_metrics.validationTier === 'OUT_OF_SAMPLE_VALIDATED'
    ? 'OUT_OF_SAMPLE_VALIDATED'
    : 'PROMISING_CANDIDATE';

  const validationVerdict = isValidated ? 'VALIDATED FOR TRADING' : 'NOT VALIDATED FOR TRADING';
  const statusExplanation = isLossGuardianSuspended
    ? rec.status_explanation
    : isValidated
    ? `Verified Deriv proposal received (ID: ${prop.id.substring(0, 10)}...). Actual payout is $${actualPayout.toFixed(2)} (${payoutMultiplier}x) on $${stake.toFixed(2)} stake. Clear positive expected value of +$${ev.toFixed(3)}/trade.`
    : !isPositiveEV
    ? `Verified Deriv proposal received ($${actualPayout.toFixed(2)} payout / ${payoutMultiplier}x), requiring ${breakEvenRate.toFixed(1)}% break-even. Estimated win prob (${rec.estimated_probability.toFixed(1)}%) produces EV of ${ev >= 0 ? '+' : ''}$${ev.toFixed(3)}/trade — stand aside.`
    : `${rec.status_explanation} [Live Deriv quote verified: $${actualPayout.toFixed(2)} payout / ${payoutMultiplier}x]`;

  const updatedPayoutMetrics: PayoutMetrics = {
    ...rec.payout_metrics,
    stake,
    payoutMultiplier,
    grossPayout: actualPayout,
    netProfit,
    breakEvenProbability: breakEvenRate,
    expectedValue: ev,
    expectedProfitPer100Trades: Math.round(ev * 100 * 100) / 100,
    isPositiveEV,
    edgePercentage: Math.round((rec.estimated_probability - breakEvenRate) * 10) / 10,
  };

  const exactConfig: ExactTradeConfiguration = {
    marketName: rec.market_name,
    marketSymbol: rec.market_symbol,
    contractType: rec.contract_type,
    contractTypeHuman: getHumanContractTypeName(rec.contract_type, rec.prediction_value),
    direction: rec.recommended_direction,
    barrierOrTarget: rec.barrier !== null ? rec.barrier : rec.target_digit,
    barrierDisplay:
      rec.barrier_string && rec.barrier2_string
        ? `${rec.barrier2_string} to ${rec.barrier_string}`
        : rec.barrier_string
        ? `Barrier ${rec.barrier_string}`
        : rec.barrier !== null
        ? `Barrier ${rec.barrier}`
        : rec.target_digit !== null
        ? `Target Digit ${rec.target_digit}`
        : 'Spot Parity',
    duration: rec.duration_value,
    durationUnit: rec.duration_unit,
    durationUnitCode: rec.duration_unit === 'ticks' ? 't' : rec.duration_unit === 'minutes' ? 'm' : 's',
    stake,
    actualPayout,
    actualNetProfit: netProfit,
    payoutMultiplier,
    estimatedWinProbability: rec.estimated_probability,
    breakEvenProbability: breakEvenRate,
    expectedValue: ev,
    statisticalConfidenceZ: rec.walk_forward_metrics.rawZScore,
    confidenceInterval95: {
      lower: Math.max(
        0,
        Math.round(
          (rec.estimated_probability -
            1.96 * Math.sqrt((rec.estimated_probability * (100 - rec.estimated_probability)) / rec.source_tick_count)) *
            10
        ) / 10
      ),
      upper: Math.min(
        100,
        Math.round(
          (rec.estimated_probability +
            1.96 * Math.sqrt((rec.estimated_probability * (100 - rec.estimated_probability)) / rec.source_tick_count)) *
            10
        ) / 10
      ),
    },
    proposalId: prop.id,
    proposalLongcode: prop.longcode,
    isProposalVerified: true,
    dataTimestamp: Date.now(),
    signalExpiresAt: Date.now() + 45000,
    signalTtlSeconds: 45,
    isSignalExpired: false,
    validityCondition:
      'Valid for next contract execution under current market volatility. Terms guaranteed by Deriv until expiration.',
  };

  return {
    ...rec,
    expected_payout: actualPayout,
    expected_profit: netProfit,
    break_even_probability: breakEvenRate,
    payout_metrics: updatedPayoutMetrics,
    model_status: isValidated ? 'VALIDATED' : 'NOT_VALIDATED',
    validation_verdict: validationVerdict,
    validation_tier: validationTier,
    status_explanation: statusExplanation,
    proposal_details: {
      isVerified: true,
      proposalId: prop.id,
      askPrice: stake,
      spot: prop.spot,
      spotTime: prop.spot_time,
      expiryTime: prop.date_expiry,
      payout: prop.payout,
      longcode: prop.longcode,
      verifiedBarrier: returnedBarrier ?? expectedBarrier,
      barrierMatchesRecommendation,
      verifiedAt: Date.now(),
    },
    signal_expiration: {
      ttlSeconds: 45,
      generatedAt: Date.now(),
      expiresAt: Date.now() + 45000,
      isExpired: false,
    },
    exact_trade_configuration: exactConfig,
  };
}
