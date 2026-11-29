/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DerivContract, DerivSymbol, DerivTick, ProposalContractDetails } from '../types/deriv';
import {
  HighValueOpportunityCandidate,
  HighValueScanReport,
  LiveOpportunityStatus,
  MarketVolatilityMetrics,
  OpportunitySwitchEvent,
  RiskGuardianState,
  StrategyParameters,
} from '../types/strategy';
import {
  buildHighValueScanReport,
  buildProposalRequestsForMarket,
  computeMarketVolatilityMetrics,
  evaluateMarketHighValueCandidates,
  MarketEvaluatedSnapshot,
  parseContractSupport,
} from './highValueEngine';

export interface MarketLiveBuffer {
  symbol: string;
  name: string;
  prices: number[];
  times: number[];
  pipSize: number;
  marketInfo: DerivSymbol | null;
  availableContracts?: DerivContract[];
  quotedProposals: Record<string, ProposalContractDetails>;
  proposalsFetchedAt: number;
  lastProposalRefreshAttemptAt?: number;
  volatilityMetrics: MarketVolatilityMetrics;
  lastTickEpoch: number;
  ticksSinceLastEval: number;
  lastEvalAt: number;
  lastTickAt: number;
  candidates: HighValueOpportunityCandidate[];
}

function getProposalKeyForCandidate(c: HighValueOpportunityCandidate): string {
  if (c.strategyKey === 'OVER_UNDER' || c.strategyKey === 'MATCHES_DIFFERS') {
    return `${c.contractType}_${c.barrierOrTarget}`;
  }
  if (c.strategyKey === 'EVEN_ODD') {
    return c.contractType;
  }
  if (c.strategyKey === 'RISE_FALL') {
    return `${c.contractType}_${c.duration}t`;
  }
  if (c.strategyKey === 'HIGHER_LOWER' || c.strategyKey === 'TOUCH_NOTOUCH') {
    return `${c.contractType}_${c.barrierOrTarget}_${c.duration}t`;
  }
  if (c.strategyKey === 'ENDS_IN_OUT') {
    return `${c.contractType}_2m`;
  }
  return c.contractType;
}

export interface OpportunitySwitchDecision {
  selectedTop: HighValueOpportunityCandidate | null;
  liveStatus: LiveOpportunityStatus;
  liveStatusReason: string;
  switchEvent: OpportunitySwitchEvent | null;
  switched: boolean;
  updatedReport: HighValueScanReport;
}

/**
 * Pure deterministic Opportunity Switching & Anti-Whipsaw Guard.
 * Ensures the scanner never stays locked onto an invalidated/deteriorating signal,
 * while preventing noisy tick-to-tick ping-ponging below the configured switchingThresholdEV.
 */
export function evaluateDynamicOpportunitySwitch(input: {
  previousTop: HighValueOpportunityCandidate | null;
  latestReport: HighValueScanReport;
  switchingThresholdEV?: number;
  lastSwitchAt?: number;
  minDwellMs?: number;
  now?: number;
}): OpportunitySwitchDecision {
  const {
    previousTop,
    latestReport,
    switchingThresholdEV = 0.015,
    lastSwitchAt = 0,
    minDwellMs = 6000,
    now = Date.now(),
  } = input;

  const bestNew = latestReport.topOpportunity;
  const previousNow = previousTop
    ? latestReport.rankedCandidates.find((c) => c.id === previousTop.id) ?? null
    : null;

  // Case 1: No prior top opportunity active
  if (!previousTop) {
    if (bestNew) {
      const enrichedTop: HighValueOpportunityCandidate = {
        ...bestNew,
        freshnessStatus: 'FRESH',
        selectionReason:
          bestNew.selectionReason ??
          `Selected #1 qualified opportunity (${bestNew.marketSymbol} ${bestNew.predictionValue}, Cons. EV +$${bestNew.breakdown.conservativeEV.toFixed(3)}).`,
        lastEvaluatedAt: now,
      };
      const switchEvent: OpportunitySwitchEvent = {
        timestamp: now,
        fromId: null,
        fromLabel: null,
        toId: bestNew.id,
        toLabel: `${bestNew.marketSymbol} ${bestNew.predictionValue}`,
        eventType: 'INITIAL_SELECTION',
        reason: `Initial qualified opportunity selected (+$${bestNew.breakdown.expectedNetValue.toFixed(3)} EV, ${bestNew.breakdown.payoutMultiplier}x payout).`,
      };
      return {
        selectedTop: enrichedTop,
        liveStatus: 'FRESH',
        liveStatusReason: enrichedTop.selectionReason!,
        switchEvent,
        switched: true,
        updatedReport: {
          ...latestReport,
          topOpportunity: enrichedTop,
          liveStatus: 'FRESH',
          liveStatusReason: enrichedTop.selectionReason!,
          lastTickProcessedAt: now,
        },
      };
    }

    return {
      selectedTop: null,
      liveStatus: 'NO_QUALIFIED_OPPORTUNITY',
      liveStatusReason: latestReport.statusReason,
      switchEvent: null,
      switched: false,
      updatedReport: {
        ...latestReport,
        topOpportunity: null,
        liveStatus: 'NO_QUALIFIED_OPPORTUNITY',
        liveStatusReason: latestReport.statusReason,
        lastTickProcessedAt: now,
      },
    };
  }

  // Case 2: Previous top opportunity became INVALIDATED (deteriorated, regime shifted, EV lost, or suspended)
  if (!previousNow || !previousNow.isQualified) {
    const invReason =
      previousNow?.rejectionReasons[0] ?? 'Previous market conditions deteriorated or failed live validation.';

    if (bestNew) {
      const enrichedTop: HighValueOpportunityCandidate = {
        ...bestNew,
        freshnessStatus: 'FRESH',
        selectionReason: `Replaced invalidated ${previousTop.marketSymbol} ${previousTop.predictionValue} (${invReason}) with stronger validated ${bestNew.marketSymbol} ${bestNew.predictionValue}.`,
        lastEvaluatedAt: now,
      };
      const switchEvent: OpportunitySwitchEvent = {
        timestamp: now,
        fromId: previousTop.id,
        fromLabel: `${previousTop.marketSymbol} ${previousTop.predictionValue}`,
        toId: bestNew.id,
        toLabel: `${bestNew.marketSymbol} ${bestNew.predictionValue}`,
        eventType: 'INVALIDATED_REPLACED',
        reason: `Previous signal invalidated (${invReason}); switched dynamically to ${bestNew.marketSymbol} ${bestNew.predictionValue} (+$${bestNew.breakdown.conservativeEV.toFixed(3)} Cons. EV).`,
      };
      return {
        selectedTop: enrichedTop,
        liveStatus: 'FRESH',
        liveStatusReason: switchEvent.reason,
        switchEvent,
        switched: true,
        updatedReport: {
          ...latestReport,
          topOpportunity: enrichedTop,
          statusHeadline: `${enrichedTop.marketSymbol} · ${enrichedTop.predictionValue} (${enrichedTop.breakdown.payoutMultiplier}x / +$${enrichedTop.breakdown.potentialNetProfit.toFixed(2)})`,
          statusReason: switchEvent.reason,
          liveStatus: 'FRESH',
          liveStatusReason: switchEvent.reason,
          lastTickProcessedAt: now,
        },
      };
    }

    const noTradeReason = `Previous recommendation (${previousTop.marketSymbol} · ${previousTop.predictionValue}) INVALIDATED: ${invReason}. No qualified replacement currently clears strict validation.`;
    const switchEvent: OpportunitySwitchEvent = {
      timestamp: now,
      fromId: previousTop.id,
      fromLabel: `${previousTop.marketSymbol} ${previousTop.predictionValue}`,
      toId: null,
      toLabel: null,
      eventType: 'INVALIDATED_NO_TRADE',
      reason: noTradeReason,
    };
    return {
      selectedTop: null,
      liveStatus: 'INVALIDATED',
      liveStatusReason: noTradeReason,
      switchEvent,
      switched: true,
      updatedReport: {
        ...latestReport,
        status: 'NO_QUALIFIED_HIGH_VALUE_OPPORTUNITY',
        statusHeadline: 'PREVIOUS SIGNAL INVALIDATED — NO TRADE',
        statusReason: noTradeReason,
        topOpportunity: null,
        liveStatus: 'INVALIDATED',
        liveStatusReason: noTradeReason,
        lastTickProcessedAt: now,
      },
    };
  }

  // Case 3: Previous top is STILL qualified — check for stronger challenger vs anti-whipsaw dwell protection
  if (bestNew && bestNew.id !== previousTop.id) {
    const evMargin = bestNew.breakdown.conservativeEV - previousNow.breakdown.conservativeEV;
    const rawEvMargin = bestNew.breakdown.expectedNetValue - previousNow.breakdown.expectedNetValue;
    const scoreMargin = bestNew.riskAdjustedScore - previousNow.riskAdjustedScore;
    const dwellElapsed = now - lastSwitchAt >= minDwellMs;

    const clearsSwitchThreshold =
      evMargin >= switchingThresholdEV ||
      (evMargin > 0 && rawEvMargin >= switchingThresholdEV && scoreMargin >= 12);

    if (clearsSwitchThreshold && dwellElapsed) {
      const switchReason = `Switched dynamically to stronger opportunity: ${bestNew.marketSymbol} ${bestNew.predictionValue} beats ${previousTop.marketSymbol} ${previousTop.predictionValue} by +$${evMargin.toFixed(3)} conservative EV (threshold $${switchingThresholdEV.toFixed(3)}).`;
      const enrichedTop: HighValueOpportunityCandidate = {
        ...bestNew,
        freshnessStatus: 'FRESH',
        selectionReason: switchReason,
        lastEvaluatedAt: now,
      };
      const switchEvent: OpportunitySwitchEvent = {
        timestamp: now,
        fromId: previousTop.id,
        fromLabel: `${previousTop.marketSymbol} ${previousTop.predictionValue}`,
        toId: bestNew.id,
        toLabel: `${bestNew.marketSymbol} ${bestNew.predictionValue}`,
        eventType: 'SWITCHED_STRONGER',
        reason: switchReason,
      };
      return {
        selectedTop: enrichedTop,
        liveStatus: 'FRESH',
        liveStatusReason: switchReason,
        switchEvent,
        switched: true,
        updatedReport: {
          ...latestReport,
          topOpportunity: enrichedTop,
          liveStatus: 'FRESH',
          liveStatusReason: switchReason,
          lastTickProcessedAt: now,
        },
      };
    }

    // Challenger did NOT clear anti-whipsaw threshold or dwell period — hold current top
    const holdStatus: LiveOpportunityStatus = evMargin > 0 || previousNow.volatilityMetrics?.isVolatilityShift ? 'CHANGING' : 'FRESH';
    const holdReason =
      holdStatus === 'CHANGING'
        ? `Market shifting: challenger ${bestNew.marketSymbol} ${bestNew.predictionValue} leads by only +$${Math.max(0, evMargin).toFixed(3)} (below $${switchingThresholdEV.toFixed(3)} anti-whipsaw threshold). Holding ${previousNow.marketSymbol} ${previousNow.predictionValue}.`
        : `Active signal ${previousNow.marketSymbol} ${previousNow.predictionValue} remains valid and supported (challenger margin below $${switchingThresholdEV.toFixed(3)} threshold).`;

    const heldTop: HighValueOpportunityCandidate = {
      ...previousNow,
      freshnessStatus: holdStatus,
      selectionReason: holdReason,
      lastEvaluatedAt: now,
    };

    return {
      selectedTop: heldTop,
      liveStatus: holdStatus,
      liveStatusReason: holdReason,
      switchEvent: null,
      switched: false,
      updatedReport: {
        ...latestReport,
        topOpportunity: heldTop,
        statusHeadline: `${heldTop.marketSymbol} · ${heldTop.predictionValue} (${heldTop.breakdown.payoutMultiplier}x / +$${heldTop.breakdown.potentialNetProfit.toFixed(2)})`,
        liveStatus: holdStatus,
        liveStatusReason: holdReason,
        lastTickProcessedAt: now,
      },
    };
  }

  // Case 4: Same top opportunity remains #1 — monitor edge stability & volatility shift
  const edgeNarrowed =
    previousNow.breakdown.conservativeEV < previousTop.breakdown.conservativeEV * 0.7 ||
    Boolean(previousNow.volatilityMetrics?.isVolatilityShift);
  const status: LiveOpportunityStatus = edgeNarrowed ? 'CHANGING' : 'FRESH';
  const statusReason = edgeNarrowed
    ? `Conditions shifting on ${previousNow.marketSymbol} (${previousNow.volatilityMetrics?.regimeLabel ?? 'volatility shift'}) — edge monitored closely (Cons. EV +$${previousNow.breakdown.conservativeEV.toFixed(3)}).`
    : `Evidence remains FRESH on ${previousNow.marketSymbol} ${previousNow.predictionValue} (+$${previousNow.breakdown.conservativeEV.toFixed(3)} Cons. EV, OOS ${previousNow.breakdown.oosWinRatePct.toFixed(1)}%).`;

  const updatedSame: HighValueOpportunityCandidate = {
    ...previousNow,
    freshnessStatus: status,
    selectionReason: statusReason,
    lastEvaluatedAt: now,
  };

  return {
    selectedTop: updatedSame,
    liveStatus: status,
    liveStatusReason: statusReason,
    switchEvent: null,
    switched: false,
    updatedReport: {
      ...latestReport,
      topOpportunity: updatedSame,
      liveStatus: status,
      liveStatusReason: statusReason,
      lastTickProcessedAt: now,
    },
  };
}

export interface ProposalRefreshService {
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
}

/**
 * Stateful Continuous Multi-Market Live Scanner Manager.
 * Maintains rolling buffers per volatility index, processes live incoming ticks with
 * epoch deduping, tracks volatility/distribution shifts, refreshes proposals safely,
 * and applies dynamic opportunity switching with anti-whipsaw protection.
 */
export class LiveMarketScannerSession {
  private buffers: Map<string, MarketLiveBuffer> = new Map();
  private currentTop: HighValueOpportunityCandidate | null = null;
  private lastSwitchAt = 0;
  private switchHistory: OpportunitySwitchEvent[] = [];
  private lastReport: HighValueScanReport | null = null;
  private isRefreshingProposal = false;

  public reset(): void {
    this.buffers.clear();
    this.currentTop = null;
    this.lastSwitchAt = 0;
    this.switchHistory = [];
    this.lastReport = null;
    this.isRefreshingProposal = false;
  }

  public getMonitoredSymbols(): string[] {
    return Array.from(this.buffers.keys());
  }

  public getLastReport(): HighValueScanReport | null {
    return this.lastReport;
  }

  public getMarketBuffer(symbol: string): MarketLiveBuffer | undefined {
    return this.buffers.get(symbol);
  }

  public seedMarketSnapshot(snapshot: MarketEvaluatedSnapshot): void {
    const now = Date.now();
    const lastEpoch =
      snapshot.times.length > 0
        ? snapshot.times[snapshot.times.length - 1]
        : Math.floor(now / 1000);
    const volMetrics = computeMarketVolatilityMetrics({
      symbol: snapshot.symbol,
      marketName: snapshot.name,
      prices: snapshot.prices,
      lastTickEpoch: lastEpoch,
    });

    this.buffers.set(snapshot.symbol, {
      symbol: snapshot.symbol,
      name: snapshot.name,
      prices: [...snapshot.prices],
      times: [...snapshot.times],
      pipSize: snapshot.pipSize,
      marketInfo: snapshot.marketInfo,
      availableContracts: snapshot.availableContracts,
      quotedProposals: { ...snapshot.quotedProposals },
      proposalsFetchedAt: now,
      lastProposalRefreshAttemptAt: now,
      volatilityMetrics: volMetrics,
      lastTickEpoch: lastEpoch,
      ticksSinceLastEval: 0,
      lastEvalAt: now,
      lastTickAt: now,
      candidates: snapshot.candidates,
    });
  }

  public initializeFromReport(report: HighValueScanReport, switchingThresholdEV = 0.015): HighValueScanReport {
    const now = Date.now();
    const decision = evaluateDynamicOpportunitySwitch({
      previousTop: this.currentTop,
      latestReport: report,
      switchingThresholdEV,
      lastSwitchAt: this.lastSwitchAt,
      now,
    });
    this.currentTop = decision.selectedTop;
    if (decision.switchEvent) {
      this.switchHistory = [decision.switchEvent, ...this.switchHistory].slice(0, 25);
      if (decision.switched) {
        this.lastSwitchAt = now;
      }
    }
    const enrichedReport: HighValueScanReport = {
      ...decision.updatedReport,
      isLiveMonitoring: true,
      isHistorical: false,
      switchingThresholdEV,
      switchHistory: this.switchHistory,
    };
    this.lastReport = enrichedReport;
    return enrichedReport;
  }

  /**
   * Ingests a live incoming tick, updates the market's rolling dataset & volatility state,
   * and triggers incremental or proposal-refreshed reassessment when meaningful changes occur.
   */
  public async ingestLiveTick(input: {
    tick: DerivTick;
    params: StrategyParameters;
    riskGuardianState?: RiskGuardianState;
    proposalService?: ProposalRefreshService;
    signal?: AbortSignal;
    forceEvaluate?: boolean;
  }): Promise<HighValueScanReport | null> {
    const { tick, params, riskGuardianState, proposalService, signal, forceEvaluate = false } = input;
    if (signal?.aborted) return null;

    const buf = this.buffers.get(tick.symbol);
    if (!buf) return null;

    // Deduplicate stale/out-of-order ticks
    if (typeof tick.epoch === 'number' && tick.epoch <= buf.lastTickEpoch) {
      return null;
    }

    const now = Date.now();
    const maxLen = Math.max(300, (params.sampleSizeTarget ?? 100) * 2);
    buf.prices.push(tick.quote);
    if (buf.prices.length > maxLen) {
      buf.prices = buf.prices.slice(-maxLen);
    }
    buf.times.push(tick.epoch);
    if (buf.times.length > maxLen) {
      buf.times = buf.times.slice(-maxLen);
    }
    buf.lastTickEpoch = tick.epoch;
    buf.lastTickAt = now;
    buf.ticksSinceLastEval++;

    const prevVolRatio = buf.volatilityMetrics.volatilityRatio;
    buf.volatilityMetrics = computeMarketVolatilityMetrics({
      symbol: buf.symbol,
      marketName: buf.name,
      prices: buf.prices,
      lastTickEpoch: tick.epoch,
    });

    const isTopMarket = this.currentTop?.marketSymbol === tick.symbol;
    const volDelta = Math.abs(buf.volatilityMetrics.volatilityRatio - prevVolRatio);
    const shouldEvaluate =
      forceEvaluate ||
      buf.volatilityMetrics.isVolatilityShift ||
      volDelta >= 0.25 ||
      (isTopMarket && buf.ticksSinceLastEval >= 2) ||
      buf.ticksSinceLastEval >= 4 ||
      now - buf.lastEvalAt >= 4500;

    if (!shouldEvaluate) {
      return null;
    }

    buf.ticksSinceLastEval = 0;
    buf.lastEvalAt = now;

    const compareDurations =
      params.compareDurations && params.compareDurations.length > 0
        ? params.compareDurations
        : [1, 3, 5];
    const baseDur = Math.max(1, params.durationTicks ?? 1);
    const minPayoutTarget = Math.max(1.01, params.minPayoutTarget ?? 1.05);
    const stake = Math.max(0.35, params.stake ?? 1.0);
    const currency = params.currency ?? 'USD';

    // Enforce 45s proposal quote TTL so expired quotes are never treated as live
    if (Object.keys(buf.quotedProposals).length > 0 && now - buf.proposalsFetchedAt > 45000) {
      buf.quotedProposals = {};
    }

    // Selectively refresh live Deriv proposals if cache > 22s old OR an unquoted validated challenger emerged
    const canAttemptRefresh =
      Boolean(proposalService) &&
      !this.isRefreshingProposal &&
      now - (buf.lastProposalRefreshAttemptAt ?? buf.proposalsFetchedAt) > 4000;

    if (proposalService && canAttemptRefresh) {
      const support = parseContractSupport(buf.availableContracts);
      const prelim = evaluateMarketHighValueCandidates({
        symbol: buf.symbol,
        marketName: buf.name,
        prices: buf.prices,
        pipSize: buf.pipSize,
        params,
        marketInfo: buf.marketInfo,
        availableContracts: buf.availableContracts,
        riskGuardianState,
        compareDurations,
        requireProposalVerification: false,
        lastTickEpoch: tick.epoch,
      });

      const hasUnquotedValidatedChallenger = prelim.some(
        (c) =>
          c.passesStatisticalValidation &&
          !buf.quotedProposals[getProposalKeyForCandidate(c)]
      );

      if (now - buf.proposalsFetchedAt > 22000 || hasUnquotedValidatedChallenger) {
        this.isRefreshingProposal = true;
        buf.lastProposalRefreshAttemptAt = now;
        try {
          const allReqs = buildProposalRequestsForMarket({
            prelimCandidates: prelim,
            support,
            baseDur,
            compareDurations,
            minPayoutTarget,
          });
          // Prioritize unquoted validated challengers first so slice cap never drops them
          const unquotedKeys = new Set(
            prelim
              .filter(
                (c) =>
                  c.passesStatisticalValidation &&
                  !buf.quotedProposals[getProposalKeyForCandidate(c)]
              )
              .map(getProposalKeyForCandidate)
          );
          const orderedReqs = [
            ...allReqs.filter((r) => unquotedKeys.has(r.key)),
            ...allReqs.filter((r) => !unquotedKeys.has(r.key)),
          ].slice(0, 14);

          if (orderedReqs.length > 0 && !signal?.aborted) {
            const freshQuotes = await proposalService.getProposalBatch(
              {
                symbol: buf.symbol,
                requests: orderedReqs,
                amount: stake,
                currency,
              },
              { bypassCache: true, signal }
            );
            buf.quotedProposals = { ...buf.quotedProposals, ...freshQuotes };
            buf.proposalsFetchedAt = Date.now();
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return null;
          }
        } finally {
          this.isRefreshingProposal = false;
        }
      }
    }

    if (signal?.aborted) return null;

    buf.candidates = evaluateMarketHighValueCandidates({
      symbol: buf.symbol,
      marketName: buf.name,
      prices: buf.prices,
      pipSize: buf.pipSize,
      params,
      marketInfo: buf.marketInfo,
      availableContracts: buf.availableContracts,
      quotedProposals: buf.quotedProposals,
      riskGuardianState,
      compareDurations,
      requireProposalVerification: Object.keys(buf.quotedProposals).length > 0,
      lastTickEpoch: tick.epoch,
    });

    return this.rebuildAndSwitch(params, riskGuardianState, now);
  }

  /**
   * Immediately re-evaluates all buffered markets (for trade settlement / suspension / parameter changes).
   */
  public reevaluateAllMarkets(
    params: StrategyParameters,
    riskGuardianState?: RiskGuardianState
  ): HighValueScanReport | null {
    if (this.buffers.size === 0) return null;
    const now = Date.now();
    const compareDurations =
      params.compareDurations && params.compareDurations.length > 0
        ? params.compareDurations
        : [1, 3, 5];

    this.buffers.forEach((buf) => {
      if (Object.keys(buf.quotedProposals).length > 0 && now - buf.proposalsFetchedAt > 45000) {
        buf.quotedProposals = {};
      }
      buf.candidates = evaluateMarketHighValueCandidates({
        symbol: buf.symbol,
        marketName: buf.name,
        prices: buf.prices,
        pipSize: buf.pipSize,
        params,
        marketInfo: buf.marketInfo,
        availableContracts: buf.availableContracts,
        quotedProposals: buf.quotedProposals,
        riskGuardianState,
        compareDurations,
        requireProposalVerification: Object.keys(buf.quotedProposals).length > 0,
        lastTickEpoch: buf.lastTickEpoch,
      });
      buf.lastEvalAt = now;
    });

    return this.rebuildAndSwitch(params, riskGuardianState, now);
  }

  private rebuildAndSwitch(
    params: StrategyParameters,
    riskGuardianState: RiskGuardianState | undefined,
    now: number
  ): HighValueScanReport {
    const compareDurations =
      params.compareDurations && params.compareDurations.length > 0
        ? params.compareDurations
        : [1, 3, 5];
    const stake = Math.max(0.35, params.stake ?? 1.0);
    const minPayoutTarget = Math.max(1.01, params.minPayoutTarget ?? 1.05);
    const switchingThresholdEV = Math.max(0.001, params.switchingThresholdEV ?? 0.015);

    const allCandidates: HighValueOpportunityCandidate[] = [];
    const volatilityOverview: MarketVolatilityMetrics[] = [];
    this.buffers.forEach((buf) => {
      allCandidates.push(...buf.candidates);
      volatilityOverview.push(buf.volatilityMetrics);
    });

    const rawReport = buildHighValueScanReport({
      candidates: allCandidates,
      marketsScanned: this.buffers.size,
      minPayoutTarget,
      stake,
      compareDurations,
      combosAnalyzed: this.buffers.size * 7,
      totalCombos: this.buffers.size * 7,
      scannedAt: now,
      isHistorical: false,
    });

    const decision = evaluateDynamicOpportunitySwitch({
      previousTop: this.currentTop,
      latestReport: rawReport,
      switchingThresholdEV,
      lastSwitchAt: this.lastSwitchAt,
      now,
    });

    this.currentTop = decision.selectedTop;
    if (decision.switchEvent) {
      this.switchHistory = [decision.switchEvent, ...this.switchHistory].slice(0, 25);
      if (decision.switched) {
        this.lastSwitchAt = now;
      }
    }

    const finalReport: HighValueScanReport = {
      ...decision.updatedReport,
      isLiveMonitoring: true,
      isHistorical: false,
      switchingThresholdEV,
      switchHistory: this.switchHistory,
      volatilityOverview,
      suspendedStrategies: riskGuardianState?.suspendedStrategies ?? [],
    };
    this.lastReport = finalReport;
    return finalReport;
  }
}
