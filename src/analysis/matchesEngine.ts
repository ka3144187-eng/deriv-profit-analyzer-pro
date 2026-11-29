/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DerivSymbol, ProposalContractDetails } from '../types/deriv';
import {
  BestObservedCandidate,
  DigitStats,
  MatchesDeepDiagnostics,
  MatchesDigitRow,
  MatchesMethodSignal,
  NextDigitForecast,
  PredictionResult,
  RiskGuardianState,
  StrategyParameters,
} from '../types/strategy';
import {
  computeAutocorrelationAndLjungBox,
  evaluateCausalBinaryWalkForward,
  resolveEvidenceRequirements,
  twoTailedPValue,
  wilsonInterval,
} from './causalUtils';
import { calculateConfidence } from './digitAnalysis';
import { getMarketCalibrationProfile } from './marketProfiles';
import { isStrategySuspended } from './riskManager';
import {
  buildAuthoritativeRecommendation,
  buildDerivBotParameters,
  calculatePayoutMetrics,
  computeMultiWindowMetrics,
  runWalkForwardValidation,
} from './validationEngine';

const DEFAULT_MATCH_MULTIPLIER = 8.93; // Observed live Deriv $8.93 payout on $1 stake (11.20% break-even)
const DEFAULT_DIFF_MULTIPLIER = 1.09; // Observed live Deriv $1.09 payout on $1 stake (91.74% break-even)

export function runDedicatedMatchesDiffersEngine(paramsInput: {
  symbol: string;
  digits: number[];
  params: StrategyParameters;
  marketInfo?: DerivSymbol | null;
  digitStats: DigitStats;
  nextDigitForecast: NextDigitForecast;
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
  } = paramsInput;

  const n = digits.length;
  const now = Date.now();
  const minRequiredSample = 30;
  const stake = params.stake && params.stake > 0 ? params.stake : 1.0;
  const durationTicks = params.durationTicks && params.durationTicks > 0 ? params.durationTicks : 1;
  const evReq = resolveEvidenceRequirements(params, 2.33, 60);
  const minExpectedValue = evReq.minEV;
  const minZ = evReq.minZ;
  const minSample = evReq.minSample;
  const consecutiveLossLimit = params.consecutiveLossLimit ?? 3;
  const enableRegimeFilter = params.enableRegimeFilter !== false;
  const currentLiveLossStreak = riskGuardianState?.consecutiveLosses ?? 0;

  const profile = getMarketCalibrationProfile(symbol);
  // Stronger shrinkage prior for 10% / 90% base-rate Matches/Differs to block noisy fluctuations
  const kappaBase = Math.max(90, profile.bayesianPriorStrength * 1.4);

  // Multi-window splits
  const shortLen = Math.min(50, Math.max(20, Math.floor(n * 0.25)));
  const medLen = Math.min(150, Math.max(35, Math.floor(n * 0.55)));
  const shortDigits = digits.slice(-shortLen);
  const medDigits = digits.slice(-medLen);
  const olderLen = Math.max(1, n - shortLen);
  const olderDigits = digits.slice(0, n - shortLen);

  // Global distribution Chi-Square, Entropy, Regime Shift, & Lag-1 repetition rate
  const counts = new Array(10).fill(0);
  digits.forEach((d) => counts[d]++);
  const expectedCount = n / 10;
  let chiSq = 0;
  let entropy = 0;
  for (let d = 0; d < 10; d++) {
    const diff = counts[d] - expectedCount;
    chiSq += (diff * diff) / expectedCount;
    if (counts[d] > 0) {
      const p = counts[d] / n;
      entropy -= p * Math.log2(p);
    }
  }
  const entropyRatio = Math.round((entropy / Math.log2(10)) * 1000) / 1000;
  const zChi = Math.sqrt(2 * chiSq) - Math.sqrt(17);
  const chiSqPVal = Math.max(0.0001, Math.min(1.0, twoTailedPValue(zChi) / 2));

  let tvDist = 0;
  for (let d = 0; d < 10; d++) {
    const pShort = shortDigits.filter((x) => x === d).length / shortDigits.length;
    const pOlder =
      olderDigits.length > 0 ? olderDigits.filter((x) => x === d).length / olderDigits.length : 0.1;
    tvDist += 0.5 * Math.abs(pShort - pOlder);
  }
  const regimeDivergencePct = Math.round(tvDist * 1000) / 10;
  const criticalDiv = n < 150 ? 32.0 : n < 300 ? 25.0 : 18.0;
  const isRegimeUnstable =
    (regimeDivergencePct > criticalDiv && chiSqPVal < 0.05) ||
    (chiSq > 24.0 && regimeDivergencePct > 22.0);

  let repeatCount = 0;
  for (let i = 1; i < n; i++) {
    if (digits[i] === digits[i - 1]) repeatCount++;
  }
  const lag1RepetitionRatePct = n > 1 ? Math.round((repeatCount / (n - 1)) * 1000) / 10 : 10.0;

  const lastObservedDigit = n > 0 ? digits[n - 1] : null;
  const transitionsFromLast = new Array(10).fill(0);
  let lastTransitionsTotal = 0;
  if (lastObservedDigit !== null) {
    for (let i = 1; i < n; i++) {
      if (digits[i - 1] === lastObservedDigit) {
        transitionsFromLast[digits[i]]++;
        lastTransitionsTotal++;
      }
    }
  }

  const matchSuspension = isStrategySuspended(riskGuardianState, symbol, 'DIGITMATCH');
  const diffSuspension = isStrategySuspended(riskGuardianState, symbol, 'DIGITDIFF');

  // =========================================================================
  // A. EVALUATE ALL 10 DIGITS (0-9) FOR DIGITMATCH WITH CAUSAL VALIDATION
  // =========================================================================
  const matchRowsRaw: Array<{
    row: Omit<MatchesDigitRow, 'rank'>;
    methods: MatchesMethodSignal[];
    safetyMarginPct: number;
    oosNetPnL: number;
    oosMaxLossStreak: number;
    brierModel: number;
    brierBaseline: number;
  }> = [];

  let proposalVerifiedCount = 0;

  for (let d = 0; d <= 9; d++) {
    const freq = counts[d];
    const empProb = freq / n;
    const empPct = empProb * 100;

    const shortHits = shortDigits.filter((x) => x === d).length;
    const medHits = medDigits.filter((x) => x === d).length;
    const olderHits = olderDigits.filter((x) => x === d).length;

    const shortPct = (shortHits / shortLen) * 100;
    const medPct = (medHits / medLen) * 100;
    const olderPct = olderDigits.length > 0 ? (olderHits / olderLen) * 100 : empPct;

    const driftAbs = Math.abs(shortPct - olderPct);
    const stabilityScore = Math.max(0, Math.round((1 - driftAbs / 100) * 100) / 100);

    // Bayesian Dirichlet-Multinomial shrinkage toward 10% prior (explicitly prevents Gambler's Fallacy)
    const pFullShrunk = (freq + 0.1 * kappaBase) / (n + kappaBase);
    const kappaMed = Math.max(50, kappaBase * 0.75);
    const pMedShrunk = (medHits + 0.1 * kappaMed) / (medLen + kappaMed);
    const kappaShort = Math.max(30, kappaBase * 0.5);
    const pShortShrunk = (shortHits + 0.1 * kappaShort) / (shortLen + kappaShort);

    // Lag-1 conditional probability gated strictly by Ljung-Box significance
    const matchSeries = digits.map((x) => (x === d ? 1 : 0));
    const ac = computeAutocorrelationAndLjungBox(matchSeries);
    const condCount = transitionsFromLast[d];
    const kappaTrans = 50;
    const pCondShrunk = (condCount + 0.1 * kappaTrans) / (lastTransitionsTotal + kappaTrans);
    const conditionalAfterLastPct = Math.round(pCondShrunk * 1000) / 10;

    const condWeight = ac.pValue < 0.05 && Math.abs(ac.lag1) >= 0.08 ? 0.1 : 0.0;
    const fullWeight = 0.55 - condWeight;
    const medWeight = 0.25;
    const shortWeight = 0.2;

    // Anti-Gambler's-Fallacy guard: if digit appeared <= 10%, never inflate above 10%
    let pModel =
      fullWeight * pFullShrunk +
      medWeight * pMedShrunk +
      shortWeight * pShortShrunk +
      condWeight * pCondShrunk;
    if (empPct <= 10.0 && shortPct <= 10.0) {
      pModel = Math.min(pModel, 0.1);
    }

    const modelProbPct = Math.round(pModel * 1000) / 10;

    // Conservative uncertainty safety margin
    const seModel = Math.sqrt((pModel * (1 - pModel)) / n);
    const windowSpread = Math.abs(pShortShrunk - pFullShrunk);
    const totalUncertainty = Math.sqrt(seModel * seModel + 0.25 * windowSpread * windowSpread);
    const safetyDeduction = profile.safetyMarginZ * totalUncertainty;
    const safetyMarginPct = Math.round(safetyDeduction * 1000) / 10;
    const pConservative = Math.max(0.01, pModel - safetyDeduction);
    const conservativeProbPct = Math.round(pConservative * 1000) / 10;

    // Live Deriv DIGITMATCH proposal lookup
    const liveProposal = quotedProposals?.[`DIGITMATCH_${d}`];
    const isProposalQuoted = Boolean(liveProposal && liveProposal.payout > 0);
    if (isProposalQuoted) proposalVerifiedCount++;

    const quotedAskPrice =
      liveProposal && liveProposal.ask_price > 0 ? liveProposal.ask_price : stake;
    const quotedPayout =
      liveProposal && liveProposal.payout > 0
        ? liveProposal.payout
        : Math.round(quotedAskPrice * DEFAULT_MATCH_MULTIPLIER * 100) / 100;
    const payoutMultiplier = Math.round((quotedPayout / quotedAskPrice) * 1000) / 1000;
    const verifiedProposalBarrier = liveProposal?.contract_details?.barrier;
    const barrierMatchesDigit =
      verifiedProposalBarrier === undefined || String(verifiedProposalBarrier) === String(d);

    const breakEvenPct = Math.round((quotedAskPrice / quotedPayout) * 10000) / 100;
    const expectedValue =
      Math.round((pModel * quotedPayout - quotedAskPrice) * 1000) / 1000;
    const conservativeEV =
      Math.round((pConservative * quotedPayout - quotedAskPrice) * 1000) / 1000;

    const seTheo = Math.sqrt((0.1 * 0.9) / n);
    const rawZ = seTheo > 0 ? (empProb - 0.1) / seTheo : 0;

    // Strictly causal unseen walk-forward evaluation
    const causalOOS = evaluateCausalBinaryWalkForward({
      series: matchSeries,
      pTheo: 0.1,
      kappa: kappaBase,
      quotedPayout,
      effectiveStake: quotedAskPrice,
      breakEvenPct,
      horizonTicks: durationTicks,
    });

    const passesSample = n >= minSample && causalOOS.oosTotal >= 24;
    const passesBarrierCheck = barrierMatchesDigit;
    const passesRiskGuardian = !(riskGuardianState?.isSuspended ?? false) && !matchSuspension;
    const passesRegime = !(enableRegimeFilter && isRegimeUnstable);
    const passesWindowStability =
      shortPct > breakEvenPct && olderPct > 10.0 && driftAbs <= 12.0;
    const passesBonferroniZ = rawZ >= minZ && causalOOS.trainSliceZ >= 1.5;
    const passesEV = expectedValue > minExpectedValue && conservativeEV > 0;
    const passesOOS =
      causalOOS.oosWinRatePct > breakEvenPct &&
      causalOOS.oosEV > 0 &&
      causalOOS.foldsPassed >= 2;
    const passesCalibration =
      causalOOS.brierModel <= Math.min(0.25, causalOOS.brierBaseline + 0.005);

    const isValidated =
      passesSample &&
      passesBarrierCheck &&
      passesRiskGuardian &&
      passesRegime &&
      passesWindowStability &&
      passesBonferroniZ &&
      passesEV &&
      passesOOS &&
      passesCalibration;

    let rejectionReason = '';
    if (isValidated) {
      rejectionReason = `Validated Matches edge on Digit ${d}: Model Prob ${modelProbPct.toFixed(1)}% (Conservative ${conservativeProbPct.toFixed(1)}%) clears ${breakEvenPct.toFixed(1)}% break-even at $${quotedPayout.toFixed(2)} payout (${payoutMultiplier}x). Causal OOS ${causalOOS.oosWinRatePct.toFixed(1)}% (${causalOOS.oosWins}/${causalOOS.oosTotal}), EV +$${expectedValue.toFixed(3)}.`;
    } else if (!passesRiskGuardian) {
      rejectionReason = matchSuspension
        ? matchSuspension.reason
        : `Risk Guardian suspended trading: ${riskGuardianState?.suspensionReasons.join(' ') || 'Loss/exposure limit reached.'}`;
    } else if (!passesBarrierCheck) {
      rejectionReason = `Proposal barrier mismatch: Deriv returned barrier "${verifiedProposalBarrier}" for digit "${d}".`;
    } else if (!passesSample) {
      rejectionReason = `Insufficient sample (${n} ticks < ${minSample} minimum for 10-digit Matches validation).`;
    } else if (!passesRegime) {
      rejectionReason = `Unstable regime detected (${regimeDivergencePct.toFixed(1)}% window divergence).`;
    } else if (empPct <= 10.0) {
      rejectionReason = `Observed ${empPct.toFixed(1)}% <= 10.0% random baseline (overdue digits are NOT due — Gambler's Fallacy rejected).`;
    } else if (!passesWindowStability) {
      rejectionReason = `Unstable digit distribution across windows (Recent ${shortPct.toFixed(1)}% vs Earlier ${olderPct.toFixed(1)}%, drift ${driftAbs.toFixed(1)}%).`;
    } else if (!passesEV) {
      rejectionReason = `Negative/insufficient EV ($${expectedValue.toFixed(3)}, Conservative $${conservativeEV.toFixed(3)}): Model prob ${modelProbPct.toFixed(1)}% (Safe ${conservativeProbPct.toFixed(1)}%) below ${breakEvenPct.toFixed(1)}% break-even for $${quotedPayout.toFixed(2)} payout.`;
    } else if (!passesBonferroniZ) {
      rejectionReason = `Insufficient causal statistical evidence vs 10% baseline (z=${rawZ.toFixed(2)}, trainZ=${causalOOS.trainSliceZ.toFixed(2)} < ${minZ.toFixed(2)} evidence threshold across 10 digits).`;
    } else if (!passesCalibration) {
      rejectionReason = `Failed probability calibration (Brier ${causalOOS.brierModel.toFixed(4)} vs baseline ${causalOOS.brierBaseline.toFixed(4)}).`;
    } else {
      rejectionReason = `Failed causal out-of-sample test: unseen OOS win rate ${causalOOS.oosWinRatePct.toFixed(1)}% (${causalOOS.oosWins}/${causalOOS.oosTotal}, EV $${causalOOS.oosEV.toFixed(3)}, ${causalOOS.foldsPassed}/3 folds).`;
    }

    const methods: MatchesMethodSignal[] = [
      {
        methodName: 'Bayesian Multi-Window Shrinkage',
        weight: fullWeight + medWeight + shortWeight,
        estimatedProbPct:
          Math.round(
            ((fullWeight * pFullShrunk + medWeight * pMedShrunk + shortWeight * pShortShrunk) /
              (fullWeight + medWeight + shortWeight)) *
              1000
          ) / 10,
        summary: `Short(${shortLen}t)=${shortPct.toFixed(1)}%, Med(${medLen}t)=${medPct.toFixed(1)}%, Full(${n}t)=${empPct.toFixed(1)}% shrunk toward 10% prior (κ=${Math.round(kappaBase)}).`,
      },
      {
        methodName: 'Lag-1 Conditional & Ljung-Box Test',
        weight: condWeight,
        estimatedProbPct: conditionalAfterLastPct,
        summary: `P(d=${d} | prev=${lastObservedDigit ?? '-'})=${conditionalAfterLastPct.toFixed(1)}%, r1=${ac.lag1.toFixed(3)} (LB p=${ac.pValue.toFixed(3)}).`,
      },
      {
        methodName: 'Causal Unseen Walk-Forward (Validation Only)',
        weight: 0,
        estimatedProbPct: causalOOS.oosWinRatePct,
        summary: `Causal unseen ${causalOOS.oosWins}/${causalOOS.oosTotal} hits (${causalOOS.oosWinRatePct.toFixed(1)}%), EV ${causalOOS.oosEV >= 0 ? '+' : ''}$${causalOOS.oosEV.toFixed(3)}, Brier ${causalOOS.brierModel.toFixed(4)}, ${causalOOS.foldsPassed}/3 folds.`,
      },
    ];

    matchRowsRaw.push({
      row: {
        digit: d,
        frequency: freq,
        sampleSize: n,
        empiricalPct: Math.round(empPct * 10) / 10,
        shortWindowPct: Math.round(shortPct * 10) / 10,
        mediumWindowPct: Math.round(medPct * 10) / 10,
        olderWindowPct: Math.round(olderPct * 10) / 10,
        modelProbabilityPct: modelProbPct,
        conservativeProbabilityPct: conservativeProbPct,
        theoreticalPct: 10.0,
        excessEdgePct: Math.round((empPct - 10.0) * 10) / 10,
        stabilityScore,
        payoutMultiplier,
        quotedPayout: Math.round(quotedPayout * 100) / 100,
        quotedAskPrice: Math.round(quotedAskPrice * 100) / 100,
        isProposalQuoted,
        verifiedProposalBarrier,
        barrierMatchesDigit,
        breakEvenPct,
        expectedValue,
        conservativeEV,
        oosWinRatePct: causalOOS.oosWinRatePct,
        oosWins: causalOOS.oosWins,
        oosTotal: causalOOS.oosTotal,
        oosEV: causalOOS.oosEV,
        rawZScore: rawZ,
        zScore: Math.round(rawZ * 100) / 100,
        conditionalAfterLastPct,
        lag1Autocorr: ac.lag1,
        isValidated,
        rejectionReason,
      },
      methods,
      safetyMarginPct,
      oosNetPnL: causalOOS.oosNetPnL,
      oosMaxLossStreak: causalOOS.maxOOSLossStreak,
      brierModel: causalOOS.brierModel,
      brierBaseline: causalOOS.brierBaseline,
    });
  }

  matchRowsRaw.sort((a, b) => {
    if (a.row.isValidated !== b.row.isValidated) {
      return a.row.isValidated ? -1 : 1;
    }
    if (Math.abs(b.row.conservativeEV - a.row.conservativeEV) > 0.002) {
      return b.row.conservativeEV - a.row.conservativeEV;
    }
    if (Math.abs(b.row.oosEV - a.row.oosEV) > 0.002) {
      return b.row.oosEV - a.row.oosEV;
    }
    return b.row.rawZScore - a.row.rawZScore;
  });

  const rankedMatchesRows: MatchesDigitRow[] = matchRowsRaw.map((item, idx) => ({
    ...item.row,
    rank: idx + 1,
  }));
  const topMatchEntry = matchRowsRaw[0];
  const topMatchRow = rankedMatchesRows[0];
  const validatedMatches = rankedMatchesRows.filter((r) => r.isValidated);
  const hasValidatedMatches = validatedMatches.length > 0;

  const matchesDiagnostics: MatchesDeepDiagnostics = {
    marketSymbol: symbol,
    marketCalibrationProfile: profile.label,
    matchesStatus: hasValidatedMatches
      ? 'VALIDATED_MATCHES_OPPORTUNITY'
      : 'NO_VALIDATED_MATCHES_OPPORTUNITY',
    statusHeadline: hasValidatedMatches
      ? `VALIDATED MATCHES OPPORTUNITY: DIGIT ${topMatchRow.digit}`
      : 'NO VALIDATED MATCHES OPPORTUNITY',
    selectedTargetDigit: hasValidatedMatches ? topMatchRow.digit : null,
    lastObservedDigit,
    modelWinProbabilityPct: topMatchRow.modelProbabilityPct,
    conservativeWinProbabilityPct: topMatchRow.conservativeProbabilityPct,
    safetyMarginPct: topMatchEntry.safetyMarginPct,
    breakEvenProbabilityPct: topMatchRow.breakEvenPct,
    quotedPayout: topMatchRow.quotedPayout,
    payoutMultiplier: topMatchRow.payoutMultiplier,
    expectedNetValue: topMatchRow.expectedValue,
    conservativeExpectedNetValue: topMatchRow.conservativeEV,
    chiSquareStat: Math.round(chiSq * 100) / 100,
    chiSquarePValue: Math.round(chiSqPVal * 1000) / 1000,
    entropyRatio,
    regimeDivergencePct,
    isRegimeUnstable,
    lag1RepetitionRatePct,
    oosTotalPredictions: topMatchRow.oosTotal,
    oosCorrectPredictions: topMatchRow.oosWins,
    oosIncorrectPredictions: topMatchRow.oosTotal - topMatchRow.oosWins,
    oosWinRatePct: topMatchRow.oosWinRatePct,
    oosNetPnL: topMatchEntry.oosNetPnL,
    oosMaxLossStreak: topMatchEntry.oosMaxLossStreak,
    proposalVerifiedCount,
    proposalBarrierVerified: topMatchRow.isProposalQuoted && topMatchRow.barrierMatchesDigit,
    gamblersFallacyNotice:
      'Overdue-digit logic disabled: a digit appearing less than 10% recently is NOT "due" to appear.',
    methodSignals: topMatchEntry.methods,
    rejectionSummary: hasValidatedMatches
      ? topMatchRow.rejectionReason
      : `NO VALIDATED MATCHES OPPORTUNITY on ${symbol}: Best digit [${topMatchRow.digit}] has shrunk model prob ${topMatchRow.modelProbabilityPct.toFixed(1)}% (Conservative ${topMatchRow.conservativeProbabilityPct.toFixed(1)}%) vs ${topMatchRow.breakEvenPct.toFixed(1)}% break-even ($${topMatchRow.quotedPayout.toFixed(2)} payout), EV ${topMatchRow.expectedValue >= 0 ? '+' : ''}$${topMatchRow.expectedValue.toFixed(3)}. ${topMatchRow.rejectionReason}`,
  };

  // =========================================================================
  // B. CAUSAL DIRICHLET-SHRUNK DIFFERS (DIGITDIFF) ENGINE WITH STRICT GATING
  // =========================================================================
  interface DigitDiffEval {
    digit: number;
    frequencyPct: number;
    differsPct: number;
    modelProbPct: number;
    conservativeProbPct: number;
    safetyMarginPct: number;
    multiplier: number;
    quotedPayout: number;
    quotedAskPrice: number;
    breakEvenPct: number;
    ev: number;
    conservativeEV: number;
    oosDiffPct: number;
    oosEV: number;
    oosNetPnL: number;
    oosMaxLossStreak: number;
    brierModel: number;
    brierBaseline: number;
    rawZDiff: number;
    trainSliceZ: number;
    foldsPassed: number;
    stability: number;
    driftAbs: number;
    barrierVerified: boolean;
    passes: boolean;
    rejectionReason: string;
  }

  const diffEvals: DigitDiffEval[] = [];
  for (let d = 0; d <= 9; d++) {
    const count = counts[d];
    const diffWins = n - count;
    const empDiffProb = diffWins / n;
    const differsPct = empDiffProb * 100;
    const freqPct = 100 - differsPct;

    const shortDiffHits = shortLen - shortDigits.filter((x) => x === d).length;
    const medDiffHits = medLen - medDigits.filter((x) => x === d).length;
    const olderDiffHits = olderDigits.length - olderDigits.filter((x) => x === d).length;

    const shortDiffPct = (shortDiffHits / shortLen) * 100;
    const olderDiffPct =
      olderDigits.length > 0 ? (olderDiffHits / olderLen) * 100 : differsPct;
    const driftAbs = Math.abs(shortDiffPct - olderDiffPct);

    // Dirichlet-Multinomial shrinkage toward 90% prior
    const pFullShrunk = (diffWins + 0.9 * kappaBase) / (n + kappaBase);
    const pMedShrunk =
      (medDiffHits + 0.9 * Math.max(50, kappaBase * 0.75)) /
      (medLen + Math.max(50, kappaBase * 0.75));
    const pShortShrunk =
      (shortDiffHits + 0.9 * Math.max(30, kappaBase * 0.5)) /
      (shortLen + Math.max(30, kappaBase * 0.5));

    const agreement = (shortDiffPct - 90.0) * (differsPct - 90.0) >= 0 ? 1.0 : 0.55;
    let pModelDiff =
      0.9 + (0.55 * pFullShrunk + 0.25 * pMedShrunk + 0.2 * pShortShrunk - 0.9) * agreement;

    // Anti-Gambler's-Fallacy guard for Differs: if digit already hits <=10% frequency isn't below 10%, don't inflate Differs above 90%
    if (differsPct <= 90.0 && shortDiffPct <= 90.0) {
      pModelDiff = Math.min(pModelDiff, 0.9);
    }

    const liveDiffProp = quotedProposals?.[`DIGITDIFF_${d}`];
    const ask = liveDiffProp && liveDiffProp.ask_price > 0 ? liveDiffProp.ask_price : stake;
    const payout =
      liveDiffProp && liveDiffProp.payout > 0
        ? liveDiffProp.payout
        : Math.round(ask * DEFAULT_DIFF_MULTIPLIER * 100) / 100;
    const mult = Math.round((payout / ask) * 1000) / 1000;
    const bePct = Math.round((ask / payout) * 10000) / 100;
    const barrierOk =
      liveDiffProp?.contract_details?.barrier === undefined ||
      String(liveDiffProp.contract_details.barrier) === String(d);

    const seModelDiff = Math.sqrt((pModelDiff * (1 - pModelDiff)) / n);
    const windowSpread = Math.abs(pShortShrunk - pFullShrunk);
    const totalUncertainty = Math.sqrt(
      seModelDiff * seModelDiff + 0.25 * windowSpread * windowSpread
    );
    const safetyDeduction = profile.safetyMarginZ * totalUncertainty;
    const pConservativeDiff = Math.max(0.5, pModelDiff - safetyDeduction);

    const ev = Math.round((pModelDiff * payout - ask) * 1000) / 1000;
    const conservativeEV = Math.round((pConservativeDiff * payout - ask) * 1000) / 1000;

    const diffSeries = digits.map((x) => (x !== d ? 1 : 0));
    const causalDiffOOS = evaluateCausalBinaryWalkForward({
      series: diffSeries,
      pTheo: 0.9,
      kappa: kappaBase,
      quotedPayout: payout,
      effectiveStake: ask,
      breakEvenPct: bePct,
      horizonTicks: durationTicks,
    });

    const seDiff = Math.sqrt((0.9 * 0.1) / n);
    const rawZDiff = seDiff > 0 ? (empDiffProb - 0.9) / seDiff : 0;
    const stab =
      digitStats.detailedDigits.find((item) => item.digit === d)?.stability ?? 0.8;

    const passes =
      n >= minSample &&
      causalDiffOOS.oosTotal >= 24 &&
      barrierOk &&
      !(riskGuardianState?.isSuspended ?? false) &&
      !diffSuspension &&
      !(enableRegimeFilter && isRegimeUnstable) &&
      driftAbs <= 12.0 &&
      stab >= 0.85 &&
      rawZDiff >= minZ &&
      causalDiffOOS.trainSliceZ >= 1.5 &&
      pModelDiff * 100 > bePct &&
      ev > minExpectedValue &&
      conservativeEV > 0 &&
      causalDiffOOS.oosWinRatePct > bePct &&
      causalDiffOOS.oosEV > 0 &&
      causalDiffOOS.foldsPassed >= 2 &&
      causalDiffOOS.brierModel <= Math.min(0.25, causalDiffOOS.brierBaseline + 0.005);

    const reason = passes
      ? `Validated Differs edge [${d}]: Shrunk prob ${(pModelDiff * 100).toFixed(1)}% (Safe ${(pConservativeDiff * 100).toFixed(1)}%) clears ${bePct.toFixed(1)}% B/E at ${mult}x, causal OOS ${causalDiffOOS.oosWinRatePct.toFixed(1)}% (${causalDiffOOS.foldsPassed}/3 folds), EV +$${ev.toFixed(3)}.`
      : diffSuspension
      ? diffSuspension.reason
      : `Differs [${d}] shrunk prob ${(pModelDiff * 100).toFixed(1)}% (Cons. ${(pConservativeDiff * 100).toFixed(1)}%) vs ${bePct.toFixed(1)}% B/E at ${mult}x (z=${rawZDiff.toFixed(2)}, trainZ=${causalDiffOOS.trainSliceZ.toFixed(2)}, OOS=${causalDiffOOS.oosWinRatePct.toFixed(1)}%, EV=${ev >= 0 ? '+' : ''}$${ev.toFixed(3)}).`;

    diffEvals.push({
      digit: d,
      frequencyPct: freqPct,
      differsPct,
      modelProbPct: Math.round(pModelDiff * 1000) / 10,
      conservativeProbPct: Math.round(pConservativeDiff * 1000) / 10,
      safetyMarginPct: Math.round(safetyDeduction * 1000) / 10,
      multiplier: mult,
      quotedPayout: payout,
      quotedAskPrice: ask,
      breakEvenPct: bePct,
      ev,
      conservativeEV,
      oosDiffPct: causalDiffOOS.oosWinRatePct,
      oosEV: causalDiffOOS.oosEV,
      oosNetPnL: causalDiffOOS.oosNetPnL,
      oosMaxLossStreak: causalDiffOOS.maxOOSLossStreak,
      brierModel: causalDiffOOS.brierModel,
      brierBaseline: causalDiffOOS.brierBaseline,
      rawZDiff,
      trainSliceZ: causalDiffOOS.trainSliceZ,
      foldsPassed: causalDiffOOS.foldsPassed,
      stability: stab,
      driftAbs,
      barrierVerified: barrierOk,
      passes,
      rejectionReason: reason,
    });
  }

  diffEvals.sort((a, b) => {
    if (a.passes !== b.passes) return a.passes ? -1 : 1;
    if (Math.abs(b.conservativeEV - a.conservativeEV) > 0.002) {
      return b.conservativeEV - a.conservativeEV;
    }
    if (Math.abs(b.oosEV - a.oosEV) > 0.003) return b.oosEV - a.oosEV;
    return b.rawZDiff - a.rawZDiff;
  });

  const bestDiff = diffEvals[0];
  const bestDiffersDigit = bestDiff.digit;
  const bestDiffNonOccurrence = Math.round(bestDiff.differsPct * 10) / 10;
  const bestDiffCount = n - counts[bestDiffersDigit];
  const bestDiffHasEdge = bestDiff.passes;

  // =========================================================================
  // C. AUTHORITATIVE RECOMMENDATION SELECTION (MATCHES vs DIFFERS vs NO TRADE)
  // =========================================================================
  let recommendedContract = 'NO TRADE';
  let recommendedSide: 'SIDE_A' | 'SIDE_B' | 'NEUTRAL' = 'NEUTRAL';
  let signalStatus: PredictionResult['status'] = 'NO_RELIABLE_SIGNAL';
  let detail = '';

  const isMatchChosen = hasValidatedMatches;
  if (hasValidatedMatches) {
    recommendedContract = `MATCHES (Validated Target: ${topMatchRow.digit})`;
    recommendedSide = 'SIDE_A';
    signalStatus = 'ACTIVE';
    detail = `VALIDATED MATCHES OPPORTUNITY: Digit ${topMatchRow.digit} passed all multi-window shrinkage (${topMatchRow.modelProbabilityPct.toFixed(1)}% prob, Safe ${topMatchRow.conservativeProbabilityPct.toFixed(1)}%), causal out-of-sample (${topMatchRow.oosWinRatePct.toFixed(1)}% vs ${topMatchRow.breakEvenPct.toFixed(1)}% break-even), and Deriv payout ($${topMatchRow.quotedPayout.toFixed(2)}) gates with EV +$${topMatchRow.expectedValue.toFixed(3)}/trade.`;
  } else if (bestDiffHasEdge) {
    recommendedContract = `DIFFERS (Recommended Differs Target: ${bestDiffersDigit})`;
    recommendedSide = 'SIDE_B';
    signalStatus = 'ACTIVE';
    detail = bestDiff.rejectionReason;
  } else {
    recommendedContract = 'NO TRADE';
    recommendedSide = 'NEUTRAL';
    signalStatus = 'NO_RELIABLE_SIGNAL';
    detail = `${matchesDiagnostics.rejectionSummary} Differs also unvalidated (${bestDiff.modelProbPct.toFixed(1)}% shrunk prob vs ${bestDiff.breakEvenPct.toFixed(1)}% break-even, Cons. EV $${bestDiff.conservativeEV.toFixed(3)}).`;
  }

  const chosenContractType = isMatchChosen
    ? 'DIGITMATCH'
    : bestDiffHasEdge || bestDiff.conservativeEV >= topMatchRow.conservativeEV
    ? 'DIGITDIFF'
    : 'DIGITMATCH';
  const chosenDirection = chosenContractType === 'DIGITMATCH' ? 'MATCH' : 'DIFF';
  const chosenTarget =
    chosenContractType === 'DIGITMATCH' ? topMatchRow.digit : bestDiffersDigit;
  const chosenMultiplier =
    chosenContractType === 'DIGITMATCH' ? topMatchRow.payoutMultiplier : bestDiff.multiplier;
  const chosenTheoRate = chosenContractType === 'DIGITMATCH' ? 10.0 : 90.0;
  const chosenEmpRate =
    chosenContractType === 'DIGITMATCH'
      ? topMatchRow.modelProbabilityPct
      : bestDiff.modelProbPct;
  const chosenStake =
    chosenContractType === 'DIGITMATCH' ? topMatchRow.quotedAskPrice : bestDiff.quotedAskPrice;

  const diffMatchEvaluator = (idx: number) =>
    chosenContractType === 'DIGITMATCH'
      ? digits[idx] === chosenTarget
      : digits[idx] !== chosenTarget;

  const multiWindowMetrics = computeMultiWindowMetrics(
    diffMatchEvaluator,
    n,
    chosenTheoRate
  );
  const walkForwardMetrics = runWalkForwardValidation(
    diffMatchEvaluator,
    n,
    chosenTheoRate,
    chosenMultiplier,
    minZ,
    10,
    consecutiveLossLimit,
    currentLiveLossStreak,
    digits
  );

  // Sync causal OOS & Brier calibration onto walkForwardMetrics
  if (chosenContractType === 'DIGITMATCH') {
    walkForwardMetrics.brierScore = topMatchEntry.brierModel;
    walkForwardMetrics.baselineBrierScore = topMatchEntry.brierBaseline;
    walkForwardMetrics.outOfSampleWinRate = topMatchRow.oosWinRatePct;
    walkForwardMetrics.outOfSampleEV = topMatchRow.oosEV;
    walkForwardMetrics.outOfSamplePnL = topMatchEntry.oosNetPnL;
    walkForwardMetrics.maxConsecutiveLosses = topMatchEntry.oosMaxLossStreak;
  } else {
    walkForwardMetrics.brierScore = bestDiff.brierModel;
    walkForwardMetrics.baselineBrierScore = bestDiff.brierBaseline;
    walkForwardMetrics.outOfSampleWinRate = bestDiff.oosDiffPct;
    walkForwardMetrics.outOfSampleEV = bestDiff.oosEV;
    walkForwardMetrics.outOfSamplePnL = bestDiff.oosNetPnL;
    walkForwardMetrics.maxConsecutiveLosses = bestDiff.oosMaxLossStreak;
  }

  const activeStrategySuspension =
    chosenContractType === 'DIGITMATCH' ? matchSuspension : diffSuspension;

  if (riskGuardianState?.isSuspended || activeStrategySuspension) {
    walkForwardMetrics.isValidated = false;
    walkForwardMetrics.validationTier = 'NO_QUALIFIED_OPPORTUNITY';
    walkForwardMetrics.rejectionReason = activeStrategySuspension
      ? activeStrategySuspension.reason
      : riskGuardianState?.suspensionReasons.join(' ');
    walkForwardMetrics.lossStreakAnalysis.isGuardianSuspended = true;
    walkForwardMetrics.lossStreakAnalysis.guardianSuspensionReason =
      walkForwardMetrics.rejectionReason;
  } else if (chosenContractType === 'DIGITMATCH' && !hasValidatedMatches) {
    walkForwardMetrics.isValidated = false;
    walkForwardMetrics.validationTier =
      topMatchRow.expectedValue > 0 ? 'BEST_OBSERVED_CANDIDATE' : 'NO_QUALIFIED_OPPORTUNITY';
    walkForwardMetrics.rejectionReason = topMatchRow.rejectionReason;
  } else if (chosenContractType === 'DIGITDIFF' && !bestDiffHasEdge) {
    walkForwardMetrics.isValidated = false;
    walkForwardMetrics.validationTier =
      bestDiff.ev > 0 ? 'BEST_OBSERVED_CANDIDATE' : 'NO_QUALIFIED_OPPORTUNITY';
    walkForwardMetrics.rejectionReason = bestDiff.rejectionReason;
  } else {
    walkForwardMetrics.isValidated = true;
    walkForwardMetrics.validationTier = 'OUT_OF_SAMPLE_VALIDATED';
  }

  const payoutMetrics = calculatePayoutMetrics(
    chosenContractType,
    chosenTarget,
    chosenEmpRate,
    chosenMultiplier,
    chosenStake
  );

  const marketName = marketInfo?.display_name || symbol;
  const marketCategory =
    marketInfo?.market_display_name || 'Derived / Continuous Volatility Indices';

  const authoritativeRecommendation = buildAuthoritativeRecommendation({
    marketSymbol: symbol,
    marketName,
    marketCategory,
    contractFamily: 'Digits',
    contractType: chosenContractType,
    recommendedDirection: chosenDirection,
    predictionValue:
      chosenContractType === 'DIGITMATCH'
        ? `MATCH ${chosenTarget}`
        : `DIFF ${chosenTarget}`,
    targetDigit: chosenTarget,
    barrier: null,
    durationUnit: 'ticks',
    durationValue: durationTicks,
    stake: chosenStake,
    estimatedProbability: chosenEmpRate,
    sourceTickCount: n,
    multiWindowMetrics,
    walkForwardMetrics,
    payoutMetrics,
  });

  if (riskGuardianState?.isSuspended || activeStrategySuspension) {
    authoritativeRecommendation.model_status = 'NOT_VALIDATED';
    authoritativeRecommendation.validation_verdict = 'NOT VALIDATED FOR TRADING';
    authoritativeRecommendation.validation_tier = 'NO_QUALIFIED_OPPORTUNITY';
    authoritativeRecommendation.status_explanation = `NO TRADE — RISK GUARDIAN ACTIVE: ${walkForwardMetrics.rejectionReason}`;
  }

  const derivBotParameters = buildDerivBotParameters(authoritativeRecommendation);

  const userTarget = params.targetDigit;
  const userMatchCount = counts[userTarget] || 0;
  const userDifferCount = n - userMatchCount;
  const userDiffPct = (userDifferCount / n) * 100;
  const userMatchPct = (userMatchCount / n) * 100;
  const confUserDiff = calculateConfidence(userDiffPct / 100, n);
  const diffWilson = wilsonInterval(bestDiffCount, n);

  const bestObservedCandidate: BestObservedCandidate = isMatchChosen
    ? {
        candidateName: `MATCHES ${topMatchRow.digit}`,
        historicalFrequency: topMatchRow.empiricalPct,
        winningCount: topMatchRow.frequency,
        losingCount: n - topMatchRow.frequency,
        sampleSize: n,
        theoreticalFrequency: 10.0,
        excessEdge: topMatchRow.excessEdgePct,
        rawZScore: topMatchRow.rawZScore,
        zScore: topMatchRow.zScore,
        zScoreThreshold: minZ,
        confidenceInterval: {
          lowerBound: Math.max(
            0,
            Math.round((topMatchRow.modelProbabilityPct - topMatchEntry.safetyMarginPct) * 10) / 10
          ),
          upperBound: Math.min(
            100,
            Math.round((topMatchRow.modelProbabilityPct + topMatchEntry.safetyMarginPct) * 10) / 10
          ),
          marginOfError: topMatchEntry.safetyMarginPct,
        },
        signalClassification: 'STRONG STATISTICAL BIAS',
        tradingStatus: 'ACTIVE STATISTICAL EDGE',
        explanation: topMatchRow.rejectionReason,
      }
    : {
        candidateName: `DIFFERS ${bestDiffersDigit} (Matches Top: ${topMatchRow.digit})`,
        historicalFrequency: bestDiffNonOccurrence,
        winningCount: bestDiffCount,
        losingCount: n - bestDiffCount,
        sampleSize: n,
        theoreticalFrequency: 90.0,
        excessEdge: Math.round((bestDiffNonOccurrence - 90.0) * 10) / 10,
        rawZScore: bestDiff.rawZDiff,
        zScore: Math.round(bestDiff.rawZDiff * 100) / 100,
        zScoreThreshold: minZ,
        confidenceInterval: {
          lowerBound: diffWilson.lower,
          upperBound: diffWilson.upper,
          marginOfError: diffWilson.moe,
        },
        signalClassification: bestDiffHasEdge
          ? 'STRONG STATISTICAL BIAS'
          : bestDiff.ev > 0
          ? 'MODERATE STATISTICAL LEAN'
          : 'NEUTRAL',
        tradingStatus: bestDiffHasEdge ? 'ACTIVE STATISTICAL EDGE' : 'NO RELIABLE EDGE',
        explanation: bestDiff.rejectionReason,
      };

  return {
    hasAnalysis: true,
    isSufficientData: true,
    status: signalStatus,
    strategyKey: 'MATCHES_DIFFERS',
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
      hasValidSignal: signalStatus === 'ACTIVE',
      contractName:
        signalStatus === 'ACTIVE'
          ? recommendedContract
          : 'NO VALIDATED MATCHES OPPORTUNITY',
      tradingStatus:
        signalStatus === 'ACTIVE' ? 'ACTIVE RELIABLE SIGNAL' : 'NO RELIABLE SIGNAL',
      statusText:
        signalStatus === 'ACTIVE'
          ? 'ACTIVE VALIDATED EDGE'
          : 'NO VALIDATED MATCHES OPPORTUNITY',
      reason: detail,
      details: hasValidatedMatches
        ? `Matches [${topMatchRow.digit}] Model: ${topMatchRow.modelProbabilityPct.toFixed(1)}% (B/E ${topMatchRow.breakEvenPct.toFixed(1)}%) · Causal OOS: ${topMatchRow.oosWinRatePct.toFixed(1)}%.`
        : `Matches Top [${topMatchRow.digit}]: ${topMatchRow.modelProbabilityPct.toFixed(1)}% vs ${topMatchRow.breakEvenPct.toFixed(1)}% B/E ($${topMatchRow.quotedPayout.toFixed(2)}) · Differs [${bestDiffersDigit}]: ${bestDiff.modelProbPct.toFixed(1)}% vs ${bestDiff.breakEvenPct.toFixed(1)}% B/E.`,
    },
    contractTargetOrBarrier: hasValidatedMatches
      ? `Validated Matches Digit: ${topMatchRow.digit} (User Target: ${userTarget})`
      : bestDiffHasEdge
      ? `Validated Differs Digit: ${bestDiffersDigit} (User Target: ${userTarget})`
      : `User Target: ${userTarget} · Matches: NO VALIDATED OPPORTUNITY · Differs Best: ${bestDiffersDigit}`,
    recommendedDiffersTarget: bestDiffersDigit,
    historicalEmpiricalFrequency: {
      primaryPercentage: Math.round(userMatchPct * 10) / 10,
      primaryCount: userMatchCount,
      totalSample: n,
      description: `User Target [${userTarget}]: Matches = ${userMatchPct.toFixed(1)}% (${userMatchCount}/${n}, B/E ${topMatchRow.breakEvenPct.toFixed(1)}%), Differs = ${userDiffPct.toFixed(1)}% (${userDifferCount}/${n}, B/E ${bestDiff.breakEvenPct.toFixed(1)}%).`,
    },
    validationAccuracy: {
      accuracyPercentage: hasValidatedMatches
        ? topMatchRow.oosWinRatePct
        : bestDiffHasEdge
        ? bestDiff.oosDiffPct
        : topMatchRow.oosWinRatePct,
      baselinePercentage: hasValidatedMatches || !bestDiffHasEdge ? 10.0 : 90.0,
      isReliable: hasValidatedMatches || bestDiffHasEdge,
      description: hasValidatedMatches
        ? `Matches [${topMatchRow.digit}] causal OOS win rate ${topMatchRow.oosWinRatePct.toFixed(1)}% clears ${topMatchRow.breakEvenPct.toFixed(1)}% break-even.`
        : bestDiffHasEdge
        ? `Differs [${bestDiffersDigit}] causal OOS win rate ${bestDiff.oosDiffPct.toFixed(1)}% clears ${bestDiff.breakEvenPct.toFixed(1)}% break-even.`
        : `NO VALIDATED OPPORTUNITY: Causal OOS Matches rate (${topMatchRow.oosWinRatePct.toFixed(1)}%) & Differs rate (${bestDiff.oosDiffPct.toFixed(1)}%) failed break-even/significance gates.`,
    },
    uncertainty: {
      marginOfErrorPercentage: Math.round(confUserDiff.marginOfError * 1000) / 10,
      lowerBoundPercentage: Math.round(confUserDiff.lowerBound * 1000) / 10,
      upperBoundPercentage: Math.round(confUserDiff.upperBound * 1000) / 10,
      confidenceLevel: 95,
      standardError: confUserDiff.standardError,
    },
    signalStatusText:
      riskGuardianState?.isSuspended
        ? 'RISK GUARDIAN SUSPENDED'
        : signalStatus === 'ACTIVE'
        ? isMatchChosen
          ? 'VALIDATED MATCHES EDGE'
          : 'VALIDATED DIFFERS EDGE (NO MATCHES)'
        : 'NO VALIDATED MATCHES OPPORTUNITY',
    recommendation: recommendedContract,
    recommendedSide,
    recommendationDetail: detail,
    calculatedProbability: {
      sideA: {
        name: `MATCHES (${userTarget})`,
        contractType: 'DIGITMATCH',
        probability: Math.round((userMatchPct / 100) * 1000) / 1000,
        percentage: Math.round(userMatchPct * 10) / 10,
        sampleCount: userMatchCount,
        theoreticalProbability: 0.1,
      },
      sideB: {
        name: `DIFFERS (${userTarget})`,
        contractType: 'DIGITDIFF',
        probability: Math.round((userDiffPct / 100) * 1000) / 1000,
        percentage: Math.round(userDiffPct * 10) / 10,
        sampleCount: userDifferCount,
        theoreticalProbability: 0.9,
      },
    },
    confidence: confUserDiff,
    userParameters: params,
    digitStats,
    authoritativeRecommendation,
    multiWindowMetrics,
    walkForwardMetrics,
    payoutMetrics,
    derivBotParameters,
    matchesRows: rankedMatchesRows,
    matchesDiagnostics,
    riskGuardianState,
  };
}
