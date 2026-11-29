/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DerivContract, DerivSymbol, ProposalContractDetails } from '../types/deriv';
import {
  HighValueOpportunityCandidate,
  HighValueRankingBreakdown,
  HighValueScanReport,
  MarketRegimeStatus,
  MarketVolatilityMetrics,
  PredictionResult,
  RiskGuardianState,
  ScannerProgressState,
  ScannerStatus,
  StrategyPairKey,
  StrategyParameters,
  ValidationTier,
} from '../types/strategy';
import { runMarketAnalysis } from './analyzer';
import { getMarketCalibrationProfile } from './marketProfiles';
import { isStrategySuspended } from './riskManager';

export const HIGH_VALUE_SCAN_MARKETS: Array<{ symbol: string; name: string }> = [
  { symbol: 'R_100', name: 'Volatility 100 Index' },
  { symbol: 'R_75', name: 'Volatility 75 Index' },
  { symbol: 'R_50', name: 'Volatility 50 Index' },
  { symbol: 'R_25', name: 'Volatility 25 Index' },
  { symbol: 'R_10', name: 'Volatility 10 Index' },
  { symbol: '1HZ100V', name: 'Volatility 100 (1s) Index' },
  { symbol: '1HZ75V', name: 'Volatility 75 (1s) Index' },
  { symbol: '1HZ50V', name: 'Volatility 50 (1s) Index' },
  { symbol: '1HZ25V', name: 'Volatility 25 (1s) Index' },
  { symbol: '1HZ10V', name: 'Volatility 10 (1s) Index' },
];

export interface ParsedContractSupport {
  supportedTypes: Set<string>;
  higherLowerBarrier?: string;
  touchBarrier?: string;
  rangeHighBarrier?: string;
  rangeLowBarrier?: string;
  rangeDurationMin?: number;
}

export function parseContractSupport(availableContracts?: DerivContract[]): ParsedContractSupport {
  if (!availableContracts || availableContracts.length === 0) {
    // Fallback to standard synthetic defaults if contracts_for wasn't fetched
    return {
      supportedTypes: new Set([
        'DIGITMATCH',
        'DIGITDIFF',
        'DIGITOVER',
        'DIGITUNDER',
        'DIGITEVEN',
        'DIGITODD',
        'CALL',
        'PUT',
        'HIGHER',
        'LOWER',
        'ONETOUCH',
        'NOTOUCH',
      ]),
    };
  }

  const supportedTypes = new Set<string>();
  let higherLowerBarrier: string | undefined;
  let touchBarrier: string | undefined;
  let rangeHighBarrier: string | undefined;
  let rangeLowBarrier: string | undefined;

  for (const c of availableContracts) {
    const t = String(c.contract_type || '').toUpperCase();
    if (!t) continue;
    supportedTypes.add(t);

    if (t === 'HIGHER' && c.expiry_type === 'tick' && c.barrier && !higherLowerBarrier) {
      higherLowerBarrier = String(c.barrier);
    }
    if (t === 'ONETOUCH' && c.expiry_type === 'tick' && c.barrier && !touchBarrier) {
      touchBarrier = String(c.barrier);
    }
    if (
      (t === 'EXPIRYRANGE' || t === 'EXPIRYMISS') &&
      c.expiry_type === 'intraday' &&
      c.high_barrier &&
      c.low_barrier &&
      !rangeHighBarrier
    ) {
      rangeHighBarrier = String(c.high_barrier);
      rangeLowBarrier = String(c.low_barrier);
    }
  }

  return {
    supportedTypes,
    higherLowerBarrier,
    touchBarrier,
    rangeHighBarrier,
    rangeLowBarrier,
    rangeDurationMin: 2,
  };
}

/**
 * Computes 10-Factor Risk-Adjusted Ranking Score.
 * Strictly prohibits boosting unvalidated / negative-EV contracts just because their raw payout is large.
 */
export function computeRiskAdjustedScore(
  breakdown: HighValueRankingBreakdown,
  stake: number,
  consecutiveLossLimit: number,
  passesStatisticalValidation: boolean,
  meetsPayoutTarget: boolean
): number {
  const safeStake = Math.max(0.35, stake);
  const evRatio = breakdown.expectedNetValue / safeStake;
  const consEvRatio = breakdown.conservativeEV / safeStake;
  const oosEvRatio = breakdown.oosEV / safeStake;

  if (
    !passesStatisticalValidation ||
    breakdown.conservativeEV <= 0 ||
    breakdown.expectedNetValue <= 0
  ) {
    // Diagnostic-only ranking below all qualified trades: strictly negative or low score without payout inflation
    return (
      Math.round(
        (consEvRatio * 120 +
          evRatio * 60 +
          oosEvRatio * 40 -
          breakdown.uncertaintyMarginPct * 0.4 -
          breakdown.marketRiskScore * 0.15 -
          (meetsPayoutTarget ? 0 : 150)) *
          100
      ) / 100
    );
  }

  // Reward attractive payouts ONLY when risk-adjusted conservative EV is positive
  const payoutBonusMultiplier = 1 + 0.65 * Math.log(Math.max(1.05, breakdown.payoutMultiplier));
  const evComponent = consEvRatio * payoutBonusMultiplier * 140 + evRatio * 40;
  const oosComponent = oosEvRatio * 55 + (breakdown.foldsPassed / Math.max(1, breakdown.totalFolds)) * 20;
  const reliabilityBonus = Math.min(4.5, Math.max(0, breakdown.reliabilityZScore - 1.5)) * 12;

  // Risk & streak penalties: scale tolerable streak relative to payout odds
  const expectedGeoTolerance = Math.max(2, Math.round(breakdown.payoutMultiplier * 2.1));
  const streakPenalty =
    Math.max(0, breakdown.maxObservedLossStreak - expectedGeoTolerance) * 2.5 +
    Math.max(0, breakdown.maxObservedLossStreak - consecutiveLossLimit) * 0.8;
  const uncertaintyPenalty = breakdown.uncertaintyMarginPct * 1.1;
  const marketRiskPenalty = breakdown.marketRiskScore * 0.35;
  const payoutTargetBonus = meetsPayoutTarget ? 1000 : 250;

  return (
    Math.round(
      (payoutTargetBonus +
        evComponent +
        oosComponent +
        reliabilityBonus -
        streakPenalty -
        uncertaintyPenalty -
        marketRiskPenalty) *
        100
    ) / 100
  );
}

function computeMarketRiskScore(
  regimeStatus: MarketRegimeStatus,
  divergencePct: number,
  entropyRatio: number,
  uncertaintyMarginPct: number,
  volatilityShiftPenalty = 0
): number {
  let base =
    divergencePct * 1.4 +
    (1 - Math.min(1, entropyRatio)) * 120 +
    uncertaintyMarginPct * 1.2 +
    volatilityShiftPenalty;
  if (regimeStatus === 'REGIME_SHIFT_DETECTED') base += 35;
  else if (regimeStatus === 'HIGH_VOLATILITY_NOISE') base += 18;
  return Math.round(Math.max(0, Math.min(100, base)) * 10) / 10;
}

/**
 * Computes short-term vs long-term tick-return volatility and regime label for a market.
 */
export function computeMarketVolatilityMetrics(params: {
  symbol: string;
  marketName: string;
  prices: number[];
  regimeStatus?: MarketRegimeStatus;
  lastTickEpoch?: number;
}): MarketVolatilityMetrics {
  const { symbol, marketName, prices, regimeStatus = 'STABLE_UNIFORM', lastTickEpoch = 0 } = params;
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    returns.push(prices[i] - prices[i - 1]);
  }
  const calcStd = (arr: number[]) => {
    if (arr.length === 0) return 0;
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const v = arr.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / arr.length;
    return Math.sqrt(v);
  };
  const shortLen = Math.min(25, Math.max(8, Math.floor(returns.length * 0.25)));
  const shortVol = calcStd(returns.slice(-shortLen));
  const longVol = calcStd(returns);
  const ratio = longVol > 0 ? shortVol / longVol : 1.0;
  const roundedRatio = Math.round(ratio * 100) / 100;
  const isVolatilityShift = ratio >= 1.65 || ratio <= 0.45;

  let effectiveRegime = regimeStatus;
  if (ratio >= 1.95 && regimeStatus === 'STABLE_UNIFORM') {
    effectiveRegime = 'HIGH_VOLATILITY_NOISE';
  }

  const regimeLabel =
    effectiveRegime === 'REGIME_SHIFT_DETECTED'
      ? `Regime Shift (${roundedRatio.toFixed(2)}x Vol)`
      : ratio >= 1.65
      ? `Expanding Volatility (${roundedRatio.toFixed(2)}x)`
      : ratio <= 0.45
      ? `Compressed Volatility (${roundedRatio.toFixed(2)}x)`
      : effectiveRegime === 'STATISTICAL_BIAS_PERSISTENT'
      ? `Persistent Statistical Edge (${roundedRatio.toFixed(2)}x Vol)`
      : effectiveRegime === 'HIGH_VOLATILITY_NOISE'
      ? `High Volatility Noise (${roundedRatio.toFixed(2)}x)`
      : `Stable Regime (${roundedRatio.toFixed(2)}x Vol)`;

  return {
    marketSymbol: symbol,
    marketName,
    shortVolatility: Math.round(shortVol * 100000) / 100000,
    longVolatility: Math.round(longVol * 100000) / 100000,
    volatilityRatio: roundedRatio,
    isVolatilityShift,
    regimeStatus: effectiveRegime,
    regimeLabel,
    sampleSize: prices.length,
    lastTickEpoch,
    lastUpdatedAt: Date.now(),
  };
}

/**
 * Pure multi-contract opportunity extraction & 10-factor ranking for a single market's tick history.
 * Uses each contract family's independent prediction model (never one generic model).
 */
export function evaluateMarketHighValueCandidates(input: {
  symbol: string;
  marketName: string;
  prices: number[];
  pipSize: number;
  params: StrategyParameters;
  marketInfo?: DerivSymbol | null;
  availableContracts?: DerivContract[];
  quotedProposals?: Record<string, ProposalContractDetails>;
  riskGuardianState?: RiskGuardianState;
  compareDurations?: number[];
  requireProposalVerification?: boolean;
  lastTickEpoch?: number;
}): HighValueOpportunityCandidate[] {
  const {
    symbol,
    marketName,
    prices,
    pipSize,
    params,
    marketInfo,
    availableContracts,
    quotedProposals,
    riskGuardianState,
    requireProposalVerification = false,
  } = input;

  if (!prices || prices.length < 30) return [];

  const profile = getMarketCalibrationProfile(symbol);
  const support = parseContractSupport(availableContracts);
  const stake = Math.max(0.35, params.stake ?? 1.0);
  const minPayoutTarget = Math.max(1.01, params.minPayoutTarget ?? 1.05);
  const minEVThreshold = (params.minExpectedValue ?? 0.015) * stake;
  const lossLimit = params.consecutiveLossLimit ?? 3;
  const baseVolMetrics = computeMarketVolatilityMetrics({
    symbol,
    marketName,
    prices,
    lastTickEpoch: input.lastTickEpoch ?? 0,
  });
  const volShiftPenalty = baseVolMetrics.isVolatilityShift ? 10 : 0;
  const durations =
    input.compareDurations && input.compareDurations.length > 0
      ? input.compareDurations
      : params.compareDurations && params.compareDurations.length > 0
      ? params.compareDurations
      : [1, 3, 5];
  const baseDuration = Math.max(1, params.durationTicks ?? 1);

  const candidates: HighValueOpportunityCandidate[] = [];
  const seenIds = new Set<string>();

  const pushCandidate = (c: HighValueOpportunityCandidate) => {
    if (!seenIds.has(c.id)) {
      seenIds.add(c.id);
      candidates.push(c);
    }
  };

  const findMatchingProposal = (
    contractType: string,
    barrier: string | number | null | undefined,
    dur: number,
    unit: 't' | 'm'
  ): ProposalContractDetails | undefined => {
    if (!quotedProposals) return undefined;
    const keys: string[] = [];
    if (barrier !== null && barrier !== undefined && barrier !== '') {
      keys.push(`${contractType}_${barrier}_${dur}${unit}`);
      keys.push(`${contractType}_${barrier}`);
    }
    keys.push(`${contractType}_${dur}${unit}`);
    if (unit === 'm') keys.push(`${contractType}_2m`);
    keys.push(contractType);
    for (const k of keys) {
      if (quotedProposals[k] && quotedProposals[k].payout > 0) {
        return quotedProposals[k];
      }
    }
    return undefined;
  };

  // Helper to convert PredictionResult top recommendation into a HighValueOpportunityCandidate
  const buildFromPredictionResult = (
    res: PredictionResult,
    strategyLabel: string,
    modelName: string,
    durationVal: number,
    durationUnit: 't' | 'm',
    overrideBarrierDisplay?: string
  ): HighValueOpportunityCandidate | null => {
    const rec = res.authoritativeRecommendation;
    if (!rec) return null;

    const wf = rec.walk_forward_metrics;
    const regime = rec.market_regime;
    const pm = rec.payout_metrics;
    const estProb = rec.estimated_probability;
    const ci = res.bestObservedCandidate?.confidenceInterval;
    const uncertaintyPct =
      ci && ci.marginOfError > 0
        ? ci.marginOfError
        : Math.round(1.96 * Math.sqrt(((estProb / 100) * (1 - estProb / 100)) / Math.max(1, res.sampleSize)) * 1000) / 10;

    // Derive conservative safety-margin probability & EV consistently
    const conservativeProb = Math.max(
      1.0,
      Math.round((estProb - profile.safetyMarginZ * (uncertaintyPct / 1.96)) * 10) / 10
    );
    const conservativeEV =
      Math.round(((conservativeProb / 100) * pm.grossPayout - pm.stake) * 1000) / 1000;
    const maxStreak = wf.lossStreakAnalysis?.longestHistoricalLosingStreak ?? wf.maxConsecutiveLosses;
    const foldsPassed = wf.folds.filter((f) => f.passedFold).length;
    const marketRiskScore = computeMarketRiskScore(
      regime.status,
      regime.recentVsLongTermDivergence,
      regime.entropyRatio,
      uncertaintyPct,
      volShiftPenalty
    );
    const volMetrics: MarketVolatilityMetrics = {
      ...baseVolMetrics,
      regimeStatus: regime.status,
      regimeLabel:
        regime.status === 'REGIME_SHIFT_DETECTED'
          ? `Regime Shift (${baseVolMetrics.volatilityRatio.toFixed(2)}x Vol)`
          : baseVolMetrics.regimeLabel,
    };

    const oosSampleCount =
      wf.testSampleCount > 0 ? wf.testSampleCount : Math.max(1, Math.floor(res.sampleSize * 0.4));
    const oosWinsCount = Math.round((wf.outOfSampleWinRate / 100) * oosSampleCount);

    const breakdown: HighValueRankingBreakdown = {
      actualPayout: pm.grossPayout,
      payoutMultiplier: pm.payoutMultiplier,
      potentialNetProfit: pm.netProfit,
      estimatedWinProbPct: estProb,
      conservativeWinProbPct: conservativeProb,
      breakEvenProbPct: pm.breakEvenProbability,
      expectedNetValue: pm.expectedValue,
      conservativeEV,
      oosWinRatePct: wf.outOfSampleWinRate,
      oosEV: wf.outOfSampleEV,
      oosSampleCount,
      oosWinsCount,
      foldsPassed,
      totalFolds: wf.folds.length,
      reliabilityZScore: wf.rawZScore,
      marketRiskScore,
      maxObservedLossStreak: maxStreak,
      uncertaintyMarginPct: uncertaintyPct,
    };

    const barrierVal =
      rec.barrier_string ?? (rec.barrier !== null ? rec.barrier : rec.target_digit);
    const matchedProposal = findMatchingProposal(
      rec.contract_type,
      barrierVal,
      durationVal,
      durationUnit
    );
    const hasVerifiedProposal = Boolean(rec.proposal_details?.isVerified || matchedProposal);
    const stratSuspension = isStrategySuspended(riskGuardianState, symbol, rec.contract_type);

    const rejectionReasons: string[] = [];
    if (riskGuardianState?.isSuspended) {
      rejectionReasons.push(`Risk Guardian suspended: ${riskGuardianState.suspensionReasons[0] ?? 'limit reached'}`);
    }
    if (stratSuspension) {
      rejectionReasons.push(stratSuspension.reason);
    }
    if (regime.isRegimeShiftWarning) {
      rejectionReasons.push(`Unstable regime (${regime.recentVsLongTermDivergence.toFixed(1)}% drift)`);
    }
    if (breakdown.expectedNetValue <= minEVThreshold) {
      rejectionReasons.push(
        `EV ${breakdown.expectedNetValue >= 0 ? '+' : ''}$${breakdown.expectedNetValue.toFixed(3)} <= min $${minEVThreshold.toFixed(3)}`
      );
    }
    if (breakdown.conservativeEV <= 0) {
      rejectionReasons.push(
        `Fails conservative safety-margin EV ($${breakdown.conservativeEV.toFixed(3)} <= 0)`
      );
    }
    if (breakdown.oosWinRatePct <= breakdown.breakEvenProbPct || breakdown.oosEV <= 0) {
      rejectionReasons.push(
        `OOS ${breakdown.oosWinRatePct.toFixed(1)}% / $${breakdown.oosEV.toFixed(3)} below ${breakdown.breakEvenProbPct.toFixed(1)}% break-even`
      );
    }
    if (!wf.isValidated && wf.rejectionReason && rejectionReasons.length === 0) {
      rejectionReasons.push(wf.rejectionReason);
    }

    const passesStatisticalValidation =
      wf.isValidated &&
      breakdown.expectedNetValue > minEVThreshold &&
      breakdown.conservativeEV > 0 &&
      breakdown.oosWinRatePct > breakdown.breakEvenProbPct &&
      breakdown.oosEV > 0 &&
      !regime.isRegimeShiftWarning &&
      !riskGuardianState?.isSuspended &&
      !stratSuspension;

    const meetsPayoutTarget = breakdown.payoutMultiplier >= minPayoutTarget;
    if (!meetsPayoutTarget) {
      rejectionReasons.push(
        `Payout ${breakdown.payoutMultiplier}x below target ${minPayoutTarget}x`
      );
    }

    if (requireProposalVerification && !hasVerifiedProposal) {
      rejectionReasons.push('Actual Deriv proposal could not be verified');
    }

    const isQualified =
      passesStatisticalValidation &&
      meetsPayoutTarget &&
      (!requireProposalVerification || hasVerifiedProposal);
    const score = computeRiskAdjustedScore(
      breakdown,
      pm.stake,
      lossLimit,
      passesStatisticalValidation && (!requireProposalVerification || hasVerifiedProposal),
      meetsPayoutTarget
    );

    return {
      id: `${symbol}|${rec.contract_type}|${barrierVal ?? 'none'}|${durationVal}${durationUnit}`,
      marketSymbol: symbol,
      marketName,
      strategyKey: res.strategyKey,
      strategyLabel,
      contractType: rec.contract_type,
      contractCategory: rec.contract_family,
      recommendedDirection: rec.recommended_direction,
      predictionValue: rec.prediction_value,
      barrierOrTarget: barrierVal,
      barrier2: rec.barrier2_string,
      barrierDisplay:
        overrideBarrierDisplay ?? rec.exact_trade_configuration?.barrierDisplay ?? String(barrierVal ?? 'Spot'),
      duration: durationVal,
      durationUnit,
      stake: pm.stake,
      modelName,
      isProposalVerified: hasVerifiedProposal,
      proposalId: rec.proposal_details?.proposalId ?? matchedProposal?.id,
      proposalLongcode: rec.proposal_details?.longcode ?? matchedProposal?.longcode,
      proposalBarrier: rec.proposal_details?.verifiedBarrier ?? matchedProposal?.contract_details?.barrier,
      breakdown,
      riskAdjustedScore: score,
      isQualified,
      meetsPayoutTarget,
      passesStatisticalValidation,
      validationTier: isQualified
        ? rec.validation_tier
        : passesStatisticalValidation
        ? 'BEST_OBSERVED_CANDIDATE'
        : 'NO_QUALIFIED_OPPORTUNITY',
      rejectionReasons,
      rationale: rec.status_explanation,
      regimeStatus: volMetrics.regimeStatus,
      sampleSize: res.sampleSize,
      volatilityMetrics: volMetrics,
      freshnessStatus: isQualified ? 'FRESH' : 'NO_QUALIFIED_OPPORTUNITY',
      selectionReason: isQualified
        ? `Cleared conservative +EV (+$${breakdown.conservativeEV.toFixed(3)}), OOS (${breakdown.oosWinRatePct.toFixed(1)}%), and ${volMetrics.regimeLabel}.`
        : rejectionReasons[0] ?? rec.status_explanation,
      lastEvaluatedAt: Date.now(),
    };
  };

  // -------------------------------------------------------------------------
  // 1. OVER / UNDER (Evaluate ALL 18 barriers across payouts 1.1x .. 8.9x!)
  // -------------------------------------------------------------------------
  if (support.supportedTypes.has('DIGITOVER') && support.supportedTypes.has('DIGITUNDER')) {
    const ouResult = runMarketAnalysis(
      'OVER_UNDER',
      symbol,
      prices,
      pipSize,
      { ...params, durationTicks: baseDuration },
      marketInfo,
      { quotedProposals, riskGuardianState }
    );
    const diag = ouResult.overUnderDiagnostics;
    const regime = ouResult.authoritativeRecommendation?.market_regime;
    const wfTop = ouResult.walkForwardMetrics;
    const rows = ouResult.rankedOverUnderRows ?? [];

    // Take top high-EV & high-payout candidates from the 18 barriers
    for (const row of rows) {
      const mult = row.payoutMultiplier ?? 1.9;
      const gPayout = row.quotedPayout ?? Math.round(stake * mult * 100) / 100;
      const effStake = row.quotedAskPrice ?? stake;
      const netProfit = Math.round((gPayout - effStake) * 100) / 100;
      const modelProb = row.modelProbability ?? row.empiricalFrequency;
      const consProb = row.conservativeProbability ?? modelProb;
      const beProb = row.breakEvenFrequency ?? Math.round((effStake / gPayout) * 10000) / 100;
      const ev = row.expectedValue ?? Math.round(((modelProb / 100) * gPayout - effStake) * 1000) / 1000;
      const consEV = row.conservativeEV ?? Math.round(((consProb / 100) * gPayout - effStake) * 1000) / 1000;
      const oosRate = row.outOfSampleWinRate ?? row.empiricalFrequency;
      const oosEV = row.outOfSampleEV ?? ev;
      const uncertaintyPct = row.confidenceInterval.marginOfError;
      const marketRiskScore = computeMarketRiskScore(
        regime?.status ?? 'STABLE_UNIFORM',
        regime?.recentVsLongTermDivergence ?? diag?.windowDivergencePct ?? 0,
        regime?.entropyRatio ?? 0.99,
        uncertaintyPct
      );
      const maxStreak =
        wfTop?.lossStreakAnalysis?.longestHistoricalLosingStreak ??
        diag?.oosMaxLossStreak ??
        Math.max(2, Math.round(mult * 1.6));

      const ouOosTotal =
        row.outOfSampleTotal ??
        wfTop?.testSampleCount ??
        Math.max(10, Math.floor(row.sampleSize * 0.4));
      const ouOosWins =
        row.outOfSampleWins ?? Math.round((oosRate / 100) * ouOosTotal);

      const breakdown: HighValueRankingBreakdown = {
        actualPayout: gPayout,
        payoutMultiplier: mult,
        potentialNetProfit: netProfit,
        estimatedWinProbPct: modelProb,
        conservativeWinProbPct: consProb,
        breakEvenProbPct: beProb,
        expectedNetValue: ev,
        conservativeEV: consEV,
        oosWinRatePct: oosRate,
        oosEV,
        oosSampleCount: ouOosTotal,
        oosWinsCount: ouOosWins,
        foldsPassed: wfTop ? wfTop.folds.filter((f) => f.passedFold).length : 0,
        totalFolds: wfTop?.folds.length ?? 3,
        reliabilityZScore: row.rawZScore,
        marketRiskScore,
        maxObservedLossStreak: maxStreak,
        uncertaintyMarginPct: uncertaintyPct,
      };

      const prop = quotedProposals?.[`${row.contractType}_${row.barrier}`];
      const hasVerifiedProp = Boolean(row.isProposalQuoted || prop);
      const ouSuspension = isStrategySuspended(riskGuardianState, symbol, row.contractType);
      const ouVolMetrics: MarketVolatilityMetrics = {
        ...baseVolMetrics,
        regimeStatus: regime?.status ?? baseVolMetrics.regimeStatus,
      };

      const passesStat =
        row.isSignificant &&
        ev > minEVThreshold &&
        consEV > 0 &&
        oosRate > beProb &&
        oosEV > 0 &&
        !riskGuardianState?.isSuspended &&
        !ouSuspension;
      const meetsPayoutTarget = mult >= minPayoutTarget;
      const reasons: string[] = [];
      if (ouSuspension) reasons.push(ouSuspension.reason);
      if (!row.isSignificant) reasons.push(row.significanceReason);
      if (!meetsPayoutTarget) reasons.push(`Payout ${mult}x < target ${minPayoutTarget}x`);
      if (requireProposalVerification && !hasVerifiedProp) {
        reasons.push('Actual Deriv proposal could not be verified');
      }

      const isQualified =
        passesStat &&
        meetsPayoutTarget &&
        (!requireProposalVerification || hasVerifiedProp);

      pushCandidate({
        id: `${symbol}|${row.contractType}|${row.barrier}|${baseDuration}t`,
        marketSymbol: symbol,
        marketName,
        strategyKey: 'OVER_UNDER',
        strategyLabel: 'Over / Under',
        contractType: row.contractType,
        contractCategory: 'Digits',
        recommendedDirection: row.direction,
        predictionValue: `${row.direction} ${row.barrier}`,
        barrierOrTarget: row.barrier,
        barrierDisplay: `Barrier ${row.barrier}`,
        duration: baseDuration,
        durationUnit: 't',
        stake: effStake,
        modelName: '18-Barrier Bayesian Shrinkage, Markov & Runs Engine',
        isProposalVerified: hasVerifiedProp,
        proposalId: prop?.id,
        proposalLongcode: prop?.longcode,
        proposalBarrier: prop?.contract_details?.barrier,
        breakdown,
        riskAdjustedScore: computeRiskAdjustedScore(
          breakdown,
          effStake,
          lossLimit,
          passesStat && (!requireProposalVerification || hasVerifiedProp),
          meetsPayoutTarget
        ),
        isQualified,
        meetsPayoutTarget,
        passesStatisticalValidation: passesStat,
        validationTier: isQualified
          ? 'OUT_OF_SAMPLE_VALIDATED'
          : ev > 0
          ? 'BEST_OBSERVED_CANDIDATE'
          : 'NO_QUALIFIED_OPPORTUNITY',
        rejectionReasons: reasons,
        rationale: row.significanceReason,
        regimeStatus: ouVolMetrics.regimeStatus,
        sampleSize: row.sampleSize,
        volatilityMetrics: ouVolMetrics,
        freshnessStatus: isQualified ? 'FRESH' : 'NO_QUALIFIED_OPPORTUNITY',
        selectionReason: isQualified
          ? `Validated ${row.direction} ${row.barrier} (${mult}x payout, Cons. EV +$${consEV.toFixed(3)}, OOS ${oosRate.toFixed(1)}%, ${ouVolMetrics.regimeLabel}).`
          : reasons[0] ?? row.significanceReason,
        lastEvaluatedAt: Date.now(),
      });
    }
  }

  // -------------------------------------------------------------------------
  // 2. MATCHES / DIFFERS (All 10 Digits DIGITMATCH ~8.93x + Top DIGITDIFF ~1.09x)
  // -------------------------------------------------------------------------
  if (support.supportedTypes.has('DIGITMATCH') && support.supportedTypes.has('DIGITDIFF')) {
    const mdResult = runMarketAnalysis(
      'MATCHES_DIFFERS',
      symbol,
      prices,
      pipSize,
      { ...params, durationTicks: baseDuration },
      marketInfo,
      { quotedProposals, riskGuardianState }
    );
    const mdDiag = mdResult.matchesDiagnostics;
    const regime = mdResult.authoritativeRecommendation?.market_regime;
    const wf = mdResult.walkForwardMetrics;
    const mRows = mdResult.matchesRows ?? [];

    for (const mRow of mRows.slice(0, 5)) {
      const seProb =
        Math.sqrt(
          ((mRow.modelProbabilityPct / 100) * (1 - mRow.modelProbabilityPct / 100)) /
            Math.max(1, mRow.sampleSize)
        ) *
        1.96 *
        100;
      const uncertaintyPct = Math.round(seProb * 10) / 10;
      const marketRiskScore = computeMarketRiskScore(
        regime?.status ?? 'STABLE_UNIFORM',
        mdDiag?.regimeDivergencePct ?? regime?.recentVsLongTermDivergence ?? 0,
        mdDiag?.entropyRatio ?? regime?.entropyRatio ?? 0.99,
        uncertaintyPct
      );
      const maxStreak = mdDiag?.oosMaxLossStreak ?? 12;

      const breakdown: HighValueRankingBreakdown = {
        actualPayout: mRow.quotedPayout,
        payoutMultiplier: mRow.payoutMultiplier,
        potentialNetProfit: Math.round((mRow.quotedPayout - mRow.quotedAskPrice) * 100) / 100,
        estimatedWinProbPct: mRow.modelProbabilityPct,
        conservativeWinProbPct: mRow.conservativeProbabilityPct,
        breakEvenProbPct: mRow.breakEvenPct,
        expectedNetValue: mRow.expectedValue,
        conservativeEV: mRow.conservativeEV,
        oosWinRatePct: mRow.oosWinRatePct,
        oosEV: mRow.oosEV,
        oosSampleCount: mRow.oosTotal,
        oosWinsCount: mRow.oosWins,
        foldsPassed: wf ? wf.folds.filter((f) => f.passedFold).length : 0,
        totalFolds: wf?.folds.length ?? 3,
        reliabilityZScore: mRow.rawZScore,
        marketRiskScore,
        maxObservedLossStreak: maxStreak,
        uncertaintyMarginPct: uncertaintyPct,
      };

      const prop = quotedProposals?.[`DIGITMATCH_${mRow.digit}`];
      const hasVerifiedProp = Boolean(mRow.isProposalQuoted || prop);
      const matchSuspension = isStrategySuspended(riskGuardianState, symbol, 'DIGITMATCH');
      const mdVolMetrics: MarketVolatilityMetrics = {
        ...baseVolMetrics,
        regimeStatus: regime?.status ?? baseVolMetrics.regimeStatus,
      };

      const passesStat =
        mRow.isValidated &&
        mRow.expectedValue > minEVThreshold &&
        mRow.conservativeEV > 0 &&
        mRow.oosWinRatePct > mRow.breakEvenPct &&
        mRow.oosEV > 0 &&
        !riskGuardianState?.isSuspended &&
        !matchSuspension;
      const meetsPayoutTarget = mRow.payoutMultiplier >= minPayoutTarget;
      const reasons: string[] = [];
      if (matchSuspension) reasons.push(matchSuspension.reason);
      if (!mRow.isValidated) reasons.push(mRow.rejectionReason);
      if (!meetsPayoutTarget) reasons.push(`Payout ${mRow.payoutMultiplier}x < target ${minPayoutTarget}x`);
      if (requireProposalVerification && !hasVerifiedProp) {
        reasons.push('Actual Deriv proposal could not be verified');
      }

      const isQualified =
        passesStat &&
        meetsPayoutTarget &&
        (!requireProposalVerification || hasVerifiedProp);

      pushCandidate({
        id: `${symbol}|DIGITMATCH|${mRow.digit}|${baseDuration}t`,
        marketSymbol: symbol,
        marketName,
        strategyKey: 'MATCHES_DIFFERS',
        strategyLabel: 'Matches / Differs',
        contractType: 'DIGITMATCH',
        contractCategory: 'Digits',
        recommendedDirection: 'MATCHES',
        predictionValue: `MATCH ${mRow.digit}`,
        barrierOrTarget: mRow.digit,
        barrierDisplay: `Target Digit ${mRow.digit}`,
        duration: baseDuration,
        durationUnit: 't',
        stake: mRow.quotedAskPrice,
        modelName: '10-Digit Bayesian Shrinkage, Autocorr & Exact Quote Engine',
        isProposalVerified: hasVerifiedProp,
        proposalId: prop?.id,
        proposalLongcode: prop?.longcode,
        proposalBarrier: mRow.verifiedProposalBarrier ?? prop?.contract_details?.barrier,
        breakdown,
        riskAdjustedScore: computeRiskAdjustedScore(
          breakdown,
          mRow.quotedAskPrice,
          lossLimit,
          passesStat && (!requireProposalVerification || hasVerifiedProp),
          meetsPayoutTarget
        ),
        isQualified,
        meetsPayoutTarget,
        passesStatisticalValidation: passesStat,
        validationTier: isQualified
          ? 'OUT_OF_SAMPLE_VALIDATED'
          : mRow.expectedValue > 0
          ? 'BEST_OBSERVED_CANDIDATE'
          : 'NO_QUALIFIED_OPPORTUNITY',
        rejectionReasons: reasons,
        rationale: mRow.rejectionReason,
        regimeStatus: mdVolMetrics.regimeStatus,
        sampleSize: mRow.sampleSize,
        volatilityMetrics: mdVolMetrics,
        freshnessStatus: isQualified ? 'FRESH' : 'NO_QUALIFIED_OPPORTUNITY',
        selectionReason: isQualified
          ? `Validated MATCH ${mRow.digit} (${mRow.payoutMultiplier}x payout, Cons. EV +$${mRow.conservativeEV.toFixed(3)}, OOS ${mRow.oosWinRatePct.toFixed(1)}%).`
          : reasons[0] ?? mRow.rejectionReason,
        lastEvaluatedAt: Date.now(),
      });
    }

    // Also include top Differs recommendation when minPayoutTarget permits low-multiplier contracts
    if (mdResult.authoritativeRecommendation?.contract_type === 'DIGITDIFF') {
      const cand = buildFromPredictionResult(
        mdResult,
        'Matches / Differs',
        'Digit Exclusion (DIGITDIFF) Shrinkage Engine',
        baseDuration,
        't'
      );
      if (cand) pushCandidate(cand);
    }
  }

  // -------------------------------------------------------------------------
  // 3. EVEN / ODD (DIGITEVEN, DIGITODD ~1.95x)
  // -------------------------------------------------------------------------
  if (support.supportedTypes.has('DIGITEVEN') && support.supportedTypes.has('DIGITODD')) {
    const eoRes = runMarketAnalysis(
      'EVEN_ODD',
      symbol,
      prices,
      pipSize,
      { ...params, durationTicks: baseDuration },
      marketInfo,
      { quotedProposals, riskGuardianState }
    );
    const cand = buildFromPredictionResult(
      eoRes,
      'Even / Odd',
      'Parity Bayesian Shrinkage & Markov Transition Model',
      baseDuration,
      't'
    );
    if (cand) pushCandidate(cand);
  }

  // -------------------------------------------------------------------------
  // 4. RISE / FALL (CALL, PUT across configured tick durations e.g. 1t, 3t, 5t)
  // -------------------------------------------------------------------------
  if (support.supportedTypes.has('CALL') && support.supportedTypes.has('PUT')) {
    for (const dur of durations) {
      const rfRes = runMarketAnalysis(
        'RISE_FALL',
        symbol,
        prices,
        pipSize,
        { ...params, durationTicks: dur },
        marketInfo,
        { quotedProposals, riskGuardianState }
      );
      const cand = buildFromPredictionResult(
        rfRes,
        'Rise / Fall',
        `Multi-Horizon EMA/RSI & Drift Model (${dur}t)`,
        dur,
        't',
        `Entry Spot (${dur}t)`
      );
      if (cand) pushCandidate(cand);
    }
  }

  // -------------------------------------------------------------------------
  // 5. HIGHER / LOWER (HIGHER, LOWER — 5t offset barrier, higher payout!)
  // -------------------------------------------------------------------------
  if (support.supportedTypes.has('HIGHER') && support.supportedTypes.has('LOWER')) {
    const hlDur = Math.max(5, baseDuration);
    const hlRes = runMarketAnalysis(
      'HIGHER_LOWER',
      symbol,
      prices,
      pipSize,
      { ...params, durationTicks: hlDur },
      marketInfo,
      {
        quotedProposals,
        riskGuardianState,
        contractBarrierInfo: { higherLowerBarrier: support.higherLowerBarrier },
      }
    );
    const cand = buildFromPredictionResult(
      hlRes,
      'Higher / Lower',
      'Offset Barrier Excursion Model',
      hlDur,
      't'
    );
    if (cand) pushCandidate(cand);
  }

  // -------------------------------------------------------------------------
  // 6. TOUCH / NO TOUCH (ONETOUCH, NOTOUCH — 5t excursion barrier, high payout!)
  // -------------------------------------------------------------------------
  if (support.supportedTypes.has('ONETOUCH') && support.supportedTypes.has('NOTOUCH')) {
    const tnDur = Math.max(5, baseDuration);
    const tnRes = runMarketAnalysis(
      'TOUCH_NOTOUCH',
      symbol,
      prices,
      pipSize,
      { ...params, durationTicks: tnDur },
      marketInfo,
      {
        quotedProposals,
        riskGuardianState,
        contractBarrierInfo: { touchBarrier: support.touchBarrier },
      }
    );
    const cand = buildFromPredictionResult(
      tnRes,
      'Touch / No Touch',
      'Path Excursion Envelope Model',
      tnDur,
      't'
    );
    if (cand) pushCandidate(cand);
  }

  // -------------------------------------------------------------------------
  // 7. ENDS BETWEEN / OUTSIDE (EXPIRYRANGE, EXPIRYMISS — 2m intraday)
  // -------------------------------------------------------------------------
  if (support.supportedTypes.has('EXPIRYRANGE') && support.supportedTypes.has('EXPIRYMISS')) {
    const eoPriceRes = runMarketAnalysis(
      'ENDS_IN_OUT',
      symbol,
      prices,
      pipSize,
      params,
      marketInfo,
      {
        quotedProposals,
        riskGuardianState,
        contractBarrierInfo: {
          rangeHighBarrier: support.rangeHighBarrier,
          rangeLowBarrier: support.rangeLowBarrier,
        },
      }
    );
    const cand = buildFromPredictionResult(
      eoPriceRes,
      'Ends Between / Outside',
      '2m Volatility Channel Containment Model',
      2,
      'm'
    );
    if (cand) pushCandidate(cand);
  }

  return candidates;
}

/**
 * Ranks a full pool of evaluated candidates across markets & contract types and produces HighValueScanReport.
 */
export function buildHighValueScanReport(params: {
  candidates: HighValueOpportunityCandidate[];
  marketsScanned: number;
  minPayoutTarget: number;
  stake: number;
  compareDurations: number[];
  combosAnalyzed?: number;
  totalCombos?: number;
  scannedAt?: number;
  isHistorical?: boolean;
}): HighValueScanReport {
  const {
    candidates,
    marketsScanned,
    minPayoutTarget,
    stake,
    compareDurations,
    combosAnalyzed,
    totalCombos,
    scannedAt = Date.now(),
    isHistorical = false,
  } = params;

  const sorted = [...candidates].sort((a, b) => {
    if (a.isQualified !== b.isQualified) return a.isQualified ? -1 : 1;
    if (a.passesStatisticalValidation !== b.passesStatisticalValidation) {
      return a.passesStatisticalValidation ? -1 : 1;
    }
    return b.riskAdjustedScore - a.riskAdjustedScore;
  });

  const qualified = sorted.filter((c) => c.isQualified);
  const topOpportunity = qualified[0] ?? null;
  const validatedAnyPayout = sorted.filter((c) => c.passesStatisticalValidation).length;

  let statusHeadline: string;
  let statusReason: string;

  if (topOpportunity) {
    statusHeadline = `${topOpportunity.marketSymbol} · ${topOpportunity.predictionValue} (${topOpportunity.breakdown.payoutMultiplier}x / +$${topOpportunity.breakdown.potentialNetProfit.toFixed(2)})`;
    statusReason = `Selected #1 risk-adjusted opportunity across ${candidates.length} contracts & ${marketsScanned} markets: ${topOpportunity.contractType} (${topOpportunity.duration}${topOpportunity.durationUnit}) pays $${topOpportunity.breakdown.actualPayout.toFixed(2)} (${topOpportunity.breakdown.payoutMultiplier}x) with ${topOpportunity.breakdown.estimatedWinProbPct.toFixed(1)}% estimated prob vs ${topOpportunity.breakdown.breakEvenProbPct.toFixed(1)}% break-even, EV +$${topOpportunity.breakdown.expectedNetValue.toFixed(3)} (Cons. EV +$${topOpportunity.breakdown.conservativeEV.toFixed(3)}), OOS ${topOpportunity.breakdown.oosWinRatePct.toFixed(1)}% (${topOpportunity.breakdown.oosSampleCount} trades).`;
  } else if (validatedAnyPayout > 0) {
    statusHeadline = 'NO VALIDATED OPPORTUNITY';
    statusReason = `Found ${validatedAnyPayout} statistically validated +EV contract(s), but none achieved the configured ≥${minPayoutTarget}x payout target and live proposal verification. Lower the payout target or stand aside — trades are never forced.`;
  } else {
    statusHeadline = 'NO VALIDATED OPPORTUNITY';
    statusReason = `Evaluated ${candidates.length} contracts across ${marketsScanned} volatility markets (${compareDurations.map((d) => `${d}t`).join(', ')}): zero candidates cleared positive conservative EV, out-of-sample validation, and live Deriv proposal verification at ≥${minPayoutTarget}x payout. Standing aside to protect capital.`;
  }

  const volMap = new Map<string, MarketVolatilityMetrics>();
  for (const c of sorted) {
    if (c.volatilityMetrics && !volMap.has(c.marketSymbol)) {
      volMap.set(c.marketSymbol, c.volatilityMetrics);
    }
  }

  return {
    status: topOpportunity
      ? 'QUALIFIED_HIGH_VALUE_OPPORTUNITY'
      : 'NO_QUALIFIED_HIGH_VALUE_OPPORTUNITY',
    statusHeadline,
    statusReason,
    minPayoutTarget,
    stake,
    compareDurations,
    marketsScanned,
    contractsEvaluated: candidates.length,
    combosAnalyzed,
    totalCombos,
    qualifiedCount: qualified.length,
    topOpportunity,
    rankedCandidates: sorted,
    scannedAt,
    isHistorical,
    liveStatus: topOpportunity ? 'FRESH' : 'NO_QUALIFIED_OPPORTUNITY',
    liveStatusReason: statusReason,
    lastTickProcessedAt: scannedAt,
    volatilityOverview: Array.from(volMap.values()),
  };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Scan cancelled by user', 'AbortError');
  }
}

export interface MarketEvaluatedSnapshot {
  symbol: string;
  name: string;
  prices: number[];
  times: number[];
  pipSize: number;
  marketInfo: DerivSymbol | null;
  availableContracts?: DerivContract[];
  quotedProposals: Record<string, ProposalContractDetails>;
  candidates: HighValueOpportunityCandidate[];
}

export function buildProposalRequestsForMarket(params: {
  prelimCandidates: HighValueOpportunityCandidate[];
  support: ParsedContractSupport;
  baseDur: number;
  compareDurations: number[];
  minPayoutTarget: number;
}): Array<{
  key: string;
  contractType: string;
  barrier?: string | number | null;
  barrier2?: string | number | null;
  duration?: number;
  durationUnit?: 't' | 's' | 'm';
}> {
  const { prelimCandidates, support, baseDur, compareDurations, minPayoutTarget } = params;
  const propRequests: Array<{
    key: string;
    contractType: string;
    barrier?: string | number | null;
    barrier2?: string | number | null;
    duration?: number;
    durationUnit?: 't' | 's' | 'm';
  }> = [];
  const seenPropKeys = new Set<string>();
  const addReq = (req: (typeof propRequests)[number]) => {
    if (!seenPropKeys.has(req.key)) {
      seenPropKeys.add(req.key);
      propRequests.push(req);
    }
  };

  for (const c of prelimCandidates) {
    if (c.passesStatisticalValidation) {
      if (c.strategyKey === 'OVER_UNDER' || c.strategyKey === 'MATCHES_DIFFERS') {
        addReq({
          key: `${c.contractType}_${c.barrierOrTarget}`,
          contractType: c.contractType,
          barrier: c.barrierOrTarget,
          duration: c.duration,
          durationUnit: c.durationUnit,
        });
      }
    }
  }

  if (support.supportedTypes.has('DIGITEVEN')) {
    addReq({ key: 'DIGITEVEN', contractType: 'DIGITEVEN', duration: baseDur, durationUnit: 't' });
    addReq({ key: 'DIGITODD', contractType: 'DIGITODD', duration: baseDur, durationUnit: 't' });
  }

  if (support.supportedTypes.has('CALL')) {
    for (const dur of compareDurations) {
      addReq({ key: `CALL_${dur}t`, contractType: 'CALL', duration: dur, durationUnit: 't' });
      addReq({ key: `PUT_${dur}t`, contractType: 'PUT', duration: dur, durationUnit: 't' });
    }
  }

  if (support.supportedTypes.has('HIGHER') && support.higherLowerBarrier) {
    const hlDur = Math.max(5, baseDur);
    const absOff = support.higherLowerBarrier.replace('+', '').replace('-', '');
    addReq({
      key: `HIGHER_+${absOff}_${hlDur}t`,
      contractType: 'HIGHER',
      barrier: `+${absOff}`,
      duration: hlDur,
      durationUnit: 't',
    });
    addReq({
      key: `LOWER_-${absOff}_${hlDur}t`,
      contractType: 'LOWER',
      barrier: `-${absOff}`,
      duration: hlDur,
      durationUnit: 't',
    });
  }

  if (support.supportedTypes.has('ONETOUCH') && support.touchBarrier) {
    const tnDur = Math.max(5, baseDur);
    addReq({
      key: `ONETOUCH_${support.touchBarrier}_${tnDur}t`,
      contractType: 'ONETOUCH',
      barrier: support.touchBarrier,
      duration: tnDur,
      durationUnit: 't',
    });
    addReq({
      key: `NOTOUCH_${support.touchBarrier}_${tnDur}t`,
      contractType: 'NOTOUCH',
      barrier: support.touchBarrier,
      duration: tnDur,
      durationUnit: 't',
    });
  }

  if (support.supportedTypes.has('EXPIRYRANGE') && support.rangeHighBarrier && support.rangeLowBarrier) {
    addReq({
      key: 'EXPIRYRANGE_2m',
      contractType: 'EXPIRYRANGE',
      barrier: support.rangeHighBarrier,
      barrier2: support.rangeLowBarrier,
      duration: 2,
      durationUnit: 'm',
    });
    addReq({
      key: 'EXPIRYMISS_2m',
      contractType: 'EXPIRYMISS',
      barrier: support.rangeHighBarrier,
      barrier2: support.rangeLowBarrier,
      duration: 2,
      durationUnit: 'm',
    });
  }

  const ouCands = prelimCandidates.filter((c) => c.strategyKey === 'OVER_UNDER');
  for (const c of ouCands.slice(0, 3)) {
    addReq({
      key: `${c.contractType}_${c.barrierOrTarget}`,
      contractType: c.contractType,
      barrier: c.barrierOrTarget,
      duration: baseDur,
      durationUnit: 't',
    });
  }
  const ouHighPayout = [...ouCands]
    .filter((x) => x.breakdown.payoutMultiplier >= minPayoutTarget)
    .sort((a, b) => b.breakdown.payoutMultiplier - a.breakdown.payoutMultiplier);
  for (const c of ouHighPayout.slice(0, 3)) {
    addReq({
      key: `${c.contractType}_${c.barrierOrTarget}`,
      contractType: c.contractType,
      barrier: c.barrierOrTarget,
      duration: baseDur,
      durationUnit: 't',
    });
  }

  const mdCands = prelimCandidates.filter((c) => c.strategyKey === 'MATCHES_DIFFERS');
  for (const c of mdCands.slice(0, 3)) {
    addReq({
      key: `${c.contractType}_${c.barrierOrTarget}`,
      contractType: c.contractType,
      barrier: c.barrierOrTarget,
      duration: baseDur,
      durationUnit: 't',
    });
  }

  return propRequests.slice(0, 20);
}

/**
 * End-to-end live multi-market, multi-contract Scanner with cancellation, fresh cache bypass,
 * live Deriv contracts_for & proposal quotes, and explicit lifecycle status reporting.
 */
export async function scanHighValueOpportunities(input: {
  service: {
    ensureConnected?: (timeoutMs?: number, signal?: AbortSignal) => Promise<void>;
    getTicksHistory: (
      symbol: string,
      count: number,
      signal?: AbortSignal
    ) => Promise<{ prices: number[]; times?: number[]; pip_size: number }>;
    getContractsForCached: (
      symbol: string,
      ttlMs?: number,
      options?: { bypassCache?: boolean; signal?: AbortSignal }
    ) => Promise<{ available: DerivContract[] }>;
    getProposalBatch: (
      params: {
        symbol: string;
        requests: Array<{
          key: string;
          contractType: string;
          barrier?: string | number | null;
          barrier2?: string | number | null;
          duration?: number;
          durationUnit?: 't' | 's' | 'm';
        }>;
        amount?: number;
        currency?: string;
      },
      options?: { bypassCache?: boolean; signal?: AbortSignal }
    ) => Promise<Record<string, ProposalContractDetails>>;
  };
  symbols?: DerivSymbol[];
  params: StrategyParameters;
  riskGuardianState?: RiskGuardianState;
  marketsToScan?: Array<{ symbol: string; name: string }>;
  signal?: AbortSignal;
  bypassCache?: boolean;
  onStatusChange?: (status: ScannerStatus, message?: string) => void;
  onProgress?: (progress: ScannerProgressState) => void;
  onMarketEvaluated?: (snapshot: MarketEvaluatedSnapshot) => void;
}): Promise<HighValueScanReport> {
  const { signal, bypassCache = true, onStatusChange, onProgress, onMarketEvaluated } = input;
  throwIfAborted(signal);

  const markets = input.marketsToScan ?? HIGH_VALUE_SCAN_MARKETS;
  const symbolsMap = new Map((input.symbols ?? []).map((s) => [s.symbol, s]));
  const sampleCount = Math.max(100, input.params.sampleSizeTarget ?? 100);
  const stake = Math.max(0.35, input.params.stake ?? 1.0);
  const currency = input.params.currency ?? 'USD';
  const compareDurations =
    input.params.compareDurations && input.params.compareDurations.length > 0
      ? input.params.compareDurations
      : [1, 3, 5];
  const baseDur = Math.max(1, input.params.durationTicks ?? 1);
  const minPayoutTarget = Math.max(1.01, input.params.minPayoutTarget ?? 1.05);

  const STRATEGIES_PER_MARKET = 7;
  const totalCombos = markets.length * STRATEGIES_PER_MARKET;
  let combosAnalyzed = 0;

  onStatusChange?.('CONNECTING', 'Verifying live Deriv WebSocket connection...');
  onProgress?.({
    current: 0,
    total: markets.length,
    combosAnalyzed: 0,
    totalCombos,
    symbolName: 'Deriv Live API',
    strategyLabel: 'Connecting',
    phaseMessage: 'Establishing live Deriv API connection...',
  });

  if (input.service.ensureConnected) {
    await input.service.ensureConnected(10000, signal);
  }
  throwIfAborted(signal);

  const allCandidates: HighValueOpportunityCandidate[] = [];
  let successfulMarketsCount = 0;

  for (let i = 0; i < markets.length; i++) {
    throwIfAborted(signal);
    const target = markets[i];

    onStatusChange?.('SCANNING', `Fetching fresh ticks & analyzing ${target.name}...`);
    onProgress?.({
      current: i + 1,
      total: markets.length,
      combosAnalyzed,
      totalCombos,
      symbolName: target.name,
      strategyLabel: 'Ticks & Contracts',
      phaseMessage: `Scanning ${target.name} (${target.symbol}) across strategy pairs...`,
    });

    try {
      const [historyRes, contractsRes] = await Promise.allSettled([
        input.service.getTicksHistory(target.symbol, sampleCount, signal),
        input.service.getContractsForCached(target.symbol, 60000, { bypassCache, signal }),
      ]);

      throwIfAborted(signal);

      if (historyRes.status !== 'fulfilled' || !historyRes.value.prices || historyRes.value.prices.length < 30) {
        combosAnalyzed = Math.min(totalCombos, combosAnalyzed + STRATEGIES_PER_MARKET);
        continue;
      }

      successfulMarketsCount++;
      const prices = historyRes.value.prices;
      const times = historyRes.value.times ?? [];
      const pipSize = historyRes.value.pip_size;
      const lastEpoch = times.length > 0 ? times[times.length - 1] : Math.floor(Date.now() / 1000);
      const availableContracts =
        contractsRes.status === 'fulfilled' ? contractsRes.value.available : undefined;
      const support = parseContractSupport(availableContracts);
      const marketInfo = symbolsMap.get(target.symbol) ?? null;

      // Pass 1: Fresh independent evaluation across Rise/Fall, Over/Under, Even/Odd, Matches/Differs & barrier contracts
      const prelimCandidates = evaluateMarketHighValueCandidates({
        symbol: target.symbol,
        marketName: target.name,
        prices,
        pipSize,
        params: input.params,
        marketInfo,
        availableContracts,
        riskGuardianState: input.riskGuardianState,
        compareDurations,
        requireProposalVerification: false,
        lastTickEpoch: lastEpoch,
      });

      throwIfAborted(signal);

      combosAnalyzed = Math.min(totalCombos, combosAnalyzed + 4);
      onStatusChange?.('VALIDATING', `Verifying live Deriv proposals & OOS edge on ${target.name}...`);
      onProgress?.({
        current: i + 1,
        total: markets.length,
        combosAnalyzed,
        totalCombos,
        symbolName: target.name,
        strategyLabel: 'Proposal & OOS Validation',
        phaseMessage: `Validating candidate payouts & OOS edge for ${target.symbol}...`,
      });

      const propRequests = buildProposalRequestsForMarket({
        prelimCandidates,
        support,
        baseDur,
        compareDurations,
        minPayoutTarget,
      });

      let quotedProposals: Record<string, ProposalContractDetails> = {};
      try {
        quotedProposals = await input.service.getProposalBatch(
          {
            symbol: target.symbol,
            requests: propRequests,
            amount: stake,
            currency,
          },
          { bypassCache, signal }
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        // Proceed with proposal verification check enforcing rejection if live quotes fail
      }

      throwIfAborted(signal);

      // Pass 2: Final evaluation strictly requiring verified live Deriv proposals
      const finalCandidates = evaluateMarketHighValueCandidates({
        symbol: target.symbol,
        marketName: target.name,
        prices,
        pipSize,
        params: input.params,
        marketInfo,
        availableContracts,
        quotedProposals,
        riskGuardianState: input.riskGuardianState,
        compareDurations,
        requireProposalVerification: true,
        lastTickEpoch: lastEpoch,
      });

      onMarketEvaluated?.({
        symbol: target.symbol,
        name: target.name,
        prices,
        times,
        pipSize,
        marketInfo,
        availableContracts,
        quotedProposals,
        candidates: finalCandidates,
      });

      allCandidates.push(...finalCandidates);
      combosAnalyzed = Math.min(totalCombos, (i + 1) * STRATEGIES_PER_MARKET);
      onProgress?.({
        current: i + 1,
        total: markets.length,
        combosAnalyzed,
        totalCombos,
        symbolName: target.name,
        strategyLabel: 'Validated',
        phaseMessage: `Completed ${combosAnalyzed}/${totalCombos} market-strategy combinations`,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      combosAnalyzed = Math.min(totalCombos, (i + 1) * STRATEGIES_PER_MARKET);
      console.warn(`High-Value Scanner error on ${target.symbol}:`, err);
    }

    throwIfAborted(signal);
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        res();
      }, 100);
      const onAbort = () => {
        clearTimeout(t);
        rej(new DOMException('Scan cancelled by user', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  throwIfAborted(signal);

  if (successfulMarketsCount === 0) {
    throw new Error('Unable to retrieve fresh live tick data from Deriv API for any volatility market.');
  }

  return buildHighValueScanReport({
    candidates: allCandidates,
    marketsScanned: successfulMarketsCount,
    minPayoutTarget,
    stake,
    compareDurations,
    combosAnalyzed,
    totalCombos,
    isHistorical: false,
  });
}
