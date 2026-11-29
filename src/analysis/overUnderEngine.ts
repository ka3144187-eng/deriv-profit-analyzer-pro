/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DerivSymbol, ProposalContractDetails } from '../types/deriv';
import {
  BestObservedCandidate,
  OverUnderBarrierEvaluation,
  OverUnderDeepDiagnostics,
  OverUnderMethodSignal,
  OverUnderRankedRow,
  PredictionResult,
  RiskGuardianState,
  StrategyParameters,
} from '../types/strategy';
import {
  computeAutocorrelationAndLjungBox,
  computeRunsTest,
  evaluateCausalBinaryWalkForward,
  resolveEvidenceRequirements,
  twoTailedPValue,
  wilsonInterval,
} from './causalUtils';
import { getMarketCalibrationProfile } from './marketProfiles';
import { isStrategySuspended } from './riskManager';
import {
  buildAuthoritativeRecommendation,
  buildDerivBotParameters,
  calculatePayoutMetrics,
  computeMultiWindowMetrics,
  getStandardPayoutMultiplier,
  runWalkForwardValidation,
} from './validationEngine';

/**
 * Evaluates all barriers 0-9 (for display in the 0-9 barrier breakdown matrix)
 */
export function evaluateAllOverUnderBarriers(digits: number[]): OverUnderBarrierEvaluation[] {
  const n = digits.length;
  if (n === 0) return [];

  const recentWindowSize = Math.min(50, Math.max(15, Math.floor(n / 3)));
  const olderWindowSize = n - recentWindowSize;
  const recentDigits = digits.slice(-recentWindowSize);
  const olderDigits = digits.slice(0, olderWindowSize);
  const zThreshold = 2.24;

  const evaluations: OverUnderBarrierEvaluation[] = [];

  for (let barrier = 0; barrier <= 9; barrier++) {
    let overCount = 0;
    let underCount = 0;
    let equalCount = 0;
    let recentOverCount = 0;
    let recentUnderCount = 0;
    let olderOverCount = 0;
    let olderUnderCount = 0;

    for (const d of digits) {
      if (d > barrier) overCount++;
      else if (d < barrier) underCount++;
      else equalCount++;
    }
    for (const d of recentDigits) {
      if (d > barrier) recentOverCount++;
      else if (d < barrier) recentUnderCount++;
    }
    for (const d of olderDigits) {
      if (d > barrier) olderOverCount++;
      else if (d < barrier) olderUnderCount++;
    }

    const overPct = (overCount / n) * 100;
    const underPct = (underCount / n) * 100;
    const equalPct = (equalCount / n) * 100;

    const overRecentPct = recentWindowSize > 0 ? (recentOverCount / recentWindowSize) * 100 : 0;
    const overOlderPct = olderWindowSize > 0 ? (olderOverCount / olderWindowSize) * 100 : overPct;
    const underRecentPct = recentWindowSize > 0 ? (recentUnderCount / recentWindowSize) * 100 : 0;
    const underOlderPct = olderWindowSize > 0 ? (olderUnderCount / olderWindowSize) * 100 : underPct;

    const overTheo = ((9 - barrier) / 10) * 100;
    const underTheo = (barrier / 10) * 100;

    const pTheoOver = (9 - barrier) / 10;
    const seOver = pTheoOver > 0 && pTheoOver < 1 ? Math.sqrt((pTheoOver * (1 - pTheoOver)) / n) : 0;
    const rawOverZScore = seOver > 0 ? (overPct / 100 - pTheoOver) / seOver : 0;

    const pTheoUnder = barrier / 10;
    const seUnder = pTheoUnder > 0 && pTheoUnder < 1 ? Math.sqrt((pTheoUnder * (1 - pTheoUnder)) / n) : 0;
    const rawUnderZScore = seUnder > 0 ? (underPct / 100 - pTheoUnder) / seUnder : 0;

    const overSignificant =
      barrier < 9 &&
      n >= 50 &&
      rawOverZScore >= zThreshold &&
      overRecentPct > overTheo &&
      overOlderPct > overTheo;

    const underSignificant =
      barrier > 0 &&
      n >= 50 &&
      rawUnderZScore >= zThreshold &&
      underRecentPct > underTheo &&
      underOlderPct > underTheo;

    let recommendedDirection: 'OVER' | 'UNDER' | null = null;
    if (overSignificant && (!underSignificant || rawOverZScore >= rawUnderZScore)) {
      recommendedDirection = 'OVER';
    } else if (underSignificant) {
      recommendedDirection = 'UNDER';
    }

    evaluations.push({
      barrier,
      overCount,
      overPercentage: Math.round(overPct * 10) / 10,
      overTheoretical: Math.round(overTheo * 10) / 10,
      overRecentPercentage: Math.round(overRecentPct * 10) / 10,
      overLongTermPercentage: Math.round(overOlderPct * 10) / 10,
      overZScore: Math.round(rawOverZScore * 100) / 100,
      rawOverZScore,
      underCount,
      underPercentage: Math.round(underPct * 10) / 10,
      underTheoretical: Math.round(underTheo * 10) / 10,
      underRecentPercentage: Math.round(underRecentPct * 10) / 10,
      underLongTermPercentage: Math.round(underOlderPct * 10) / 10,
      underZScore: Math.round(rawUnderZScore * 100) / 100,
      rawUnderZScore,
      equalCount,
      equalPercentage: Math.round(equalPct * 10) / 10,
      sampleSize: n,
      overAdvantage: Math.round((overPct - overTheo) * 10) / 10,
      underAdvantage: Math.round((underPct - underTheo) * 10) / 10,
      overLossCount: n - overCount,
      underLossCount: n - underCount,
      isSignificant: overSignificant || underSignificant,
      recommendedDirection,
    });
  }

  return evaluations;
}

interface CandidateInternal {
  row: Omit<OverUnderRankedRow, 'rank'>;
  methodSignals: OverUnderMethodSignal[];
  ljungBoxStat: number;
  ljungBoxPValue: number;
  clusteringRatio: number;
  windowDivergencePct: number;
  oosNetPnL: number;
  oosAveragePayout: number;
  oosMaxLossStreak: number;
  safetyMarginPct: number;
  brierModel: number;
  brierBaseline: number;
}

/**
 * Independent Multi-Method Statistical Engine for Over/Under Contracts
 * Zero look-ahead leakage: model probabilities are strictly separated from causal walk-forward validation.
 */
export function runDedicatedOverUnderEngine(input: {
  symbol: string;
  digits: number[];
  params: StrategyParameters;
  marketInfo?: DerivSymbol | null;
  digitStats: PredictionResult['digitStats'];
  nextDigitForecast: PredictionResult['nextDigitForecast'];
  quotedProposals?: Record<string, ProposalContractDetails>;
  riskGuardianState?: RiskGuardianState;
}): PredictionResult {
  const {
    symbol,
    digits,
    params,
    marketInfo,
    digitStats,
    nextDigitForecast,
    quotedProposals,
    riskGuardianState,
  } = input;

  const n = digits.length;
  const now = Date.now();
  const minRequiredSample = 30;
  const profile = getMarketCalibrationProfile(symbol);
  const stake = Math.max(0.35, params.stake ?? 1.0);
  const durationTicks = Math.max(1, params.durationTicks ?? 1);
  const evReq = resolveEvidenceRequirements(params, 2.24, profile.minSampleForValidation);
  const minEVThreshold = evReq.minEV;
  const minSampleReq = evReq.minSample;
  const userBarrier = params.barrierDigit;

  // Compute global digit repetition rate (adjacent equal digits)
  let adjacentRepeats = 0;
  for (let i = 1; i < n; i++) {
    if (digits[i] === digits[i - 1]) adjacentRepeats++;
  }
  const digitRepetitionRatePct =
    n > 1 ? Math.round((adjacentRepeats / (n - 1)) * 1000) / 10 : 10.0;

  // Define rolling window sizes
  const shortN = Math.min(100, Math.max(25, Math.floor(n * 0.2)));
  const medN = Math.min(500, Math.max(shortN, Math.floor(n * 0.5)));
  const shortDigits = digits.slice(-shortN);
  const medDigits = digits.slice(-medN);

  const barrierEvaluations = evaluateAllOverUnderBarriers(digits);
  const candidates: CandidateInternal[] = [];

  // Screen all 18 valid Over/Under contracts: OVER (0..8) and UNDER (1..9)
  const specs: Array<{ direction: 'OVER' | 'UNDER'; barrier: number }> = [];
  for (let b = 0; b <= 8; b++) specs.push({ direction: 'OVER', barrier: b });
  for (let b = 1; b <= 9; b++) specs.push({ direction: 'UNDER', barrier: b });

  const zThreshold = evReq.minZ; // Bonferroni & strictness adjusted threshold across 18 barrier options

  for (const spec of specs) {
    const { direction, barrier } = spec;
    const contractType: 'DIGITOVER' | 'DIGITUNDER' =
      direction === 'OVER' ? 'DIGITOVER' : 'DIGITUNDER';
    const isWinDigit = (d: number) => (direction === 'OVER' ? d > barrier : d < barrier);

    const pTheo = direction === 'OVER' ? (9 - barrier) / 10 : barrier / 10;
    const theoPct = pTheo * 100;

    // 1. Payout: Use real Deriv proposal quote when available; otherwise calibrated baseline
    const proposalKey = `${contractType}_${barrier}`;
    const quote = quotedProposals?.[proposalKey];
    let effectiveStake = stake;
    let totalQuotedPayout: number;
    let payoutMultiplier: number;
    let isProposalQuoted = false;

    if (quote && quote.payout > 0) {
      effectiveStake = quote.ask_price > 0 ? quote.ask_price : stake;
      totalQuotedPayout = quote.payout;
      payoutMultiplier = Math.round((totalQuotedPayout / effectiveStake) * 1000) / 1000;
      isProposalQuoted = true;
    } else {
      payoutMultiplier = getStandardPayoutMultiplier(contractType, barrier).multiplier;
      totalQuotedPayout = Math.round(effectiveStake * payoutMultiplier * 100) / 100;
    }

    const breakEvenProb = effectiveStake / totalQuotedPayout;
    const breakEvenPct = Math.round(breakEvenProb * 1000) / 10;

    // 2. Binary win/loss series & window frequencies
    const series: number[] = new Array(n);
    let wins = 0;
    let equals = 0;
    for (let i = 0; i < n; i++) {
      const d = digits[i];
      if (isWinDigit(d)) {
        series[i] = 1;
        wins++;
      } else {
        series[i] = 0;
        if (d === barrier) equals++;
      }
    }
    const losses = n - wins;
    const empFreq = (wins / n) * 100;

    let shortWins = 0;
    for (const d of shortDigits) if (isWinDigit(d)) shortWins++;
    const shortPct = shortN > 0 ? (shortWins / shortN) * 100 : empFreq;

    let medWins = 0;
    for (const d of medDigits) if (isWinDigit(d)) medWins++;
    const medPct = medN > 0 ? (medWins / medN) * 100 : empFreq;

    const windowDivergencePct = Math.round(Math.abs(shortPct - empFreq) * 10) / 10;

    // 3. Method 1: Multi-Window Bayesian Shrinkage (Beta-Binomial)
    const kappa = profile.bayesianPriorStrength;
    const pBayesLong = (wins + kappa * pTheo) / (n + kappa);
    const pBayesMed = (medWins + 0.5 * kappa * pTheo) / (medN + 0.5 * kappa);
    const pBayesShort = (shortWins + 0.35 * kappa * pTheo) / (shortN + 0.35 * kappa);

    // Dampen if short window disagrees with full-sample lean direction
    const directionalAgreement =
      (shortPct - theoPct) * (empFreq - theoPct) >= 0 ? 1.0 : 0.55;
    const rawM1 = 0.25 * pBayesShort + 0.35 * pBayesMed + 0.4 * pBayesLong;
    const pM1 = pTheo + (rawM1 - pTheo) * directionalAgreement;

    // 4. Method 2: Autocorrelation & Lag-1 Markov Conditional Dependence
    const ac = computeAutocorrelationAndLjungBox(series);
    const lastState = series[n - 1];
    let condTotal = 0;
    let condWins = 0;
    for (let i = 1; i < n; i++) {
      if (series[i - 1] === lastState) {
        condTotal++;
        if (series[i] === 1) condWins++;
      }
    }
    const pMarkovRaw = (condWins + 30 * pTheo) / (condTotal + 30);
    // Trust conditional Markov transition only when Ljung-Box shows p < 0.05 and meaningful lag-1 corr
    const markovConfidenceWeight =
      ac.pValue < 0.05 && Math.abs(ac.lag1) >= 0.075
        ? Math.min(1, (0.05 - ac.pValue) / 0.04)
        : 0;
    const pM2 = markovConfidenceWeight * pMarkovRaw + (1 - markovConfidenceWeight) * pBayesLong;

    // 5. Method 3: Runs Test & Clustering Adjustment
    const runs = computeRunsTest(series);
    const isClusteredNoise = Math.abs(runs.runsZ) > 2.0;
    const pM3 = isClusteredNoise
      ? pTheo + (pBayesLong - pTheo) * 0.6
      : pBayesLong;

    // 6. Strictly Causal Walk-Forward Backtest (zero look-ahead leakage into pCombined!)
    const causalOOS = evaluateCausalBinaryWalkForward({
      series,
      pTheo,
      kappa,
      quotedPayout: totalQuotedPayout,
      effectiveStake,
      breakEvenPct,
      horizonTicks: durationTicks,
    });

    // 7. Combine purely historical/analytical methods (NEVER blend OOS slice into model estimate)
    const pCombined = 0.55 * pM1 + 0.25 * pM2 + 0.20 * pM3;
    const modelProbPct = Math.round(pCombined * 1000) / 10;

    // Model uncertainty = binomial SE + cross-window dispersion
    const seModel = Math.sqrt((pCombined * (1 - pCombined)) / n);
    const windowSpread = Math.abs(pBayesShort - pBayesLong);
    const totalUncertainty = Math.sqrt(seModel * seModel + 0.25 * windowSpread * windowSpread);
    const safetyDeduction = profile.safetyMarginZ * totalUncertainty;
    const pConservative = Math.max(0.005, pCombined - safetyDeduction);
    const conservativeProbPct = Math.round(pConservative * 1000) / 10;
    const safetyMarginPct = Math.round(safetyDeduction * 1000) / 10;

    // 8. Exact Deriv Payout-Adjusted Profitability
    const expectedValue =
      Math.round((pCombined * totalQuotedPayout - effectiveStake) * 1000) / 1000;
    const conservativeEV =
      Math.round((pConservative * totalQuotedPayout - effectiveStake) * 1000) / 1000;

    // Z-score against theoretical probability
    const seTheo = Math.sqrt((pTheo * (1 - pTheo)) / n);
    const rawZ = seTheo > 0 ? (wins / n - pTheo) / seTheo : 0;
    const pVal = twoTailedPValue(rawZ);
    const ci = wilsonInterval(wins, n);

    // 9. Strict causal qualification checks (including per-strategy suspension & train-slice gate)
    const stratSuspension = isStrategySuspended(riskGuardianState, symbol, contractType);
    const passesSample = n >= minSampleReq;
    const passesEV = expectedValue > minEVThreshold && conservativeEV > 0;
    const passesOOS =
      causalOOS.oosTotal >= 20 &&
      causalOOS.oosEV > 0 &&
      causalOOS.oosWinRatePct > breakEvenPct &&
      causalOOS.foldsPassed >= 2;
    const passesTrainAndZ = rawZ >= zThreshold && causalOOS.trainSliceZ >= 1.5;
    const passesCalibration =
      causalOOS.brierModel <= Math.min(0.25, causalOOS.brierBaseline + 0.005);
    const passesRegime = windowDivergencePct <= profile.regimeDivergenceLimitPct;
    const passesRisk = !riskGuardianState?.isSuspended && !stratSuspension;

    const isSignificant =
      passesSample &&
      passesEV &&
      passesOOS &&
      passesTrainAndZ &&
      passesCalibration &&
      passesRegime &&
      passesRisk;

    let significanceReason = '';
    if (!passesRisk) {
      significanceReason = stratSuspension
        ? stratSuspension.reason
        : `Risk Guardian Suspended: ${riskGuardianState?.suspensionReasons[0] ?? 'limit reached'}`;
    } else if (isSignificant) {
      significanceReason = `Validated Positive EV (+$${expectedValue.toFixed(3)}/trade, Safe +$${conservativeEV.toFixed(3)}): Model prob ${modelProbPct.toFixed(1)}% clears ${breakEvenPct.toFixed(1)}% break-even with causal OOS ${causalOOS.oosWinRatePct.toFixed(1)}% (${causalOOS.foldsPassed}/3 folds, z=${rawZ.toFixed(2)}, p=${pVal.toFixed(3)}).`;
    } else if (!passesSample) {
      significanceReason = `Insufficient sample (${n} < ${minSampleReq} ticks required for ${profile.symbol} evidence gate).`;
    } else if (!passesRegime) {
      significanceReason = `Unstable digit regime: short-term window (${shortPct.toFixed(1)}%) diverges ${windowDivergencePct.toFixed(1)}% from full baseline (${empFreq.toFixed(1)}%).`;
    } else if (expectedValue <= minEVThreshold) {
      significanceReason = `Negative/insufficient EV ($${expectedValue.toFixed(3)}): Model prob ${modelProbPct.toFixed(1)}% does not justify ${payoutMultiplier}x payout (break-even: ${breakEvenPct.toFixed(1)}%).`;
    } else if (conservativeEV <= 0) {
      significanceReason = `Fails uncertainty safety margin: Conservative lower-bound prob ${conservativeProbPct.toFixed(1)}% falls below ${breakEvenPct.toFixed(1)}% break-even (MoE margin -${safetyMarginPct.toFixed(1)}%).`;
    } else if (!passesOOS) {
      significanceReason = `Failed causal walk-forward backtest: unseen OOS win rate ${causalOOS.oosWinRatePct.toFixed(1)}% (EV $${causalOOS.oosEV.toFixed(3)}, ${causalOOS.foldsPassed}/3 folds) did not hold above ${breakEvenPct.toFixed(1)}% break-even.`;
    } else if (!passesCalibration) {
      significanceReason = `Failed probability calibration (Brier ${causalOOS.brierModel.toFixed(4)} vs baseline ${causalOOS.brierBaseline.toFixed(4)}).`;
    } else {
      significanceReason = `Sub-threshold causal significance (z=${rawZ.toFixed(2)} vs ${zThreshold.toFixed(2)}, trainZ=${causalOOS.trainSliceZ.toFixed(2)} across 18 barriers).`;
    }

    const methodSignals: OverUnderMethodSignal[] = [
      {
        methodName: 'Multi-Window Bayesian Shrinkage',
        weight: 0.55,
        estimatedWinProbPct: Math.round(pM1 * 1000) / 10,
        summary: `Short ${shortPct.toFixed(1)}% / Med ${medPct.toFixed(1)}% / Long ${empFreq.toFixed(1)}% shrunk with κ=${kappa} prior.`,
      },
      {
        methodName: 'Autocorrelation & Markov Lag-1',
        weight: 0.25,
        estimatedWinProbPct: Math.round(pM2 * 1000) / 10,
        summary: `r1=${ac.lag1.toFixed(3)}, Ljung-Box Q=${ac.qStat.toFixed(2)} (p=${ac.pValue.toFixed(3)}).`,
      },
      {
        methodName: 'Runs Clustering & Repetition',
        weight: 0.20,
        estimatedWinProbPct: Math.round(pM3 * 1000) / 10,
        summary: `Runs Z=${runs.runsZ.toFixed(2)}, ratio=${runs.clusteringRatio.toFixed(2)}, digit repeat=${digitRepetitionRatePct.toFixed(1)}%.`,
      },
      {
        methodName: 'Causal Unseen Walk-Forward (Validation Only)',
        weight: 0.0,
        estimatedWinProbPct: causalOOS.oosWinRatePct,
        summary: `Causal OOS ${causalOOS.oosWins}/${causalOOS.oosTotal} (${causalOOS.oosWinRatePct.toFixed(1)}%), EV ${causalOOS.oosEV >= 0 ? '+' : ''}$${causalOOS.oosEV.toFixed(3)}, Brier ${causalOOS.brierModel.toFixed(4)}, ${causalOOS.foldsPassed}/3 folds.`,
      },
    ];

    candidates.push({
      row: {
        barrier,
        direction,
        contractType,
        winningCount: wins,
        losingCount: losses,
        equalCount: equals,
        empiricalFrequency: Math.round(empFreq * 10) / 10,
        modelProbability: modelProbPct,
        conservativeProbability: conservativeProbPct,
        theoreticalFrequency: Math.round(theoPct * 10) / 10,
        excessEdge: Math.round((empFreq - theoPct) * 10) / 10,
        payoutMultiplier,
        quotedPayout: totalQuotedPayout,
        quotedAskPrice: effectiveStake,
        isProposalQuoted,
        breakEvenFrequency: breakEvenPct,
        expectedValue,
        conservativeEV,
        outOfSampleWinRate: causalOOS.oosWinRatePct,
        outOfSampleEV: causalOOS.oosEV,
        outOfSampleWins: causalOOS.oosWins,
        outOfSampleTotal: causalOOS.oosTotal,
        sampleSize: n,
        rawZScore: rawZ,
        zScore: Math.round(rawZ * 100) / 100,
        confidenceInterval: {
          lowerBound: ci.lower,
          upperBound: ci.upper,
          marginOfError: ci.moe,
        },
        isSignificant,
        significanceReason,
        recentWindowFrequency: Math.round(shortPct * 10) / 10,
        mediumWindowFrequency: Math.round(medPct * 10) / 10,
        longerWindowFrequency: Math.round(empFreq * 10) / 10,
        autocorrelationLag1: ac.lag1,
        runsTestZ: runs.runsZ,
      },
      methodSignals,
      ljungBoxStat: ac.qStat,
      ljungBoxPValue: ac.pValue,
      clusteringRatio: runs.clusteringRatio,
      windowDivergencePct,
      oosNetPnL: causalOOS.oosNetPnL,
      oosAveragePayout: totalQuotedPayout,
      oosMaxLossStreak: causalOOS.maxOOSLossStreak,
      safetyMarginPct,
      brierModel: causalOOS.brierModel,
      brierBaseline: causalOOS.brierBaseline,
    });
  }

  // Sort strictly by validated status -> conservative EV -> out-of-sample EV -> model EV -> rawZ
  candidates.sort((a, b) => {
    if (a.row.isSignificant !== b.row.isSignificant) {
      return a.row.isSignificant ? -1 : 1;
    }
    const aCons = a.row.conservativeEV ?? -999;
    const bCons = b.row.conservativeEV ?? -999;
    if (Math.abs(bCons - aCons) > 0.002) {
      return bCons - aCons;
    }
    const aOOS = a.row.outOfSampleEV ?? -999;
    const bOOS = b.row.outOfSampleEV ?? -999;
    if (Math.abs(bOOS - aOOS) > 0.003) {
      return bOOS - aOOS;
    }
    const aEV = a.row.expectedValue ?? -999;
    const bEV = b.row.expectedValue ?? -999;
    if (Math.abs(bEV - aEV) > 0.003) {
      return bEV - aEV;
    }
    return b.row.rawZScore - a.row.rawZScore;
  });

  const rankedOverUnderRows: OverUnderRankedRow[] = candidates.map((c, idx) => ({
    ...c.row,
    rank: idx + 1,
  }));

  const bestInternal = candidates[0];
  const bestRow = rankedOverUnderRows[0];

  // Deep validation integration for the top candidate
  const targetBarrier = bestRow.barrier;
  const targetDir = bestRow.direction;
  const contractType = bestRow.contractType;
  const ouEvaluator = (idx: number) =>
    targetDir === 'OVER' ? digits[idx] > targetBarrier : digits[idx] < targetBarrier;

  const modelProbForRec = bestRow.modelProbability ?? bestRow.empiricalFrequency;
  const multiWindowMetrics = computeMultiWindowMetrics(
    ouEvaluator,
    n,
    bestRow.theoreticalFrequency
  );

  const liveLossStreak = riskGuardianState?.consecutiveLosses ?? 0;
  const walkForwardMetrics = runWalkForwardValidation(
    ouEvaluator,
    n,
    bestRow.theoreticalFrequency,
    bestRow.payoutMultiplier ?? 1.9,
    zThreshold,
    18,
    params.consecutiveLossLimit ?? 3,
    liveLossStreak,
    digits
  );
  walkForwardMetrics.brierScore = bestInternal.brierModel;
  walkForwardMetrics.baselineBrierScore = bestInternal.brierBaseline;
  walkForwardMetrics.outOfSampleWinRate = bestRow.outOfSampleWinRate ?? walkForwardMetrics.outOfSampleWinRate;
  walkForwardMetrics.outOfSampleEV = bestRow.outOfSampleEV ?? walkForwardMetrics.outOfSampleEV;
  walkForwardMetrics.outOfSamplePnL = bestInternal.oosNetPnL;
  walkForwardMetrics.maxConsecutiveLosses = bestInternal.oosMaxLossStreak;

  // Enforce Over/Under conservative safety margin & Risk Guardian on walkForwardMetrics
  if (riskGuardianState?.isSuspended) {
    walkForwardMetrics.isValidated = false;
    walkForwardMetrics.validationTier = 'NO_QUALIFIED_OPPORTUNITY';
    walkForwardMetrics.rejectionReason = riskGuardianState.suspensionReasons.join(' ');
    walkForwardMetrics.lossStreakAnalysis.isGuardianSuspended = true;
    walkForwardMetrics.lossStreakAnalysis.guardianSuspensionReason =
      riskGuardianState.suspensionReasons.join(' ');
  } else if (!bestRow.isSignificant) {
    walkForwardMetrics.isValidated = false;
    walkForwardMetrics.validationTier =
      (bestRow.expectedValue ?? -1) > 0
        ? 'BEST_OBSERVED_CANDIDATE'
        : 'NO_QUALIFIED_OPPORTUNITY';
    walkForwardMetrics.rejectionReason = bestRow.significanceReason;
  } else {
    walkForwardMetrics.isValidated = true;
    walkForwardMetrics.validationTier =
      bestRow.rawZScore >= zThreshold && n >= minSampleReq
        ? 'OUT_OF_SAMPLE_VALIDATED'
        : 'PROMISING_CANDIDATE';
  }

  const payoutMetrics = calculatePayoutMetrics(
    contractType,
    targetBarrier,
    modelProbForRec,
    bestRow.payoutMultiplier,
    bestRow.quotedAskPrice ?? stake
  );

  const isActionableSignal =
    bestRow.isSignificant &&
    walkForwardMetrics.isValidated &&
    !riskGuardianState?.isSuspended;

  let signalClassification: BestObservedCandidate['signalClassification'] = 'NEUTRAL';
  if (isActionableSignal && (bestRow.conservativeEV ?? 0) > 0.02) {
    signalClassification = 'STRONG STATISTICAL BIAS';
  } else if ((bestRow.expectedValue ?? 0) > 0) {
    signalClassification = 'MODERATE STATISTICAL LEAN';
  } else if (bestRow.rawZScore >= 0.4) {
    signalClassification = 'WEAK STATISTICAL LEAN';
  }

  const bestObservedCandidate: BestObservedCandidate = {
    candidateName: `${bestRow.direction} ${bestRow.barrier}`,
    historicalFrequency: bestRow.empiricalFrequency,
    winningCount: bestRow.winningCount,
    losingCount: bestRow.losingCount,
    sampleSize: bestRow.sampleSize,
    theoreticalFrequency: bestRow.theoreticalFrequency,
    excessEdge: bestRow.excessEdge,
    rawZScore: bestRow.rawZScore,
    zScore: bestRow.zScore,
    zScoreThreshold: zThreshold,
    confidenceInterval: bestRow.confidenceInterval,
    signalClassification,
    tradingStatus: isActionableSignal ? 'ACTIVE STATISTICAL EDGE' : 'NO RELIABLE EDGE',
    explanation: `Top payout-adjusted candidate across 18 Over/Under options on ${symbol}: Model Win Prob ${modelProbForRec.toFixed(1)}% (Conservative ${bestRow.conservativeProbability?.toFixed(1)}%, Empirical ${bestRow.empiricalFrequency.toFixed(1)}%) vs Break-Even ${bestRow.breakEvenFrequency?.toFixed(1)}% at ${bestRow.payoutMultiplier}x${bestRow.isProposalQuoted ? ' (Live Deriv Quote)' : ''}. EV: ${(bestRow.expectedValue ?? 0) >= 0 ? '+' : ''}$${(bestRow.expectedValue ?? 0).toFixed(3)}/trade. ${bestRow.significanceReason}`,
  };

  const recommendedContract = isActionableSignal
    ? `${bestRow.direction} ${bestRow.barrier}`
    : 'NO TRADE';
  const recommendedSide: 'SIDE_A' | 'SIDE_B' | 'NEUTRAL' = isActionableSignal
    ? bestRow.direction === 'OVER'
      ? 'SIDE_A'
      : 'SIDE_B'
    : 'NEUTRAL';
  const signalStatus: PredictionResult['status'] = isActionableSignal
    ? 'ACTIVE'
    : 'NO_RELIABLE_SIGNAL';
  const signalStatusText = riskGuardianState?.isSuspended
    ? 'RISK GUARDIAN SUSPENDED'
    : isActionableSignal
    ? 'VALIDATED POSITIVE EV'
    : 'NO TRADE';

  const topEffectiveStake = bestRow.quotedAskPrice ?? stake;
  const detail = riskGuardianState?.isSuspended
    ? `SUSPENDED BY RISK GUARDIAN: ${riskGuardianState.suspensionReasons.join(' ')}`
    : isActionableSignal
    ? `Validated Positive EV on ${symbol}: ${bestRow.direction} Barrier ${bestRow.barrier} (${durationTicks}t, $${topEffectiveStake.toFixed(2)} stake). Model prob ${modelProbForRec.toFixed(1)}% (Conservative ${bestRow.conservativeProbability?.toFixed(1)}%) clears ${bestRow.breakEvenFrequency?.toFixed(1)}% break-even at ${bestRow.payoutMultiplier}x payout. Net EV: +$${(bestRow.expectedValue ?? 0).toFixed(3)}/trade. OOS Win Rate: ${bestRow.outOfSampleWinRate?.toFixed(1)}% (${bestRow.outOfSampleWins}/${bestRow.outOfSampleTotal}).`
    : `NO TRADE on ${symbol}: Across all 18 Over/Under options (Barriers 0–8 Over, 1–9 Under), none cleared both the break-even hurdle with uncertainty safety margin and out-of-sample walk-forward confirmation. Best observed was ${bestRow.direction} ${bestRow.barrier} (Model Prob: ${modelProbForRec.toFixed(1)}%, Break-Even: ${bestRow.breakEvenFrequency?.toFixed(1)}%, EV: ${(bestRow.expectedValue ?? 0) >= 0 ? '+' : ''}$${(bestRow.expectedValue ?? 0).toFixed(3)}). ${bestRow.significanceReason}`;

  const marketName = marketInfo?.display_name || symbol;
  const marketCategory =
    marketInfo?.market_display_name || 'Derived / Continuous Volatility Indices';

  const authoritativeRecommendation = buildAuthoritativeRecommendation({
    marketSymbol: symbol,
    marketName,
    marketCategory,
    contractFamily: 'Digits',
    contractType,
    recommendedDirection: targetDir,
    predictionValue: `${targetDir} ${targetBarrier}`,
    targetDigit: null,
    barrier: targetBarrier,
    durationUnit: 'ticks',
    durationValue: durationTicks,
    stake: topEffectiveStake,
    estimatedProbability: modelProbForRec,
    sourceTickCount: n,
    multiWindowMetrics,
    walkForwardMetrics,
    payoutMetrics,
  });

  // If we already have a live Deriv proposal quote for the selected top candidate, attach it immediately
  const topQuote = quotedProposals?.[`${contractType}_${targetBarrier}`];
  if (topQuote && authoritativeRecommendation.exact_trade_configuration) {
    authoritativeRecommendation.proposal_details = {
      isVerified: true,
      proposalId: topQuote.id,
      askPrice: topQuote.ask_price,
      spot: topQuote.spot,
      spotTime: topQuote.spot_time,
      expiryTime: topQuote.date_expiry,
      payout: topQuote.payout,
      longcode: topQuote.longcode,
      verifiedAt: now,
    };
    authoritativeRecommendation.exact_trade_configuration.proposalId = topQuote.id;
    authoritativeRecommendation.exact_trade_configuration.proposalLongcode = topQuote.longcode;
    authoritativeRecommendation.exact_trade_configuration.isProposalVerified = true;
  }

  const derivBotParameters = buildDerivBotParameters(authoritativeRecommendation);

  // Selected user barrier stats for Panel D / Side A vs Side B display
  const userEval =
    barrierEvaluations.find((b) => b.barrier === userBarrier) ??
    barrierEvaluations[5];
  const userOverCount = userEval?.overCount ?? 0;
  const userUnderCount = userEval?.underCount ?? 0;
  const userExactCount = userEval?.equalCount ?? 0;
  const userOverPct = userEval?.overPercentage ?? 0;
  const userUnderPct = userEval?.underPercentage ?? 0;
  const userExactPct = userEval?.equalPercentage ?? 0;
  const userTheoOver = userEval?.overTheoretical ?? 40;
  const userTheoUnder = userEval?.underTheoretical ?? 50;

  const userP = Math.max(userOverPct, userUnderPct) / 100;
  const userSe = Math.sqrt((Math.max(0.01, Math.min(0.99, userP)) * (1 - Math.max(0.01, Math.min(0.99, userP)))) / n);

  const overUnderDiagnostics: OverUnderDeepDiagnostics = {
    marketSymbol: symbol,
    marketCalibrationProfile: `${profile.label} (${profile.tickIntervalSeconds}s cadence, κ=${profile.bayesianPriorStrength})`,
    selectedDirection: isActionableSignal ? targetDir : null,
    selectedBarrier: isActionableSignal ? targetBarrier : null,
    combinedWinProbabilityPct: modelProbForRec,
    conservativeWinProbabilityPct: bestRow.conservativeProbability ?? modelProbForRec,
    safetyMarginPct: bestInternal.safetyMarginPct,
    autocorrelationLag1: bestRow.autocorrelationLag1 ?? 0,
    ljungBoxStat: bestInternal.ljungBoxStat,
    ljungBoxPValue: bestInternal.ljungBoxPValue,
    runsTestZ: bestRow.runsTestZ ?? 0,
    clusteringRatio: bestInternal.clusteringRatio,
    digitRepetitionRatePct,
    windowDivergencePct: bestInternal.windowDivergencePct,
    shortWindowPct: bestRow.recentWindowFrequency,
    mediumWindowPct: bestRow.mediumWindowFrequency ?? bestRow.empiricalFrequency,
    longWindowPct: bestRow.longerWindowFrequency,
    oosTotalPredictions: bestRow.outOfSampleTotal ?? 0,
    oosCorrectPredictions: bestRow.outOfSampleWins ?? 0,
    oosIncorrectPredictions:
      (bestRow.outOfSampleTotal ?? 0) - (bestRow.outOfSampleWins ?? 0),
    oosWinRatePct: bestRow.outOfSampleWinRate ?? bestRow.empiricalFrequency,
    oosNetPnL: bestInternal.oosNetPnL,
    oosAveragePayout: bestInternal.oosAveragePayout,
    oosMaxLossStreak: bestInternal.oosMaxLossStreak,
    methodSignals: bestInternal.methodSignals,
    proposalVerifiedCount: quotedProposals ? Object.keys(quotedProposals).length : 0,
  };

  return {
    hasAnalysis: true,
    isSufficientData: true,
    status: signalStatus,
    strategyKey: 'OVER_UNDER',
    strategyCategory: 'digits',
    symbol,
    sampleSize: n,
    minRequiredSample,
    requestedSampleSize: params.sampleSizeTarget,
    actualSampleSizeReceived: n,
    analyzedAt: now,
    nextDigitForecast,
    recommendedContract,
    bestObservedCandidate,
    statisticallyValidatedSignal: {
      hasValidSignal: isActionableSignal,
      contractName: recommendedContract,
      tradingStatus: isActionableSignal ? 'ACTIVE RELIABLE SIGNAL' : 'NO RELIABLE SIGNAL',
      statusText: signalStatusText,
      reason: detail,
      details: `Top candidate ${bestRow.direction} ${bestRow.barrier}: Model Prob ${modelProbForRec.toFixed(1)}% (Conservative ${bestRow.conservativeProbability?.toFixed(1)}%), Break-Even ${bestRow.breakEvenFrequency?.toFixed(1)}%, EV ${(bestRow.expectedValue ?? 0) >= 0 ? '+' : ''}$${(bestRow.expectedValue ?? 0).toFixed(3)}.`,
    },
    rankedOverUnderRows,
    contractTargetOrBarrier: isActionableSignal
      ? `Recommended: ${bestRow.direction} Barrier ${bestRow.barrier} (${durationTicks}t) · Inspected Barrier: ${userBarrier}`
      : `Inspected Barrier: ${userBarrier} · Best Candidate: ${bestRow.direction} ${bestRow.barrier} (Not Validated — Stand Aside)`,
    recommendedBarrier: isActionableSignal
      ? { barrier: bestRow.barrier, direction: bestRow.direction }
      : null,
    barrierEvaluations,
    historicalEmpiricalFrequency: {
      primaryPercentage: Math.round(Math.max(userOverPct, userUnderPct) * 10) / 10,
      primaryCount: userOverPct >= userUnderPct ? userOverCount : userUnderCount,
      totalSample: n,
      description: `Barrier ${userBarrier}: Over = ${userOverPct.toFixed(1)}% (${userOverCount}/${n}), Under = ${userUnderPct.toFixed(1)}% (${userUnderCount}/${n}), Equal = ${userExactCount} (${userExactPct.toFixed(1)}% loss on both). Theoretical: Over ${userTheoOver.toFixed(1)}%, Under ${userTheoUnder.toFixed(1)}%.`,
    },
    validationAccuracy: {
      accuracyPercentage: bestRow.outOfSampleWinRate ?? bestRow.empiricalFrequency,
      baselinePercentage: bestRow.breakEvenFrequency ?? bestRow.theoreticalFrequency,
      isReliable: isActionableSignal,
      description: isActionableSignal
        ? `Out-of-sample win rate (${bestRow.outOfSampleWinRate?.toFixed(1)}%) clears break-even (${bestRow.breakEvenFrequency?.toFixed(1)}%) with conservative positive EV.`
        : `No barrier passed both safety-margin EV and out-of-sample walk-forward confirmation.`,
    },
    uncertainty: {
      marginOfErrorPercentage: bestRow.confidenceInterval.marginOfError,
      lowerBoundPercentage: bestRow.confidenceInterval.lowerBound,
      upperBoundPercentage: bestRow.confidenceInterval.upperBound,
      confidenceLevel: 95,
      standardError: Math.round(userSe * 10000) / 10000,
    },
    signalStatusText,
    recommendation: recommendedContract,
    recommendedSide,
    recommendationDetail: detail,
    calculatedProbability: {
      sideA: {
        name: `OVER (${userBarrier})`,
        contractType: 'DIGITOVER',
        probability: Math.round((userOverPct / 100) * 1000) / 1000,
        percentage: Math.round(userOverPct * 10) / 10,
        sampleCount: userOverCount,
        theoreticalProbability: userTheoOver / 100,
      },
      sideB: {
        name: `UNDER (${userBarrier})`,
        contractType: 'DIGITUNDER',
        probability: Math.round((userUnderPct / 100) * 1000) / 1000,
        percentage: Math.round(userUnderPct * 10) / 10,
        sampleCount: userUnderCount,
        theoreticalProbability: userTheoUnder / 100,
      },
    },
    confidence: {
      confidenceLevel: 95,
      marginOfError: Math.round(1.96 * userSe * 1000) / 1000,
      lowerBound: Math.max(0, Math.round((userP - 1.96 * userSe) * 1000) / 1000),
      upperBound: Math.min(1, Math.round((userP + 1.96 * userSe) * 1000) / 1000),
      standardError: Math.round(userSe * 10000) / 10000,
      zScore: 1.96,
    },
    userParameters: params,
    digitStats,
    authoritativeRecommendation,
    multiWindowMetrics,
    walkForwardMetrics,
    payoutMetrics,
    derivBotParameters,
    overUnderDiagnostics,
    riskGuardianState,
  };
}
