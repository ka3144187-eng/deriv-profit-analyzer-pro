/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AnalysisStatus =
  | 'IDLE'
  | 'FETCHING_HISTORY'
  | 'ANALYZING'
  | 'LIVE_UPDATING'
  | 'STOPPED';

export type ScannerStatus =
  | 'IDLE'
  | 'CONNECTING'
  | 'SCANNING'
  | 'VALIDATING'
  | 'LIVE_MONITORING'
  | 'COMPLETED'
  | 'ERROR';

export type LiveOpportunityStatus =
  | 'FRESH'
  | 'CHANGING'
  | 'INVALIDATED'
  | 'REASSESSING'
  | 'NO_QUALIFIED_OPPORTUNITY';

export interface ScannerProgressState {
  current: number;
  total: number;
  combosAnalyzed: number;
  totalCombos: number;
  symbolName: string;
  strategyLabel?: string;
  phaseMessage: string;
}

export type StrategyCategory = 'digits' | 'price';

export type StrategyPairKey =
  | 'EVEN_ODD'
  | 'MATCHES_DIFFERS'
  | 'OVER_UNDER'
  | 'RISE_FALL'
  | 'HIGHER_LOWER'
  | 'TOUCH_NOTOUCH'
  | 'ENDS_IN_OUT';

export interface StrategyPairConfig {
  key: StrategyPairKey;
  label: string;
  category: StrategyCategory;
  contractTypes: [string, string]; // Deriv contract_types
  sideAName: string;
  sideBName: string;
  description: string;
  requiresTargetDigit?: boolean;
  requiresBarrierDigit?: boolean;
}

export type SignalStatus =
  | 'IDLE'
  | 'NO_ANALYSIS'
  | 'INSUFFICIENT_DATA'
  | 'ACTIVE'
  | 'WEAK_SIGNAL'
  | 'NO_RELIABLE_SIGNAL'
  | 'HIGH_VOLATILITY';

export type EvidenceStrictness = 'STANDARD' | 'STRICT' | 'CONSERVATIVE';

export interface StrategyParameters {
  targetDigit: number; // For MATCHES / DIFFERS (default: 5)
  barrierDigit: number; // For OVER / UNDER (default: 5)
  sampleSizeTarget: number; // e.g. 100, 250, 500, 1000, 2000, 5000
  stake?: number; // Fixed stake in USD (default: 1.0, strictly non-Martingale)
  durationTicks?: number; // Contract duration in ticks (default: 1)
  currency?: string; // Account currency (default: 'USD')
  consecutiveLossLimit?: number; // Consecutive loss limit (default: 3)
  cooldownTicks?: number; // Market ticks to pause after hitting loss limit/deterioration (default: 10)
  enableRegimeFilter?: boolean; // Avoid trading on regime shift
  evidenceStrictness?: EvidenceStrictness; // User-configurable minimum evidence gate
  minEvidenceZ?: number; // Optional override for minimum Z-score evidence
  maxDailyLoss?: number; // Configurable max daily loss in $ (default: 15)
  maxExposure?: number; // Max concurrent pending stake exposure in $ (default: 5)
  maxSessionTrades?: number; // Configurable session trade limit (default: 50)
  minExpectedValue?: number; // Configurable minimum EV in $ (default: 0.015)
  minPayoutTarget?: number; // Minimum payout multiplier target (e.g. 1.05, 1.5, 2.0, 3.0, 5.0, 8.0)
  compareDurations?: number[]; // Tick durations to compare during high-value scans (e.g. [1, 3, 5])
  switchingThresholdEV?: number; // Anti-whipsaw conservative EV margin required to switch active opportunity (default: 0.015)
  reactivatedStrategies?: Record<string, number>; // Map of `${marketSymbol}|${contractType}` -> reactivation timestamp (ms)
}

export interface ProbabilitySide {
  name: string;
  contractType: string;
  probability: number; // 0 to 1
  percentage: number; // 0 to 100
  sampleCount: number;
  theoreticalProbability?: number;
}

export interface ConfidenceMetrics {
  confidenceLevel: number; // e.g. 95
  marginOfError: number; // e.g. 0.082
  lowerBound: number;
  upperBound: number;
  standardError: number;
  zScore?: number;
}

export interface DetailedDigitAnalysis {
  digit: number;
  frequency: number;
  frequencyPercentage: number;
  recentWindowFrequency: number;
  recentWindowPercentage: number;
  longerWindowFrequency: number;
  longerWindowPercentage: number;
  differsFrequencyPercentage: number; // 100 - frequencyPercentage
  stability: number; // 0 (unstable) to 1 (highly stable)
  marginOfError: number;
}

export interface OverUnderBarrierEvaluation {
  barrier: number; // 0 to 9
  overCount: number;
  overPercentage: number;
  overTheoretical: number;
  overRecentPercentage: number;
  overLongTermPercentage: number;
  overZScore: number;
  underCount: number;
  underPercentage: number;
  underTheoretical: number;
  underRecentPercentage: number;
  underLongTermPercentage: number;
  underZScore: number;
  equalCount: number;
  equalPercentage: number;
  sampleSize: number;
  overAdvantage: number; // excess edge over theoretical (%)
  underAdvantage: number; // excess edge over theoretical (%)
  isSignificant: boolean;
  recommendedDirection?: 'OVER' | 'UNDER' | null;
  rawOverZScore?: number;
  rawUnderZScore?: number;
  overLossCount?: number;
  underLossCount?: number;
  overSignificanceReason?: string;
  underSignificanceReason?: string;
}

export interface BestObservedCandidate {
  candidateName: string; // e.g. "EVEN", "ODD", "OVER 5", "UNDER 3"
  historicalFrequency: number; // e.g. 57.0 (%)
  winningCount: number;
  losingCount: number;
  sampleSize: number;
  theoreticalFrequency: number; // e.g. 50.0 (%)
  excessEdge: number; // empirical - theoretical (%)
  rawZScore: number; // exact unrounded z-score
  zScore: number; // rounded for display
  zScoreThreshold: number; // threshold required for statistical significance (e.g. 1.960 or 2.240)
  confidenceInterval: {
    lowerBound: number;
    upperBound: number;
    marginOfError: number;
  };
  signalClassification: 'NEUTRAL' | 'WEAK STATISTICAL LEAN' | 'MODERATE STATISTICAL LEAN' | 'STRONG STATISTICAL BIAS';
  tradingStatus: 'NO RELIABLE EDGE' | 'ACTIVE STATISTICAL EDGE';
  explanation: string;
}

export interface StatisticallyValidatedSignal {
  hasValidSignal: boolean;
  contractName: string; // e.g. "NO RELIABLE SIGNAL" or "EVEN", "OVER 4"
  tradingStatus: 'NO RELIABLE SIGNAL' | 'ACTIVE RELIABLE SIGNAL';
  statusText: string;
  reason: string;
  details: string;
}

export interface OverUnderRankedRow {
  rank: number;
  barrier: number; // 0 to 9
  direction: 'OVER' | 'UNDER';
  contractType: 'DIGITOVER' | 'DIGITUNDER';
  winningCount: number;
  losingCount: number;
  equalCount: number;
  empiricalFrequency: number; // %
  modelProbability?: number; // % Shrinkage + multi-signal combined probability
  conservativeProbability?: number; // % Lower confidence bound probability used for safety margin
  theoreticalFrequency: number; // %
  excessEdge: number; // %
  payoutMultiplier?: number;
  quotedPayout?: number; // Total quoted payout for current stake
  quotedAskPrice?: number; // Actual stake from Deriv proposal
  isProposalQuoted?: boolean; // True when payout came from live Deriv proposal API
  breakEvenFrequency?: number; // % (Stake / Total Quoted Payout)
  expectedValue?: number; // (Model Win Prob * Total Quoted Payout) - Stake
  conservativeEV?: number; // Lower-bound safety-margin EV
  outOfSampleWinRate?: number; // %
  outOfSampleEV?: number;
  outOfSampleWins?: number;
  outOfSampleTotal?: number;
  sampleSize: number;
  rawZScore: number;
  zScore: number;
  confidenceInterval: {
    lowerBound: number;
    upperBound: number;
    marginOfError: number;
  };
  isSignificant: boolean;
  significanceReason: string;
  recentWindowFrequency: number;
  mediumWindowFrequency?: number;
  longerWindowFrequency: number;
  autocorrelationLag1?: number;
  runsTestZ?: number;
}

export interface OverUnderMethodSignal {
  methodName: string;
  weight: number;
  estimatedWinProbPct: number;
  summary: string;
}

export interface OverUnderDeepDiagnostics {
  marketSymbol: string;
  marketCalibrationProfile: string;
  selectedDirection: 'OVER' | 'UNDER' | null;
  selectedBarrier: number | null;
  combinedWinProbabilityPct: number;
  conservativeWinProbabilityPct: number;
  safetyMarginPct: number;
  autocorrelationLag1: number;
  ljungBoxStat: number;
  ljungBoxPValue: number;
  runsTestZ: number;
  clusteringRatio: number;
  digitRepetitionRatePct: number;
  windowDivergencePct: number;
  shortWindowPct: number;
  mediumWindowPct: number;
  longWindowPct: number;
  oosTotalPredictions: number;
  oosCorrectPredictions: number;
  oosIncorrectPredictions: number;
  oosWinRatePct: number;
  oosNetPnL: number;
  oosAveragePayout: number;
  oosMaxLossStreak: number;
  methodSignals: OverUnderMethodSignal[];
  proposalVerifiedCount: number;
}

export interface MatchesMethodSignal {
  methodName: string;
  weight: number;
  estimatedProbPct: number;
  summary: string;
}

export interface MatchesDigitRow {
  rank: number;
  digit: number;
  frequency: number;
  sampleSize: number;
  empiricalPct: number; // Raw full-sample %
  shortWindowPct: number; // Short recent window %
  mediumWindowPct: number; // Medium window %
  olderWindowPct: number; // Earlier window %
  modelProbabilityPct: number; // Bayesian shrunk + weighted posterior %
  conservativeProbabilityPct: number; // Lower-bound safety-margin %
  theoreticalPct: number; // 10.0%
  excessEdgePct: number;
  stabilityScore: number; // 0 to 1
  payoutMultiplier: number; // Live quoted or 8.93x Deriv baseline
  quotedPayout: number;
  quotedAskPrice: number;
  isProposalQuoted: boolean;
  verifiedProposalBarrier?: string;
  barrierMatchesDigit: boolean;
  breakEvenPct: number; // % (Stake / Quoted Payout)
  expectedValue: number; // $ per trade
  conservativeEV: number; // $ per trade after safety margin
  oosWinRatePct: number;
  oosWins: number;
  oosTotal: number;
  oosEV: number;
  rawZScore: number;
  zScore: number;
  conditionalAfterLastPct: number;
  lag1Autocorr: number;
  isValidated: boolean;
  rejectionReason: string;
}

export interface MatchesDeepDiagnostics {
  marketSymbol: string;
  marketCalibrationProfile: string;
  matchesStatus: 'VALIDATED_MATCHES_OPPORTUNITY' | 'NO_VALIDATED_MATCHES_OPPORTUNITY';
  statusHeadline: string;
  selectedTargetDigit: number | null;
  lastObservedDigit: number | null;
  modelWinProbabilityPct: number;
  conservativeWinProbabilityPct: number;
  safetyMarginPct: number;
  breakEvenProbabilityPct: number;
  quotedPayout: number;
  payoutMultiplier: number;
  expectedNetValue: number;
  conservativeExpectedNetValue: number;
  chiSquareStat: number;
  chiSquarePValue: number;
  entropyRatio: number;
  regimeDivergencePct: number;
  isRegimeUnstable: boolean;
  lag1RepetitionRatePct: number;
  oosTotalPredictions: number;
  oosCorrectPredictions: number;
  oosIncorrectPredictions: number;
  oosWinRatePct: number;
  oosNetPnL: number;
  oosMaxLossStreak: number;
  proposalVerifiedCount: number;
  proposalBarrierVerified: boolean;
  gamblersFallacyNotice: string;
  methodSignals: MatchesMethodSignal[];
  rejectionSummary: string;
}

export interface StrategySuspensionRecord {
  strategyKeyId: string; // `${marketSymbol}|${contractType}`
  marketSymbol: string;
  contractType: string;
  consecutiveLosses: number;
  recentTradesCount: number;
  recentWinRatePct: number;
  breakEvenWinRatePct: number;
  recentNetPnL: number;
  reason: string;
  lastTradeAt: number;
  canReactivate: boolean;
}

export interface RiskGuardianState {
  isSuspended: boolean;
  suspensionReasons: string[];
  consecutiveLosses: number;
  consecutiveLossLimit: number;
  cooldownTicksRemaining?: number;
  dailyNetPnL: number;
  maxDailyLoss: number;
  activeExposure: number;
  maxExposure: number;
  sessionTradeCount: number;
  maxSessionTrades: number;
  recommendedStake: number;
  antiMartingaleNotice: string;
  suspendedStrategies?: StrategySuspensionRecord[];
}

export interface NextDigitForecast {
  hasForecast: boolean;
  predictedDigit: number | null;
  estimatedProbability: number | null; // e.g. 0.14
  sampleSize: number;
  confidence: ConfidenceMetrics | null;
  validationAccuracy: number | null; // e.g. 12.5%
  baselineAccuracy: number; // 10.0%
  modelMethod: string;
  statusMessage: string;
  detail: string;
}

export interface DigitStats {
  digitCounts: Record<number, number>;
  lastDigit: number | null;
  evenCount: number;
  oddCount: number;
  evenPercentage: number;
  oddPercentage: number;
  currentStreak: { type: 'EVEN' | 'ODD' | null; length: number };
  targetDigitStreak?: number;
  mostFrequentDigit: number | null;
  leastFrequentDigit: number | null;
  detailedDigits: DetailedDigitAnalysis[];
}

export interface PriceStats {
  lastPrice: number;
  priceDelta: number; // Last tick change
  upTicks: number;
  downTicks: number;
  neutralTicks: number;
  upRatio: number; // 0 to 1
  downRatio: number; // 0 to 1
  emaShort: number; // e.g. 5-period EMA
  emaLong: number; // e.g. 20-period EMA
  rsi: number; // Relative strength index (0-100)
  tickVelocity: number; // Average pips/tick
  currentStreak: { type: 'UP' | 'DOWN' | 'FLAT' | null; length: number };
}

export interface PredictionResult {
  hasAnalysis: boolean;
  isSufficientData: boolean;
  status: SignalStatus;
  strategyKey: StrategyPairKey;
  strategyCategory: StrategyCategory;
  symbol: string;
  analyzedAt: number;
  minRequiredSample: number;

  // Standardized 8-Field Output Specifications
  // A. NEXT-DIGIT FORECAST
  nextDigitForecast: NextDigitForecast;
  // B. RECOMMENDED CONTRACT
  recommendedContract: string;
  // C. CONTRACT TARGET DIGIT OR BARRIER
  contractTargetOrBarrier: string;
  // D. HISTORICAL EMPIRICAL FREQUENCY
  historicalEmpiricalFrequency: {
    primaryPercentage: number;
    primaryCount: number;
    totalSample: number;
    description: string;
  };
  // E. VALIDATION ACCURACY
  validationAccuracy: {
    accuracyPercentage: number;
    baselinePercentage: number;
    isReliable: boolean;
    description: string;
  };
  // F. SAMPLE SIZE
  sampleSize: number;
  // G. UNCERTAINTY
  uncertainty: {
    marginOfErrorPercentage: number;
    lowerBoundPercentage: number;
    upperBoundPercentage: number;
    confidenceLevel: number;
    standardError: number;
  };
  // H. SIGNAL STATUS
  signalStatusText: string;

  // Output Distinction Required:
  // A. Best Observed Statistical Candidate (always shown even with weak statistical lean)
  bestObservedCandidate?: BestObservedCandidate;
  // B. Statistically Validated Trading Signal (strictly required criteria)
  statisticallyValidatedSignal?: StatisticallyValidatedSignal;

  // Sample Tracking: requested vs actual
  requestedSampleSize?: number;
  actualSampleSizeReceived?: number;

  // Ranked Over/Under comparison table
  rankedOverUnderRows?: OverUnderRankedRow[];

  // Legacy & Detailed Sub-structures
  recommendation: string | null;
  recommendedSide: 'SIDE_A' | 'SIDE_B' | 'NEUTRAL' | null;
  recommendationDetail: string;
  calculatedProbability: {
    sideA: ProbabilitySide;
    sideB: ProbabilitySide;
  } | null;
  confidence: ConfidenceMetrics | null;
  userParameters: StrategyParameters;
  digitStats?: DigitStats;
  priceStats?: PriceStats;
  barrierEvaluations?: OverUnderBarrierEvaluation[];
  recommendedDiffersTarget?: number | null;
  recommendedBarrier?: { barrier: number; direction: 'OVER' | 'UNDER' } | null;

  // Authoritative Single Recommendation Engine (Request #8 Specification)
  authoritativeRecommendation?: AuthoritativeRecommendation;
  multiWindowMetrics?: WalkForwardWindowMetric[];
  walkForwardMetrics?: WalkForwardValidationMetrics;
  payoutMetrics?: PayoutMetrics;
  derivBotParameters?: DerivBotParameters;
  overUnderDiagnostics?: OverUnderDeepDiagnostics;
  evenOddDiagnostics?: EvenOddDeepDiagnostics;
  matchesRows?: MatchesDigitRow[];
  matchesDiagnostics?: MatchesDeepDiagnostics;
  riskGuardianState?: RiskGuardianState;
}

export interface EvenOddWindowBreakdown {
  windowSize: 100 | 250 | 500;
  availableCount: number;
  isComplete: boolean;
  evenCount: number;
  oddCount: number;
  evenPct: number;
  oddPct: number;
  zScore: number;
  maxEvenStreak: number;
  maxOddStreak: number;
  pEvenAfterEvenPct: number;
  pOddAfterOddPct: number;
}

export interface EvenOddDeepDiagnostics {
  marketSymbol: string;
  windows: EvenOddWindowBreakdown[];
  currentStreakType: 'EVEN' | 'ODD' | null;
  currentStreakLength: number;
  ljungBoxStat: number;
  ljungBoxPValue: number;
  runsTestZ: number;
  brierModel: number;
  brierBaseline: number;
  oosTotal: number;
  oosWins: number;
  oosWinRatePct: number;
  oosEV: number;
  gamblersFallacyNotice: string;
}

export interface ForwardPredictionRecord {
  id: string;
  marketSymbol: string;
  marketName: string;
  strategyKey: StrategyPairKey;
  contractType: string;
  recommendedDirection: string;
  predictionValue: string;
  predictedDigit: number | null;
  barrier: number | null;
  barrierString?: string;
  barrier2String?: string;
  durationTicks: number;
  durationUnit: 't' | 's' | 'm';
  ticksRemaining: number;
  estimatedProbability: number; // 0-100
  breakEvenProbability: number; // 0-100
  expectedValue: number; // $ per $1 stake
  stake: number;
  payout: number;
  entryPrice: number;
  entryDigit: number;
  entryEpoch: number;
  exitPrice?: number;
  exitDigit?: number;
  exitEpoch?: number;
  pipSize: number;
  status: 'PENDING' | 'WON' | 'LOST';
  profit: number;
  createdAt: number;
  settledAt?: number;
}

export interface CalibrationBucket {
  label: string;
  rangeMin: number;
  rangeMax: number;
  count: number;
  wins: number;
  avgPredictedPct: number;
  actualWinPct: number;
  calibrationGapPct: number;
}

export type ValidationTier =
  | 'OUT_OF_SAMPLE_VALIDATED'
  | 'PROMISING_CANDIDATE'
  | 'BEST_OBSERVED_CANDIDATE'
  | 'NO_QUALIFIED_OPPORTUNITY';

export type MarketRegimeStatus =
  | 'STABLE_UNIFORM'
  | 'STATISTICAL_BIAS_PERSISTENT'
  | 'REGIME_SHIFT_DETECTED'
  | 'HIGH_VOLATILITY_NOISE';

export interface MarketRegimeMetrics {
  status: MarketRegimeStatus;
  chiSquareStat: number; // goodness-of-fit statistic
  chiSquarePValue: number; // p-value of test
  entropy: number; // Shannon entropy in bits (max ~3.322)
  entropyRatio: number; // entropy / max_entropy (0 to 1)
  driftScore: number; // recent vs older divergence (0 to 1)
  recentVsLongTermDivergence: number; // percentage divergence
  regimeLabel: string;
  isRegimeShiftWarning: boolean;
  explanation: string;
}

export interface LossStreakDistribution {
  streakLength: number;
  count: number;
  observedProbabilityPct: number;
  theoreticalProbabilityPct: number;
}

export interface LossStreakAnalysis {
  longestHistoricalLosingStreak: number;
  averageHistoricalLosingStreak: number;
  recentLosingStreak: number;
  streakDistribution: LossStreakDistribution[];
  consecutiveLossLimit: number; // e.g. 3
  cooldownTicksRequired: number; // e.g. 20
  cooldownTicksRemaining: number;
  isGuardianSuspended: boolean;
  guardianSuspensionReason?: string;
  riskAssessment: 'LOW_STREAK_RISK' | 'MODERATE_STREAK_RISK' | 'ELEVATED_STREAK_RISK' | 'EXTREME_STREAK_RISK';
  antiMartingaleRule: string;
}

export interface WalkForwardFoldMetric {
  foldNumber: number;
  trainRange: string;
  testRange: string;
  trainSampleCount: number;
  testSampleCount: number;
  inSampleWinRate: number; // %
  outOfSampleWinRate: number; // %
  outOfSampleEV: number; // $ expected value
  maxLossStreak: number;
  passedFold: boolean;
}

export interface WalkForwardWindowMetric {
  windowSize: number; // e.g. 100, 250, 500, 1000, 2000, 5000
  sampleCount: number;
  empiricalWinRate: number; // percentage (0-100)
  theoreticalWinRate: number; // percentage (0-100)
  excessEdge: number; // empirical - theoretical (%)
  zScore: number;
}

export interface WalkForwardValidationMetrics {
  trainSampleCount: number; // in-sample count
  testSampleCount: number; // out-of-sample count
  inSampleWinRate: number; // %
  outOfSampleWinRate: number; // %
  outOfSampleEV: number; // Expected profit per $1 stake
  outOfSamplePnL: number; // Simulated cumulative P&L on $1 fixed stake
  maxDrawdown: number; // Max simulated equity drop ($)
  maxConsecutiveLosses: number; // Observed streak of losses in test set
  baselineComparison: {
    baselineWinRate: number; // % theoretical
    breakEvenWinRate: number; // % break-even required by payout
    beatsBaseline: boolean;
    beatsBreakEven: boolean;
  };
  isValidated: boolean;
  rejectionReason?: string;
  validationTier: ValidationTier;
  folds: WalkForwardFoldMetric[];
  bonferroniAdjustedZThreshold: number;
  rawZScore: number;
  bonferroniPassed: boolean;
  marketRegime: MarketRegimeMetrics;
  lossStreakAnalysis: LossStreakAnalysis;
  brierScore?: number;
  baselineBrierScore?: number;
  causalSignalsTested?: number;
}

export interface PayoutMetrics {
  stake: number; // e.g. $1.00
  payoutMultiplier: number; // e.g. 1.95 for Even/Odd, 1.09 for Differs
  grossPayout: number; // e.g. $1.95
  netProfit: number; // e.g. $0.95
  breakEvenProbability: number; // % e.g. 51.28%
  estimatedProbability: number; // % e.g. 57.0%
  expectedValue: number; // $ expected profit per $1 stake
  expectedProfitPer100Trades: number; // $ net expected across 100 bets
  isPositiveEV: boolean;
  edgePercentage: number; // estimatedProbability - breakEvenProbability
}

export interface AuthoritativeRecommendation {
  market_symbol: string; // e.g. "R_100"
  market_name: string; // e.g. "Volatility 100 Index"
  market_category: string; // e.g. "Derived / Continuous Volatility Indices"
  contract_family: 'Digits' | 'Price';
  contract_type: string; // e.g. "DIGITEVEN", "DIGITODD", "DIGITOVER", "DIGITUNDER", "DIGITDIFF", "DIGITMATCH", "CALL", "PUT"
  recommended_direction: string; // e.g. "EVEN", "ODD", "OVER", "UNDER", "DIFFERS", "MATCHES", "RISE", "FALL"
  prediction_value: string; // e.g. "EVEN", "ODD", "OVER 4", "UNDER 6", "DIFF 5", "RISE"
  target_digit: number | null;
  barrier: number | null;
  barrier_string?: string;
  barrier2_string?: string;
  duration_unit: 'ticks' | 'seconds' | 'minutes';
  duration_value: number; // e.g. 1 or 5
  stake: number;
  expected_payout: number;
  expected_profit: number;
  estimated_probability: number; // %
  break_even_probability: number; // %
  model_status: 'VALIDATED' | 'NOT_VALIDATED';
  validation_verdict: 'VALIDATED FOR TRADING' | 'NOT VALIDATED FOR TRADING';
  validation_tier: ValidationTier;
  status_explanation: string;
  analysis_timestamp: number;
  source_tick_count: number;
  multi_window_metrics: WalkForwardWindowMetric[];
  walk_forward_metrics: WalkForwardValidationMetrics;
  payout_metrics: PayoutMetrics;
  market_regime: MarketRegimeMetrics;
  loss_streak_analysis: LossStreakAnalysis;
  anti_martingale_warning: string;
  all_16_points_summary: Record<string, string | number>;
  exact_trade_configuration?: ExactTradeConfiguration;
  proposal_details?: ProposalValidationDetails;
  signal_expiration?: SignalExpirationDetails;
}

export interface DerivBotParameters {
  marketSymbol: string;
  contractType: string;
  barrierOrTarget: number | null;
  barrierString?: string;
  barrier2String?: string;
  durationValue: number;
  durationUnit: 't' | 's' | 'm';
  stake: number;
}

export interface SettledContract {
  id: string;
  marketSymbol: string;
  marketName: string;
  contractType: string;
  recommendedDirection: string;
  predictionValue: string;
  targetOrBarrier: number | null;
  barrierString?: string;
  barrier2String?: string;
  durationUnit?: 't' | 's' | 'm';
  entryPrice: number;
  entryEpoch: number;
  entryLastDigit?: number;
  exitPrice?: number;
  exitEpoch?: number;
  exitLastDigit?: number;
  pipSize?: number;
  predictedDigit?: number | null;
  proposalBarrier?: string;
  barrierAccurate?: boolean;
  durationTicks: number;
  ticksRemaining: number;
  stake: number;
  payout: number;
  profit: number;
  estimatedProbability?: number; // % at entry
  expectedValue?: number; // $ EV at entry
  status: 'PENDING' | 'WON' | 'LOST';
  createdAt: number;
  settledAt?: number;
}

export interface MarketProfile {
  marketSymbol: string;
  displayName: string;
  totalAnalysesRun: number;
  totalSettledTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  netProfit: number;
  maxHistoricalLossStreak: number;
  currentLossStreak: number;
  lastRegimeStatus: MarketRegimeStatus;
  lastAnalysisTimestamp: number;
}

export interface ScannedOpportunity {
  marketSymbol: string;
  marketName: string;
  strategyKey: StrategyPairKey;
  strategyLabel: string;
  contractType: string;
  recommendedDirection: string;
  predictionValue: string;
  barrierOrTarget: number | null;
  estimatedProbability: number;
  payoutMultiplier: number;
  expectedPayout: number;
  breakEvenProbability: number;
  expectedValue: number;
  validationTier: ValidationTier;
  outOfSampleWinRate: number;
  isPositiveEV: boolean;
  isValidated: boolean;
  sampleSize: number;
  regimeStatus: MarketRegimeStatus;
  statusMessage: string;
  score: number; // Quantitative composite ranking score
  proposalVerified?: boolean;
  actualPayout?: number;
}

export interface ProposalValidationDetails {
  isVerified: boolean;
  proposalId?: string;
  askPrice?: number;
  spot?: number;
  spotTime?: number;
  expiryTime?: number;
  payout?: number;
  longcode?: string;
  verifiedBarrier?: string;
  barrierMatchesRecommendation?: boolean;
  rejectionReason?: string;
  verifiedAt?: number;
}

export interface SignalExpirationDetails {
  ttlSeconds: number;
  generatedAt: number;
  expiresAt: number;
  isExpired: boolean;
  invalidationReason?: string;
}

export interface ExactTradeConfiguration {
  marketName: string;
  marketSymbol: string;
  contractType: string;
  contractTypeHuman: string;
  direction: string;
  barrierOrTarget: number | null;
  barrierDisplay: string;
  duration: number;
  durationUnit: 'ticks' | 'seconds' | 'minutes';
  durationUnitCode: 't' | 's' | 'm';
  stake: number;
  actualPayout: number;
  actualNetProfit: number;
  payoutMultiplier: number;
  estimatedWinProbability: number; // %
  breakEvenProbability: number; // %
  expectedValue: number; // $ per trade
  statisticalConfidenceZ: number;
  confidenceInterval95: { lower: number; upper: number };
  proposalId: string | null;
  proposalLongcode: string | null;
  isProposalVerified: boolean;
  proposalRejectionReason?: string;
  dataTimestamp: number;
  signalExpiresAt: number;
  signalTtlSeconds: number;
  isSignalExpired: boolean;
  validityCondition: string;
}

export interface PerformanceBreakdownItem {
  key: string;
  name: string;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number; // 0 to 100
  profit: number;
  expectedProfit: number;
  ciLower95: number;
  ciUpper95: number;
  isSufficientObservations: boolean; // >= 200
  sampleStatus: string; // e.g. "Preliminary (14/200 observations)" or "Statistically Robust (240/200)"
}

export interface ComprehensivePerformanceStats {
  totalPredictions: number;
  wins: number;
  losses: number;
  winRate: number;
  totalNetProfit: number;
  expectedNetProfit: number;
  expectedVsActualDiff: number;
  confidenceInterval95: { lower: number; upper: number };
  bySymbol: PerformanceBreakdownItem[];
  byContractType: PerformanceBreakdownItem[];
  byBarrierDuration: PerformanceBreakdownItem[];
}

export interface HighValueRankingBreakdown {
  actualPayout: number; // Gross quoted payout in $
  payoutMultiplier: number; // Gross payout / stake (e.g. 3.16x, 8.93x)
  potentialNetProfit: number; // actualPayout - stake
  estimatedWinProbPct: number; // Independent model estimated win probability (%)
  conservativeWinProbPct: number; // Lower safety-margin probability (%)
  breakEvenProbPct: number; // Stake / actualPayout (%)
  expectedNetValue: number; // (pWin * actualPayout) - stake
  conservativeEV: number; // (pConservative * actualPayout) - stake
  oosWinRatePct: number; // Out-of-sample win rate (%)
  oosEV: number; // Out-of-sample EV ($/trade)
  oosSampleCount: number; // Number of out-of-sample trades evaluated
  oosWinsCount: number; // Number of out-of-sample winning trades
  foldsPassed: number;
  totalFolds: number;
  reliabilityZScore: number; // Statistical Z-score vs baseline / break-even
  marketRiskScore: number; // 0-100 risk index (lower is cleaner/safer)
  maxObservedLossStreak: number; // Longest observed losing streak in historical/OOS slice
  uncertaintyMarginPct: number; // +/- 95% confidence / cross-window uncertainty (%)
}

export interface MarketVolatilityMetrics {
  marketSymbol: string;
  marketName: string;
  shortVolatility: number;
  longVolatility: number;
  volatilityRatio: number;
  isVolatilityShift: boolean;
  regimeStatus: MarketRegimeStatus;
  regimeLabel: string;
  sampleSize: number;
  lastTickEpoch: number;
  lastUpdatedAt: number;
}

export interface OpportunitySwitchEvent {
  timestamp: number;
  fromId: string | null;
  fromLabel: string | null;
  toId: string | null;
  toLabel: string | null;
  eventType:
    | 'INITIAL_SELECTION'
    | 'SWITCHED_STRONGER'
    | 'INVALIDATED_REPLACED'
    | 'INVALIDATED_NO_TRADE'
    | 'DWELL_HOLD';
  reason: string;
}

export interface HighValueOpportunityCandidate {
  id: string;
  marketSymbol: string;
  marketName: string;
  strategyKey: StrategyPairKey;
  strategyLabel: string;
  contractType: string;
  contractCategory: 'Digits' | 'Price';
  recommendedDirection: string;
  predictionValue: string;
  barrierOrTarget: number | string | null;
  barrier2?: string;
  barrierDisplay: string;
  duration: number;
  durationUnit: 't' | 'm';
  stake: number;
  modelName: string;
  isProposalVerified: boolean;
  proposalId?: string;
  proposalLongcode?: string;
  proposalBarrier?: string;
  breakdown: HighValueRankingBreakdown;
  riskAdjustedScore: number;
  isQualified: boolean;
  meetsPayoutTarget: boolean;
  passesStatisticalValidation: boolean;
  validationTier: ValidationTier;
  rejectionReasons: string[];
  rationale: string;
  regimeStatus: MarketRegimeStatus;
  sampleSize: number;
  volatilityMetrics?: MarketVolatilityMetrics;
  freshnessStatus?: LiveOpportunityStatus;
  selectionReason?: string;
  lastEvaluatedAt?: number;
}

export interface HighValueScanReport {
  status: 'QUALIFIED_HIGH_VALUE_OPPORTUNITY' | 'NO_QUALIFIED_HIGH_VALUE_OPPORTUNITY';
  statusHeadline: string;
  statusReason: string;
  minPayoutTarget: number;
  stake: number;
  compareDurations: number[];
  marketsScanned: number;
  contractsEvaluated: number;
  combosAnalyzed?: number;
  totalCombos?: number;
  qualifiedCount: number;
  topOpportunity: HighValueOpportunityCandidate | null;
  rankedCandidates: HighValueOpportunityCandidate[];
  scannedAt: number;
  isHistorical?: boolean;
  liveStatus?: LiveOpportunityStatus;
  liveStatusReason?: string;
  lastTickProcessedAt?: number;
  isLiveMonitoring?: boolean;
  switchingThresholdEV?: number;
  switchHistory?: OpportunitySwitchEvent[];
  volatilityOverview?: MarketVolatilityMetrics[];
  suspendedStrategies?: StrategySuspensionRecord[];
}

