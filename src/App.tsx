/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Trophy } from 'lucide-react';
import {
  getSupportedStrategies,
  runMarketAnalysis,
  STRATEGY_PAIRS,
} from './analysis/analyzer';
import { extractLastDigit, normalizePipSize } from './analysis/digitAnalysis';
import {
  parseContractSupport,
  scanHighValueOpportunities,
} from './analysis/highValueEngine';
import { LiveMarketScannerSession } from './analysis/liveScannerManager';
import { evaluateRiskGuardian } from './analysis/riskManager';
import {
  buildDerivBotParameters,
  enrichRecommendationWithProposal,
} from './analysis/validationEngine';
import { BottomPerformanceCards } from './components/BottomPerformanceCards';
import { ConnectionBanner } from './components/ConnectionBanner';
import { ControlsBar } from './components/ControlsBar';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { Header } from './components/Header';
import { HighValueOpportunityPanel } from './components/HighValueOpportunityPanel';
import { LiveTicker } from './components/LiveTicker';
import { MainPredictionHero } from './components/MainPredictionHero';
import { MarketSelector } from './components/MarketSelector';
import { PerformanceTracker } from './components/PerformanceTracker';
import { LiveDiagnosticsCard } from './components/LiveDiagnosticsCard';
import { BestOpportunityScannerModal } from './components/BestOpportunityScannerModal';
import { PredictionPanel } from './components/PredictionPanel';
import { SignatureFooter } from './components/SignatureFooter';
import { StrategySelector } from './components/StrategySelector';
import { TickStreamVisualizer } from './components/TickStreamVisualizer';
import { derivService } from './services/derivWebSocket';
import {
  ConnectionDiagnostics,
  ConnectionStatus,
  DerivAPIError,
  DerivContract,
  DerivSymbol,
  DerivTick,
  ProposalContractDetails,
  TickStreamStatus,
} from './types/deriv';
import {
  AnalysisStatus,
  AuthoritativeRecommendation,
  ForwardPredictionRecord,
  HighValueOpportunityCandidate,
  HighValueScanReport,
  PredictionResult,
  ScannerProgressState,
  ScannerStatus,
  SettledContract,
  StrategyPairKey,
  StrategyParameters,
} from './types/strategy';

const DEMO_CONTRACTS_STORAGE_KEY = 'deriv_profit_analyzer_demo_contracts_v1';
const FORWARD_PREDICTIONS_STORAGE_KEY = 'deriv_profit_analyzer_forward_predictions_v1';

function computeContractSettlementOutcome(params: {
  contractType: string;
  recommendedDirection: string;
  barrier: number | null;
  barrierString?: string;
  entryPrice: number;
  exitQuote: number;
  exitDigit: number;
  remaining: number;
}): { settled: boolean; won: boolean } {
  const {
    contractType,
    recommendedDirection,
    barrier,
    barrierString,
    entryPrice,
    exitQuote,
    exitDigit,
    remaining,
  } = params;

  const cType = contractType.toUpperCase();
  const parsedOffset = barrierString ? Number(barrierString.replace('+', '')) : null;

  if (cType === 'ONETOUCH' || cType === 'NOTOUCH') {
    const targetOffset = Number.isFinite(parsedOffset) && parsedOffset !== null ? parsedOffset : 0.2;
    const touched =
      targetOffset >= 0
        ? exitQuote >= entryPrice + targetOffset
        : exitQuote <= entryPrice + targetOffset;
    if (touched && remaining > 0) {
      return { settled: true, won: cType === 'ONETOUCH' };
    }
  }

  if (remaining > 0) {
    return { settled: false, won: false };
  }

  let won = false;
  if (cType === 'DIGITEVEN') {
    won = exitDigit % 2 === 0;
  } else if (cType === 'DIGITODD') {
    won = exitDigit % 2 !== 0;
  } else if (cType === 'DIGITMATCH') {
    won = barrier !== null && exitDigit === barrier;
  } else if (cType === 'DIGITDIFF') {
    won = barrier !== null && exitDigit !== barrier;
  } else if (cType === 'DIGITOVER') {
    won = barrier !== null && exitDigit > barrier;
  } else if (cType === 'DIGITUNDER') {
    won = barrier !== null && exitDigit < barrier;
  } else if (cType === 'CALL') {
    won = exitQuote > entryPrice;
  } else if (cType === 'PUT') {
    won = exitQuote < entryPrice;
  } else if (cType === 'HIGHER') {
    const off = Number.isFinite(parsedOffset) && parsedOffset !== null ? parsedOffset : 0;
    won = exitQuote > entryPrice + off;
  } else if (cType === 'LOWER') {
    const off = Number.isFinite(parsedOffset) && parsedOffset !== null ? parsedOffset : 0;
    won = exitQuote < entryPrice + off;
  } else if (cType === 'ONETOUCH') {
    const off = Number.isFinite(parsedOffset) && parsedOffset !== null ? parsedOffset : 0.2;
    won = off >= 0 ? exitQuote >= entryPrice + off : exitQuote <= entryPrice + off;
  } else if (cType === 'NOTOUCH') {
    const off = Number.isFinite(parsedOffset) && parsedOffset !== null ? parsedOffset : 0.2;
    won = off >= 0 ? exitQuote < entryPrice + off : exitQuote > entryPrice + off;
  } else if (cType === 'EXPIRYRANGE') {
    const band = Math.abs(Number.isFinite(parsedOffset) && parsedOffset !== null ? parsedOffset : 1.0);
    won = Math.abs(exitQuote - entryPrice) < band;
  } else if (cType === 'EXPIRYMISS') {
    const band = Math.abs(Number.isFinite(parsedOffset) && parsedOffset !== null ? parsedOffset : 1.0);
    won = Math.abs(exitQuote - entryPrice) > band;
  } else {
    const dir = recommendedDirection.toUpperCase();
    if (dir.includes('EVEN')) won = exitDigit % 2 === 0;
    else if (dir.includes('ODD')) won = exitDigit % 2 !== 0;
    else if (dir.includes('OVER')) won = barrier !== null && exitDigit > barrier;
    else if (dir.includes('UNDER')) won = barrier !== null && exitDigit < barrier;
    else if (dir.includes('DIFF')) won = barrier !== null && exitDigit !== barrier;
    else if (dir.includes('MATCH')) won = barrier !== null && exitDigit === barrier;
    else if (dir.includes('RISE')) won = exitQuote > entryPrice;
    else if (dir.includes('FALL')) won = exitQuote < entryPrice;
  }

  return { settled: true, won };
}

function syncPredictionWithProposal(
  result: PredictionResult,
  enrichedRec: AuthoritativeRecommendation
): PredictionResult {
  const isSuspended = Boolean(result.riskGuardianState?.isSuspended);
  const isValidated = enrichedRec.model_status === 'VALIDATED' && !isSuspended;

  if (isValidated) {
    return {
      ...result,
      authoritativeRecommendation: enrichedRec,
      payoutMetrics: enrichedRec.payout_metrics,
      derivBotParameters: buildDerivBotParameters(enrichedRec),
      status: 'ACTIVE',
      signalStatusText: 'ACTIVE RELIABLE SIGNAL',
      recommendation: enrichedRec.prediction_value,
      recommendationDetail: enrichedRec.status_explanation,
      statisticallyValidatedSignal: result.statisticallyValidatedSignal
        ? {
            ...result.statisticallyValidatedSignal,
            hasValidSignal: true,
            contractName: enrichedRec.prediction_value,
            tradingStatus: 'ACTIVE RELIABLE SIGNAL',
            statusText: 'ACTIVE RELIABLE SIGNAL',
            reason: enrichedRec.status_explanation,
          }
        : undefined,
    };
  }

  const isPropRejected = enrichedRec.proposal_details?.isVerified === false;
  const statusText = isSuspended
    ? 'RISK GUARDIAN SUSPENDED'
    : isPropRejected
    ? 'PROPOSAL REJECTED'
    : 'NO TRADE';

  return {
    ...result,
    authoritativeRecommendation: enrichedRec,
    payoutMetrics: enrichedRec.payout_metrics,
    derivBotParameters: buildDerivBotParameters(enrichedRec),
    status: 'NO_RELIABLE_SIGNAL',
    recommendedContract: 'NO TRADE',
    recommendedSide: 'NEUTRAL',
    recommendation: 'NO TRADE',
    signalStatusText: statusText,
    recommendationDetail: enrichedRec.status_explanation,
    recommendedBarrier: result.recommendedBarrier !== undefined ? null : undefined,
    statisticallyValidatedSignal: result.statisticallyValidatedSignal
      ? {
          ...result.statisticallyValidatedSignal,
          hasValidSignal: false,
          contractName: 'NO TRADE',
          tradingStatus: 'NO RELIABLE SIGNAL',
          statusText,
          reason: enrichedRec.status_explanation,
        }
      : {
          hasValidSignal: false,
          contractName: 'NO TRADE',
          tradingStatus: 'NO RELIABLE SIGNAL',
          statusText,
          reason: enrichedRec.status_explanation,
          details: enrichedRec.status_explanation,
        },
  };
}

export default function App() {
  // Connection and API state
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('DISCONNECTED');
  const [pingLatency, setPingLatency] = useState<number | null>(null);
  const [apiError, setApiError] = useState<DerivAPIError | null>(null);
  const [diagnostics, setDiagnostics] = useState<ConnectionDiagnostics>(derivService.getDiagnostics());
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(false);
  const [tickStreamStatus, setTickStreamStatus] = useState<TickStreamStatus>(
    derivService.getTickStreamStatus()
  );

  // Demo contract performance tracking state (persisted per market/session)
  const [demoContracts, setDemoContracts] = useState<SettledContract[]>(() => {
    try {
      const saved = localStorage.getItem(DEMO_CONTRACTS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore corrupted storage
    }
    return [];
  });
  const [forwardPredictions, setForwardPredictions] = useState<ForwardPredictionRecord[]>(() => {
    try {
      const saved = localStorage.getItem(FORWARD_PREDICTIONS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore corrupted storage
    }
    return [];
  });
  const [isSimulatingTrade, setIsSimulatingTrade] = useState<boolean>(false);

  // Market discovery state
  const [symbols, setSymbols] = useState<DerivSymbol[]>([]);
  const [selectedSymbol, setSelectedSymbol] = useState<DerivSymbol | null>(null);
  const [availableContracts, setAvailableContracts] = useState<DerivContract[]>([]);
  const [isLoadingSymbols, setIsLoadingSymbols] = useState<boolean>(true);
  const [isLoadingContracts, setIsLoadingContracts] = useState<boolean>(false);

  // Strategy and Parameters state
  const [selectedStrategy, setSelectedStrategy] = useState<StrategyPairKey>('EVEN_ODD');
  const [parameters, setParameters] = useState<StrategyParameters>({
    targetDigit: 5,
    barrierDigit: 5,
    sampleSizeTarget: 500,
    evidenceStrictness: 'STANDARD',
    stake: 1.0,
    durationTicks: 1,
    currency: 'USD',
    consecutiveLossLimit: 3,
    cooldownTicks: 10,
    maxDailyLoss: 15.0,
    maxExposure: 5.0,
    maxSessionTrades: 50,
    minExpectedValue: 0.015,
    minPayoutTarget: 1.5,
    compareDurations: [1, 3, 5],
    switchingThresholdEV: 0.015,
    reactivatedStrategies: {},
  });

  // Analysis Session state
  const [analysisStatus, setAnalysisStatus] = useState<AnalysisStatus>('IDLE');
  const [isStarting, setIsStarting] = useState<boolean>(false);
  const [predictionResult, setPredictionResult] = useState<PredictionResult | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState<boolean>(false);

  // Best Opportunity Scanner lifecycle state
  const [highValueReport, setHighValueReport] = useState<HighValueScanReport | null>(null);
  const [isHighValueScanning, setIsHighValueScanning] = useState<boolean>(false);
  const [scannerStatus, setScannerStatus] = useState<ScannerStatus>('IDLE');
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [isLastResultHistorical, setIsLastResultHistorical] = useState<boolean>(false);
  const [highValueProgress, setHighValueProgress] = useState<ScannerProgressState>({
    current: 0,
    total: 10,
    combosAnalyzed: 0,
    totalCombos: 70,
    symbolName: '',
    strategyLabel: '',
    phaseMessage: 'Scanner is stopped. Press START SCANNING for continuous live market intelligence.',
  });
  const scanAbortControllerRef = useRef<AbortController | null>(null);
  const scanRunIdRef = useRef<number>(0);
  const isScanActiveRef = useRef<boolean>(false);
  const scannerStatusRef = useRef<ScannerStatus>(scannerStatus);
  scannerStatusRef.current = scannerStatus;
  const liveScannerSessionRef = useRef<LiveMarketScannerSession>(new LiveMarketScannerSession());

  // Market data streaming state
  const [latestTick, setLatestTick] = useState<DerivTick | null>(null);
  const [prevPrice, setPrevPrice] = useState<number | null>(null);
  const [accumulatedTicks, setAccumulatedTicks] = useState<DerivTick[]>([]);
  const [totalTicksReceived, setTotalTicksReceived] = useState<number>(0);

  // References to keep latest callbacks in tick listener without stale closures
  const analysisStatusRef = useRef(analysisStatus);
  analysisStatusRef.current = analysisStatus;

  const selectedStrategyRef = useRef(selectedStrategy);
  selectedStrategyRef.current = selectedStrategy;

  const selectedSymbolRef = useRef(selectedSymbol);
  selectedSymbolRef.current = selectedSymbol;

  const parametersRef = useRef(parameters);
  parametersRef.current = parameters;

  const accumulatedTicksRef = useRef(accumulatedTicks);
  accumulatedTicksRef.current = accumulatedTicks;

  const predictionResultRef = useRef(predictionResult);
  predictionResultRef.current = predictionResult;

  const demoContractsRef = useRef(demoContracts);
  demoContractsRef.current = demoContracts;

  const forwardPredictionsRef = useRef(forwardPredictions);
  forwardPredictionsRef.current = forwardPredictions;

  const latestTickRef = useRef<DerivTick | null>(latestTick);
  latestTickRef.current = latestTick;

  const lastForwardSignatureRef = useRef<string | null>(null);
  const analysisAbortControllerRef = useRef<AbortController | null>(null);

  const quotedProposalsRef = useRef<Record<string, ProposalContractDetails>>({});
  const quotedProposalsFetchedAtRef = useRef<number>(0);
  const liveQuoteRefreshInFlightRef = useRef<boolean>(false);
  const lastLiveQuoteRefreshAtRef = useRef<number>(0);
  const contractBarrierInfoRef = useRef<{
    higherLowerBarrier?: string;
    touchBarrier?: string;
    rangeHighBarrier?: string;
    rangeLowBarrier?: string;
  }>({});

  useEffect(() => {
    try {
      localStorage.setItem(DEMO_CONTRACTS_STORAGE_KEY, JSON.stringify(demoContracts));
    } catch {
      // ignore quota errors
    }
  }, [demoContracts]);

  useEffect(() => {
    try {
      localStorage.setItem(FORWARD_PREDICTIONS_STORAGE_KEY, JSON.stringify(forwardPredictions));
    } catch {
      // ignore quota errors
    }
  }, [forwardPredictions]);

  // Session ID to discard stale async tick fetches or race conditions
  const currentSessionIdRef = useRef<number>(0);

  // Automatically record every validated prediction before subsequent live ticks settle it
  const maybeRecordForwardPrediction = useCallback(
    (res: PredictionResult, tick: DerivTick | null) => {
      const rec = res.authoritativeRecommendation;
      if (
        !rec ||
        rec.model_status !== 'VALIDATED' ||
        res.status !== 'ACTIVE' ||
        res.riskGuardianState?.isSuspended
      ) {
        return;
      }

      const fallbackTick =
        accumulatedTicksRef.current.length > 0
          ? accumulatedTicksRef.current[accumulatedTicksRef.current.length - 1]
          : null;
      const entryTick =
        tick && tick.symbol === rec.market_symbol
          ? tick
          : fallbackTick && fallbackTick.symbol === rec.market_symbol
          ? fallbackTick
          : null;
      if (!entryTick) return;

      const signature = `${rec.market_symbol}|${rec.contract_type}|${rec.prediction_value}`;
      if (lastForwardSignatureRef.current === signature) {
        return;
      }

      const hasActiveDuplicate = forwardPredictionsRef.current.some(
        (f) =>
          f.marketSymbol === rec.market_symbol &&
          f.contractType === rec.contract_type &&
          f.predictionValue === rec.prediction_value &&
          (f.status === 'PENDING' || f.entryEpoch === entryTick.epoch)
      );
      if (hasActiveDuplicate) {
        return;
      }

      const pipSize = normalizePipSize(
        entryTick.pip_size ?? selectedSymbolRef.current?.pip ?? 2
      );
      const durUnit: 't' | 's' | 'm' =
        rec.duration_unit === 'ticks'
          ? 't'
          : rec.duration_unit === 'minutes'
          ? 'm'
          : 's';
      const ticksForSettlement =
        durUnit === 'm'
          ? rec.market_symbol.startsWith('1HZ')
            ? (rec.duration_value || 2) * 60
            : (rec.duration_value || 2) * 30
          : rec.duration_value || 1;

      const barrier = rec.barrier !== null ? rec.barrier : rec.target_digit;
      const entryDigit = extractLastDigit(
        entryTick.display_quote ?? entryTick.quote,
        pipSize
      );

      const newRecord: ForwardPredictionRecord = {
        id: `fwd-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        marketSymbol: rec.market_symbol,
        marketName: rec.market_name,
        strategyKey: res.strategyKey,
        contractType: rec.contract_type,
        recommendedDirection: rec.recommended_direction,
        predictionValue: rec.prediction_value,
        predictedDigit: rec.target_digit ?? null,
        barrier,
        barrierString: rec.barrier_string,
        barrier2String: rec.barrier2_string,
        durationTicks: rec.duration_value || 1,
        durationUnit: durUnit,
        ticksRemaining: ticksForSettlement,
        estimatedProbability: rec.estimated_probability,
        breakEvenProbability: rec.break_even_probability,
        expectedValue: rec.payout_metrics.expectedValue,
        stake: rec.stake || 1.0,
        payout: rec.expected_payout,
        entryPrice: entryTick.quote,
        entryDigit,
        entryEpoch: entryTick.epoch,
        pipSize,
        status: 'PENDING',
        profit: 0,
        createdAt: Date.now(),
      };

      lastForwardSignatureRef.current = signature;
      setForwardPredictions((prev) => [newRecord, ...prev].slice(0, 500));
    },
    []
  );

  // Derive supported strategies for current selected market
  const supportedStrategies = useMemo(() => {
    return getSupportedStrategies(availableContracts);
  }, [availableContracts]);

  // Current strategy config object
  const currentStrategyConfig = useMemo(() => {
    return STRATEGY_PAIRS.find((s) => s.key === selectedStrategy) ?? STRATEGY_PAIRS[0];
  }, [selectedStrategy]);

  // Load contracts for a specific market symbol
  const loadContractsForSymbol = useCallback(
    async (symbolCode: string, preserveStrategy?: StrategyPairKey) => {
      setIsLoadingContracts(true);
      try {
        derivService.setSelectedSymbol(symbolCode);
        const data = await derivService.getContractsFor(symbolCode);
        setAvailableContracts(data.available || []);

        // If current strategy is not supported by new market, auto-select first supported (unless preserved & supported)
        const newSupported = getSupportedStrategies(data.available || []);
        const targetStrategy = preserveStrategy ?? selectedStrategyRef.current;
        if (newSupported.size > 0 && !newSupported.has(targetStrategy)) {
          const firstSupported = Array.from(newSupported)[0];
          setSelectedStrategy(firstSupported);
        }
      } catch (err) {
        console.error('Failed to load contracts for', symbolCode, err);
        setApiError({
          code: 'CONTRACTS_FETCH_FAILED',
          message: err instanceof Error ? err.message : 'Failed to query contracts for market',
        });
      } finally {
        setIsLoadingContracts(false);
      }
    },
    []
  );

  // Fetch all active symbols from official API
  const fetchActiveSymbols = useCallback(async () => {
    setIsLoadingSymbols(true);
    try {
      const activeSymbols = await derivService.getActiveSymbols();
      const sorted = [...activeSymbols].sort((a, b) => {
        // Prioritize Synthetic / Derived continuous volatility indices
        const aIsSyn = a.market === 'synthetic_index' || a.market_display_name === 'Derived';
        const bIsSyn = b.market === 'synthetic_index' || b.market_display_name === 'Derived';
        if (aIsSyn && !bIsSyn) return -1;
        if (!aIsSyn && bIsSyn) return 1;
        return a.display_name.localeCompare(b.display_name);
      });

      setSymbols(sorted);

      // Default selection: find Volatility 100 Index or first available market
      if (!selectedSymbolRef.current && sorted.length > 0) {
        const defaultMarket =
          sorted.find((s) => s.symbol === 'R_100') ||
          sorted.find((s) => s.symbol === '1HZ100V') ||
          sorted[0];

        setSelectedSymbol(defaultMarket);
        derivService.setSelectedSymbol(defaultMarket.symbol);
        loadContractsForSymbol(defaultMarket.symbol);
      }
    } catch (err) {
      console.error('Failed to load active symbols:', err);
      setApiError({
        code: 'SYMBOLS_FETCH_FAILED',
        message: err instanceof Error ? err.message : 'Failed to load active markets from Deriv',
      });
    } finally {
      setIsLoadingSymbols(false);
    }
  }, [loadContractsForSymbol]);

  // WebSocket lifecycle setup
  useEffect(() => {
    const unsubDiagnostics = derivService.onDiagnostics((diag) => {
      setDiagnostics(diag);
      // Auto-open diagnostics panel if a failure occurs
      if (diag.failureCause !== 'NONE' || diag.connectionState === 'DISCONNECTED') {
        setShowDiagnostics(true);
      }
    });

    const unsubStatus = derivService.onStatusChange((status) => {
      setConnectionStatus(status);
      if (status === 'CONNECTED') {
        // Automatically fetch active symbols once WebSocket is open
        fetchActiveSymbols();
      } else if (status === 'DISCONNECTED') {
        // Immediately halt active prediction generation on WebSocket disconnect
        if (
          analysisStatusRef.current === 'FETCHING_HISTORY' ||
          analysisStatusRef.current === 'ANALYZING' ||
          analysisStatusRef.current === 'LIVE_UPDATING'
        ) {
          if (analysisAbortControllerRef.current) {
            analysisAbortControllerRef.current.abort();
            analysisAbortControllerRef.current = null;
          }
          currentSessionIdRef.current++;
          liveQuoteRefreshInFlightRef.current = false;
          setIsStarting(false);
          setAnalysisStatus('STOPPED');
          setPredictionResult(null);
          void derivService.unsubscribeTicks();
          setApiError({
            code: 'WS_DISCONNECTED',
            message:
              'Live Deriv WebSocket disconnected. Prediction generation halted immediately to prevent stale or cached signals.',
          });
        }
      }
    });

    const unsubError = derivService.onError((err) => {
      if (err) setApiError(err);
    });

    const unsubPing = derivService.onPing((latency) => {
      setPingLatency(latency);
    });

    const unsubStream = derivService.onSubscriptionStatusChange((streamStatus) => {
      setTickStreamStatus(streamStatus);
    });

    const unsubTick = derivService.addTickListener((tick) => {
      const isMainSelectedTick =
        !selectedSymbolRef.current || tick.symbol === selectedSymbolRef.current.symbol;
      const isStopped = analysisStatusRef.current === 'STOPPED';

      // Keep main LiveTicker bound strictly to the user-selected market unless stopped
      if (isMainSelectedTick && !isStopped) {
        setLatestTick((prev) => {
          if (prev && prev.symbol === tick.symbol) {
            setPrevPrice(prev.quote);
          }
          return tick;
        });
        setTotalTicksReceived((c) => c + 1);
      }

      const pipSizeForTick = normalizePipSize(
        tick.pip_size ?? selectedSymbolRef.current?.pip ?? 2
      );
      const exitDigitForTick = extractLastDigit(
        tick.display_quote ?? tick.quote,
        pipSizeForTick
      );

      // Settle any pending demo contracts strictly on genuine incoming ticks
      setDemoContracts((prevList) => {
        if (!prevList.some((c) => c.status === 'PENDING')) return prevList;
        return prevList.map((contract) => {
          if (contract.status !== 'PENDING') return contract;
          if (contract.marketSymbol !== tick.symbol) return contract;

          const remaining = contract.ticksRemaining - 1;
          const outcome = computeContractSettlementOutcome({
            contractType: contract.contractType,
            recommendedDirection: contract.recommendedDirection,
            barrier: contract.targetOrBarrier,
            barrierString: contract.barrierString,
            entryPrice: contract.entryPrice,
            exitQuote: tick.quote,
            exitDigit: exitDigitForTick,
            remaining,
          });

          if (!outcome.settled) {
            return { ...contract, ticksRemaining: remaining };
          }

          const profit = outcome.won
            ? Math.round((contract.payout - contract.stake) * 100) / 100
            : -contract.stake;

          return {
            ...contract,
            ticksRemaining: 0,
            exitPrice: tick.quote,
            exitEpoch: tick.epoch,
            exitLastDigit: exitDigitForTick,
            status: outcome.won ? 'WON' : 'LOST',
            profit,
            settledAt: Date.now(),
          };
        });
      });

      // Settle pending forward predictions strictly on subsequent genuine incoming live ticks
      setForwardPredictions((prevList) => {
        if (!prevList.some((f) => f.status === 'PENDING')) return prevList;
        return prevList.map((fwd) => {
          if (fwd.status !== 'PENDING') return fwd;
          if (fwd.marketSymbol !== tick.symbol) return fwd;
          if (tick.epoch <= fwd.entryEpoch) return fwd;

          const remaining = fwd.ticksRemaining - 1;
          const outcome = computeContractSettlementOutcome({
            contractType: fwd.contractType,
            recommendedDirection: fwd.recommendedDirection,
            barrier: fwd.barrier,
            barrierString: fwd.barrierString,
            entryPrice: fwd.entryPrice,
            exitQuote: tick.quote,
            exitDigit: exitDigitForTick,
            remaining,
          });

          if (!outcome.settled) {
            return { ...fwd, ticksRemaining: remaining };
          }

          const profit = outcome.won
            ? Math.round((fwd.payout - fwd.stake) * 100) / 100
            : -fwd.stake;

          return {
            ...fwd,
            ticksRemaining: 0,
            exitPrice: tick.quote,
            exitDigit: exitDigitForTick,
            exitEpoch: tick.epoch,
            status: outcome.won ? 'WON' : 'LOST',
            profit,
            settledAt: Date.now(),
          };
        });
      });

      // If active analysis session is running (and NOT stopped), incorporate live tick
      if (
        !isStopped &&
        (analysisStatusRef.current === 'LIVE_UPDATING' || analysisStatusRef.current === 'ANALYZING') &&
        tick.symbol === selectedSymbolRef.current?.symbol
      ) {
        const currentTicks = accumulatedTicksRef.current;
        const maxBuffer = Math.max(1000, parametersRef.current.sampleSizeTarget * 2);
        const updated = [...currentTicks, tick].slice(-maxBuffer);
        setAccumulatedTicks(updated);

        // Enforce 45s TTL on cached live proposal quotes
        const now = Date.now();
        if (
          Object.keys(quotedProposalsRef.current).length > 0 &&
          now - quotedProposalsFetchedAtRef.current > 45000
        ) {
          quotedProposalsRef.current = {};
        }

        // Refresh prediction analysis with genuine incoming data, live quoted payouts & latest risk guardian
        const prices = updated.map((t) => t.quote);
        const tickEpochs = updated.map((t) => t.epoch);
        const riskState = evaluateRiskGuardian(
          demoContractsRef.current,
          parametersRef.current,
          tick.symbol,
          tickEpochs
        );
        let result = runMarketAnalysis(
          selectedStrategyRef.current,
          tick.symbol,
          prices,
          pipSizeForTick,
          parametersRef.current,
          selectedSymbolRef.current,
          {
            quotedProposals: quotedProposalsRef.current,
            riskGuardianState: riskState,
            contractBarrierInfo: contractBarrierInfoRef.current,
            fullPrices: prices,
          }
        );

        let needsFreshProposal = false;
        if (result.authoritativeRecommendation) {
          const prevRec = predictionResultRef.current?.authoritativeRecommendation;
          const prevProp = prevRec?.proposal_details;
          const isPrevPropFresh =
            Boolean(prevProp?.isVerified) &&
            Boolean(prevProp?.payout) &&
            now - (prevProp?.verifiedAt ?? 0) < 45000;

          if (
            isPrevPropFresh &&
            prevRec &&
            prevProp &&
            prevRec.market_symbol === result.authoritativeRecommendation.market_symbol &&
            prevRec.contract_type === result.authoritativeRecommendation.contract_type &&
            prevRec.prediction_value === result.authoritativeRecommendation.prediction_value
          ) {
            const enrichedRec = enrichRecommendationWithProposal(
              result.authoritativeRecommendation,
              {
                success: true,
                proposal: {
                  ask_price: prevProp.askPrice ?? result.authoritativeRecommendation.stake,
                  date_expiry: prevProp.expiryTime ?? Math.floor(now / 1000) + 10,
                  date_start: Math.floor(now / 1000),
                  display_value: String(prevProp.askPrice ?? result.authoritativeRecommendation.stake),
                  id: prevProp.proposalId ?? '',
                  longcode: prevProp.longcode ?? '',
                  payout: prevProp.payout!,
                  spot: prevProp.spot ?? tick.quote,
                  spot_time: prevProp.spotTime ?? tick.epoch,
                },
              }
            );
            result = syncPredictionWithProposal(result, enrichedRec);
          } else if (result.authoritativeRecommendation.model_status === 'VALIDATED') {
            needsFreshProposal = true;
          }
        }
        setPredictionResult(result);
        maybeRecordForwardPrediction(result, tick);

        // Throttled non-blocking live proposal verification when a signal switches or quote expires
        if (
          needsFreshProposal &&
          result.authoritativeRecommendation &&
          !liveQuoteRefreshInFlightRef.current &&
          now - lastLiveQuoteRefreshAtRef.current >= 5000
        ) {
          liveQuoteRefreshInFlightRef.current = true;
          lastLiveQuoteRefreshAtRef.current = now;
          const capturedSessionId = currentSessionIdRef.current;
          const rec = result.authoritativeRecommendation;
          const barrierParam =
            rec.barrier_string !== undefined
              ? rec.barrier_string
              : rec.barrier !== null
              ? rec.barrier
              : rec.target_digit !== null
              ? rec.target_digit
              : undefined;
          const durUnit: 't' | 'm' | 's' =
            rec.duration_unit === 'ticks'
              ? 't'
              : rec.duration_unit === 'minutes'
              ? 'm'
              : 's';

          void derivService
            .getContractProposalValidated(
              {
                symbol: rec.market_symbol,
                contract_type: rec.contract_type,
                amount: rec.stake || 1,
                duration: rec.duration_value || 1,
                duration_unit: durUnit,
                currency: parametersRef.current.currency ?? 'USD',
                barrier: barrierParam,
                barrier2: rec.barrier2_string,
              },
              analysisAbortControllerRef.current?.signal
            )
            .then((propRes) => {
              if (
                currentSessionIdRef.current !== capturedSessionId ||
                analysisStatusRef.current === 'STOPPED'
              ) {
                return;
              }
              if (propRes.success && propRes.proposal) {
                quotedProposalsFetchedAtRef.current = Date.now();
              }
              setPredictionResult((prev) => {
                if (!prev?.authoritativeRecommendation) return prev;
                const curRec = prev.authoritativeRecommendation;
                if (
                  curRec.market_symbol !== rec.market_symbol ||
                  curRec.contract_type !== rec.contract_type ||
                  curRec.prediction_value !== rec.prediction_value
                ) {
                  return prev;
                }
                const enrichedRec = enrichRecommendationWithProposal(curRec, propRes);
                const nextResult = syncPredictionWithProposal(prev, enrichedRec);
                maybeRecordForwardPrediction(nextResult, tick);
                return nextResult;
              });
            })
            .catch(() => {
              // Ignore aborted / transient live proposal lookup error
            })
            .finally(() => {
              liveQuoteRefreshInFlightRef.current = false;
            });
        }
      }
    });

    const unsubScannerTick = derivService.addScannerTickListener((tick) => {
      if (scannerStatusRef.current !== 'LIVE_MONITORING') return;
      const riskState = evaluateRiskGuardian(
        demoContractsRef.current,
        parametersRef.current,
        tick.symbol,
        liveScannerSessionRef.current.getMarketBuffer(tick.symbol)?.times
      );
      void liveScannerSessionRef.current
        .ingestLiveTick({
          tick,
          params: parametersRef.current,
          riskGuardianState: riskState,
          proposalService: derivService,
          signal: scanAbortControllerRef.current?.signal,
        })
        .then((updatedReport) => {
          if (updatedReport && scannerStatusRef.current === 'LIVE_MONITORING') {
            setHighValueReport(updatedReport);
            setIsLastResultHistorical(false);
          }
        })
        .catch(() => {
          // Ignore aborted / transient tick evaluation error
        });
    });

    // Single connection entrypoint
    derivService.connect();

    return () => {
      analysisAbortControllerRef.current?.abort();
      unsubDiagnostics();
      unsubStatus();
      unsubError();
      unsubPing();
      unsubStream();
      unsubTick();
      unsubScannerTick();
      derivService.disconnect();
    };
  }, [fetchActiveSymbols, maybeRecordForwardPrediction]);

  // Immediately reflect newly settled demo contracts / suspensions inside active live scanner monitoring
  useEffect(() => {
    if (scannerStatusRef.current !== 'LIVE_MONITORING') return;
    const activeSym = selectedSymbolRef.current?.symbol ?? 'R_100';
    const riskState = evaluateRiskGuardian(
      demoContracts,
      parametersRef.current,
      activeSym,
      liveScannerSessionRef.current.getMarketBuffer(activeSym)?.times
    );
    const updated = liveScannerSessionRef.current.reevaluateAllMarkets(
      parametersRef.current,
      riskState
    );
    if (updated) {
      setHighValueReport(updated);
    }
  }, [demoContracts]);

  // Handle market selection change: Invalidate previous results immediately
  const handleSelectMarket = (symbol: DerivSymbol, preserveStrategy?: StrategyPairKey) => {
    analysisAbortControllerRef.current?.abort();
    analysisAbortControllerRef.current = null;
    currentSessionIdRef.current++;
    liveQuoteRefreshInFlightRef.current = false;
    lastForwardSignatureRef.current = null;
    derivService.unsubscribeTicks();
    quotedProposalsRef.current = {};
    quotedProposalsFetchedAtRef.current = 0;

    setAnalysisStatus('IDLE');
    setIsStarting(false);
    setPredictionResult(null);
    setAccumulatedTicks([]);
    contractBarrierInfoRef.current = {};
    setSelectedSymbol(symbol);
    selectedSymbolRef.current = symbol;
    if (preserveStrategy) {
      setSelectedStrategy(preserveStrategy);
      selectedStrategyRef.current = preserveStrategy;
    }
    derivService.setSelectedSymbol(symbol.symbol);
    loadContractsForSymbol(symbol.symbol, preserveStrategy);
  };

  // Handle strategy selection change: Invalidate previous results immediately
  const handleSelectStrategy = (stratKey: StrategyPairKey) => {
    analysisAbortControllerRef.current?.abort();
    analysisAbortControllerRef.current = null;
    currentSessionIdRef.current++;
    liveQuoteRefreshInFlightRef.current = false;
    lastForwardSignatureRef.current = null;
    derivService.unsubscribeTicks();
    quotedProposalsRef.current = {};
    quotedProposalsFetchedAtRef.current = 0;

    setSelectedStrategy(stratKey);
    setPredictionResult(null);
    setAccumulatedTicks([]);
    setAnalysisStatus('IDLE');
    setIsStarting(false);
  };

  // Shared helper: Fetch live Deriv proposal batch & contract barriers for any active strategy
  const fetchLiveStrategyQuotes = useCallback(
    async (
      symbolCode: string,
      strategyKey: StrategyPairKey,
      prelimResult: PredictionResult,
      paramsToUse: StrategyParameters,
      signal?: AbortSignal
    ) => {
      const stake = Math.max(0.35, paramsToUse.stake ?? 1.0);
      const currency = paramsToUse.currency ?? 'USD';
      const dur = Math.max(1, paramsToUse.durationTicks ?? 1);

      let barrierInfo = contractBarrierInfoRef.current;
      try {
        const cf = await derivService.getContractsForCached(symbolCode, 60000, { signal });
        const sup = parseContractSupport(cf.available);
        barrierInfo = {
          higherLowerBarrier: sup.higherLowerBarrier,
          touchBarrier: sup.touchBarrier,
          rangeHighBarrier: sup.rangeHighBarrier,
          rangeLowBarrier: sup.rangeLowBarrier,
        };
        contractBarrierInfoRef.current = barrierInfo;
      } catch (err) {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          throw err;
        }
        // Fallback to cached/empty barrier info
      }

      let quotes: Record<string, ProposalContractDetails> = {};
      if (strategyKey === 'OVER_UNDER' && prelimResult.rankedOverUnderRows?.length) {
        const topRows = prelimResult.rankedOverUnderRows.slice(0, 6);
        const candidates: Array<{ contractType: 'DIGITOVER' | 'DIGITUNDER'; barrier: number }> = [];
        const seen = new Set<string>();
        for (const row of topRows) {
          const k = `${row.contractType}_${row.barrier}`;
          if (!seen.has(k)) {
            seen.add(k);
            candidates.push({ contractType: row.contractType, barrier: row.barrier });
          }
        }
        if (paramsToUse.barrierDigit <= 8 && !seen.has(`DIGITOVER_${paramsToUse.barrierDigit}`)) {
          candidates.push({ contractType: 'DIGITOVER', barrier: paramsToUse.barrierDigit });
        }
        if (paramsToUse.barrierDigit >= 1 && !seen.has(`DIGITUNDER_${paramsToUse.barrierDigit}`)) {
          candidates.push({ contractType: 'DIGITUNDER', barrier: paramsToUse.barrierDigit });
        }
        quotes = await derivService.getOverUnderProposalQuotes(
          {
            symbol: symbolCode,
            candidates,
            amount: stake,
            duration: dur,
            duration_unit: 't',
            currency,
          },
          signal
        );
      } else if (strategyKey === 'MATCHES_DIFFERS' && prelimResult.matchesRows?.length) {
        const candidates: Array<{ contractType: 'DIGITMATCH' | 'DIGITDIFF'; barrier: number }> = [];
        const seen = new Set<string>();
        const addCand = (contractType: 'DIGITMATCH' | 'DIGITDIFF', barrier: number) => {
          const k = `${contractType}_${barrier}`;
          if (!seen.has(k)) {
            seen.add(k);
            candidates.push({ contractType, barrier });
          }
        };
        for (const row of prelimResult.matchesRows.slice(0, 5)) {
          addCand('DIGITMATCH', row.digit);
        }
        if (
          prelimResult.recommendedDiffersTarget !== null &&
          prelimResult.recommendedDiffersTarget !== undefined
        ) {
          addCand('DIGITDIFF', prelimResult.recommendedDiffersTarget);
        }
        for (const row of prelimResult.matchesRows.slice(-2)) {
          addCand('DIGITDIFF', row.digit);
        }
        quotes = await derivService.getMatchesDiffersProposalQuotes(
          {
            symbol: symbolCode,
            candidates,
            amount: stake,
            duration: dur,
            duration_unit: 't',
            currency,
          },
          signal
        );
      } else if (strategyKey === 'EVEN_ODD') {
        quotes = await derivService.getProposalBatch(
          {
            symbol: symbolCode,
            requests: [
              { key: 'DIGITEVEN', contractType: 'DIGITEVEN', duration: dur, durationUnit: 't' },
              { key: 'DIGITODD', contractType: 'DIGITODD', duration: dur, durationUnit: 't' },
            ],
            amount: stake,
            currency,
          },
          { signal }
        );
      } else if (strategyKey === 'RISE_FALL') {
        quotes = await derivService.getProposalBatch(
          {
            symbol: symbolCode,
            requests: [
              { key: `CALL_${dur}t`, contractType: 'CALL', duration: dur, durationUnit: 't' },
              { key: `PUT_${dur}t`, contractType: 'PUT', duration: dur, durationUnit: 't' },
            ],
            amount: stake,
            currency,
          },
          { signal }
        );
      } else if (strategyKey === 'HIGHER_LOWER' && barrierInfo.higherLowerBarrier) {
        const hlDur = Math.max(5, dur);
        const absOff = barrierInfo.higherLowerBarrier.replace('+', '').replace('-', '');
        quotes = await derivService.getProposalBatch(
          {
            symbol: symbolCode,
            requests: [
              {
                key: `HIGHER_+${absOff}_${hlDur}t`,
                contractType: 'HIGHER',
                barrier: `+${absOff}`,
                duration: hlDur,
                durationUnit: 't',
              },
              {
                key: `LOWER_-${absOff}_${hlDur}t`,
                contractType: 'LOWER',
                barrier: `-${absOff}`,
                duration: hlDur,
                durationUnit: 't',
              },
            ],
            amount: stake,
            currency,
          },
          { signal }
        );
      } else if (strategyKey === 'TOUCH_NOTOUCH' && barrierInfo.touchBarrier) {
        const tnDur = Math.max(5, dur);
        quotes = await derivService.getProposalBatch(
          {
            symbol: symbolCode,
            requests: [
              {
                key: `ONETOUCH_${barrierInfo.touchBarrier}_${tnDur}t`,
                contractType: 'ONETOUCH',
                barrier: barrierInfo.touchBarrier,
                duration: tnDur,
                durationUnit: 't',
              },
              {
                key: `NOTOUCH_${barrierInfo.touchBarrier}_${tnDur}t`,
                contractType: 'NOTOUCH',
                barrier: barrierInfo.touchBarrier,
                duration: tnDur,
                durationUnit: 't',
              },
            ],
            amount: stake,
            currency,
          },
          { signal }
        );
      } else if (
        strategyKey === 'ENDS_IN_OUT' &&
        barrierInfo.rangeHighBarrier &&
        barrierInfo.rangeLowBarrier
      ) {
        quotes = await derivService.getProposalBatch(
          {
            symbol: symbolCode,
            requests: [
              {
                key: 'EXPIRYRANGE_2m',
                contractType: 'EXPIRYRANGE',
                barrier: barrierInfo.rangeHighBarrier,
                barrier2: barrierInfo.rangeLowBarrier,
                duration: 2,
                durationUnit: 'm',
              },
              {
                key: 'EXPIRYMISS_2m',
                contractType: 'EXPIRYMISS',
                barrier: barrierInfo.rangeHighBarrier,
                barrier2: barrierInfo.rangeLowBarrier,
                duration: 2,
                durationUnit: 'm',
              },
            ],
            amount: stake,
            currency,
          },
          { signal }
        );
      }

      return { quotes, barrierInfo };
    },
    []
  );

  // Stop Best Opportunity Scanner immediately: unsubscribe multi-market tick streams,
  // cancel pending requests, and preserve last completed result clearly labeled stale/historical
  const handleStopHighValueScan = useCallback(() => {
    scanRunIdRef.current++;
    if (scanAbortControllerRef.current) {
      scanAbortControllerRef.current.abort();
      scanAbortControllerRef.current = null;
    }
    void derivService.unsubscribeScannerTicks();
    isScanActiveRef.current = false;
    setIsHighValueScanning(false);
    setScannerStatus('IDLE');
    scannerStatusRef.current = 'IDLE';
    setScannerError(null);
    setHighValueReport((prev) => {
      if (!prev) return prev;
      setIsLastResultHistorical(true);
      return {
        ...prev,
        isHistorical: true,
        isLiveMonitoring: false,
      };
    });
    setHighValueProgress((prev) => ({
      ...prev,
      phaseMessage:
        'Scanner stopped by user. Multi-market tick stream closed; displayed signal is historical/potentially stale.',
    }));
  }, []);

  // Run fresh live multi-market, multi-contract Best Opportunity Scan and enter continuous LIVE_MONITORING
  const handleRunHighValueScan = useCallback(
    async (overrideParams?: Partial<StrategyParameters>) => {
      if (isScanActiveRef.current || isHighValueScanning) return;

      // Cancel any prior monitoring controller before starting fresh scan/rescan
      if (scanAbortControllerRef.current) {
        scanAbortControllerRef.current.abort();
      }

      const mergedParams = overrideParams
        ? { ...parametersRef.current, ...overrideParams }
        : parametersRef.current;

      const controller = new AbortController();
      scanAbortControllerRef.current = controller;
      scanRunIdRef.current++;
      const thisRunId = scanRunIdRef.current;

      liveScannerSessionRef.current.reset();
      isScanActiveRef.current = true;
      setIsHighValueScanning(true);
      setScannerError(null);
      setScannerStatus('CONNECTING');
      scannerStatusRef.current = 'CONNECTING';
      if (highValueReport) {
        setIsLastResultHistorical(true);
      }
      setHighValueProgress({
        current: 0,
        total: 10,
        combosAnalyzed: 0,
        totalCombos: 70,
        symbolName: 'Deriv Live API',
        strategyLabel: 'Connecting',
        phaseMessage: 'Establishing live Deriv API connection & multi-market tick monitors...',
      });

      try {
        const activeSym = selectedSymbolRef.current?.symbol ?? 'R_100';
        const riskState = evaluateRiskGuardian(
          demoContractsRef.current,
          mergedParams,
          activeSym,
          liveScannerSessionRef.current.getMarketBuffer(activeSym)?.times
        );
        const freshReport = await scanHighValueOpportunities({
          service: derivService,
          symbols,
          params: mergedParams,
          riskGuardianState: riskState,
          signal: controller.signal,
          bypassCache: true,
          onStatusChange: (st, msg) => {
            if (scanRunIdRef.current !== thisRunId || controller.signal.aborted) return;
            setScannerStatus(st);
            scannerStatusRef.current = st;
            if (msg) {
              setHighValueProgress((prev) => ({ ...prev, phaseMessage: msg }));
            }
          },
          onProgress: (p) => {
            if (scanRunIdRef.current !== thisRunId || controller.signal.aborted) return;
            setHighValueProgress(p);
          },
          onMarketEvaluated: (snapshot) => {
            if (scanRunIdRef.current !== thisRunId || controller.signal.aborted) return;
            liveScannerSessionRef.current.seedMarketSnapshot(snapshot);
          },
        });

        if (scanRunIdRef.current !== thisRunId || controller.signal.aborted) {
          return;
        }

        const liveInitialReport = liveScannerSessionRef.current.initializeFromReport(
          {
            ...freshReport,
            suspendedStrategies: riskState.suspendedStrategies ?? [],
          },
          mergedParams.switchingThresholdEV ?? 0.015
        );

        setHighValueReport(liveInitialReport);
        setIsLastResultHistorical(false);

        const monitoredSymbols = liveScannerSessionRef.current.getMonitoredSymbols();
        setScannerStatus('LIVE_MONITORING');
        scannerStatusRef.current = 'LIVE_MONITORING';
        setHighValueProgress((prev) => ({
          ...prev,
          phaseMessage: `Live Monitoring Active across ${monitoredSymbols.length} volatility indices — evaluating incoming ticks & volatility regimes...`,
        }));

        // Start persistent multi-market tick streams without duplicating active symbols
        await derivService.subscribeScannerTicks(monitoredSymbols, controller.signal);
      } catch (err) {
        if (
          scanRunIdRef.current !== thisRunId ||
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          if (scanRunIdRef.current === thisRunId) {
            setScannerStatus('IDLE');
            scannerStatusRef.current = 'IDLE';
          }
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to complete live Deriv market & strategy scan.';
        setScannerError(message);
        setScannerStatus('ERROR');
        scannerStatusRef.current = 'ERROR';
        setHighValueProgress((prev) => ({ ...prev, phaseMessage: message }));
      } finally {
        if (scanRunIdRef.current === thisRunId) {
          isScanActiveRef.current = false;
          setIsHighValueScanning(false);
        }
      }
    },
    [highValueReport, isHighValueScanning, symbols]
  );

  // Reactivate a suspended (market, contractType) strategy for fresh statistical re-validation
  const handleReactivateSuspendedStrategy = useCallback((strategyKeyId: string) => {
    const updatedParams: StrategyParameters = {
      ...parametersRef.current,
      reactivatedStrategies: {
        ...(parametersRef.current.reactivatedStrategies ?? {}),
        [strategyKeyId]: Date.now(),
      },
    };
    parametersRef.current = updatedParams;
    setParameters(updatedParams);

    const activeSym = selectedSymbolRef.current?.symbol ?? 'R_100';
    const riskState = evaluateRiskGuardian(
      demoContractsRef.current,
      updatedParams,
      activeSym,
      liveScannerSessionRef.current.getMarketBuffer(activeSym)?.times
    );
    const updatedReport = liveScannerSessionRef.current.reevaluateAllMarkets(
      updatedParams,
      riskState
    );
    if (updatedReport) {
      setHighValueReport(updatedReport);
    } else {
      setHighValueReport((prev) =>
        prev ? { ...prev, suspendedStrategies: riskState.suspendedStrategies ?? [] } : prev
      );
    }
  }, []);

  // Apply a high-value candidate directly onto the main analyzer dashboard (exact symbol, contract, direction, barrier, duration)
  const handleApplyHighValueCandidate = (cand: HighValueOpportunityCandidate) => {
    const targetSymbol =
      symbols.find((s) => s.symbol === cand.marketSymbol) ??
      ({
        symbol: cand.marketSymbol,
        display_name: cand.marketName,
        market: 'synthetic_index',
        market_display_name: 'Derived Indices',
        submarket: 'random_index',
        submarket_display_name: 'Continuous Indices',
        exchange_is_open: 1,
        is_trading_suspended: 0,
        pip: 2,
      } as DerivSymbol);

    handleSelectMarket(targetSymbol, cand.strategyKey);

    const paramUpdates: Partial<StrategyParameters> = {
      stake: cand.stake,
    };
    if (cand.strategyKey === 'OVER_UNDER' && typeof cand.barrierOrTarget === 'number') {
      paramUpdates.barrierDigit = cand.barrierOrTarget;
    } else if (cand.strategyKey === 'MATCHES_DIFFERS' && typeof cand.barrierOrTarget === 'number') {
      paramUpdates.targetDigit = cand.barrierOrTarget;
    }
    if (cand.durationUnit === 't') {
      paramUpdates.durationTicks = cand.duration;
    }

    const nextParams: StrategyParameters = { ...parametersRef.current, ...paramUpdates };
    parametersRef.current = nextParams;
    setParameters(nextParams);

    // Immediately re-run live analysis on the main dashboard with the exact validated configuration
    if (derivService.getStatus() === 'CONNECTED') {
      void handleStartAnalysis({
        symbol: targetSymbol,
        strategy: cand.strategyKey,
        params: nextParams,
      });
    }
  };

  // Simulate a high-value candidate directly into the Actual Performance Ledger & subscribe ticks for settlement
  const handleSimulateHighValueCandidate = async (cand: HighValueOpportunityCandidate) => {
    const riskState = evaluateRiskGuardian(
      demoContractsRef.current,
      parametersRef.current,
      cand.marketSymbol,
      liveScannerSessionRef.current.getMarketBuffer(cand.marketSymbol)?.times ??
        accumulatedTicksRef.current.map((t) => t.epoch)
    );
    if (riskState.isSuspended) {
      setApiError({
        code: 'RISK_GUARDIAN_SUSPENDED',
        message: `Risk Guardian paused execution: ${riskState.suspensionReasons.join(' ')}`,
      });
      return;
    }

    setIsSimulatingTrade(true);
    try {
      let entryQuote = latestTick?.symbol === cand.marketSymbol ? latestTick.quote : 0;
      let entryEpoch = latestTick?.epoch ?? Math.floor(Date.now() / 1000);
      let pipSize = normalizePipSize(
        symbols.find((s) => s.symbol === cand.marketSymbol)?.pip ?? 2
      );

      if (!entryQuote || latestTick?.symbol !== cand.marketSymbol) {
        const hist = await derivService.getTicksHistory(cand.marketSymbol, 5);
        if (hist.prices.length > 0) {
          entryQuote = hist.prices[hist.prices.length - 1];
          entryEpoch = hist.times[hist.times.length - 1] ?? entryEpoch;
          pipSize = normalizePipSize(hist.pip_size);
        }
        await derivService.subscribeTicks(cand.marketSymbol);
      }

      const ticksForSettlement =
        cand.durationUnit === 'm'
          ? cand.marketSymbol.startsWith('1HZ')
            ? cand.duration * 60
            : cand.duration * 30
          : cand.duration;

      const numericBarrier =
        typeof cand.barrierOrTarget === 'number' ? cand.barrierOrTarget : null;
      const barrierString =
        typeof cand.barrierOrTarget === 'string' ? cand.barrierOrTarget : undefined;

      const newContract: SettledContract = {
        id: `demo-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        marketSymbol: cand.marketSymbol,
        marketName: cand.marketName,
        contractType: cand.contractType,
        recommendedDirection: cand.recommendedDirection,
        predictionValue: cand.predictionValue,
        targetOrBarrier: numericBarrier,
        barrierString,
        barrier2String: cand.barrier2,
        durationUnit: cand.durationUnit,
        entryPrice: entryQuote,
        entryEpoch,
        entryLastDigit: entryQuote ? extractLastDigit(entryQuote, pipSize) : undefined,
        pipSize,
        predictedDigit: cand.contractType === 'DIGITMATCH' ? numericBarrier : null,
        proposalBarrier: cand.proposalBarrier,
        barrierAccurate:
          cand.contractType === 'DIGITMATCH' && cand.proposalBarrier !== undefined
            ? cand.proposalBarrier === String(numericBarrier)
            : true,
        durationTicks: cand.duration,
        ticksRemaining: ticksForSettlement,
        stake: cand.stake,
        payout: cand.breakdown.actualPayout,
        estimatedProbability: cand.breakdown.estimatedWinProbPct,
        expectedValue: cand.breakdown.expectedNetValue,
        profit: 0,
        status: 'PENDING',
        createdAt: Date.now(),
      };

      setDemoContracts((prev) => [newContract, ...prev].slice(0, 250));
    } catch (err) {
      setApiError({
        code: 'SIMULATE_TRADE_FAILED',
        message: err instanceof Error ? err.message : 'Unable to start demo trade stream',
      });
    } finally {
      setTimeout(() => setIsSimulatingTrade(false), 400);
    }
  };

  // Handle parameters change (target digit, barrier, sample size, stake, duration, risk limits)
  const handleUpdateParameters = async (newParams: Partial<StrategyParameters>) => {
    const updated = { ...parameters, ...newParams };
    parametersRef.current = updated;
    setParameters(updated);

    const pricingChanged =
      newParams.stake !== undefined ||
      newParams.durationTicks !== undefined ||
      newParams.currency !== undefined;
    if (pricingChanged) {
      quotedProposalsRef.current = {};
      quotedProposalsFetchedAtRef.current = 0;
    }

    if (
      scannerStatusRef.current === 'LIVE_MONITORING' &&
      (newParams.switchingThresholdEV !== undefined ||
        newParams.minPayoutTarget !== undefined ||
        newParams.compareDurations !== undefined ||
        newParams.reactivatedStrategies !== undefined ||
        newParams.cooldownTicks !== undefined ||
        newParams.consecutiveLossLimit !== undefined)
    ) {
      const activeSym = selectedSymbolRef.current?.symbol ?? 'R_100';
      const riskState = evaluateRiskGuardian(
        demoContractsRef.current,
        updated,
        activeSym,
        liveScannerSessionRef.current.getMarketBuffer(activeSym)?.times
      );
      const refreshedReport = liveScannerSessionRef.current.reevaluateAllMarkets(updated, riskState);
      if (refreshedReport) {
        setHighValueReport(refreshedReport);
      }
    }

    if (
      (analysisStatus === 'LIVE_UPDATING' || analysisStatus === 'ANALYZING') &&
      selectedSymbol
    ) {
      const sessionSnapshot = currentSessionIdRef.current;
      let currentTicks = accumulatedTicks;

      if (
        newParams.sampleSizeTarget &&
        accumulatedTicks.length < newParams.sampleSizeTarget
      ) {
        try {
          const history = await derivService.getTicksHistory(
            selectedSymbol.symbol,
            Math.max(500, newParams.sampleSizeTarget),
            analysisAbortControllerRef.current?.signal
          );
          if (currentSessionIdRef.current !== sessionSnapshot) return;
          currentTicks = history.prices.map((price, idx) => ({
            quote: price,
            epoch: history.times[idx] ?? Math.floor(Date.now() / 1000) - (history.prices.length - idx),
            id: `hist-${idx}`,
            pip_size: history.pip_size,
            symbol: selectedSymbol.symbol,
          }));
          setAccumulatedTicks(currentTicks);
        } catch (e) {
          if (e instanceof DOMException && e.name === 'AbortError') return;
          console.warn('Could not expand tick history:', e);
        }
      }

      if (currentTicks.length > 0 && currentSessionIdRef.current === sessionSnapshot) {
        const prices = currentTicks.map((t) => t.quote);
        const tickEpochs = currentTicks.map((t) => t.epoch);
        const pipSize = normalizePipSize(latestTick?.pip_size ?? selectedSymbol.pip ?? 2);
        const riskState = evaluateRiskGuardian(
          demoContractsRef.current,
          updated,
          selectedSymbol.symbol,
          tickEpochs
        );
        let res = runMarketAnalysis(
          selectedStrategy,
          selectedSymbol.symbol,
          prices,
          pipSize,
          updated,
          selectedSymbol,
          {
            quotedProposals: quotedProposalsRef.current,
            riskGuardianState: riskState,
            contractBarrierInfo: contractBarrierInfoRef.current,
            fullPrices: prices,
          }
        );

        if (
          pricingChanged ||
          newParams.targetDigit !== undefined ||
          newParams.barrierDigit !== undefined
        ) {
          try {
            const { quotes, barrierInfo } = await fetchLiveStrategyQuotes(
              selectedSymbol.symbol,
              selectedStrategy,
              res,
              updated,
              analysisAbortControllerRef.current?.signal
            );
            if (currentSessionIdRef.current !== sessionSnapshot) return;
            quotedProposalsRef.current = quotes;
            quotedProposalsFetchedAtRef.current = Date.now();
            res = runMarketAnalysis(
              selectedStrategy,
              selectedSymbol.symbol,
              prices,
              pipSize,
              updated,
              selectedSymbol,
              {
                quotedProposals: quotes,
                riskGuardianState: riskState,
                contractBarrierInfo: barrierInfo,
                fullPrices: prices,
              }
            );
          } catch (qErr) {
            if (qErr instanceof DOMException && qErr.name === 'AbortError') return;
            console.warn('Could not refresh live proposal quotes:', qErr);
          }
        }

        setPredictionResult(res);
        maybeRecordForwardPrediction(res, currentTicks[currentTicks.length - 1] ?? null);
      }
    }
  };

  // START SCAN HANDLER - Clear state machine with AbortController, fresh history & proposal verification
  const handleStartAnalysis = async (override?: {
    symbol?: DerivSymbol;
    strategy?: StrategyPairKey;
    params?: StrategyParameters;
  }) => {
    const activeSymbol = override?.symbol ?? selectedSymbol;
    const activeStrategy = override?.strategy ?? selectedStrategy;
    const activeParams = override?.params ?? parameters;

    if (!activeSymbol || (!override?.strategy && !supportedStrategies.has(activeStrategy))) {
      return;
    }
    if (
      !override &&
      (analysisStatus === 'FETCHING_HISTORY' ||
        analysisStatus === 'ANALYZING' ||
        analysisStatus === 'LIVE_UPDATING' ||
        isStarting)
    ) {
      return;
    }

    if (analysisAbortControllerRef.current) {
      analysisAbortControllerRef.current.abort();
    }
    const controller = new AbortController();
    analysisAbortControllerRef.current = controller;

    setPredictionResult(null);
    setApiError(null);
    lastForwardSignatureRef.current = null;
    liveQuoteRefreshInFlightRef.current = false;
    quotedProposalsRef.current = {};
    quotedProposalsFetchedAtRef.current = 0;

    currentSessionIdRef.current++;
    const thisSessionId = currentSessionIdRef.current;

    const targetSymbol = activeSymbol.symbol;
    const targetStrategy = activeStrategy;
    const targetParams = { ...activeParams };

    setAnalysisStatus('FETCHING_HISTORY');
    setIsStarting(true);

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    try {
      await derivService.ensureConnected(10000, controller.signal);
      if (currentSessionIdRef.current !== thisSessionId || controller.signal.aborted) {
        return;
      }

      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error('Market tick retrieval timed out after 12s. Please retry.'));
        }, 12000);
      });

      const count = Math.max(500, targetParams.sampleSizeTarget);
      const history = await Promise.race([
        derivService.getTicksHistory(targetSymbol, count, controller.signal),
        timeoutPromise,
      ]);
      if (timeoutId) clearTimeout(timeoutId);

      if (currentSessionIdRef.current !== thisSessionId || controller.signal.aborted) {
        return;
      }

      const historicalTicks: DerivTick[] = history.prices.map((price, idx) => ({
        quote: price,
        epoch: history.times[idx] ?? Math.floor(Date.now() / 1000) - (history.prices.length - idx),
        id: `hist-${idx}`,
        pip_size: history.pip_size,
        symbol: targetSymbol,
      }));

      setAccumulatedTicks(historicalTicks);
      const lastHistTick =
        historicalTicks.length > 0 ? historicalTicks[historicalTicks.length - 1] : null;
      if (lastHistTick) {
        setLatestTick(lastHistTick);
        if (historicalTicks.length > 1) {
          setPrevPrice(historicalTicks[historicalTicks.length - 2].quote);
        }
      }

      setAnalysisStatus('ANALYZING');

      const prices = history.prices;
      const riskState = evaluateRiskGuardian(
        demoContractsRef.current,
        targetParams,
        targetSymbol,
        history.times
      );
      let initialResult = runMarketAnalysis(
        targetStrategy,
        targetSymbol,
        prices,
        history.pip_size,
        targetParams,
        activeSymbol,
        {
          quotedProposals: quotedProposalsRef.current,
          riskGuardianState: riskState,
          fullPrices: prices,
        }
      );

      if (currentSessionIdRef.current !== thisSessionId || controller.signal.aborted) {
        return;
      }

      // Fetch genuine multi-contract Deriv proposals & barriers for the active strategy
      try {
        const { quotes, barrierInfo } = await fetchLiveStrategyQuotes(
          targetSymbol,
          targetStrategy,
          initialResult,
          targetParams,
          controller.signal
        );
        if (currentSessionIdRef.current !== thisSessionId || controller.signal.aborted) {
          return;
        }
        quotedProposalsRef.current = quotes;
        quotedProposalsFetchedAtRef.current = Date.now();
        if (
          Object.keys(quotes).length > 0 ||
          barrierInfo.higherLowerBarrier ||
          barrierInfo.touchBarrier
        ) {
          initialResult = runMarketAnalysis(
            targetStrategy,
            targetSymbol,
            prices,
            history.pip_size,
            targetParams,
            activeSymbol,
            {
              quotedProposals: quotes,
              riskGuardianState: riskState,
              contractBarrierInfo: barrierInfo,
              fullPrices: prices,
            }
          );
        }
      } catch (quoteErr) {
        if (controller.signal.aborted || (quoteErr instanceof DOMException && quoteErr.name === 'AbortError')) {
          return;
        }
        console.warn('Strategy proposal batch warning:', quoteErr);
      }

      setPredictionResult(initialResult);

      // Verify official Deriv broker contract proposal pricing & availability for the selected contract
      let finalResult = initialResult;
      if (initialResult.authoritativeRecommendation) {
        try {
          const rec = initialResult.authoritativeRecommendation;
          const barrierParam =
            rec.barrier_string !== undefined
              ? rec.barrier_string
              : rec.barrier !== null
              ? rec.barrier
              : rec.target_digit !== null
              ? rec.target_digit
              : undefined;

          const propRes = await derivService.getContractProposalValidated(
            {
              symbol: rec.market_symbol,
              contract_type: rec.contract_type,
              amount: rec.stake || 1,
              duration: rec.duration_value || 1,
              duration_unit:
                rec.duration_unit === 'ticks'
                  ? 't'
                  : rec.duration_unit === 'minutes'
                  ? 'm'
                  : 's',
              currency: targetParams.currency ?? 'USD',
              barrier: barrierParam,
              barrier2: rec.barrier2_string,
            },
            controller.signal
          );

          if (currentSessionIdRef.current !== thisSessionId || controller.signal.aborted) {
            return;
          }
          if (propRes.success && propRes.proposal) {
            quotedProposalsFetchedAtRef.current = Date.now();
          }
          const enrichedRec = enrichRecommendationWithProposal(rec, propRes);
          finalResult = syncPredictionWithProposal(initialResult, enrichedRec);
          setPredictionResult(finalResult);
        } catch (propErr) {
          if (controller.signal.aborted || (propErr instanceof DOMException && propErr.name === 'AbortError')) {
            return;
          }
          console.warn('Error fetching contract proposal:', propErr);
        }
      }

      maybeRecordForwardPrediction(finalResult, lastHistTick);

      try {
        await derivService.subscribeTicks(targetSymbol);
        if (currentSessionIdRef.current === thisSessionId && !controller.signal.aborted) {
          setAnalysisStatus('LIVE_UPDATING');
        }
      } catch (subErr) {
        console.warn('Live tick subscription notice:', subErr);
        if (currentSessionIdRef.current === thisSessionId && !controller.signal.aborted) {
          setAnalysisStatus('ANALYZING');
        }
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      console.error('Failed to start analysis session:', err);
      if (currentSessionIdRef.current === thisSessionId) {
        setApiError({
          code: 'START_ANALYSIS_FAILED',
          message: err instanceof Error ? err.message : 'Failed to retrieve market ticks from Deriv',
        });
        setAnalysisStatus('IDLE');
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      if (currentSessionIdRef.current === thisSessionId) {
        setIsStarting(false);
      }
    }
  };

  // Demo trade simulator based on genuine authoritative recommendation + Risk Guardian enforcement
  const handleSimulateDemoTrade = () => {
    const rec = predictionResult?.authoritativeRecommendation;
    if (!rec || !selectedSymbol) return;

    const riskState = evaluateRiskGuardian(
      demoContractsRef.current,
      parametersRef.current,
      rec.market_symbol,
      accumulatedTicksRef.current.map((t) => t.epoch)
    );
    if (riskState.isSuspended) {
      setApiError({
        code: 'RISK_GUARDIAN_SUSPENDED',
        message: `Risk Guardian paused execution: ${riskState.suspensionReasons.join(' ')}`,
      });
      setPredictionResult((prev) => (prev ? { ...prev, riskGuardianState: riskState } : null));
      return;
    }

    setIsSimulatingTrade(true);
    const pipSize = normalizePipSize(latestTick?.pip_size ?? selectedSymbol.pip ?? 2);
    const targetOrBarrier = rec.barrier !== null ? rec.barrier : rec.target_digit;
    const durationUnitCode: 't' | 's' | 'm' =
      rec.duration_unit === 'ticks' ? 't' : rec.duration_unit === 'minutes' ? 'm' : 's';
    const ticksRemaining =
      durationUnitCode === 'm'
        ? rec.market_symbol.startsWith('1HZ')
          ? (rec.duration_value || 2) * 60
          : (rec.duration_value || 2) * 30
        : rec.duration_value || 1;

    const newContract: SettledContract = {
      id: `demo-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      marketSymbol: rec.market_symbol,
      marketName: rec.market_name,
      contractType: rec.contract_type,
      recommendedDirection: rec.recommended_direction,
      predictionValue: rec.prediction_value,
      targetOrBarrier,
      barrierString: rec.barrier_string,
      barrier2String: rec.barrier2_string,
      durationUnit: durationUnitCode,
      entryPrice: latestTick?.quote ?? 0,
      entryEpoch: latestTick?.epoch ?? Math.floor(Date.now() / 1000),
      entryLastDigit: latestTick
        ? extractLastDigit(latestTick.display_quote ?? latestTick.quote, pipSize)
        : undefined,
      pipSize,
      predictedDigit: rec.target_digit ?? null,
      proposalBarrier: rec.proposal_details?.verifiedBarrier,
      barrierAccurate: rec.proposal_details?.barrierMatchesRecommendation ?? true,
      durationTicks: rec.duration_value || 1,
      ticksRemaining,
      stake: rec.stake || 1.0,
      payout: rec.expected_payout,
      estimatedProbability: rec.estimated_probability,
      expectedValue: rec.payout_metrics.expectedValue,
      profit: 0,
      status: 'PENDING',
      createdAt: Date.now(),
    };

    setDemoContracts((prev) => [newContract, ...prev].slice(0, 250));
    setTimeout(() => setIsSimulatingTrade(false), 400);
  };

  // Clear demo trade history
  const handleClearDemoHistory = () => {
    setDemoContracts([]);
    try {
      localStorage.removeItem(DEMO_CONTRACTS_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  // Clear live forward prediction & calibration log
  const handleClearForwardPredictions = () => {
    setForwardPredictions([]);
    lastForwardSignatureRef.current = null;
    try {
      localStorage.removeItem(FORWARD_PREDICTIONS_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  // STOP SCAN HANDLER - Abort in-flight API calls, unsubscribe ticks, and halt live main-panel updates
  const handleStopAnalysis = async () => {
    if (analysisAbortControllerRef.current) {
      analysisAbortControllerRef.current.abort();
      analysisAbortControllerRef.current = null;
    }
    currentSessionIdRef.current++;
    liveQuoteRefreshInFlightRef.current = false;
    setIsStarting(false);

    try {
      await derivService.unsubscribeTicks();
    } catch (err) {
      console.error('Error stopping tick stream:', err);
    }
    setAnalysisStatus('STOPPED');
  };

  // Handle manual reconnect
  const handleReconnect = () => {
    setApiError(null);
    derivService.reconnect();
  };

  // Handle test ping
  const handleSendPing = () => {
    derivService.sendPing();
  };

  return (
    <div className="min-h-screen bg-[#020611] text-slate-100 flex flex-col font-sans selection:bg-emerald-500/25 selection:text-emerald-300">
      {/* 1. Allan Kibet Signature Header Banner & Live Status Bar */}
      <Header
        connectionStatus={connectionStatus}
        pingLatency={pingLatency}
        showDiagnostics={showDiagnostics}
        onToggleDiagnostics={() => setShowDiagnostics((prev) => !prev)}
        onReconnect={handleReconnect}
        symbolsCount={symbols.length}
        lastTickEpoch={latestTick?.epoch}
      />

      {/* 2. Connection and Error Banner */}
      <ConnectionBanner
        connectionStatus={connectionStatus}
        apiError={apiError}
        onRetry={handleReconnect}
        onDismissError={() => setApiError(null)}
      />

      {/* 3. Main Dashboard Body */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5">
        {/* Connection Diagnostics Panel (when toggled or on failure) */}
        {showDiagnostics && (
          <section>
            <DiagnosticsPanel
              diagnostics={diagnostics}
              onSendPing={handleSendPing}
              onReconnect={handleReconnect}
            />
          </section>
        )}

        {/* PRIMARY TOP-OF-DASHBOARD MAIN PREDICTION HERO */}
        <section>
          <MainPredictionHero
            result={predictionResult}
            status={analysisStatus}
            connectionStatus={connectionStatus}
            activeStrategyKey={selectedStrategy}
            selectedSymbol={selectedSymbol}
            apiError={apiError}
            sampleCount={accumulatedTicks.length}
            onStartScan={() => handleStartAnalysis()}
          />
        </section>

        {/* MAIN CONTROLS SECTION: START SCAN / STOP SCAN */}
        <section>
          <ControlsBar
            status={analysisStatus}
            isStarting={isStarting}
            onStart={handleStartAnalysis}
            onStop={handleStopAnalysis}
            hasMarketSelected={selectedSymbol !== null}
            isStrategySupported={supportedStrategies.has(selectedStrategy)}
            sampleCount={accumulatedTicks.length}
            sampleTarget={parameters.sampleSizeTarget}
            onOpenScanner={() => setIsScannerOpen(true)}
          />
        </section>

        {/* 3-COLUMN RESPONSIVE LAYOUT (Stacked gracefully on mobile Android) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: Market Selector & Strategy Controls + Risk Guardian */}
          <div className="lg:col-span-4 space-y-4 order-2 lg:order-1">
            <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-4 shadow-xl shadow-black/40 space-y-4">
              <MarketSelector
                symbols={symbols}
                selectedSymbol={selectedSymbol}
                onSelectSymbol={handleSelectMarket}
                isLoadingSymbols={isLoadingSymbols}
                isLoadingContracts={isLoadingContracts}
                disabled={isStarting}
              />

              <div className="pt-2 border-t border-slate-800/70">
                <StrategySelector
                  selectedStrategy={selectedStrategy}
                  onSelectStrategy={handleSelectStrategy}
                  supportedStrategies={supportedStrategies}
                  parameters={parameters}
                  onUpdateParameters={handleUpdateParameters}
                  disabled={isStarting}
                />
              </div>
            </div>
          </div>

          {/* CENTER COLUMN: BEST OPPORTUNITY (Most Prominent Center Panel with Glowing Border) */}
          <div className="lg:col-span-5 space-y-4 order-1 lg:order-2">
            <div className="rounded-2xl border-2 border-emerald-500/40 shadow-[0_0_30px_rgba(16,185,129,0.18)] bg-slate-900/95 overflow-hidden transition-all">
              {/* Luxury Ribbon Header */}
              <div className="bg-gradient-to-r from-emerald-950 via-slate-900 to-emerald-950 px-4 py-2.5 border-b border-emerald-500/30 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-400" />
                  <span className="text-xs sm:text-sm font-black tracking-widest text-emerald-300 uppercase font-mono">
                    BEST OPPORTUNITY
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-amber-300 bg-amber-950/70 border border-amber-800/60 px-2 py-0.5 rounded-full">
                  <Sparkles className="w-2.5 h-2.5 text-amber-400" />
                  <span>AK QUANTITATIVE CORE</span>
                </div>
              </div>

              {/* Prediction Engine Panel Component */}
              <PredictionPanel
                result={predictionResult}
                status={analysisStatus}
                activeStrategyKey={selectedStrategy}
                tickStreamStatus={tickStreamStatus}
                onSimulateDemoTrade={handleSimulateDemoTrade}
                isSimulating={isSimulatingTrade}
                onRefreshSignal={() => handleStartAnalysis()}
              />
            </div>
          </div>

          {/* RIGHT COLUMN: Live Intelligence & Real-Time Performance Tracker */}
          <div className="lg:col-span-3 space-y-4 order-3 lg:order-3">
            {/* Live Market Price Ticker */}
            <LiveTicker
              symbol={selectedSymbol}
              strategyConfig={currentStrategyConfig}
              latestTick={latestTick}
              prevPrice={prevPrice}
              totalTicksReceived={totalTicksReceived}
            />

            {/* Performance Tracker & Demo Execution */}
            <PerformanceTracker
              contracts={demoContracts}
              onClearHistory={handleClearDemoHistory}
              onSimulateDemoTrade={handleSimulateDemoTrade}
              isSimulating={isSimulatingTrade}
              canTrade={predictionResult?.authoritativeRecommendation !== undefined}
              forwardPredictions={forwardPredictions}
              onClearForwardPredictions={handleClearForwardPredictions}
            />

            {/* Tick Stream Inspection & Sparkline Visualizer */}
            {accumulatedTicks.length > 0 && (
              <TickStreamVisualizer
                ticks={accumulatedTicks}
                pipSize={latestTick?.pip_size ?? selectedSymbol?.pip ?? 2}
                strategyCategory={currentStrategyConfig.category}
                isStreaming={analysisStatus === 'LIVE_UPDATING' || analysisStatus === 'ANALYZING'}
              />
            )}
          </div>
        </div>

        {/* HIGH-VALUE INTELLIGENT OPPORTUNITY ENGINE */}
        <section className="pt-1">
          <HighValueOpportunityPanel
            report={highValueReport}
            isScanning={isHighValueScanning}
            scannerStatus={scannerStatus}
            scannerError={scannerError}
            isLastResultHistorical={isLastResultHistorical}
            scanProgress={highValueProgress}
            parameters={parameters}
            onUpdateParameters={handleUpdateParameters}
            onRunScan={() => handleRunHighValueScan()}
            onStopScan={handleStopHighValueScan}
            onApplyCandidate={handleApplyHighValueCandidate}
            onSimulateCandidate={handleSimulateHighValueCandidate}
            onReactivateStrategy={handleReactivateSuspendedStrategy}
            isSimulating={isSimulatingTrade}
          />
        </section>

        {/* LIVE SYSTEM AUDIT & DIAGNOSTIC SYSTEM */}
        <section className="pt-1">
          <LiveDiagnosticsCard
            symbol={selectedSymbol?.symbol ?? 'R_100'}
            marketName={selectedSymbol?.display_name ?? 'Volatility 100 Index'}
            connectionStatus={
              connectionStatus === 'CONNECTED'
                ? 'connected'
                : connectionStatus === 'RECONNECTING'
                ? 'connecting'
                : 'disconnected'
            }
            tickStreamStatus={{
              isSubscribed: tickStreamStatus.status === 'ACTIVE',
              tickCount: accumulatedTicks.length || totalTicksReceived,
              lastTickTime: latestTick ? latestTick.epoch * 1000 : null,
              error: tickStreamStatus.lastError,
            }}
            predictionResult={predictionResult}
          />
        </section>

        {/* 4 BOTTOM PERFORMANCE CARDS */}
        <section className="pt-2">
          <BottomPerformanceCards
            symbols={symbols}
            predictionResult={predictionResult}
            analysisStatus={analysisStatus}
            latestTick={latestTick}
            totalTicksReceived={totalTicksReceived}
          />
        </section>
      </main>

      {/* MULTI-MARKET HIGH-VALUE OPPORTUNITY SCANNER MODAL */}
      <BestOpportunityScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        report={highValueReport}
        isScanning={isHighValueScanning}
        scannerStatus={scannerStatus}
        scannerError={scannerError}
        isLastResultHistorical={isLastResultHistorical}
        scanProgress={highValueProgress}
        currentParams={parameters}
        onUpdateParameters={handleUpdateParameters}
        onRunScan={handleRunHighValueScan}
        onStopScan={handleStopHighValueScan}
        onApplyCandidate={handleApplyHighValueCandidate}
        onSimulateCandidate={handleSimulateHighValueCandidate}
        onReactivateStrategy={handleReactivateSuspendedStrategy}
        isSimulating={isSimulatingTrade}
      />

      {/* Signature Footer: Allan Kibet Ownership & Gold/Emerald Strip */}
      <SignatureFooter />
    </div>
  );
}
