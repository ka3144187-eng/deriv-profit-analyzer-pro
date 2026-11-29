/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DerivSymbol, ProposalContractDetails } from '../types/deriv';
import {
  BestObservedCandidate,
  DigitStats,
  EvenOddDeepDiagnostics,
  EvenOddWindowBreakdown,
  NextDigitForecast,
  PredictionResult,
  RiskGuardianState,
  StatisticallyValidatedSignal,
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
  runWalkForwardValidation,
} from './validationEngine';

/**
 * Independent Statistical Parity Engine for Even/Odd (DIGITEVEN / DIGITODD)
 * Models:
 * - Multi-window Beta-Binomial shrinkage toward 0.50 prior
 * - Ljung-Box gated Lag-1 parity Markov conditional transition
 * - Wald-Wolfowitz runs clustering adjustment
 * - Strictly causal walk-forward unseen evaluation with duration-horizon alignment & Brier calibration
 */
export function runDedicatedEvenOddEngine(input: {
  symbol: string;
  digits: number[];
  fullDigits?: number[];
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
    fullDigits,
    params,
    marketInfo,
    digitStats,
    nextDigitForecast,
    quotedProposals,
    riskGuardianState,
  } = input;

  const sampleSize = digits.length;
  const now = Date.now();
  const minRequiredSample = 30;
  const profile = getMarketCalibrationProfile(symbol);
  const stake = Math.max(0.35, params.stake ?? 1.0);
  const durationTicks = Math.max(1, params.durationTicks ?? 1);
  const evReq = resolveEvidenceRequirements(
    params,
    2.05,
    Math.max(60, Math.min(profile.minSampleForValidation, 80))
  );
  const minEVThreshold = evReq.minEV;
  const kappa = profile.bayesianPriorStrength;
  const zThreshold = evReq.minZ; // Bonferroni-corrected for 2 parity sides + user strictness

  const pEvenEmp = digitStats.evenCount / sampleSize;
  const pOddEmp = digitStats.oddCount / sampleSize;

  const shortN = Math.min(100, Math.max(25, Math.floor(sampleSize * 0.25)));
  const medN = Math.min(400, Math.max(shortN, Math.floor(sampleSize * 0.55)));
  const shortDigits = digits.slice(-shortN);
  const medDigits = digits.slice(-medN);

  const shortEven = shortDigits.filter((d) => d % 2 === 0).length;
  const medEven = medDigits.filter((d) => d % 2 === 0).length;
  const shortOdd = shortN - shortEven;
  const medOdd = medN - medEven;

  const evalParitySide = (side: 'EVEN' | 'ODD') => {
    const contractType = side === 'EVEN' ? 'DIGITEVEN' : 'DIGITODD';
    const targetMod = side === 'EVEN' ? 0 : 1;
    const series = digits.map((d) => (d % 2 === targetMod ? 1 : 0));

    const empWins = side === 'EVEN' ? digitStats.evenCount : digitStats.oddCount;
    const empRate = empWins / sampleSize;
    const empPct = empRate * 100;
    const sWins = side === 'EVEN' ? shortEven : shortOdd;
    const mWins = side === 'EVEN' ? medEven : medOdd;
    const shortPct = (sWins / shortN) * 100;
    const windowDivPct = Math.round(Math.abs(shortPct - empPct) * 10) / 10;

    // 1. Multi-window Beta-Binomial shrinkage toward fair 0.50
    const pLongB = (empWins + kappa * 0.5) / (sampleSize + kappa);
    const pMedB = (mWins + 0.5 * kappa * 0.5) / (medN + 0.5 * kappa);
    const pShortB = (sWins + 0.35 * kappa * 0.5) / (shortN + 0.35 * kappa);
    const agreement = (shortPct - 50) * (empPct - 50) >= 0 ? 1.0 : 0.55;
    const pMultiWindow =
      0.5 + (0.25 * pShortB + 0.35 * pMedB + 0.4 * pLongB - 0.5) * agreement;

    // 2. Autocorrelation & Ljung-Box gated Lag-1 Markov conditional probability
    const ac = computeAutocorrelationAndLjungBox(series);
    const lastMod = digits[sampleSize - 1] % 2;
    let transTotal = 0;
    let transHits = 0;
    for (let i = 1; i < sampleSize; i++) {
      if (digits[i - 1] % 2 === lastMod) {
        transTotal++;
        if (digits[i] % 2 === targetMod) transHits++;
      }
    }
    const pTrans = (transHits + 30 * 0.5) / (transTotal + 30);
    const markovWeight =
      ac.pValue < 0.05 && Math.abs(ac.lag1) >= 0.075
        ? Math.min(0.25, ((0.05 - ac.pValue) / 0.04) * 0.25)
        : 0;

    // 3. Wald-Wolfowitz Runs Test noise damping
    const runs = computeRunsTest(series);
    const isClusteredNoise = Math.abs(runs.runsZ) > 2.0;
    const pRunsAdjusted = isClusteredNoise
      ? 0.5 + (pMultiWindow - 0.5) * 0.6
      : pMultiWindow;

    const pModel = (1 - markovWeight) * pRunsAdjusted + markovWeight * pTrans;

    // 4. Live Deriv Quote Resolution
    const quote =
      quotedProposals?.[contractType] ??
      quotedProposals?.[`${contractType}_${durationTicks}t`];
    const effStake = quote && quote.ask_price > 0 ? quote.ask_price : stake;
    const quotedPayout =
      quote && quote.payout > 0
        ? quote.payout
        : Math.round(effStake * 1.95 * 100) / 100;
    const multiplier = Math.round((quotedPayout / effStake) * 1000) / 1000;
    const breakEvenRate = Math.round((effStake / quotedPayout) * 10000) / 100;

    // 5. Uncertainty & Conservative Lower-Bound Probability
    const seModel = Math.sqrt((pModel * (1 - pModel)) / sampleSize);
    const windowSpread = Math.abs(pShortB - pLongB);
    const totalUncertainty = Math.sqrt(seModel * seModel + 0.25 * windowSpread * windowSpread);
    const safetyDeduction = profile.safetyMarginZ * totalUncertainty;
    const pConservative = Math.max(0.05, pModel - safetyDeduction);

    const ev = Math.round((pModel * quotedPayout - effStake) * 1000) / 1000;
    const conservativeEV = Math.round((pConservative * quotedPayout - effStake) * 1000) / 1000;

    // 6. Strictly Causal Unseen Walk-Forward Validation (with horizonTicks alignment)
    const causalOOS = evaluateCausalBinaryWalkForward({
      series,
      pTheo: 0.5,
      kappa,
      quotedPayout,
      effectiveStake: effStake,
      breakEvenPct: breakEvenRate,
      horizonTicks: durationTicks,
    });

    const seTheo = Math.sqrt((0.5 * 0.5) / sampleSize);
    const rawZ = seTheo > 0 ? (empRate - 0.5) / seTheo : 0;
    const ci = wilsonInterval(empWins, sampleSize);

    const stratSuspension = isStrategySuspended(riskGuardianState, symbol, contractType);
    const minSampleReq = evReq.minSample;

    const passes =
      !riskGuardianState?.isSuspended &&
      !stratSuspension &&
      sampleSize >= minSampleReq &&
      rawZ >= zThreshold &&
      causalOOS.trainSliceZ >= 1.5 &&
      pModel * 100 > breakEvenRate &&
      ev > minEVThreshold &&
      conservativeEV > 0 &&
      causalOOS.oosTotal >= 20 &&
      causalOOS.oosWinRatePct > breakEvenRate &&
      causalOOS.oosEV > 0 &&
      causalOOS.foldsPassed >= 2 &&
      causalOOS.brierModel <= Math.min(0.25, causalOOS.brierBaseline + 0.005) &&
      windowDivPct <= profile.regimeDivergenceLimitPct;

    return {
      side,
      contractType,
      empWins,
      empLosses: sampleSize - empWins,
      empPct: Math.round(empPct * 10) / 10,
      modelProbPct: Math.round(pModel * 1000) / 10,
      conservativeProbPct: Math.round(pConservative * 1000) / 10,
      safetyMarginPct: Math.round(safetyDeduction * 1000) / 10,
      multiplier,
      quotedPayout,
      effStake,
      isProposalQuoted: Boolean(quote && quote.payout > 0),
      breakEvenRate,
      ev,
      conservativeEV,
      causalOOS,
      rawZ,
      ci,
      windowDivPct,
      ac,
      runs,
      stratSuspension,
      passes,
    };
  };

  const evenEval = evalParitySide('EVEN');
  const oddEval = evalParitySide('ODD');
  const bestSide =
    evenEval.passes !== oddEval.passes
      ? evenEval.passes
        ? evenEval
        : oddEval
      : evenEval.conservativeEV >= oddEval.conservativeEV
      ? evenEval
      : oddEval;

  const seEven = Math.sqrt((Math.max(0.01, Math.min(0.99, pEvenEmp)) * (1 - Math.max(0.01, Math.min(0.99, pEvenEmp)))) / sampleSize);
  const confEven = {
    confidenceLevel: 95,
    marginOfError: Math.round(1.96 * seEven * 1000) / 1000,
    lowerBound: Math.max(0, Math.round((pEvenEmp - 1.96 * seEven) * 1000) / 1000),
    upperBound: Math.min(1, Math.round((pEvenEmp + 1.96 * seEven) * 1000) / 1000),
    standardError: Math.round(seEven * 10000) / 10000,
    zScore: 1.96,
  };

  const zScoreDisplay = Math.round(bestSide.rawZ * 100) / 100;
  const pVal = twoTailedPValue(bestSide.rawZ);
  const isSignificant = bestSide.passes;

  let signalClassification: BestObservedCandidate['signalClassification'] = 'NEUTRAL';
  if (bestSide.rawZ >= zThreshold && bestSide.conservativeEV > 0 && isSignificant) {
    signalClassification = 'STRONG STATISTICAL BIAS';
  } else if (bestSide.rawZ >= 1.0 && bestSide.ev > 0) {
    signalClassification = 'MODERATE STATISTICAL LEAN';
  } else if (bestSide.rawZ >= 0.3) {
    signalClassification = 'WEAK STATISTICAL LEAN';
  }

  const tradingStatus: BestObservedCandidate['tradingStatus'] = isSignificant
    ? 'ACTIVE STATISTICAL EDGE'
    : 'NO RELIABLE EDGE';

  const streakNotice =
    digitStats.currentStreak.length > 2
      ? ` Current streak is ${digitStats.currentStreak.length} consecutive ${digitStats.currentStreak.type}s (Gambler's Fallacy rejected).`
      : '';

  const candidateExplanation = riskGuardianState?.isSuspended
    ? `RISK GUARDIAN SUSPENDED: ${riskGuardianState.suspensionReasons.join(' ')}`
    : bestSide.stratSuspension
    ? bestSide.stratSuspension.reason
    : isSignificant
    ? `Validated Parity Edge (${symbol}): ${bestSide.side} (${durationTicks}t, $${bestSide.effStake.toFixed(2)}). Shrunk Model Prob ${bestSide.modelProbPct.toFixed(1)}% (Conservative ${bestSide.conservativeProbPct.toFixed(1)}%) clears ${bestSide.breakEvenRate.toFixed(1)}% break-even at ${bestSide.multiplier}x payout (EV: +$${bestSide.ev.toFixed(3)}, Cons. EV: +$${bestSide.conservativeEV.toFixed(3)}). Causal OOS: ${bestSide.causalOOS.oosWinRatePct.toFixed(1)}% (${bestSide.causalOOS.foldsPassed}/3 folds, Brier ${bestSide.causalOOS.brierModel.toFixed(4)}), z=${bestSide.rawZ.toFixed(2)}, p=${pVal.toFixed(3)}.${streakNotice}`
    : `NO TRADE on ${symbol}: ${bestSide.side} model prob ${bestSide.modelProbPct.toFixed(1)}% (Conservative ${bestSide.conservativeProbPct.toFixed(1)}%, Emp ${bestSide.empPct.toFixed(1)}%) vs ${bestSide.breakEvenRate.toFixed(1)}% break-even at ${bestSide.multiplier}x payout. EV: ${bestSide.ev >= 0 ? '+' : ''}$${bestSide.ev.toFixed(3)}, Cons. EV: ${bestSide.conservativeEV >= 0 ? '+' : ''}$${bestSide.conservativeEV.toFixed(3)}, Causal OOS: ${bestSide.causalOOS.oosWinRatePct.toFixed(1)}% (trainZ=${bestSide.causalOOS.trainSliceZ.toFixed(2)}, Brier=${bestSide.causalOOS.brierModel.toFixed(4)}).${streakNotice}`;

  const bestObservedCandidate: BestObservedCandidate = {
    candidateName: bestSide.side,
    historicalFrequency: bestSide.empPct,
    winningCount: bestSide.empWins,
    losingCount: bestSide.empLosses,
    sampleSize,
    theoreticalFrequency: 50.0,
    excessEdge: Math.round((bestSide.empPct - 50.0) * 10) / 10,
    rawZScore: bestSide.rawZ,
    zScore: zScoreDisplay,
    zScoreThreshold: zThreshold,
    confidenceInterval: {
      lowerBound: bestSide.ci.lower,
      upperBound: bestSide.ci.upper,
      marginOfError: bestSide.ci.moe,
    },
    signalClassification,
    tradingStatus,
    explanation: candidateExplanation,
  };

  const statisticallyValidatedSignal: StatisticallyValidatedSignal = isSignificant
    ? {
        hasValidSignal: true,
        contractName: bestSide.side,
        tradingStatus: 'ACTIVE RELIABLE SIGNAL',
        statusText: 'ACTIVE STATISTICAL BIAS',
        reason: `Validated parity edge (${bestSide.side}) with shrunk EV +$${bestSide.ev.toFixed(3)} & conservative EV +$${bestSide.conservativeEV.toFixed(3)}.`,
        details: `Causal OOS ${bestSide.causalOOS.oosWinRatePct.toFixed(1)}% vs ${bestSide.breakEvenRate.toFixed(1)}% break-even at ${bestSide.multiplier}x.`,
      }
    : {
        hasValidSignal: false,
        contractName: 'NO TRADE',
        tradingStatus: 'NO RELIABLE SIGNAL',
        statusText: riskGuardianState?.isSuspended ? 'RISK GUARDIAN SUSPENDED' : 'NO TRADE',
        reason: riskGuardianState?.isSuspended
          ? riskGuardianState.suspensionReasons.join(' ')
          : bestSide.stratSuspension
          ? bestSide.stratSuspension.reason
          : `Shrunk parity EV (${bestSide.ev >= 0 ? '+' : ''}$${bestSide.ev.toFixed(3)}, Cons: $${bestSide.conservativeEV.toFixed(3)}) does not clear ${bestSide.multiplier}x break-even (${bestSide.breakEvenRate.toFixed(1)}%) with causal OOS confirmation.`,
        details: `Even: ${(pEvenEmp * 100).toFixed(1)}%, Odd: ${(pOddEmp * 100).toFixed(1)}%.${streakNotice}`,
      };

  const recommendedContract = isSignificant ? bestSide.side : 'NO TRADE';
  const recommendedSide = isSignificant ? (bestSide.side === 'EVEN' ? 'SIDE_A' : 'SIDE_B') : 'NEUTRAL';
  const signalStatus = isSignificant ? 'ACTIVE' : 'NO_RELIABLE_SIGNAL';

  const bestEvaluator = (idx: number) =>
    bestSide.side === 'EVEN' ? digits[idx] % 2 === 0 : digits[idx] % 2 !== 0;

  const multiWindowMetrics = computeMultiWindowMetrics(bestEvaluator, sampleSize, 50.0);
  const walkForwardMetrics = runWalkForwardValidation(
    bestEvaluator,
    sampleSize,
    50.0,
    bestSide.multiplier,
    zThreshold,
    2,
    params.consecutiveLossLimit ?? 3,
    riskGuardianState?.consecutiveLosses ?? 0,
    digits
  );
  walkForwardMetrics.brierScore = bestSide.causalOOS.brierModel;
  walkForwardMetrics.baselineBrierScore = bestSide.causalOOS.brierBaseline;
  walkForwardMetrics.outOfSampleWinRate = bestSide.causalOOS.oosWinRatePct;
  walkForwardMetrics.outOfSampleEV = bestSide.causalOOS.oosEV;
  walkForwardMetrics.outOfSamplePnL = bestSide.causalOOS.oosNetPnL;
  walkForwardMetrics.maxConsecutiveLosses = bestSide.causalOOS.maxOOSLossStreak;

  if (riskGuardianState?.isSuspended || bestSide.stratSuspension) {
    walkForwardMetrics.isValidated = false;
    walkForwardMetrics.validationTier = 'NO_QUALIFIED_OPPORTUNITY';
    walkForwardMetrics.rejectionReason = bestSide.stratSuspension
      ? bestSide.stratSuspension.reason
      : riskGuardianState?.suspensionReasons.join(' ');
    walkForwardMetrics.lossStreakAnalysis.isGuardianSuspended = true;
    walkForwardMetrics.lossStreakAnalysis.guardianSuspensionReason =
      walkForwardMetrics.rejectionReason;
  } else if (!isSignificant) {
    walkForwardMetrics.isValidated = false;
    walkForwardMetrics.validationTier =
      bestSide.ev > 0 ? 'BEST_OBSERVED_CANDIDATE' : 'NO_QUALIFIED_OPPORTUNITY';
    walkForwardMetrics.rejectionReason = candidateExplanation;
  } else {
    walkForwardMetrics.isValidated = true;
    walkForwardMetrics.validationTier = 'OUT_OF_SAMPLE_VALIDATED';
  }

  const payoutMetrics = calculatePayoutMetrics(
    bestSide.contractType,
    null,
    bestSide.modelProbPct,
    bestSide.multiplier,
    bestSide.effStake
  );

  const marketName = marketInfo?.display_name || symbol;
  const marketCategory = marketInfo?.market_display_name || 'Derived / Continuous Volatility Indices';

  const authoritativeRecommendation = buildAuthoritativeRecommendation({
    marketSymbol: symbol,
    marketName,
    marketCategory,
    contractFamily: 'Digits',
    contractType: bestSide.contractType,
    recommendedDirection: bestSide.side,
    predictionValue: bestSide.side,
    targetDigit: null,
    barrier: null,
    durationUnit: 'ticks',
    durationValue: durationTicks,
    stake: bestSide.effStake,
    estimatedProbability: bestSide.modelProbPct,
    sourceTickCount: sampleSize,
    multiWindowMetrics,
    walkForwardMetrics,
    payoutMetrics,
  });

  if (riskGuardianState?.isSuspended || bestSide.stratSuspension) {
    authoritativeRecommendation.model_status = 'NOT_VALIDATED';
    authoritativeRecommendation.validation_verdict = 'NOT VALIDATED FOR TRADING';
    authoritativeRecommendation.validation_tier = 'NO_QUALIFIED_OPPORTUNITY';
    authoritativeRecommendation.status_explanation = candidateExplanation;
  }

  const derivBotParameters = buildDerivBotParameters(authoritativeRecommendation);

  // Explicit 100, 250, 500 tick Even/Odd multi-window breakdown (using full buffer if larger than sampleSize)
  const sourceDigitsForWindows =
    fullDigits && fullDigits.length >= digits.length ? fullDigits : digits;
  const evenOddWindows: EvenOddWindowBreakdown[] = ([100, 250, 500] as const).map(
    (windowSize) => {
      const slice = sourceDigitsForWindows.slice(-windowSize);
      const len = slice.length;
      let evenC = 0;
      let oddC = 0;
      let maxES = 0;
      let maxOS = 0;
      let curES = 0;
      let curOS = 0;
      let eeDen = 0;
      let eeNum = 0;
      let ooDen = 0;
      let ooNum = 0;

      for (let i = 0; i < len; i++) {
        const isEven = slice[i] % 2 === 0;
        if (isEven) {
          evenC++;
          curES++;
          curOS = 0;
          if (curES > maxES) maxES = curES;
        } else {
          oddC++;
          curOS++;
          curES = 0;
          if (curOS > maxOS) maxOS = curOS;
        }
        if (i > 0) {
          const prevEven = slice[i - 1] % 2 === 0;
          if (prevEven) {
            eeDen++;
            if (isEven) eeNum++;
          } else {
            ooDen++;
            if (!isEven) ooNum++;
          }
        }
      }

      const evenPct = len > 0 ? Math.round((evenC / len) * 1000) / 10 : 50;
      const oddPct = len > 0 ? Math.round((oddC / len) * 1000) / 10 : 50;
      const seW = len > 0 ? Math.sqrt((0.5 * 0.5) / len) : 1;
      const zW = len > 0 && seW > 0 ? Math.round(((evenC / len - 0.5) / seW) * 100) / 100 : 0;

      return {
        windowSize,
        availableCount: len,
        isComplete: len >= windowSize,
        evenCount: evenC,
        oddCount: oddC,
        evenPct,
        oddPct,
        zScore: zW,
        maxEvenStreak: maxES,
        maxOddStreak: maxOS,
        pEvenAfterEvenPct: eeDen > 0 ? Math.round((eeNum / eeDen) * 1000) / 10 : 50,
        pOddAfterOddPct: ooDen > 0 ? Math.round((ooNum / ooDen) * 1000) / 10 : 50,
      };
    }
  );

  const evenOddDiagnostics: EvenOddDeepDiagnostics = {
    marketSymbol: symbol,
    windows: evenOddWindows,
    currentStreakType: digitStats.currentStreak.type,
    currentStreakLength: digitStats.currentStreak.length,
    ljungBoxStat: bestSide.ac.qStat,
    ljungBoxPValue: bestSide.ac.pValue,
    runsTestZ: bestSide.runs.runsZ,
    brierModel: bestSide.causalOOS.brierModel,
    brierBaseline: bestSide.causalOOS.brierBaseline,
    oosTotal: bestSide.causalOOS.oosTotal,
    oosWins: bestSide.causalOOS.oosWins,
    oosWinRatePct: bestSide.causalOOS.oosWinRatePct,
    oosEV: bestSide.causalOOS.oosEV,
    gamblersFallacyNotice:
      'Streaks and underrepresented parity outcomes do NOT force mean-reversion; only Ljung-Box verified conditional transitions (p < 0.05) and causal OOS positive EV qualify.',
  };

  return {
    hasAnalysis: true,
    isSufficientData: true,
    status: signalStatus,
    strategyKey: 'EVEN_ODD',
    strategyCategory: 'digits',
    symbol,
    sampleSize,
    minRequiredSample,
    requestedSampleSize: params.sampleSizeTarget,
    actualSampleSizeReceived: sampleSize,
    analyzedAt: now,
    nextDigitForecast,
    recommendedContract,
    bestObservedCandidate,
    statisticallyValidatedSignal,
    contractTargetOrBarrier: `Parity (${durationTicks}t): Even (0,2,4,6,8) vs Odd (1,3,5,7,9)`,
    historicalEmpiricalFrequency: {
      primaryPercentage: bestSide.empPct,
      primaryCount: bestSide.empWins,
      totalSample: sampleSize,
      description: `Even: ${(pEvenEmp * 100).toFixed(1)}% (${digitStats.evenCount}/${sampleSize}) · Odd: ${(pOddEmp * 100).toFixed(1)}% (${digitStats.oddCount}/${sampleSize})`,
    },
    validationAccuracy: {
      accuracyPercentage: bestSide.causalOOS.oosWinRatePct,
      baselinePercentage: bestSide.breakEvenRate,
      isReliable: isSignificant,
      description: isSignificant
        ? `Shrunk parity model (${bestSide.modelProbPct.toFixed(1)}%, Conservative ${bestSide.conservativeProbPct.toFixed(1)}%) validated causal OOS (${bestSide.causalOOS.oosWinRatePct.toFixed(1)}%).`
        : `Shrunk parity model did not confirm a positive safety-margin EV edge.`,
    },
    uncertainty: {
      marginOfErrorPercentage: Math.round(confEven.marginOfError * 1000) / 10,
      lowerBoundPercentage: Math.round(confEven.lowerBound * 1000) / 10,
      upperBoundPercentage: Math.round(confEven.upperBound * 1000) / 10,
      confidenceLevel: 95,
      standardError: confEven.standardError,
    },
    signalStatusText: riskGuardianState?.isSuspended
      ? 'RISK GUARDIAN SUSPENDED'
      : isSignificant
      ? 'VALIDATED POSITIVE EV'
      : 'NO TRADE',
    recommendation: recommendedContract,
    recommendedSide,
    recommendationDetail: candidateExplanation,
    calculatedProbability: {
      sideA: {
        name: 'EVEN',
        contractType: 'DIGITEVEN',
        probability: Math.round((evenEval.modelProbPct / 100) * 1000) / 1000,
        percentage: evenEval.modelProbPct,
        sampleCount: digitStats.evenCount,
        theoreticalProbability: 0.5,
      },
      sideB: {
        name: 'ODD',
        contractType: 'DIGITODD',
        probability: Math.round((oddEval.modelProbPct / 100) * 1000) / 1000,
        percentage: oddEval.modelProbPct,
        sampleCount: digitStats.oddCount,
        theoreticalProbability: 0.5,
      },
    },
    confidence: confEven,
    userParameters: params,
    digitStats,
    authoritativeRecommendation,
    multiWindowMetrics,
    walkForwardMetrics,
    payoutMetrics,
    derivBotParameters,
    evenOddDiagnostics,
    riskGuardianState,
  };
}
