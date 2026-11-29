/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  NextDigitForecast,
  PredictionResult,
  PriceStats,
  RiskGuardianState,
  StrategyPairKey,
  StrategyParameters,
} from '../types/strategy';
import { DerivSymbol, ProposalContractDetails } from '../types/deriv';
import {
  computeAutocorrelationAndLjungBox,
  normalCdf,
  resolveEvidenceRequirements,
  wilsonInterval,
} from './causalUtils';
import {
  calculatePayoutMetrics,
  computeMultiWindowMetrics,
  runWalkForwardValidation,
  buildAuthoritativeRecommendation,
  buildDerivBotParameters,
} from './validationEngine';
import { getMarketCalibrationProfile } from './marketProfiles';
import { isStrategySuspended } from './riskManager';
import { calculateConfidence } from './digitAnalysis';

export interface PriceAnalysisOptions {
  quotedProposals?: Record<string, ProposalContractDetails>;
  riskGuardianState?: RiskGuardianState;
  contractBarrierInfo?: {
    higherLowerBarrier?: string;
    touchBarrier?: string;
    rangeHighBarrier?: string;
    rangeLowBarrier?: string;
  };
}

/**
 * Computes Exponential Moving Average (EMA) of prices
 */
export function calculateEMA(prices: number[], period: number): number {
  if (prices.length === 0) return 0;
  if (prices.length < period) {
    const sum = prices.reduce((a, b) => a + b, 0);
    return sum / prices.length;
  }

  const k = 2 / (period + 1);
  let ema = prices.slice(0, period).reduce((a, b) => a + b, 0) / period;

  for (let i = period; i < prices.length; i++) {
    ema = prices[i] * k + ema * (1 - k);
  }

  return ema;
}

/**
 * Computes 14-period Tick Relative Strength Index (RSI)
 */
export function calculateTickRSI(prices: number[], period = 14): number {
  if (prices.length <= period) return 50;

  const changes: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    changes.push(prices[i] - prices[i - 1]);
  }

  const sampleChanges = changes.slice(-period);
  let totalGain = 0;
  let totalLoss = 0;

  sampleChanges.forEach((ch) => {
    if (ch > 0) totalGain += ch;
    else if (ch < 0) totalLoss += Math.abs(ch);
  });

  if (totalLoss === 0) return 100;
  if (totalGain === 0) return 0;

  const rs = totalGain / totalLoss;
  const rsi = 100 - 100 / (1 + rs);
  return Math.round(rsi * 10) / 10;
}

/**
 * Computes price tick statistics (deltas, ratios, streak, momentum, EMAs)
 */
export function computePriceStats(prices: number[], pipSize: number): PriceStats {
  if (prices.length < 2) {
    const last = prices[0] ?? 0;
    return {
      lastPrice: last,
      priceDelta: 0,
      upTicks: 0,
      downTicks: 0,
      neutralTicks: 0,
      upRatio: 0.5,
      downRatio: 0.5,
      emaShort: last,
      emaLong: last,
      rsi: 50,
      tickVelocity: 0,
      currentStreak: { type: null, length: 0 },
    };
  }

  const lastPrice = prices[prices.length - 1];
  const prevPrice = prices[prices.length - 2];
  const priceDelta = lastPrice - prevPrice;

  let upTicks = 0;
  let downTicks = 0;
  let neutralTicks = 0;
  let totalPipsAbs = 0;
  const pipMultiplier = Math.pow(10, pipSize);

  for (let i = 1; i < prices.length; i++) {
    const diff = prices[i] - prices[i - 1];
    totalPipsAbs += Math.abs(diff) * pipMultiplier;
    if (diff > 0) upTicks++;
    else if (diff < 0) downTicks++;
    else neutralTicks++;
  }

  const directionalTotal = upTicks + downTicks;
  const upRatio = directionalTotal > 0 ? upTicks / directionalTotal : 0.5;
  const downRatio = directionalTotal > 0 ? downTicks / directionalTotal : 0.5;

  const emaShort = calculateEMA(prices, 5);
  const emaLong = calculateEMA(prices, 20);
  const rsi = calculateTickRSI(prices, 14);
  const tickVelocity = prices.length > 1 ? totalPipsAbs / (prices.length - 1) : 0;

  let streakType: 'UP' | 'DOWN' | 'FLAT' | null = null;
  let streakLength = 0;

  for (let i = prices.length - 1; i >= 1; i--) {
    const diff = prices[i] - prices[i - 1];
    const currentTickType = diff > 0 ? 'UP' : diff < 0 ? 'DOWN' : 'FLAT';

    if (streakType === null) {
      streakType = currentTickType;
      streakLength = 1;
    } else if (streakType === currentTickType) {
      streakLength++;
    } else {
      break;
    }
  }

  return {
    lastPrice,
    priceDelta: Math.round(priceDelta * 100000) / 100000,
    upTicks,
    downTicks,
    neutralTicks,
    upRatio: Math.round(upRatio * 1000) / 1000,
    downRatio: Math.round(downRatio * 1000) / 1000,
    emaShort: Math.round(emaShort * 100000) / 100000,
    emaLong: Math.round(emaLong * 100000) / 100000,
    rsi,
    tickVelocity: Math.round(tickVelocity * 10) / 10,
    currentStreak: { type: streakType, length: streakLength },
  };
}

function parseSignedOffset(raw: string | undefined, fallbackAbs: number): number {
  if (!raw) return fallbackAbs;
  const parsed = Number(raw.replace('+', ''));
  return Number.isFinite(parsed) && parsed !== 0 ? Math.abs(parsed) : fallbackAbs;
}

function resolveProposalQuote(
  quotedProposals: Record<string, ProposalContractDetails> | undefined,
  keys: string[],
  fallbackStake: number,
  fallbackMultiplier: number
): {
  effStake: number;
  payout: number;
  multiplier: number;
  breakEvenPct: number;
  isVerified: boolean;
  quote?: ProposalContractDetails;
} {
  let quote: ProposalContractDetails | undefined;
  if (quotedProposals) {
    for (const k of keys) {
      if (quotedProposals[k] && quotedProposals[k].payout > 0) {
        quote = quotedProposals[k];
        break;
      }
    }
  }

  const effStake = quote && quote.ask_price > 0 ? quote.ask_price : fallbackStake;
  const payout =
    quote && quote.payout > 0
      ? quote.payout
      : Math.round(effStake * fallbackMultiplier * 100) / 100;
  const multiplier = Math.round((payout / effStake) * 1000) / 1000;
  const breakEvenPct = Math.round((effStake / payout) * 10000) / 100;

  return {
    effStake,
    payout,
    multiplier,
    breakEvenPct,
    isVerified: Boolean(quote),
    quote,
  };
}

/**
 * Computes shrunk drift & realized volatility from a strictly causal price slice.
 * Drift shrinks toward zero unless |t-stat| exceeds 1.5 (prevents overfitting random walk noise).
 */
function computeCausalDiffusionStats(priceSlice: number[], pipSize: number): {
  meanRet: number;
  shrunkDrift: number;
  stdDev: number;
  shortStdDev: number;
  driftTStat: number;
} {
  const m = priceSlice.length;
  const minStep = Math.pow(10, -pipSize);
  if (m < 4) {
    return {
      meanRet: 0,
      shrunkDrift: 0,
      stdDev: minStep,
      shortStdDev: minStep,
      driftTStat: 0,
    };
  }
  const rets: number[] = new Array(m - 1);
  let sum = 0;
  for (let i = 1; i < m; i++) {
    const r = priceSlice[i] - priceSlice[i - 1];
    rets[i - 1] = r;
    sum += r;
  }
  const len = rets.length;
  const meanRet = sum / len;
  let sqSum = 0;
  for (let i = 0; i < len; i++) {
    const d = rets[i] - meanRet;
    sqSum += d * d;
  }
  const stdDev = Math.max(minStep, Math.sqrt(sqSum / len));

  const shortLen = Math.min(25, Math.max(8, Math.floor(len * 0.25)));
  let shortSum = 0;
  for (let i = len - shortLen; i < len; i++) shortSum += rets[i];
  const shortMean = shortSum / shortLen;
  let shortSq = 0;
  for (let i = len - shortLen; i < len; i++) {
    const d = rets[i] - shortMean;
    shortSq += d * d;
  }
  const shortStdDev = Math.max(minStep, Math.sqrt(shortSq / shortLen));

  const seMean = stdDev / Math.sqrt(len);
  const driftTStat = seMean > 0 ? meanRet / seMean : 0;
  // Soft-threshold Bayesian shrinkage of drift toward zero random-walk mean
  const driftShrink = Math.min(1, Math.max(0, (Math.abs(driftTStat) - 1.25) / 2.0));
  const shrunkDrift = meanRet * driftShrink;

  return { meanRet, shrunkDrift, stdDev, shortStdDev, driftTStat };
}

/**
 * Strictly causal walk-forward evaluation for price outcome series.
 * Prevents overlapping-horizon leakage by only reading outcomes settled strictly before entry t
 * (availSettled = t - horizon + 1), uses causal analytic priors per step when supplied,
 * and computes out-of-sample win rate, EV, net PnL, Brier calibration, and 3-fold consistency.
 */
function evaluateCausalPriceSeries(input: {
  outcomes: number[];
  analyticPrior: number;
  kappa: number;
  safetyMarginZ: number;
  quoteKeys: string[];
  quotedProposals?: Record<string, ProposalContractDetails>;
  stake: number;
  fallbackMultiplier: number;
  horizonTicks: number;
  causalPriorFn?: (outcomeIdx: number) => number;
  featureSignalAdjust?: number;
}) {
  const {
    outcomes,
    analyticPrior,
    kappa,
    safetyMarginZ,
    quoteKeys,
    quotedProposals,
    stake,
    fallbackMultiplier,
    horizonTicks,
    causalPriorFn,
    featureSignalAdjust = 0,
  } = input;

  const m = outcomes.length;
  const qInfo = resolveProposalQuote(
    quotedProposals,
    quoteKeys,
    stake,
    fallbackMultiplier
  );

  if (m < 24) {
    return {
      m,
      wins: 0,
      losses: m,
      empPct: analyticPrior * 100,
      modelProbPct: analyticPrior * 100,
      conservativeProbPct: analyticPrior * 100,
      safetyMarginPct: 0,
      expectedValue: -stake,
      conservativeEV: -stake,
      oosWinRate: analyticPrior * 100,
      oosEV: -stake,
      oosNetPnL: 0,
      oosTotal: 0,
      oosWins: 0,
      maxOOSLossStreak: 0,
      windowDivergencePct: 0,
      rawZ: 0,
      trainSliceZ: 0,
      foldsPassed: 0,
      brierModel: analyticPrior * (1 - analyticPrior),
      brierBaseline: analyticPrior * (1 - analyticPrior),
      ci: wilsonInterval(0, 1),
      ...qInfo,
    };
  }

  let wins = 0;
  for (let i = 0; i < m; i++) wins += outcomes[i];
  const empRate = wins / m;
  const empPct = empRate * 100;

  const shortN = Math.min(80, Math.max(15, Math.floor(m * 0.25)));
  let shortWins = 0;
  for (let i = m - shortN; i < m; i++) shortWins += outcomes[i];
  const shortRate = shortWins / shortN;

  // Empirical Bayesian shrinkage toward analytic physical prior + bounded causal feature adjustment
  const basePrior = Math.max(0.04, Math.min(0.96, analyticPrior + featureSignalAdjust));
  const pLongB = (wins + kappa * basePrior) / (m + kappa);
  const pShortB = (shortWins + 0.35 * kappa * basePrior) / (shortN + 0.35 * kappa);
  const agreement = (shortRate - basePrior) * (empRate - basePrior) >= 0 ? 1.0 : 0.55;
  const pModel = Math.max(
    0.03,
    Math.min(0.97, basePrior + (0.35 * pShortB + 0.65 * pLongB - basePrior) * agreement)
  );

  const seModel = Math.sqrt((pModel * (1 - pModel)) / m);
  const windowSpread = Math.abs(pShortB - pLongB);
  const totalUncertainty = Math.sqrt(seModel * seModel + 0.25 * windowSpread * windowSpread);
  const safetyDeduction = safetyMarginZ * totalUncertainty;
  const pConservative = Math.max(0.02, pModel - safetyDeduction);

  const modelProbPct = Math.round(pModel * 1000) / 10;
  const conservativeProbPct = Math.round(pConservative * 1000) / 10;
  const expectedValue = Math.round((pModel * qInfo.payout - qInfo.effStake) * 1000) / 1000;
  const conservativeEV =
    Math.round((pConservative * qInfo.payout - qInfo.effStake) * 1000) / 1000;

  // Prefix sums for zero-lookahead causal walk-forward
  const prefix = new Array<number>(m + 1).fill(0);
  for (let i = 0; i < m; i++) prefix[i + 1] = prefix[i] + outcomes[i];

  const split = Math.max(18, Math.floor(m * 0.6));
  const settleLag = Math.max(1, horizonTicks);
  const trainSettled = Math.max(10, split - settleLag + 1);
  const trainWins = prefix[trainSettled];
  const seTrain = Math.sqrt((analyticPrior * (1 - analyticPrior)) / trainSettled);
  const trainSliceZ = seTrain > 0 ? (trainWins / trainSettled - analyticPrior) / seTrain : 0;

  let oosTotal = 0;
  let oosWins = 0;
  let oosPnL = 0;
  let currLoss = 0;
  let maxLossStreak = 0;
  let sqErrModel = 0;
  let sqErrBase = 0;
  const netWin = qInfo.payout - qInfo.effStake;

  for (let t = split; t < m; t++) {
    const availSettled = Math.max(1, t - settleLag + 1);
    const lWins = prefix[availSettled];
    const sN = Math.max(
      1,
      Math.min(availSettled, Math.min(60, Math.max(12, Math.floor(availSettled * 0.25))))
    );
    const sWins = prefix[availSettled] - prefix[availSettled - sN];

    const stepPrior = causalPriorFn ? causalPriorFn(t) : analyticPrior;
    const cLong = (lWins + kappa * stepPrior) / (availSettled + kappa);
    const cShort = (sWins + 0.35 * kappa * stepPrior) / (sN + 0.35 * kappa);
    const cAgree = (sWins / sN - stepPrior) * (lWins / availSettled - stepPrior) >= 0 ? 1.0 : 0.6;
    const pCausal = Math.max(
      0.03,
      Math.min(0.97, stepPrior + (0.35 * cShort + 0.65 * cLong - stepPrior) * cAgree)
    );

    const y = outcomes[t];
    oosTotal++;
    sqErrModel += (pCausal - y) * (pCausal - y);
    sqErrBase += (stepPrior - y) * (stepPrior - y);

    if (y === 1) {
      oosWins++;
      oosPnL += netWin;
      currLoss = 0;
    } else {
      oosPnL -= qInfo.effStake;
      currLoss++;
      if (currLoss > maxLossStreak) maxLossStreak = currLoss;
    }
  }

  const oosWinRate = oosTotal > 0 ? (oosWins / oosTotal) * 100 : empPct;
  const oosEV =
    oosTotal > 0
      ? Math.round(((oosWins / oosTotal) * qInfo.payout - qInfo.effStake) * 1000) / 1000
      : -qInfo.effStake;
  const windowDivergencePct = Math.round(Math.abs(shortRate - empRate) * 1000) / 10;

  const seTheo = Math.sqrt((analyticPrior * (1 - analyticPrior)) / m);
  const rawZ = seTheo > 0 ? (empRate - analyticPrior) / seTheo : 0;

  // 3 chronological fold pass count
  const foldBounds = [
    [0.5, 0.68],
    [0.68, 0.84],
    [0.84, 1.0],
  ];
  let foldsPassed = 0;
  for (const [sR, eR] of foldBounds) {
    const sIdx = Math.floor(m * sR);
    const eIdx = Math.floor(m * eR);
    const segLen = eIdx - sIdx;
    if (sIdx >= 12 && segLen >= 8) {
      const segRate = ((prefix[eIdx] - prefix[sIdx]) / segLen) * 100;
      if (segRate > qInfo.breakEvenPct) foldsPassed++;
    }
  }

  return {
    m,
    wins,
    losses: m - wins,
    empPct: Math.round(empPct * 10) / 10,
    modelProbPct,
    conservativeProbPct,
    safetyMarginPct: Math.round(safetyDeduction * 1000) / 10,
    expectedValue,
    conservativeEV,
    oosWinRate: Math.round(oosWinRate * 10) / 10,
    oosEV,
    oosNetPnL: Math.round(oosPnL * 100) / 100,
    oosTotal,
    oosWins,
    maxOOSLossStreak: maxLossStreak,
    windowDivergencePct,
    rawZ,
    trainSliceZ: Math.round(trainSliceZ * 100) / 100,
    foldsPassed,
    brierModel: oosTotal > 0 ? Math.round((sqErrModel / oosTotal) * 100000) / 100000 : 0.25,
    brierBaseline: oosTotal > 0 ? Math.round((sqErrBase / oosTotal) * 100000) / 100000 : 0.25,
    ci: wilsonInterval(wins, m),
    ...qInfo,
  };
}

/**
 * Pure price-based strategy analysis for Rise/Fall, Higher/Lower, Touch/No Touch, and Ends Between/Outside.
 * Uses contract-specific causal diffusion/reflection/containment models, Bayesian shrinkage,
 * conservative uncertainty deduction, causal walk-forward validation, and live Deriv proposals.
 */
export function analyzePriceStrategy(
  strategyKey: StrategyPairKey,
  symbol: string,
  prices: number[],
  pipSize: number,
  params: StrategyParameters,
  marketInfo?: DerivSymbol | null,
  options?: PriceAnalysisOptions
): PredictionResult {
  const minRequiredSample = 30;
  const sample = prices.slice(-params.sampleSizeTarget);
  const sampleSize = sample.length;
  const now = Date.now();
  const profile = getMarketCalibrationProfile(symbol);
  const stake = Math.max(0.35, params.stake ?? 1.0);
  const evReq = resolveEvidenceRequirements(params, 2.05, 60);
  const minEVThreshold = evReq.minEV;
  const riskState = options?.riskGuardianState;
  const kappa = Math.max(70, Math.round(profile.bayesianPriorStrength * 0.5));
  const zThreshold = evReq.minZ; // Bonferroni & strictness adjusted across 2 directional contracts
  const minSampleReq = evReq.minSample;

  const priceStats = computePriceStats(sample, pipSize);

  const priceNextDigitForecast: NextDigitForecast = {
    hasForecast: false,
    predictedDigit: null,
    estimatedProbability: null,
    sampleSize,
    confidence: null,
    validationAccuracy: null,
    baselineAccuracy: 10.0,
    modelMethod: 'Continuous Price Momentum, Diffusion & Volatility (Non-Digit)',
    statusMessage: 'NO RELIABLE NEXT-DIGIT FORECAST (PRICE ENGINE ACTIVE)',
    detail:
      'Price-based models evaluate multi-tick directional drift, volatility excursion, and EMA/RSI regime rather than terminal digits.',
  };

  if (sampleSize < minRequiredSample) {
    return {
      hasAnalysis: false,
      isSufficientData: false,
      status: 'INSUFFICIENT_DATA',
      strategyKey,
      strategyCategory: 'price',
      symbol,
      sampleSize,
      minRequiredSample,
      analyzedAt: now,
      nextDigitForecast: priceNextDigitForecast,
      recommendedContract: 'INSUFFICIENT DATA',
      contractTargetOrBarrier: `Entry Spot: ${priceStats.lastPrice.toFixed(pipSize)}`,
      historicalEmpiricalFrequency: {
        primaryPercentage: 0,
        primaryCount: 0,
        totalSample: sampleSize,
        description: `Collected ${sampleSize} of ${minRequiredSample} minimum required ticks.`,
      },
      validationAccuracy: {
        accuracyPercentage: 0,
        baselinePercentage: 50.0,
        isReliable: false,
        description: 'Insufficient sample to validate price trend models.',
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
      recommendationDetail: `Insufficient tick history: ${sampleSize} ticks collected (minimum ${minRequiredSample} needed for price momentum and volatility modeling).`,
      calculatedProbability: null,
      confidence: null,
      userParameters: params,
      priceStats,
      riskGuardianState: riskState,
    };
  }

  const diffStats = computeCausalDiffusionStats(sample, pipSize);
  const stdDev = diffStats.stdDev;
  const returns: number[] = [];
  for (let i = 1; i < sampleSize; i++) {
    returns.push(sample[i] - sample[i - 1]);
  }
  const returnAC = computeAutocorrelationAndLjungBox(returns);

  const marketName = marketInfo?.display_name || symbol;
  const marketCategory =
    marketInfo?.market_display_name || 'Derived / Continuous Volatility Indices';

  // =========================================================================
  // 1. RISE / FALL (CALL / PUT) — Causal Drift, EMA/RSI & Return Autocorrelation
  // =========================================================================
  if (strategyKey === 'RISE_FALL') {
    const horizon = Math.max(1, Math.min(10, params.durationTicks ?? 1));
    const riseOutcomes: number[] = [];
    const fallOutcomes: number[] = [];
    for (let i = horizon; i < sampleSize; i++) {
      const entry = sample[i - horizon];
      const exit = sample[i];
      if (exit > entry) {
        riseOutcomes.push(1);
        fallOutcomes.push(0);
      } else if (exit < entry) {
        riseOutcomes.push(0);
        fallOutcomes.push(1);
      } else {
        riseOutcomes.push(0);
        fallOutcomes.push(0);
      }
    }

    // Causal EMA spread normalized by volatility + RSI tilt + drift t-stat (strictly bounded)
    const emaSpreadZ = (priceStats.emaShort - priceStats.emaLong) / (stdDev * Math.sqrt(5));
    const rsiTilt = (priceStats.rsi - 50) / 50;
    const acConfirm = returnAC.pValue < 0.05 ? returnAC.lag1 * 0.06 : 0;
    const driftAdj = Math.max(
      -0.06,
      Math.min(
        0.06,
        0.025 * Math.tanh(diffStats.driftTStat / 2) +
          0.02 * Math.tanh(emaSpreadZ) +
          0.015 * rsiTilt +
          acConfirm
      )
    );

    const callEval = evaluateCausalPriceSeries({
      outcomes: riseOutcomes,
      analyticPrior: 0.5,
      kappa,
      safetyMarginZ: profile.safetyMarginZ,
      quoteKeys: [`CALL_${horizon}t`, 'CALL'],
      quotedProposals: options?.quotedProposals,
      stake,
      fallbackMultiplier: 1.95,
      horizonTicks: horizon,
      featureSignalAdjust: driftAdj > 0 ? driftAdj * 0.5 : 0,
    });
    const putEval = evaluateCausalPriceSeries({
      outcomes: fallOutcomes,
      analyticPrior: 0.5,
      kappa,
      safetyMarginZ: profile.safetyMarginZ,
      quoteKeys: [`PUT_${horizon}t`, 'PUT'],
      quotedProposals: options?.quotedProposals,
      stake,
      fallbackMultiplier: 1.95,
      horizonTicks: horizon,
      featureSignalAdjust: driftAdj < 0 ? -driftAdj * 0.5 : 0,
    });

    const isEmaBullish = priceStats.emaShort > priceStats.emaLong;
    const isRsiBullish = priceStats.rsi >= 51;
    const isRsiBearish = priceStats.rsi <= 49;
    const callAligned = isEmaBullish && !isRsiBearish;
    const putAligned = !isEmaBullish && !isRsiBullish;

    const callSuspended = isStrategySuspended(riskState, symbol, 'CALL');
    const putSuspended = isStrategySuspended(riskState, symbol, 'PUT');

    const callPass =
      !riskState?.isSuspended &&
      !callSuspended &&
      sampleSize >= minSampleReq &&
      callAligned &&
      callEval.rawZ >= zThreshold &&
      callEval.trainSliceZ >= 1.5 &&
      callEval.expectedValue > minEVThreshold &&
      callEval.conservativeEV > 0 &&
      callEval.oosTotal >= 18 &&
      callEval.oosWinRate > callEval.breakEvenPct &&
      callEval.oosEV > 0 &&
      callEval.foldsPassed >= 2 &&
      callEval.brierModel <= Math.min(0.25, callEval.brierBaseline + 0.005) &&
      callEval.windowDivergencePct <= profile.regimeDivergenceLimitPct;

    const putPass =
      !riskState?.isSuspended &&
      !putSuspended &&
      sampleSize >= minSampleReq &&
      putAligned &&
      putEval.rawZ >= zThreshold &&
      putEval.trainSliceZ >= 1.5 &&
      putEval.expectedValue > minEVThreshold &&
      putEval.conservativeEV > 0 &&
      putEval.oosTotal >= 18 &&
      putEval.oosWinRate > putEval.breakEvenPct &&
      putEval.oosEV > 0 &&
      putEval.foldsPassed >= 2 &&
      putEval.brierModel <= Math.min(0.25, putEval.brierBaseline + 0.005) &&
      putEval.windowDivergencePct <= profile.regimeDivergenceLimitPct;

    const chooseRise =
      callPass !== putPass ? callPass : callEval.conservativeEV >= putEval.conservativeEV;
    const best = chooseRise ? callEval : putEval;
    const isSignificant = chooseRise ? callPass : putPass;

    const chosenContract = chooseRise ? 'CALL' : 'PUT';
    const chosenSuspension = chooseRise ? callSuspended : putSuspended;
    const chosenDirection = chooseRise ? 'RISE' : 'FALL';
    const chosenPredValue = chooseRise ? 'RISE (CALL)' : 'FALL (PUT)';
    const recommendedContract = isSignificant ? chosenPredValue : 'NO TRADE';
    const recommendedSide: 'SIDE_A' | 'SIDE_B' | 'NEUTRAL' = isSignificant
      ? chooseRise
        ? 'SIDE_A'
        : 'SIDE_B'
      : 'NEUTRAL';
    const signalStatus: PredictionResult['status'] = isSignificant
      ? 'ACTIVE'
      : 'NO_RELIABLE_SIGNAL';

    const conf = calculateConfidence(best.empPct / 100, best.m);
    const detail = riskState?.isSuspended
      ? `SUSPENDED BY RISK GUARDIAN: ${riskState.suspensionReasons.join(' ')}`
      : chosenSuspension
      ? chosenSuspension.reason
      : isSignificant
      ? `Validated ${horizon}-Tick Drift (${symbol}): ${chosenPredValue} at ${best.multiplier}x payout. Shrunk Model Prob ${best.modelProbPct.toFixed(1)}% (Conservative ${best.conservativeProbPct.toFixed(1)}%) clears ${best.breakEvenPct.toFixed(1)}% break-even with EMA/RSI alignment. EV: +$${best.expectedValue.toFixed(3)}, Causal OOS: ${best.oosWinRate.toFixed(1)}% (${best.foldsPassed}/3 folds, Brier ${best.brierModel.toFixed(4)}).`
      : `NO TRADE on ${symbol} (${horizon}t Rise/Fall): Best side ${chosenPredValue} shrunk prob ${best.modelProbPct.toFixed(1)}% (Cons. ${best.conservativeProbPct.toFixed(1)}%) vs ${best.breakEvenPct.toFixed(1)}% break-even at ${best.multiplier}x. EV: ${best.expectedValue >= 0 ? '+' : ''}$${best.expectedValue.toFixed(3)}, Causal OOS: ${best.oosWinRate.toFixed(1)}%, z=${best.rawZ.toFixed(2)}.`;

    const evaluator = (idx: number) =>
      idx >= horizon
        ? chooseRise
          ? sample[idx] > sample[idx - horizon]
          : sample[idx] < sample[idx - horizon]
        : false;

    const multiWindowMetrics = computeMultiWindowMetrics(evaluator, sampleSize, 50.0);
    const walkForwardMetrics = runWalkForwardValidation(
      evaluator,
      sampleSize,
      50.0,
      best.multiplier,
      zThreshold,
      2,
      params.consecutiveLossLimit ?? 3,
      riskState?.consecutiveLosses ?? 0
    );
    walkForwardMetrics.brierScore = best.brierModel;
    walkForwardMetrics.baselineBrierScore = best.brierBaseline;
    walkForwardMetrics.outOfSampleWinRate = best.oosWinRate;
    walkForwardMetrics.outOfSampleEV = best.oosEV;
    walkForwardMetrics.outOfSamplePnL = best.oosNetPnL;
    walkForwardMetrics.maxConsecutiveLosses = best.maxOOSLossStreak;

    if (riskState?.isSuspended || chosenSuspension) {
      walkForwardMetrics.isValidated = false;
      walkForwardMetrics.validationTier = 'NO_QUALIFIED_OPPORTUNITY';
      walkForwardMetrics.rejectionReason = chosenSuspension
        ? chosenSuspension.reason
        : riskState?.suspensionReasons.join(' ');
      walkForwardMetrics.lossStreakAnalysis.isGuardianSuspended = true;
      walkForwardMetrics.lossStreakAnalysis.guardianSuspensionReason =
        walkForwardMetrics.rejectionReason;
    } else if (!isSignificant) {
      walkForwardMetrics.isValidated = false;
      walkForwardMetrics.validationTier =
        best.expectedValue > 0 ? 'BEST_OBSERVED_CANDIDATE' : 'NO_QUALIFIED_OPPORTUNITY';
      walkForwardMetrics.rejectionReason = detail;
    } else {
      walkForwardMetrics.isValidated = true;
      walkForwardMetrics.validationTier = 'OUT_OF_SAMPLE_VALIDATED';
    }

    const payoutMetrics = calculatePayoutMetrics(
      chosenContract,
      null,
      best.modelProbPct,
      best.multiplier,
      best.effStake
    );

    const authoritativeRecommendation = buildAuthoritativeRecommendation({
      marketSymbol: symbol,
      marketName,
      marketCategory,
      contractFamily: 'Price',
      contractType: chosenContract,
      recommendedDirection: chosenDirection,
      predictionValue: chosenPredValue,
      targetDigit: null,
      barrier: null,
      durationUnit: 'ticks',
      durationValue: horizon,
      stake: best.effStake,
      estimatedProbability: best.modelProbPct,
      sourceTickCount: sampleSize,
      multiWindowMetrics,
      walkForwardMetrics,
      payoutMetrics,
    });
    const derivBotParameters = buildDerivBotParameters(authoritativeRecommendation);

    return {
      hasAnalysis: true,
      isSufficientData: true,
      status: signalStatus,
      strategyKey,
      strategyCategory: 'price',
      symbol,
      sampleSize,
      minRequiredSample,
      requestedSampleSize: params.sampleSizeTarget,
      actualSampleSizeReceived: sampleSize,
      analyzedAt: now,
      nextDigitForecast: priceNextDigitForecast,
      recommendedContract,
      bestObservedCandidate: {
        candidateName: chosenPredValue,
        historicalFrequency: best.empPct,
        winningCount: best.wins,
        losingCount: best.losses,
        sampleSize: best.m,
        theoreticalFrequency: 50.0,
        excessEdge: Math.round((best.empPct - 50.0) * 10) / 10,
        rawZScore: best.rawZ,
        zScore: Math.round(best.rawZ * 100) / 100,
        zScoreThreshold: zThreshold,
        confidenceInterval: {
          lowerBound: best.ci.lower,
          upperBound: best.ci.upper,
          marginOfError: best.ci.moe,
        },
        signalClassification: isSignificant
          ? 'STRONG STATISTICAL BIAS'
          : best.expectedValue > 0
          ? 'MODERATE STATISTICAL LEAN'
          : 'WEAK STATISTICAL LEAN',
        tradingStatus: isSignificant ? 'ACTIVE STATISTICAL EDGE' : 'NO RELIABLE EDGE',
        explanation: detail,
      },
      statisticallyValidatedSignal: {
        hasValidSignal: isSignificant,
        contractName: recommendedContract,
        tradingStatus: isSignificant ? 'ACTIVE RELIABLE SIGNAL' : 'NO RELIABLE SIGNAL',
        statusText: isSignificant ? 'VALIDATED POSITIVE EV' : 'NO TRADE',
        reason: detail,
        details: `EMA(5)=${priceStats.emaShort.toFixed(pipSize)}, EMA(20)=${priceStats.emaLong.toFixed(pipSize)}, RSI=${priceStats.rsi}, Drift t=${diffStats.driftTStat.toFixed(2)}.`,
      },
      contractTargetOrBarrier: `Entry Spot: ${priceStats.lastPrice.toFixed(pipSize)} (${horizon}t Rise/Fall)`,
      historicalEmpiricalFrequency: {
        primaryPercentage: best.empPct,
        primaryCount: best.wins,
        totalSample: best.m,
        description: `Rise (${horizon}t): ${callEval.empPct.toFixed(1)}% (${callEval.wins}/${callEval.m}) · Fall (${horizon}t): ${putEval.empPct.toFixed(1)}% (${putEval.wins}/${putEval.m})`,
      },
      validationAccuracy: {
        accuracyPercentage: best.oosWinRate,
        baselinePercentage: best.breakEvenPct,
        isReliable: isSignificant,
        description: isSignificant
          ? `Causal OOS win rate (${best.oosWinRate.toFixed(1)}%) beats ${best.breakEvenPct.toFixed(1)}% break-even.`
          : 'Directional drift remains within random-walk variance.',
      },
      uncertainty: {
        marginOfErrorPercentage: Math.round(conf.marginOfError * 1000) / 10,
        lowerBoundPercentage: Math.round(conf.lowerBound * 1000) / 10,
        upperBoundPercentage: Math.round(conf.upperBound * 1000) / 10,
        confidenceLevel: 95,
        standardError: conf.standardError,
      },
      signalStatusText: riskState?.isSuspended
        ? 'RISK GUARDIAN SUSPENDED'
        : isSignificant
        ? 'VALIDATED POSITIVE EV'
        : 'NO TRADE',
      recommendation: recommendedContract,
      recommendedSide,
      recommendationDetail: detail,
      calculatedProbability: {
        sideA: {
          name: 'RISE (CALL)',
          contractType: 'CALL',
          probability: Math.round((callEval.modelProbPct / 100) * 1000) / 1000,
          percentage: callEval.modelProbPct,
          sampleCount: callEval.wins,
          theoreticalProbability: 0.5,
        },
        sideB: {
          name: 'FALL (PUT)',
          contractType: 'PUT',
          probability: Math.round((putEval.modelProbPct / 100) * 1000) / 1000,
          percentage: putEval.modelProbPct,
          sampleCount: putEval.wins,
          theoreticalProbability: 0.5,
        },
      },
      confidence: conf,
      userParameters: params,
      priceStats,
      authoritativeRecommendation,
      multiWindowMetrics,
      walkForwardMetrics,
      payoutMetrics,
      derivBotParameters,
      riskGuardianState: riskState,
    };
  }

  // =========================================================================
  // 2. HIGHER / LOWER (HIGHER / LOWER) — Drift-Adjusted Gaussian Diffusion CDF
  // =========================================================================
  if (strategyKey === 'HIGHER_LOWER') {
    const horizon = Math.max(5, Math.min(10, params.durationTicks ?? 5));
    const offset = parseSignedOffset(
      options?.contractBarrierInfo?.higherLowerBarrier,
      Math.max(
        Math.pow(10, -pipSize),
        Math.round(stdDev * 1.2 * Math.pow(10, pipSize)) / Math.pow(10, pipSize)
      )
    );
    const higherBarrierStr = `+${offset.toFixed(pipSize)}`;
    const lowerBarrierStr = `-${offset.toFixed(pipSize)}`;

    const higherOutcomes: number[] = [];
    const lowerOutcomes: number[] = [];
    for (let i = horizon; i < sampleSize; i++) {
      const entry = sample[i - horizon];
      const exit = sample[i];
      higherOutcomes.push(exit > entry + offset ? 1 : 0);
      lowerOutcomes.push(exit < entry - offset ? 1 : 0);
    }

    const horizonSigma = Math.max(Math.pow(10, -pipSize), stdDev * Math.sqrt(horizon));
    const driftShift = diffStats.shrunkDrift * horizon;
    const highPrior = Math.max(
      0.08,
      Math.min(0.85, 1 - normalCdf((offset - driftShift) / horizonSigma))
    );
    const lowPrior = Math.max(
      0.08,
      Math.min(0.85, normalCdf((-offset - driftShift) / horizonSigma))
    );
    const approxMultHigh = Math.round((0.94 / highPrior) * 100) / 100;
    const approxMultLow = Math.round((0.94 / lowPrior) * 100) / 100;

    // Causal per-step diffusion prior using strictly [0 .. outcomeIdx] prices
    const causalHighPrior = (outcomeIdx: number) => {
      const sliceEnd = Math.min(sampleSize, outcomeIdx + 1);
      const cs = computeCausalDiffusionStats(sample.slice(0, sliceEnd), pipSize);
      const hSig = Math.max(Math.pow(10, -pipSize), cs.stdDev * Math.sqrt(horizon));
      return Math.max(
        0.08,
        Math.min(0.85, 1 - normalCdf((offset - cs.shrunkDrift * horizon) / hSig))
      );
    };
    const causalLowPrior = (outcomeIdx: number) => {
      const sliceEnd = Math.min(sampleSize, outcomeIdx + 1);
      const cs = computeCausalDiffusionStats(sample.slice(0, sliceEnd), pipSize);
      const hSig = Math.max(Math.pow(10, -pipSize), cs.stdDev * Math.sqrt(horizon));
      return Math.max(
        0.08,
        Math.min(0.85, normalCdf((-offset - cs.shrunkDrift * horizon) / hSig))
      );
    };

    const highEval = evaluateCausalPriceSeries({
      outcomes: higherOutcomes,
      analyticPrior: highPrior,
      kappa,
      safetyMarginZ: profile.safetyMarginZ,
      quoteKeys: [`HIGHER_${higherBarrierStr}_${horizon}t`, `HIGHER_${horizon}t`, 'HIGHER'],
      quotedProposals: options?.quotedProposals,
      stake,
      fallbackMultiplier: approxMultHigh,
      horizonTicks: horizon,
      causalPriorFn: causalHighPrior,
    });
    const lowEval = evaluateCausalPriceSeries({
      outcomes: lowerOutcomes,
      analyticPrior: lowPrior,
      kappa,
      safetyMarginZ: profile.safetyMarginZ,
      quoteKeys: [`LOWER_${lowerBarrierStr}_${horizon}t`, `LOWER_${horizon}t`, 'LOWER'],
      quotedProposals: options?.quotedProposals,
      stake,
      fallbackMultiplier: approxMultLow,
      horizonTicks: horizon,
      causalPriorFn: causalLowPrior,
    });

    const highSuspended = isStrategySuspended(riskState, symbol, 'HIGHER');
    const lowSuspended = isStrategySuspended(riskState, symbol, 'LOWER');

    const highPass =
      !riskState?.isSuspended &&
      !highSuspended &&
      sampleSize >= minSampleReq &&
      highEval.rawZ >= zThreshold &&
      highEval.trainSliceZ >= 1.5 &&
      highEval.expectedValue > minEVThreshold &&
      highEval.conservativeEV > 0 &&
      highEval.oosTotal >= 18 &&
      highEval.oosWinRate > highEval.breakEvenPct &&
      highEval.oosEV > 0 &&
      highEval.foldsPassed >= 2 &&
      highEval.brierModel <= Math.min(0.25, highEval.brierBaseline + 0.005);
    const lowPass =
      !riskState?.isSuspended &&
      !lowSuspended &&
      sampleSize >= minSampleReq &&
      lowEval.rawZ >= zThreshold &&
      lowEval.trainSliceZ >= 1.5 &&
      lowEval.expectedValue > minEVThreshold &&
      lowEval.conservativeEV > 0 &&
      lowEval.oosTotal >= 18 &&
      lowEval.oosWinRate > lowEval.breakEvenPct &&
      lowEval.oosEV > 0 &&
      lowEval.foldsPassed >= 2 &&
      lowEval.brierModel <= Math.min(0.25, lowEval.brierBaseline + 0.005);

    const chooseHigh =
      highPass !== lowPass ? highPass : highEval.conservativeEV >= lowEval.conservativeEV;
    const best = chooseHigh ? highEval : lowEval;
    const isSignificant = chooseHigh ? highPass : lowPass;
    const chosenContract = chooseHigh ? 'HIGHER' : 'LOWER';
    const chosenPrior = chooseHigh ? highPrior : lowPrior;
    const chosenSuspension = chooseHigh ? highSuspended : lowSuspended;
    const chosenBarrierStr = chooseHigh ? higherBarrierStr : lowerBarrierStr;
    const chosenPredValue = `${chosenContract} (${chosenBarrierStr})`;
    const recommendedContract = isSignificant ? chosenPredValue : 'NO TRADE';
    const recommendedSide: 'SIDE_A' | 'SIDE_B' | 'NEUTRAL' = isSignificant
      ? chooseHigh
        ? 'SIDE_A'
        : 'SIDE_B'
      : 'NEUTRAL';

    const conf = calculateConfidence(best.empPct / 100, best.m);
    const detail = riskState?.isSuspended
      ? `SUSPENDED BY RISK GUARDIAN: ${riskState.suspensionReasons.join(' ')}`
      : chosenSuspension
      ? chosenSuspension.reason
      : isSignificant
      ? `Validated ${chosenContract} (${chosenBarrierStr}, ${horizon}t): Shrunk diffusion prob ${best.modelProbPct.toFixed(1)}% (Cons. ${best.conservativeProbPct.toFixed(1)}%) clears ${best.breakEvenPct.toFixed(1)}% break-even at ${best.multiplier}x. EV: +$${best.expectedValue.toFixed(3)}, Causal OOS: ${best.oosWinRate.toFixed(1)}% (${best.foldsPassed}/3 folds).`
      : `NO TRADE on ${symbol} Higher/Lower (${horizon}t, ${chosenBarrierStr}): Model prob ${best.modelProbPct.toFixed(1)}% (Cons. ${best.conservativeProbPct.toFixed(1)}%) vs ${best.breakEvenPct.toFixed(1)}% break-even at ${best.multiplier}x. EV: ${best.expectedValue >= 0 ? '+' : ''}$${best.expectedValue.toFixed(3)}, Causal OOS: ${best.oosWinRate.toFixed(1)}%.`;

    const hlEvaluator = (idx: number) =>
      idx >= horizon
        ? chooseHigh
          ? sample[idx] > sample[idx - horizon] + offset
          : sample[idx] < sample[idx - horizon] - offset
        : false;

    const theoPct = Math.round(chosenPrior * 1000) / 10;
    const multiWindowMetrics = computeMultiWindowMetrics(hlEvaluator, sampleSize, theoPct);
    const walkForwardMetrics = runWalkForwardValidation(
      hlEvaluator,
      sampleSize,
      theoPct,
      best.multiplier,
      zThreshold,
      2,
      params.consecutiveLossLimit ?? 3,
      riskState?.consecutiveLosses ?? 0
    );
    walkForwardMetrics.brierScore = best.brierModel;
    walkForwardMetrics.baselineBrierScore = best.brierBaseline;
    walkForwardMetrics.outOfSampleWinRate = best.oosWinRate;
    walkForwardMetrics.outOfSampleEV = best.oosEV;
    walkForwardMetrics.outOfSamplePnL = best.oosNetPnL;
    walkForwardMetrics.maxConsecutiveLosses = best.maxOOSLossStreak;

    if (riskState?.isSuspended || chosenSuspension) {
      walkForwardMetrics.isValidated = false;
      walkForwardMetrics.validationTier = 'NO_QUALIFIED_OPPORTUNITY';
      walkForwardMetrics.rejectionReason = chosenSuspension
        ? chosenSuspension.reason
        : riskState?.suspensionReasons.join(' ');
      walkForwardMetrics.lossStreakAnalysis.isGuardianSuspended = true;
      walkForwardMetrics.lossStreakAnalysis.guardianSuspensionReason =
        walkForwardMetrics.rejectionReason;
    } else if (!isSignificant) {
      walkForwardMetrics.isValidated = false;
      walkForwardMetrics.validationTier =
        best.expectedValue > 0 ? 'BEST_OBSERVED_CANDIDATE' : 'NO_QUALIFIED_OPPORTUNITY';
      walkForwardMetrics.rejectionReason = detail;
    } else {
      walkForwardMetrics.isValidated = true;
      walkForwardMetrics.validationTier = 'OUT_OF_SAMPLE_VALIDATED';
    }

    const payoutMetrics = calculatePayoutMetrics(
      chosenContract,
      null,
      best.modelProbPct,
      best.multiplier,
      best.effStake
    );

    const authoritativeRecommendation = buildAuthoritativeRecommendation({
      marketSymbol: symbol,
      marketName,
      marketCategory,
      contractFamily: 'Price',
      contractType: chosenContract,
      recommendedDirection: chosenContract,
      predictionValue: chosenPredValue,
      targetDigit: null,
      barrier: null,
      barrierString: chosenBarrierStr,
      durationUnit: 'ticks',
      durationValue: horizon,
      stake: best.effStake,
      estimatedProbability: best.modelProbPct,
      sourceTickCount: sampleSize,
      multiWindowMetrics,
      walkForwardMetrics,
      payoutMetrics,
    });
    const derivBotParameters = buildDerivBotParameters(authoritativeRecommendation);

    return {
      hasAnalysis: true,
      isSufficientData: true,
      status: isSignificant ? 'ACTIVE' : 'NO_RELIABLE_SIGNAL',
      strategyKey,
      strategyCategory: 'price',
      symbol,
      sampleSize,
      minRequiredSample,
      requestedSampleSize: params.sampleSizeTarget,
      actualSampleSizeReceived: sampleSize,
      analyzedAt: now,
      nextDigitForecast: priceNextDigitForecast,
      recommendedContract,
      bestObservedCandidate: {
        candidateName: chosenPredValue,
        historicalFrequency: best.empPct,
        winningCount: best.wins,
        losingCount: best.losses,
        sampleSize: best.m,
        theoreticalFrequency: theoPct,
        excessEdge: Math.round((best.empPct - theoPct) * 10) / 10,
        rawZScore: best.rawZ,
        zScore: Math.round(best.rawZ * 100) / 100,
        zScoreThreshold: zThreshold,
        confidenceInterval: {
          lowerBound: best.ci.lower,
          upperBound: best.ci.upper,
          marginOfError: best.ci.moe,
        },
        signalClassification: isSignificant
          ? 'STRONG STATISTICAL BIAS'
          : best.expectedValue > 0
          ? 'MODERATE STATISTICAL LEAN'
          : 'WEAK STATISTICAL LEAN',
        tradingStatus: isSignificant ? 'ACTIVE STATISTICAL EDGE' : 'NO RELIABLE EDGE',
        explanation: detail,
      },
      statisticallyValidatedSignal: {
        hasValidSignal: isSignificant,
        contractName: recommendedContract,
        tradingStatus: isSignificant ? 'ACTIVE RELIABLE SIGNAL' : 'NO RELIABLE SIGNAL',
        statusText: isSignificant ? 'VALIDATED POSITIVE EV' : 'NO TRADE',
        reason: detail,
        details: `Barrier offset ${chosenBarrierStr} over ${horizon}t · Velocity: ${priceStats.tickVelocity} pips/tick.`,
      },
      contractTargetOrBarrier: `Offset Barrier: ${chosenBarrierStr} (${horizon} ticks)`,
      historicalEmpiricalFrequency: {
        primaryPercentage: best.empPct,
        primaryCount: best.wins,
        totalSample: best.m,
        description: `Higher (${higherBarrierStr}): ${highEval.empPct.toFixed(1)}% · Lower (${lowerBarrierStr}): ${lowEval.empPct.toFixed(1)}%`,
      },
      validationAccuracy: {
        accuracyPercentage: best.oosWinRate,
        baselinePercentage: best.breakEvenPct,
        isReliable: isSignificant,
        description: `Causal ${horizon}-tick offset barrier OOS accuracy: ${best.oosWinRate.toFixed(1)}%.`,
      },
      uncertainty: {
        marginOfErrorPercentage: Math.round(conf.marginOfError * 1000) / 10,
        lowerBoundPercentage: Math.round(conf.lowerBound * 1000) / 10,
        upperBoundPercentage: Math.round(conf.upperBound * 1000) / 10,
        confidenceLevel: 95,
        standardError: conf.standardError,
      },
      signalStatusText: riskState?.isSuspended
        ? 'RISK GUARDIAN SUSPENDED'
        : isSignificant
        ? 'VALIDATED POSITIVE EV'
        : 'NO TRADE',
      recommendation: recommendedContract,
      recommendedSide,
      recommendationDetail: detail,
      calculatedProbability: {
        sideA: {
          name: `HIGHER (${higherBarrierStr})`,
          contractType: 'HIGHER',
          probability: Math.round((highEval.modelProbPct / 100) * 1000) / 1000,
          percentage: highEval.modelProbPct,
          sampleCount: highEval.wins,
          theoreticalProbability: highPrior,
        },
        sideB: {
          name: `LOWER (${lowerBarrierStr})`,
          contractType: 'LOWER',
          probability: Math.round((lowEval.modelProbPct / 100) * 1000) / 1000,
          percentage: lowEval.modelProbPct,
          sampleCount: lowEval.wins,
          theoreticalProbability: lowPrior,
        },
      },
      confidence: conf,
      userParameters: params,
      priceStats,
      authoritativeRecommendation,
      multiWindowMetrics,
      walkForwardMetrics,
      payoutMetrics,
      derivBotParameters,
      riskGuardianState: riskState,
    };
  }

  // =========================================================================
  // 3. TOUCH / NO TOUCH (ONETOUCH / NOTOUCH) — Discrete Reflection Principle
  // =========================================================================
  if (strategyKey === 'TOUCH_NOTOUCH') {
    const horizon = Math.max(5, Math.min(10, params.durationTicks ?? 5));
    const offset = parseSignedOffset(
      options?.contractBarrierInfo?.touchBarrier,
      Math.max(
        Math.pow(10, -pipSize),
        Math.round(stdDev * 1.5 * Math.pow(10, pipSize)) / Math.pow(10, pipSize)
      )
    );
    const touchBarrierStr = `+${offset.toFixed(pipSize)}`;

    const touchOutcomes: number[] = [];
    const noTouchOutcomes: number[] = [];
    for (let i = horizon; i < sampleSize; i++) {
      const entry = sample[i - horizon];
      let touched = false;
      for (let k = i - horizon + 1; k <= i; k++) {
        if (sample[k] >= entry + offset) {
          touched = true;
          break;
        }
      }
      touchOutcomes.push(touched ? 1 : 0);
      noTouchOutcomes.push(touched ? 0 : 1);
    }

    // Broadie-Glasserman-Kou discrete-monitored Brownian reflection hitting prior (zero outcome leakage!)
    const computeTouchReflectionPrior = (sig: number) => {
      const hSig = Math.max(Math.pow(10, -pipSize), sig * Math.sqrt(horizon));
      const correctedBarrier = offset + 0.5826 * sig;
      const pHit = 2 * (1 - normalCdf(correctedBarrier / hSig));
      return Math.max(0.08, Math.min(0.88, pHit));
    };

    const touchAnalyticPrior = computeTouchReflectionPrior(stdDev);
    const noTouchAnalyticPrior = 1 - touchAnalyticPrior;

    const causalTouchPrior = (outcomeIdx: number) => {
      const sliceEnd = Math.min(sampleSize, outcomeIdx + 1);
      const cs = computeCausalDiffusionStats(sample.slice(0, sliceEnd), pipSize);
      return computeTouchReflectionPrior(cs.stdDev);
    };
    const causalNoTouchPrior = (outcomeIdx: number) => 1 - causalTouchPrior(outcomeIdx);

    const touchEval = evaluateCausalPriceSeries({
      outcomes: touchOutcomes,
      analyticPrior: touchAnalyticPrior,
      kappa,
      safetyMarginZ: profile.safetyMarginZ,
      quoteKeys: [`ONETOUCH_${touchBarrierStr}_${horizon}t`, `ONETOUCH_${horizon}t`, 'ONETOUCH'],
      quotedProposals: options?.quotedProposals,
      stake,
      fallbackMultiplier: Math.round((0.94 / touchAnalyticPrior) * 100) / 100,
      horizonTicks: horizon,
      causalPriorFn: causalTouchPrior,
    });
    const noTouchEval = evaluateCausalPriceSeries({
      outcomes: noTouchOutcomes,
      analyticPrior: noTouchAnalyticPrior,
      kappa,
      safetyMarginZ: profile.safetyMarginZ,
      quoteKeys: [`NOTOUCH_${touchBarrierStr}_${horizon}t`, `NOTOUCH_${horizon}t`, 'NOTOUCH'],
      quotedProposals: options?.quotedProposals,
      stake,
      fallbackMultiplier: Math.round((0.94 / noTouchAnalyticPrior) * 100) / 100,
      horizonTicks: horizon,
      causalPriorFn: causalNoTouchPrior,
    });

    const touchSuspended = isStrategySuspended(riskState, symbol, 'ONETOUCH');
    const noTouchSuspended = isStrategySuspended(riskState, symbol, 'NOTOUCH');

    const touchPass =
      !riskState?.isSuspended &&
      !touchSuspended &&
      sampleSize >= minSampleReq &&
      touchEval.rawZ >= zThreshold &&
      touchEval.trainSliceZ >= 1.5 &&
      touchEval.expectedValue > minEVThreshold &&
      touchEval.conservativeEV > 0 &&
      touchEval.oosTotal >= 18 &&
      touchEval.oosWinRate > touchEval.breakEvenPct &&
      touchEval.oosEV > 0 &&
      touchEval.foldsPassed >= 2 &&
      touchEval.brierModel <= Math.min(0.25, touchEval.brierBaseline + 0.005);
    const noTouchPass =
      !riskState?.isSuspended &&
      !noTouchSuspended &&
      sampleSize >= minSampleReq &&
      noTouchEval.rawZ >= zThreshold &&
      noTouchEval.trainSliceZ >= 1.5 &&
      noTouchEval.expectedValue > minEVThreshold &&
      noTouchEval.conservativeEV > 0 &&
      noTouchEval.oosTotal >= 18 &&
      noTouchEval.oosWinRate > noTouchEval.breakEvenPct &&
      noTouchEval.oosEV > 0 &&
      noTouchEval.foldsPassed >= 2 &&
      noTouchEval.brierModel <= Math.min(0.25, noTouchEval.brierBaseline + 0.005);

    const chooseTouch =
      touchPass !== noTouchPass
        ? touchPass
        : touchEval.conservativeEV >= noTouchEval.conservativeEV;
    const best = chooseTouch ? touchEval : noTouchEval;
    const isSignificant = chooseTouch ? touchPass : noTouchPass;

    const chosenContract = chooseTouch ? 'ONETOUCH' : 'NOTOUCH';
    const chosenSuspension = chooseTouch ? touchSuspended : noTouchSuspended;
    const chosenDirection = chooseTouch ? 'TOUCH' : 'NO TOUCH';
    const chosenPredValue = `${chosenDirection} (${touchBarrierStr})`;
    const recommendedContract = isSignificant ? chosenPredValue : 'NO TRADE';
    const recommendedSide: 'SIDE_A' | 'SIDE_B' | 'NEUTRAL' = isSignificant
      ? chooseTouch
        ? 'SIDE_A'
        : 'SIDE_B'
      : 'NEUTRAL';

    const conf = calculateConfidence(best.empPct / 100, best.m);
    const detail = riskState?.isSuspended
      ? `SUSPENDED BY RISK GUARDIAN: ${riskState.suspensionReasons.join(' ')}`
      : chosenSuspension
      ? chosenSuspension.reason
      : isSignificant
      ? `Validated ${chosenDirection} (${touchBarrierStr}, ${horizon}t): Reflection-prior shrunk prob ${best.modelProbPct.toFixed(1)}% (Cons. ${best.conservativeProbPct.toFixed(1)}%) beats ${best.breakEvenPct.toFixed(1)}% break-even at ${best.multiplier}x. EV: +$${best.expectedValue.toFixed(3)}, Causal OOS: ${best.oosWinRate.toFixed(1)}% (${best.foldsPassed}/3 folds).`
      : `NO TRADE on ${symbol} Touch/No Touch (${horizon}t, ${touchBarrierStr}): Shrunk prob ${best.modelProbPct.toFixed(1)}% (Cons. ${best.conservativeProbPct.toFixed(1)}%) vs ${best.breakEvenPct.toFixed(1)}% break-even at ${best.multiplier}x. EV: ${best.expectedValue >= 0 ? '+' : ''}$${best.expectedValue.toFixed(3)}, Causal OOS: ${best.oosWinRate.toFixed(1)}%.`;

    const touchEvaluator = (idx: number) => {
      if (idx < horizon) return false;
      const entry = sample[idx - horizon];
      let touched = false;
      for (let k = idx - horizon + 1; k <= idx; k++) {
        if (sample[k] >= entry + offset) {
          touched = true;
          break;
        }
      }
      return chooseTouch ? touched : !touched;
    };

    const theoPct = Math.round((chooseTouch ? touchAnalyticPrior : noTouchAnalyticPrior) * 1000) / 10;
    const multiWindowMetrics = computeMultiWindowMetrics(touchEvaluator, sampleSize, theoPct);
    const walkForwardMetrics = runWalkForwardValidation(
      touchEvaluator,
      sampleSize,
      theoPct,
      best.multiplier,
      zThreshold,
      2,
      params.consecutiveLossLimit ?? 3,
      riskState?.consecutiveLosses ?? 0
    );
    walkForwardMetrics.brierScore = best.brierModel;
    walkForwardMetrics.baselineBrierScore = best.brierBaseline;
    walkForwardMetrics.outOfSampleWinRate = best.oosWinRate;
    walkForwardMetrics.outOfSampleEV = best.oosEV;
    walkForwardMetrics.outOfSamplePnL = best.oosNetPnL;
    walkForwardMetrics.maxConsecutiveLosses = best.maxOOSLossStreak;

    if (riskState?.isSuspended || chosenSuspension) {
      walkForwardMetrics.isValidated = false;
      walkForwardMetrics.validationTier = 'NO_QUALIFIED_OPPORTUNITY';
      walkForwardMetrics.rejectionReason = chosenSuspension
        ? chosenSuspension.reason
        : riskState?.suspensionReasons.join(' ');
      walkForwardMetrics.lossStreakAnalysis.isGuardianSuspended = true;
      walkForwardMetrics.lossStreakAnalysis.guardianSuspensionReason =
        walkForwardMetrics.rejectionReason;
    } else if (!isSignificant) {
      walkForwardMetrics.isValidated = false;
      walkForwardMetrics.validationTier =
        best.expectedValue > 0 ? 'BEST_OBSERVED_CANDIDATE' : 'NO_QUALIFIED_OPPORTUNITY';
      walkForwardMetrics.rejectionReason = detail;
    } else {
      walkForwardMetrics.isValidated = true;
      walkForwardMetrics.validationTier = 'OUT_OF_SAMPLE_VALIDATED';
    }

    const payoutMetrics = calculatePayoutMetrics(
      chosenContract,
      null,
      best.modelProbPct,
      best.multiplier,
      best.effStake
    );

    const authoritativeRecommendation = buildAuthoritativeRecommendation({
      marketSymbol: symbol,
      marketName,
      marketCategory,
      contractFamily: 'Price',
      contractType: chosenContract,
      recommendedDirection: chosenDirection,
      predictionValue: chosenPredValue,
      targetDigit: null,
      barrier: null,
      barrierString: touchBarrierStr,
      durationUnit: 'ticks',
      durationValue: horizon,
      stake: best.effStake,
      estimatedProbability: best.modelProbPct,
      sourceTickCount: sampleSize,
      multiWindowMetrics,
      walkForwardMetrics,
      payoutMetrics,
    });
    const derivBotParameters = buildDerivBotParameters(authoritativeRecommendation);

    return {
      hasAnalysis: true,
      isSufficientData: true,
      status: isSignificant ? 'ACTIVE' : 'NO_RELIABLE_SIGNAL',
      strategyKey,
      strategyCategory: 'price',
      symbol,
      sampleSize,
      minRequiredSample,
      requestedSampleSize: params.sampleSizeTarget,
      actualSampleSizeReceived: sampleSize,
      analyzedAt: now,
      nextDigitForecast: priceNextDigitForecast,
      recommendedContract,
      bestObservedCandidate: {
        candidateName: chosenPredValue,
        historicalFrequency: best.empPct,
        winningCount: best.wins,
        losingCount: best.losses,
        sampleSize: best.m,
        theoreticalFrequency: theoPct,
        excessEdge: Math.round((best.empPct - theoPct) * 10) / 10,
        rawZScore: best.rawZ,
        zScore: Math.round(best.rawZ * 100) / 100,
        zScoreThreshold: zThreshold,
        confidenceInterval: {
          lowerBound: best.ci.lower,
          upperBound: best.ci.upper,
          marginOfError: best.ci.moe,
        },
        signalClassification: isSignificant
          ? 'STRONG STATISTICAL BIAS'
          : best.expectedValue > 0
          ? 'MODERATE STATISTICAL LEAN'
          : 'WEAK STATISTICAL LEAN',
        tradingStatus: isSignificant ? 'ACTIVE STATISTICAL EDGE' : 'NO RELIABLE EDGE',
        explanation: detail,
      },
      statisticallyValidatedSignal: {
        hasValidSignal: isSignificant,
        contractName: recommendedContract,
        tradingStatus: isSignificant ? 'ACTIVE RELIABLE SIGNAL' : 'NO RELIABLE SIGNAL',
        statusText: isSignificant ? 'VALIDATED POSITIVE EV' : 'NO TRADE',
        reason: detail,
        details: `Tick std dev: ${stdDev.toFixed(pipSize)}, barrier ${touchBarrierStr} over ${horizon} ticks.`,
      },
      contractTargetOrBarrier: `Barrier Envelope: ${touchBarrierStr} (${horizon} ticks)`,
      historicalEmpiricalFrequency: {
        primaryPercentage: best.empPct,
        primaryCount: best.wins,
        totalSample: best.m,
        description: `Touch (${touchBarrierStr}): ${touchEval.empPct.toFixed(1)}% · No Touch: ${noTouchEval.empPct.toFixed(1)}%`,
      },
      validationAccuracy: {
        accuracyPercentage: best.oosWinRate,
        baselinePercentage: best.breakEvenPct,
        isReliable: isSignificant,
        description: `Causal ${horizon}-tick barrier touch OOS rate: ${best.oosWinRate.toFixed(1)}%.`,
      },
      uncertainty: {
        marginOfErrorPercentage: Math.round(conf.marginOfError * 1000) / 10,
        lowerBoundPercentage: Math.round(conf.lowerBound * 1000) / 10,
        upperBoundPercentage: Math.round(conf.upperBound * 1000) / 10,
        confidenceLevel: 95,
        standardError: conf.standardError,
      },
      signalStatusText: riskState?.isSuspended
        ? 'RISK GUARDIAN SUSPENDED'
        : isSignificant
        ? 'VALIDATED POSITIVE EV'
        : 'NO TRADE',
      recommendation: recommendedContract,
      recommendedSide,
      recommendationDetail: detail,
      calculatedProbability: {
        sideA: {
          name: `TOUCH (${touchBarrierStr})`,
          contractType: 'ONETOUCH',
          probability: Math.round((touchEval.modelProbPct / 100) * 1000) / 1000,
          percentage: touchEval.modelProbPct,
          sampleCount: touchEval.wins,
        },
        sideB: {
          name: `NO TOUCH (${touchBarrierStr})`,
          contractType: 'NOTOUCH',
          probability: Math.round((noTouchEval.modelProbPct / 100) * 1000) / 1000,
          percentage: noTouchEval.modelProbPct,
          sampleCount: noTouchEval.wins,
        },
      },
      confidence: conf,
      userParameters: params,
      priceStats,
      authoritativeRecommendation,
      multiWindowMetrics,
      walkForwardMetrics,
      payoutMetrics,
      derivBotParameters,
      riskGuardianState: riskState,
    };
  }

  // =========================================================================
  // 4. ENDS BETWEEN / OUTSIDE (EXPIRYRANGE / EXPIRYMISS) — Gaussian Channel Model
  // =========================================================================
  const cadenceTicksFor2m = Math.max(
    10,
    Math.min(
      Math.max(10, sampleSize - 24),
      Math.round(120 / profile.tickIntervalSeconds)
    )
  );
  const eoBand = parseSignedOffset(
    options?.contractBarrierInfo?.rangeHighBarrier,
    Math.max(
      Math.pow(10, -pipSize),
      Math.round(stdDev * Math.sqrt(cadenceTicksFor2m) * 0.85 * Math.pow(10, pipSize)) /
        Math.pow(10, pipSize)
    )
  );
  const highBarrierStr = `+${eoBand.toFixed(pipSize)}`;
  const lowBarrierStr = `-${eoBand.toFixed(pipSize)}`;

  const betweenOutcomes: number[] = [];
  const outsideOutcomes: number[] = [];
  for (let i = cadenceTicksFor2m; i < sampleSize; i++) {
    const diff = Math.abs(sample[i] - sample[i - cadenceTicksFor2m]);
    betweenOutcomes.push(diff < eoBand ? 1 : 0);
    outsideOutcomes.push(diff > eoBand ? 1 : 0);
  }

  const computeChannelContainmentPrior = (cs: ReturnType<typeof computeCausalDiffusionStats>) => {
    const effSig = Math.sqrt(0.55 * cs.shortStdDev * cs.shortStdDev + 0.45 * cs.stdDev * cs.stdDev);
    const hSig = Math.max(Math.pow(10, -pipSize), effSig * Math.sqrt(cadenceTicksFor2m));
    const driftShift = cs.shrunkDrift * cadenceTicksFor2m;
    const pBetween =
      normalCdf((eoBand - driftShift) / hSig) - normalCdf((-eoBand - driftShift) / hSig);
    return Math.max(0.08, Math.min(0.9, pBetween));
  };

  const betweenPrior = computeChannelContainmentPrior(diffStats);
  const outsidePrior = 1 - betweenPrior;

  const causalBetweenPrior = (outcomeIdx: number) => {
    const sliceEnd = Math.min(sampleSize, outcomeIdx + 1);
    const cs = computeCausalDiffusionStats(sample.slice(0, sliceEnd), pipSize);
    return computeChannelContainmentPrior(cs);
  };
  const causalOutsidePrior = (outcomeIdx: number) => 1 - causalBetweenPrior(outcomeIdx);

  const btEval = evaluateCausalPriceSeries({
    outcomes: betweenOutcomes,
    analyticPrior: betweenPrior,
    kappa,
    safetyMarginZ: profile.safetyMarginZ,
    quoteKeys: ['EXPIRYRANGE_2m', 'EXPIRYRANGE'],
    quotedProposals: options?.quotedProposals,
    stake,
    fallbackMultiplier: Math.round((0.94 / betweenPrior) * 100) / 100,
    horizonTicks: cadenceTicksFor2m,
    causalPriorFn: causalBetweenPrior,
  });
  const outEval = evaluateCausalPriceSeries({
    outcomes: outsideOutcomes,
    analyticPrior: outsidePrior,
    kappa,
    safetyMarginZ: profile.safetyMarginZ,
    quoteKeys: ['EXPIRYMISS_2m', 'EXPIRYMISS'],
    quotedProposals: options?.quotedProposals,
    stake,
    fallbackMultiplier: Math.round((0.94 / outsidePrior) * 100) / 100,
    horizonTicks: cadenceTicksFor2m,
    causalPriorFn: causalOutsidePrior,
  });

  const btSuspended = isStrategySuspended(riskState, symbol, 'EXPIRYRANGE');
  const outSuspended = isStrategySuspended(riskState, symbol, 'EXPIRYMISS');

  const minRangeOutcomes = Math.max(45, minSampleReq - cadenceTicksFor2m);
  const btPass =
    !riskState?.isSuspended &&
    !btSuspended &&
    betweenOutcomes.length >= minRangeOutcomes &&
    btEval.rawZ >= zThreshold &&
    btEval.trainSliceZ >= 1.5 &&
    btEval.expectedValue > minEVThreshold &&
    btEval.conservativeEV > 0 &&
    btEval.oosTotal >= 18 &&
    btEval.oosWinRate > btEval.breakEvenPct &&
    btEval.oosEV > 0 &&
    btEval.foldsPassed >= 2 &&
    btEval.brierModel <= Math.min(0.25, btEval.brierBaseline + 0.005);
  const outPass =
    !riskState?.isSuspended &&
    !outSuspended &&
    outsideOutcomes.length >= minRangeOutcomes &&
    outEval.rawZ >= zThreshold &&
    outEval.trainSliceZ >= 1.5 &&
    outEval.expectedValue > minEVThreshold &&
    outEval.conservativeEV > 0 &&
    outEval.oosTotal >= 18 &&
    outEval.oosWinRate > outEval.breakEvenPct &&
    outEval.oosEV > 0 &&
    outEval.foldsPassed >= 2 &&
    outEval.brierModel <= Math.min(0.25, outEval.brierBaseline + 0.005);

  const chooseBetween =
    btPass !== outPass ? btPass : btEval.conservativeEV >= outEval.conservativeEV;
  const bestEO = chooseBetween ? btEval : outEval;
  const isEOSig = chooseBetween ? btPass : outPass;
  const chosenEOContract = chooseBetween ? 'EXPIRYRANGE' : 'EXPIRYMISS';
  const chosenEOSuspension = chooseBetween ? btSuspended : outSuspended;
  const bestEODirection = chooseBetween ? 'ENDS BETWEEN' : 'ENDS OUTSIDE';
  const chosenEOPredValue = `${bestEODirection} (${lowBarrierStr}/${highBarrierStr})`;
  const recommendedEO = isEOSig ? chosenEOPredValue : 'NO TRADE';
  const theoEORate = Math.round((chooseBetween ? betweenPrior : outsidePrior) * 1000) / 10;

  const eoEvaluator = (idx: number) => {
    if (idx < cadenceTicksFor2m) return false;
    const diff = Math.abs(sample[idx] - sample[idx - cadenceTicksFor2m]);
    return chooseBetween ? diff < eoBand : diff > eoBand;
  };

  const detailEO = riskState?.isSuspended
    ? `SUSPENDED BY RISK GUARDIAN: ${riskState.suspensionReasons.join(' ')}`
    : chosenEOSuspension
    ? chosenEOSuspension.reason
    : isEOSig
    ? `Validated ${chosenEOPredValue} (2m): Gaussian channel prob ${bestEO.modelProbPct.toFixed(1)}% (Cons. ${bestEO.conservativeProbPct.toFixed(1)}%) clears ${bestEO.breakEvenPct.toFixed(1)}% break-even at ${bestEO.multiplier}x. EV: +$${bestEO.expectedValue.toFixed(3)}, Causal OOS: ${bestEO.oosWinRate.toFixed(1)}% (${bestEO.foldsPassed}/3 folds).`
    : `NO TRADE on ${symbol} Ends Between/Outside (2m, ${lowBarrierStr}/${highBarrierStr}): Shrunk prob ${bestEO.modelProbPct.toFixed(1)}% (Cons. ${bestEO.conservativeProbPct.toFixed(1)}%) vs ${bestEO.breakEvenPct.toFixed(1)}% break-even at ${bestEO.multiplier}x. EV: ${bestEO.expectedValue >= 0 ? '+' : ''}$${bestEO.expectedValue.toFixed(3)}, Causal OOS: ${bestEO.oosWinRate.toFixed(1)}%.`;

  const multiWindowMetricsEO = computeMultiWindowMetrics(eoEvaluator, sampleSize, theoEORate);
  const walkForwardMetricsEO = runWalkForwardValidation(
    eoEvaluator,
    sampleSize,
    theoEORate,
    bestEO.multiplier,
    zThreshold,
    2,
    params.consecutiveLossLimit ?? 3,
    riskState?.consecutiveLosses ?? 0
  );
  walkForwardMetricsEO.brierScore = bestEO.brierModel;
  walkForwardMetricsEO.baselineBrierScore = bestEO.brierBaseline;
  walkForwardMetricsEO.outOfSampleWinRate = bestEO.oosWinRate;
  walkForwardMetricsEO.outOfSampleEV = bestEO.oosEV;
  walkForwardMetricsEO.outOfSamplePnL = bestEO.oosNetPnL;
  walkForwardMetricsEO.maxConsecutiveLosses = bestEO.maxOOSLossStreak;

  if (riskState?.isSuspended || chosenEOSuspension) {
    walkForwardMetricsEO.isValidated = false;
    walkForwardMetricsEO.validationTier = 'NO_QUALIFIED_OPPORTUNITY';
    walkForwardMetricsEO.rejectionReason = chosenEOSuspension
      ? chosenEOSuspension.reason
      : riskState?.suspensionReasons.join(' ');
    walkForwardMetricsEO.lossStreakAnalysis.isGuardianSuspended = true;
    walkForwardMetricsEO.lossStreakAnalysis.guardianSuspensionReason =
      walkForwardMetricsEO.rejectionReason;
  } else if (!isEOSig) {
    walkForwardMetricsEO.isValidated = false;
    walkForwardMetricsEO.validationTier =
      bestEO.expectedValue > 0 ? 'BEST_OBSERVED_CANDIDATE' : 'NO_QUALIFIED_OPPORTUNITY';
    walkForwardMetricsEO.rejectionReason = detailEO;
  } else {
    walkForwardMetricsEO.isValidated = true;
    walkForwardMetricsEO.validationTier = 'OUT_OF_SAMPLE_VALIDATED';
  }

  const payoutMetricsEO = calculatePayoutMetrics(
    chosenEOContract,
    null,
    bestEO.modelProbPct,
    bestEO.multiplier,
    bestEO.effStake
  );

  const authoritativeRecommendationEO = buildAuthoritativeRecommendation({
    marketSymbol: symbol,
    marketName,
    marketCategory,
    contractFamily: 'Price',
    contractType: chosenEOContract,
    recommendedDirection: bestEODirection,
    predictionValue: chosenEOPredValue,
    targetDigit: null,
    barrier: null,
    barrierString: highBarrierStr,
    barrier2String: lowBarrierStr,
    durationUnit: 'minutes',
    durationValue: 2,
    stake: bestEO.effStake,
    estimatedProbability: bestEO.modelProbPct,
    sourceTickCount: sampleSize,
    multiWindowMetrics: multiWindowMetricsEO,
    walkForwardMetrics: walkForwardMetricsEO,
    payoutMetrics: payoutMetricsEO,
  });
  const derivBotParametersEO = buildDerivBotParameters(authoritativeRecommendationEO);
  const confEO = calculateConfidence(bestEO.empPct / 100, bestEO.m);

  return {
    hasAnalysis: true,
    isSufficientData: true,
    status: isEOSig ? 'ACTIVE' : 'NO_RELIABLE_SIGNAL',
    strategyKey,
    strategyCategory: 'price',
    symbol,
    sampleSize,
    minRequiredSample,
    requestedSampleSize: params.sampleSizeTarget,
    actualSampleSizeReceived: sampleSize,
    analyzedAt: now,
    nextDigitForecast: priceNextDigitForecast,
    recommendedContract: recommendedEO,
    bestObservedCandidate: {
      candidateName: chosenEOPredValue,
      historicalFrequency: bestEO.empPct,
      winningCount: bestEO.wins,
      losingCount: bestEO.losses,
      sampleSize: bestEO.m,
      theoreticalFrequency: theoEORate,
      excessEdge: Math.round((bestEO.empPct - theoEORate) * 10) / 10,
      rawZScore: bestEO.rawZ,
      zScore: Math.round(bestEO.rawZ * 100) / 100,
      zScoreThreshold: zThreshold,
      confidenceInterval: {
        lowerBound: bestEO.ci.lower,
        upperBound: bestEO.ci.upper,
        marginOfError: bestEO.ci.moe,
      },
      signalClassification: isEOSig
        ? 'STRONG STATISTICAL BIAS'
        : bestEO.expectedValue > 0
        ? 'MODERATE STATISTICAL LEAN'
        : 'WEAK STATISTICAL LEAN',
      tradingStatus: isEOSig ? 'ACTIVE STATISTICAL EDGE' : 'NO RELIABLE EDGE',
      explanation: detailEO,
    },
    statisticallyValidatedSignal: {
      hasValidSignal: isEOSig,
      contractName: recommendedEO,
      tradingStatus: isEOSig ? 'ACTIVE RELIABLE SIGNAL' : 'NO RELIABLE SIGNAL',
      statusText: isEOSig ? 'VALIDATED POSITIVE EV' : 'NO TRADE',
      reason: detailEO,
      details: `2m channel boundaries: ${lowBarrierStr} to ${highBarrierStr} (~${cadenceTicksFor2m} ticks).`,
    },
    contractTargetOrBarrier: `Channel Range: ${lowBarrierStr} to ${highBarrierStr} (2m intraday)`,
    historicalEmpiricalFrequency: {
      primaryPercentage: bestEO.empPct,
      primaryCount: bestEO.wins,
      totalSample: bestEO.m,
      description: `Ends Between: ${btEval.empPct.toFixed(1)}% · Ends Outside: ${outEval.empPct.toFixed(1)}%`,
    },
    validationAccuracy: {
      accuracyPercentage: bestEO.oosWinRate,
      baselinePercentage: bestEO.breakEvenPct,
      isReliable: isEOSig,
      description: `Causal 2m volatility channel OOS rate: ${bestEO.oosWinRate.toFixed(1)}%.`,
    },
    uncertainty: {
      marginOfErrorPercentage: Math.round(confEO.marginOfError * 1000) / 10,
      lowerBoundPercentage: Math.round(confEO.lowerBound * 1000) / 10,
      upperBoundPercentage: Math.round(confEO.upperBound * 1000) / 10,
      confidenceLevel: 95,
      standardError: confEO.standardError,
    },
    signalStatusText: riskState?.isSuspended
      ? 'RISK GUARDIAN SUSPENDED'
      : isEOSig
      ? 'VALIDATED POSITIVE EV'
      : 'NO TRADE',
    recommendation: recommendedEO,
    recommendedSide: isEOSig ? (chooseBetween ? 'SIDE_A' : 'SIDE_B') : 'NEUTRAL',
    recommendationDetail: detailEO,
    calculatedProbability: {
      sideA: {
        name: 'ENDS BETWEEN',
        contractType: 'EXPIRYRANGE',
        probability: Math.round((btEval.modelProbPct / 100) * 1000) / 1000,
        percentage: btEval.modelProbPct,
        sampleCount: btEval.wins,
      },
      sideB: {
        name: 'ENDS OUTSIDE',
        contractType: 'EXPIRYMISS',
        probability: Math.round((outEval.modelProbPct / 100) * 1000) / 1000,
        percentage: outEval.modelProbPct,
        sampleCount: outEval.wins,
      },
    },
    confidence: confEO,
    userParameters: params,
    priceStats,
    authoritativeRecommendation: authoritativeRecommendationEO,
    multiWindowMetrics: multiWindowMetricsEO,
    walkForwardMetrics: walkForwardMetricsEO,
    payoutMetrics: payoutMetricsEO,
    derivBotParameters: derivBotParametersEO,
    riskGuardianState: riskState,
  };
}
