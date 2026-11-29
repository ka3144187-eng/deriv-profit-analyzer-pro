/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Crown,
  Filter,
  History,
  Loader2,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import {
  HighValueOpportunityCandidate,
  HighValueScanReport,
  LiveOpportunityStatus,
  ScannerProgressState,
  ScannerStatus,
  StrategyParameters,
} from '../types/strategy';

interface BestOpportunityScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  report: HighValueScanReport | null;
  isScanning: boolean;
  scannerStatus: ScannerStatus;
  scannerError: string | null;
  isLastResultHistorical: boolean;
  scanProgress: ScannerProgressState;
  currentParams: StrategyParameters;
  onUpdateParameters: (params: Partial<StrategyParameters>) => void;
  onRunScan: (overrideParams?: Partial<StrategyParameters>) => void;
  onStopScan: () => void;
  onApplyCandidate: (candidate: HighValueOpportunityCandidate) => void;
  onSimulateCandidate: (candidate: HighValueOpportunityCandidate) => void;
  onReactivateStrategy?: (strategyKeyId: string) => void;
  isSimulating?: boolean;
}

const MODAL_PAYOUT_TARGETS = [
  { label: 'All +EV (≥1.05x)', value: 1.05 },
  { label: '1.5x+', value: 1.5 },
  { label: '2.0x+', value: 2.0 },
  { label: '3.0x+', value: 3.0 },
  { label: '5.0x+', value: 5.0 },
  { label: '8.0x+', value: 8.0 },
];

const MODAL_SWITCH_THRESHOLDS = [
  { label: '$0.005', value: 0.005 },
  { label: '$0.015', value: 0.015 },
  { label: '$0.030', value: 0.03 },
  { label: '$0.050', value: 0.05 },
];

function renderScannerStatusBadge(status: ScannerStatus) {
  switch (status) {
    case 'CONNECTING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold bg-sky-950/90 text-sky-300 border border-sky-500/40">
          <Loader2 className="w-3 h-3 animate-spin" />
          <span>CONNECTING</span>
        </span>
      );
    case 'SCANNING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold bg-emerald-950/90 text-emerald-300 border border-emerald-500/50">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          <span>SCANNING</span>
        </span>
      );
    case 'VALIDATING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold bg-amber-950/90 text-amber-300 border border-amber-500/50">
          <Loader2 className="w-3 h-3 animate-spin" />
          <span>VALIDATING</span>
        </span>
      );
    case 'LIVE_MONITORING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/60">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          <span>LIVE MONITORING</span>
        </span>
      );
    case 'COMPLETED':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          <span>COMPLETED</span>
        </span>
      );
    case 'ERROR':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold bg-rose-950/90 text-rose-300 border border-rose-500/50">
          <XCircle className="w-3 h-3 text-rose-400" />
          <span>ERROR</span>
        </span>
      );
    case 'IDLE':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold bg-zinc-900 text-zinc-300 border border-zinc-700">
          <span className="w-2 h-2 rounded-full bg-zinc-500" />
          <span>IDLE</span>
        </span>
      );
  }
}

function renderModalLiveStatusBadge(
  liveStatus: LiveOpportunityStatus | undefined,
  isHistorical: boolean
) {
  if (isHistorical) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold text-[10px]">
        <History className="w-3 h-3" />
        POTENTIALLY STALE (STOPPED)
      </span>
    );
  }
  switch (liveStatus) {
    case 'CHANGING':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold text-[10px]">
          <Activity className="w-3 h-3" />
          CHANGING
        </span>
      );
    case 'INVALIDATED':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold text-[10px]">
          <XCircle className="w-3 h-3" />
          INVALIDATED
        </span>
      );
    case 'REASSESSING':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold text-[10px]">
          <Loader2 className="w-3 h-3 animate-spin" />
          REASSESSING
        </span>
      );
    case 'NO_QUALIFIED_OPPORTUNITY':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-600 font-bold text-[10px]">
          NO QUALIFIED OPPORTUNITY
        </span>
      );
    case 'FRESH':
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-600/40 font-bold text-[10px]">
          <Clock className="w-3 h-3" />
          FRESH
        </span>
      );
  }
}

export const BestOpportunityScannerModal: React.FC<BestOpportunityScannerModalProps> = ({
  isOpen,
  onClose,
  report,
  isScanning,
  scannerStatus,
  scannerError,
  isLastResultHistorical,
  scanProgress,
  currentParams,
  onUpdateParameters,
  onRunScan,
  onStopScan,
  onApplyCandidate,
  onSimulateCandidate,
  onReactivateStrategy,
  isSimulating = false,
}) => {
  const [filterMode, setFilterMode] = useState<'ALL' | 'QUALIFIED' | 'POSITIVE_EV' | 'PAYOUT_TARGET'>('ALL');
  const minPayoutTarget = currentParams.minPayoutTarget ?? 1.5;
  const switchThresholdEV = currentParams.switchingThresholdEV ?? 0.015;
  const isLiveMonitoring = scannerStatus === 'LIVE_MONITORING';
  const isScannerActive = isScanning || isLiveMonitoring;

  const candidates = report?.rankedCandidates ?? [];

  const filtered = useMemo(() => {
    return candidates
      .filter((c) => {
        if (filterMode === 'QUALIFIED') return c.isQualified;
        if (filterMode === 'POSITIVE_EV') return c.breakdown.conservativeEV > 0 && c.breakdown.expectedNetValue > 0;
        if (filterMode === 'PAYOUT_TARGET') return c.meetsPayoutTarget;
        return true;
      })
      .slice(0, 40);
  }, [candidates, filterMode]);

  if (!isOpen) return null;

  const top = report?.topOpportunity ?? null;
  const comboPct =
    scanProgress.totalCombos > 0
      ? Math.min(100, Math.round((scanProgress.combosAnalyzed / scanProgress.totalCombos) * 100))
      : 0;

  const handleApply = (cand: HighValueOpportunityCandidate) => {
    onApplyCandidate(cand);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md">
      <div className="bg-zinc-950 border border-emerald-500/35 rounded-2xl w-full max-w-6xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden relative">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-400 via-emerald-400 to-cyan-400" />

        {/* Modal Header with START / STOP / RESCAN Controls */}
        <div className="px-4 sm:px-6 py-4 border-b border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-black/90">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 shrink-0">
              <Radar className={`w-5 h-5 ${isScannerActive ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white uppercase tracking-wider font-mono">
                  Intelligent Live Opportunity Scanner
                </h2>
                <span className="text-[10px] bg-amber-500/15 text-amber-300 font-mono font-bold px-2 py-0.5 rounded border border-amber-500/30">
                  ALLAN KIBET SIGNATURE ENGINE
                </span>
                {renderScannerStatusBadge(scannerStatus)}
                {report && renderModalLiveStatusBadge(report.liveStatus, isLastResultHistorical)}
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Continuous multi-market WebSocket tick monitoring, regime/volatility analysis, anti-whipsaw dynamic switching &amp; OOS validation
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onRunScan()}
              disabled={isScannerActive}
              className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-black text-xs font-mono font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(16,185,129,0.35)] transition disabled:opacity-45 disabled:cursor-not-allowed touch-manipulation cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>START SCANNING</span>
            </button>

            <button
              type="button"
              onClick={onStopScan}
              disabled={!isScannerActive}
              className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl bg-rose-950/90 hover:bg-rose-900 text-rose-200 border border-rose-500/60 text-xs font-mono font-black uppercase tracking-wider flex items-center justify-center gap-2 transition disabled:opacity-35 disabled:cursor-not-allowed touch-manipulation cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>STOP SCANNING</span>
            </button>

            <button
              type="button"
              onClick={() => onRunScan()}
              disabled={isScanning}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 text-xs font-mono font-bold flex items-center gap-1.5 transition disabled:opacity-45 cursor-pointer"
              title="Fetch fresh live ticks and re-scan all supported markets"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Rescan Markets</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition flex items-center justify-center cursor-pointer"
              aria-label="Close scanner"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Configurable Payout Target & Switching Threshold Bar */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-zinc-800 bg-zinc-950 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-zinc-400">Min Payout:</span>
            {MODAL_PAYOUT_TARGETS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={isScanning}
                onClick={() => {
                  onUpdateParameters({ minPayoutTarget: opt.value });
                  onRunScan({ minPayoutTarget: opt.value });
                }}
                className={`min-h-[32px] px-2.5 py-1 rounded text-[11px] tabular-nums font-bold transition cursor-pointer disabled:opacity-50 ${
                  Math.abs(minPayoutTarget - opt.value) < 0.01
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-zinc-400">Switch &Delta;EV:</span>
            {MODAL_SWITCH_THRESHOLDS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={isScanning}
                onClick={() => onUpdateParameters({ switchingThresholdEV: opt.value })}
                className={`min-h-[32px] px-2 py-1 rounded text-[11px] tabular-nums font-bold transition cursor-pointer disabled:opacity-50 ${
                  Math.abs(switchThresholdEV - opt.value) < 0.001
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Live Status, Monitoring Banner & Combo Progress Bar */}
        {(isScannerActive || scannerStatus === 'ERROR') && (
          <div
            className={`border-b px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono ${
              scannerStatus === 'ERROR'
                ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                : 'bg-emerald-950/35 border-emerald-500/25 text-emerald-300'
            }`}
          >
            <div className="space-y-0.5">
              <div className="font-bold">
                {scannerStatus === 'ERROR'
                  ? `SCAN ERROR: ${scannerError || 'Failed to scan live Deriv markets.'}`
                  : isLiveMonitoring && report
                  ? `LIVE MONITORING (${report.marketsScanned} indices): ${report.liveStatusReason ?? scanProgress.phaseMessage}`
                  : scanProgress.phaseMessage}
              </div>
              {isScanning && (
                <div className="text-[11px] text-zinc-300 tabular-nums">
                  Markets: <strong className="text-white">{scanProgress.current}/{scanProgress.total}</strong> &middot;
                  Market/Strategy Pairs Analyzed:{' '}
                  <strong className="text-emerald-300">
                    {scanProgress.combosAnalyzed}/{scanProgress.totalCombos}
                  </strong>{' '}
                  ({comboPct}%)
                </div>
              )}
            </div>
            {isScanning ? (
              <div className="w-full sm:w-56 bg-zinc-900 rounded-full h-2.5 overflow-hidden border border-zinc-700 shrink-0">
                <div
                  className="bg-gradient-to-r from-emerald-400 to-amber-400 h-full transition-all duration-300"
                  style={{ width: `${Math.max(6, comboPct)}%` }}
                />
              </div>
            ) : (
              isLiveMonitoring &&
              report?.lastTickProcessedAt && (
                <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">
                  Last tick eval: {new Date(report.lastTickProcessedAt).toLocaleTimeString()}
                </span>
              )
            )}
          </div>
        )}

        {/* Historical / Potentially Stale Banner when Stopped */}
        {report && isLastResultHistorical && (
          <div className="px-4 sm:px-6 py-2 bg-amber-950/40 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-amber-200">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                <strong>POTENTIALLY STALE / HISTORICAL</strong> &mdash; Preserved from last evaluation at{' '}
                {new Date(report.scannedAt).toLocaleTimeString()}.{' '}
                {isScanning
                  ? 'Fresh live scan in progress...'
                  : 'Scanner stopped — live feed halted; press START SCANNING for continuous live validation.'}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold text-amber-300">
              STALE / HISTORICAL
            </span>
          </div>
        )}

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {!report && !isScanning && (
            <div className="p-6 rounded-xl bg-zinc-900/70 border border-zinc-800 text-center space-y-3">
              <div className="inline-flex p-3 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                <Radar className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-white font-mono uppercase">
                Scanner Ready (IDLE)
              </h3>
              <p className="text-xs text-zinc-400 max-w-xl mx-auto leading-relaxed">
                Press <strong className="text-emerald-400">START SCANNING</strong> to establish a live Deriv WebSocket verification, fetch fresh tick data across all supported volatility indices, test Rise/Fall, Over/Under, Even/Odd, Matches/Differs, and verify real broker payouts.
              </p>
              <button
                type="button"
                onClick={() => onRunScan()}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-black text-xs font-mono font-black uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>START SCANNING</span>
              </button>
            </div>
          )}

          {report && (
            <>
              {top ? (
                <div className="p-4 sm:p-5 rounded-xl bg-gradient-to-br from-emerald-950/40 via-zinc-900 to-zinc-950 border-2 border-emerald-500/50 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-500 text-black font-black uppercase">
                          <Crown className="w-3.5 h-3.5" />
                          BEST VALIDATED OPPORTUNITY
                        </span>
                        {renderModalLiveStatusBadge(report.liveStatus, isLastResultHistorical)}
                        {top.isProposalVerified && (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            DERIV PROPOSAL VERIFIED
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-mono tabular-nums">
                        <span className="text-xl sm:text-2xl font-black text-white">
                          {top.marketName} ({top.marketSymbol})
                        </span>
                        <span className="text-lg font-black text-emerald-400">
                          {top.predictionValue}
                        </span>
                        <span className="text-base font-black text-amber-300">
                          ${top.breakdown.actualPayout.toFixed(2)} ({top.breakdown.payoutMultiplier}x)
                        </span>
                      </div>

                      <p className="text-xs text-zinc-300 max-w-3xl leading-relaxed">
                        <span className="text-zinc-400 font-mono">Selection Reason: </span>
                        {top.selectionReason ?? top.rationale}
                      </p>
                    </div>

                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isSimulating}
                        onClick={() => onSimulateCandidate(top)}
                        className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-mono font-bold uppercase flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Simulate (${top.stake.toFixed(2)})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApply(top)}
                        className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-black font-mono font-black text-xs uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <span>Apply To Dashboard</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Full 16-Point Specification Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-3 border-t border-zinc-800/80 font-mono text-xs tabular-nums">
                    <div className="bg-zinc-950/90 p-2.5 rounded-lg border border-zinc-800">
                      <div className="text-[10px] text-zinc-400 uppercase">Contract &amp; Direction</div>
                      <div className="font-bold text-amber-300 mt-0.5">{top.contractType} ({top.contractCategory})</div>
                      <div className="text-[10px] text-zinc-300">Dir: {top.recommendedDirection}</div>
                    </div>
                    <div className="bg-zinc-950/90 p-2.5 rounded-lg border border-zinc-800">
                      <div className="text-[10px] text-zinc-400 uppercase">Barrier &amp; Duration</div>
                      <div className="font-bold text-emerald-400 mt-0.5">{top.barrierDisplay}</div>
                      <div className="text-[10px] text-zinc-300">
                        {top.duration}
                        {top.durationUnit === 'm' ? ' min' : ' ticks'} &middot; ${top.stake.toFixed(2)} stake
                      </div>
                    </div>
                    <div className="bg-zinc-950/90 p-2.5 rounded-lg border border-zinc-800">
                      <div className="text-[10px] text-zinc-400 uppercase">Payout &amp; Net Profit</div>
                      <div className="font-bold text-amber-300 mt-0.5">
                        ${top.breakdown.actualPayout.toFixed(2)} ({top.breakdown.payoutMultiplier}x)
                      </div>
                      <div className="text-[10px] text-emerald-400">
                        Net: +${top.breakdown.potentialNetProfit.toFixed(2)}
                      </div>
                    </div>
                    <div className="bg-zinc-950/90 p-2.5 rounded-lg border border-zinc-800">
                      <div className="text-[10px] text-zinc-400 uppercase">Prob vs Break-Even</div>
                      <div className="font-bold text-white mt-0.5">
                        {top.breakdown.estimatedWinProbPct.toFixed(1)}% / {top.breakdown.breakEvenProbPct.toFixed(1)}%
                      </div>
                      <div className="text-[10px] text-zinc-400">
                        Cons: {top.breakdown.conservativeWinProbPct.toFixed(1)}%
                      </div>
                    </div>
                    <div className="bg-zinc-950/90 p-2.5 rounded-lg border border-zinc-800">
                      <div className="text-[10px] text-zinc-400 uppercase">EV &amp; OOS Perf</div>
                      <div className="font-bold text-emerald-400 mt-0.5">
                        +${top.breakdown.expectedNetValue.toFixed(3)} (C: +${top.breakdown.conservativeEV.toFixed(3)})
                      </div>
                      <div className="text-[10px] text-cyan-300">
                        {top.breakdown.oosSampleCount}t OOS ({top.breakdown.oosWinRatePct.toFixed(1)}%)
                      </div>
                    </div>
                    <div className="bg-zinc-950/90 p-2.5 rounded-lg border border-zinc-800">
                      <div className="text-[10px] text-zinc-400 uppercase">Sample &amp; Regime</div>
                      <div className="font-bold text-cyan-300 mt-0.5 truncate" title={top.volatilityMetrics?.regimeLabel}>
                        {top.volatilityMetrics?.regimeLabel ?? top.regimeStatus}
                      </div>
                      <div className="text-[10px] text-zinc-300">
                        {top.sampleSize} ticks &middot; {new Date(top.lastEvaluatedAt ?? report.scannedAt).toLocaleTimeString()}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-5 rounded-xl bg-zinc-900/70 border border-zinc-800 text-center space-y-2">
                  <div className="inline-flex p-2.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <h3 className="text-sm sm:text-base font-bold text-amber-300 font-mono uppercase">
                      {report.liveStatus === 'INVALIDATED'
                        ? 'PREVIOUS OPPORTUNITY INVALIDATED — NO TRADE'
                        : 'NO QUALIFIED OPPORTUNITY'}
                    </h3>
                    {renderModalLiveStatusBadge(report.liveStatus, isLastResultHistorical)}
                  </div>
                  <p className="text-xs text-zinc-400 max-w-2xl mx-auto leading-relaxed">
                    {report.liveStatusReason ?? report.statusReason}
                  </p>
                </div>
              )}

              {/* Suspended Strategies Reactivation Strip (if any) */}
              {report.suspendedStrategies && report.suspendedStrategies.length > 0 && (
                <div className="p-3 rounded-xl bg-rose-950/25 border border-rose-500/40 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span className="text-rose-300 font-bold">
                    Loss-Prevention Suspensions ({report.suspendedStrategies.length}):
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {report.suspendedStrategies.map((sus) => (
                      <div
                        key={sus.strategyKeyId}
                        className="flex items-center gap-1.5 px-2 py-1 rounded bg-zinc-950 border border-rose-500/30 text-[11px]"
                      >
                        <span className="text-rose-200">
                          {sus.marketSymbol} {sus.contractType} ({sus.consecutiveLosses}L)
                        </span>
                        {onReactivateStrategy && (
                          <button
                            type="button"
                            onClick={() => onReactivateStrategy(sus.strategyKeyId)}
                            className="px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500 hover:text-black text-emerald-300 border border-emerald-500/40 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            Reactivate
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Filter & Ranked Table */}
          {report && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-zinc-800">
                <div className="flex items-center gap-2 text-xs font-mono text-zinc-300">
                  <Filter className="w-4 h-4 text-zinc-400" />
                  <span className="font-bold uppercase">
                    Ranked Contracts ({filtered.length} shown / {candidates.length} evaluated)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1 bg-zinc-900 p-1 rounded-lg border border-zinc-800 text-xs font-mono">
                  {(
                    [
                      ['ALL', `All (${candidates.length})`],
                      ['PAYOUT_TARGET', `≥${minPayoutTarget}x Target`],
                      ['QUALIFIED', `Qualified (${report?.qualifiedCount ?? 0})`],
                      ['POSITIVE_EV', 'Conservative +EV'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setFilterMode(mode)}
                      className={`px-2.5 py-1 rounded transition cursor-pointer ${
                        filterMode === mode
                          ? 'bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 overflow-x-auto bg-zinc-950/60">
                <table className="w-full text-left text-xs font-mono tabular-nums border-collapse">
                  <thead>
                    <tr className="bg-zinc-900/80 text-zinc-400 border-b border-zinc-800 text-[10px] uppercase">
                      <th className="py-2 px-3">Market</th>
                      <th className="py-2 px-3">Contract &amp; Prediction</th>
                      <th className="py-2 px-3 text-center">Dur</th>
                      <th className="py-2 px-3 text-right">Payout</th>
                      <th className="py-2 px-3 text-right">Est / B.E.</th>
                      <th className="py-2 px-3 text-right">EV (Cons)</th>
                      <th className="py-2 px-3 text-right">OOS Trades &middot; Rate</th>
                      <th className="py-2 px-3">Validation / Reason</th>
                      <th className="py-2 px-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-zinc-500">
                          {isScanning ? 'Scanning markets, please wait...' : 'No contracts match this filter.'}
                        </td>
                      </tr>
                    ) : (
                      filtered.map((c) => (
                        <tr
                          key={c.id}
                          className={`hover:bg-zinc-900/50 transition ${
                            c.isQualified ? 'bg-emerald-500/5' : ''
                          }`}
                        >
                          <td className="py-2 px-3">
                            <span className="text-white font-bold block">{c.marketSymbol}</span>
                            <span className="text-[10px] text-zinc-500">
                              {c.isProposalVerified ? 'Deriv Quote' : 'Unverified'}
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            <span className="text-amber-300 font-bold block">{c.predictionValue}</span>
                            <span className="text-[10px] text-zinc-400">
                              {c.contractType} &middot; {c.barrierDisplay}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-center">
                            {c.duration}
                            {c.durationUnit}
                          </td>
                          <td className="py-2 px-3 text-right text-amber-300 font-bold">
                            ${c.breakdown.actualPayout.toFixed(2)} ({c.breakdown.payoutMultiplier}x)
                          </td>
                          <td className="py-2 px-3 text-right">
                            <span className="text-white font-bold">
                              {c.breakdown.estimatedWinProbPct.toFixed(1)}%
                            </span>{' '}
                            <span className="text-zinc-500">/ {c.breakdown.breakEvenProbPct.toFixed(1)}%</span>
                          </td>
                          <td className="py-2 px-3 text-right">
                            <span
                              className={`font-bold block ${
                                c.breakdown.expectedNetValue > 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {c.breakdown.expectedNetValue >= 0 ? '+' : ''}$
                              {c.breakdown.expectedNetValue.toFixed(3)}
                            </span>
                            <span className="text-[10px] text-zinc-500">
                              C: {c.breakdown.conservativeEV >= 0 ? '+' : ''}$
                              {c.breakdown.conservativeEV.toFixed(3)}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right">
                            <span className="text-cyan-300 block">
                              {c.breakdown.oosSampleCount}t ({c.breakdown.oosWinRatePct.toFixed(1)}%)
                            </span>
                            <span className="text-[10px] text-zinc-500">
                              {c.breakdown.maxObservedLossStreak}L &middot; z={c.breakdown.reliabilityZScore.toFixed(1)}
                            </span>
                          </td>
                          <td className="py-2 px-3 max-w-[210px]">
                            {c.isQualified ? (
                              <span className="text-emerald-400 font-bold">VALIDATED</span>
                            ) : (
                              <span className="text-zinc-400 line-clamp-2" title={c.rejectionReasons.join(' | ')}>
                                {c.rejectionReasons[0] ?? 'Not qualified'}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleApply(c)}
                              className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-emerald-500 hover:text-black text-zinc-200 border border-zinc-700 text-[10px] font-bold transition cursor-pointer"
                            >
                              Apply
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-zinc-800 bg-zinc-950 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400 font-mono">
          <span>
            Evaluated <strong className="text-zinc-200">{report?.contractsEvaluated ?? 0}</strong> contracts across{' '}
            <strong className="text-zinc-200">{report?.marketsScanned ?? 0}</strong> markets
            {report?.totalCombos ? ` (${report.combosAnalyzed ?? report.totalCombos}/${report.totalCombos} combos)` : ''}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
