/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  Crown,
  History,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Square,
  TrendingUp,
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

interface HighValueOpportunityPanelProps {
  report: HighValueScanReport | null;
  isScanning: boolean;
  scannerStatus: ScannerStatus;
  scannerError: string | null;
  isLastResultHistorical: boolean;
  scanProgress: ScannerProgressState;
  parameters: StrategyParameters;
  onUpdateParameters: (params: Partial<StrategyParameters>) => void;
  onRunScan: () => void;
  onStopScan: () => void;
  onApplyCandidate: (candidate: HighValueOpportunityCandidate) => void;
  onSimulateCandidate: (candidate: HighValueOpportunityCandidate) => void;
  onReactivateStrategy?: (strategyKeyId: string) => void;
  isSimulating?: boolean;
}

const PAYOUT_TARGET_OPTIONS = [
  { label: 'All +EV (≥1.05x)', value: 1.05 },
  { label: '1.5x+', value: 1.5 },
  { label: '2.0x+', value: 2.0 },
  { label: '3.0x+', value: 3.0 },
  { label: '5.0x+', value: 5.0 },
  { label: '8.0x+', value: 8.0 },
];

const SWITCH_THRESHOLD_OPTIONS = [
  { label: '$0.005', value: 0.005 },
  { label: '$0.015', value: 0.015 },
  { label: '$0.030', value: 0.03 },
  { label: '$0.050', value: 0.05 },
];

function renderPanelScannerStatus(status: ScannerStatus) {
  switch (status) {
    case 'CONNECTING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-mono font-bold bg-sky-950 text-sky-300 border border-sky-500/40">
          <Loader2 className="w-3 h-3 animate-spin" />
          CONNECTING
        </span>
      );
    case 'SCANNING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-950 text-emerald-300 border border-emerald-500/50">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
          SCANNING
        </span>
      );
    case 'VALIDATING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-950 text-amber-300 border border-amber-500/50">
          <Loader2 className="w-3 h-3 animate-spin" />
          VALIDATING
        </span>
      );
    case 'LIVE_MONITORING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/60">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
          LIVE MONITORING
        </span>
      );
    case 'COMPLETED':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          COMPLETED
        </span>
      );
    case 'ERROR':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-950 text-rose-300 border border-rose-500/50">
          <XCircle className="w-3 h-3 text-rose-400" />
          ERROR
        </span>
      );
    case 'IDLE':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-900 text-slate-300 border border-slate-700">
          <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
          IDLE
        </span>
      );
  }
}

function renderLiveOpportunityBadge(
  liveStatus: LiveOpportunityStatus | undefined,
  isHistorical: boolean
) {
  if (isHistorical) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-mono font-bold">
        <History className="w-3 h-3" />
        POTENTIALLY STALE (STOPPED)
      </span>
    );
  }
  switch (liveStatus) {
    case 'CHANGING':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-mono font-bold">
          <Activity className="w-3 h-3" />
          CHANGING
        </span>
      );
    case 'INVALIDATED':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-mono font-bold">
          <XCircle className="w-3 h-3" />
          INVALIDATED
        </span>
      );
    case 'REASSESSING':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 text-[10px] font-mono font-bold">
          <Loader2 className="w-3 h-3 animate-spin" />
          REASSESSING
        </span>
      );
    case 'NO_QUALIFIED_OPPORTUNITY':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-600 text-[10px] font-mono font-bold">
          NO QUALIFIED OPPORTUNITY
        </span>
      );
    case 'FRESH':
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-mono font-bold">
          <Clock className="w-3 h-3" />
          FRESH
        </span>
      );
  }
}

export const HighValueOpportunityPanel: React.FC<HighValueOpportunityPanelProps> = ({
  report,
  isScanning,
  scannerStatus,
  scannerError,
  isLastResultHistorical,
  scanProgress,
  parameters,
  onUpdateParameters,
  onRunScan,
  onStopScan,
  onApplyCandidate,
  onSimulateCandidate,
  onReactivateStrategy,
  isSimulating = false,
}) => {
  const [tableFilter, setTableFilter] = useState<'ALL' | 'PAYOUT_TARGET' | 'QUALIFIED'>('ALL');
  const currentTarget = parameters.minPayoutTarget ?? 1.5;
  const currentSwitchThreshold = parameters.switchingThresholdEV ?? 0.015;
  const compareDurations = parameters.compareDurations ?? [1, 3, 5];
  const isMultiDuration = compareDurations.length > 1;
  const isLiveMonitoring = scannerStatus === 'LIVE_MONITORING';
  const isScannerActive = isScanning || isLiveMonitoring;

  const filteredCandidates = useMemo(() => {
    if (!report) return [];
    const list = report.rankedCandidates.filter((c) => {
      if (tableFilter === 'QUALIFIED') return c.isQualified;
      if (tableFilter === 'PAYOUT_TARGET') return c.meetsPayoutTarget;
      return true;
    });
    return list.slice(0, 30);
  }, [report, tableFilter]);

  const top = report?.topOpportunity ?? null;
  const comboPct =
    scanProgress.totalCombos > 0
      ? Math.min(100, Math.round((scanProgress.combosAnalyzed / scanProgress.totalCombos) * 100))
      : 0;

  return (
    <section
      aria-label="Best Opportunity Scanner"
      className="rounded-2xl bg-[#040812] border border-emerald-500/35 shadow-[0_0_28px_rgba(16,185,129,0.1)] overflow-hidden"
    >
      {/* Top Signature Header & Manual START / STOP / Target / Switching Threshold Controls */}
      <div className="px-4 sm:px-6 py-4 bg-gradient-to-r from-black via-slate-950 to-black border-b border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-amber-300/90 uppercase tracking-wider mb-1">
            <Crown className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-bold">ALLAN KIBET SIGNATURE &middot; INTELLIGENT LIVE SCANNER</span>
            {renderPanelScannerStatus(scannerStatus)}
            {report && renderLiveOpportunityBadge(report.liveStatus, isLastResultHistorical)}
          </div>
          <h2 className="text-base sm:text-lg font-extrabold text-white tracking-tight">
            Adaptive Live Multi-Market Payout &amp; Expected-Value Engine
          </h2>
        </div>

        {/* Controls: Minimum Payout Target + Switch Threshold + Durations + START / STOP / RESCAN */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Configurable Minimum Payout Target */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
              Min Payout:
            </span>
            <div className="flex flex-wrap items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
              {PAYOUT_TARGET_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isScanning}
                  onClick={() => onUpdateParameters({ minPayoutTarget: opt.value })}
                  className={`min-h-[30px] px-2 py-1 rounded text-[11px] font-mono tabular-nums font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    Math.abs(currentTarget - opt.value) < 0.01
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Configurable Anti-Whipsaw Switching Threshold */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="text-[11px] font-mono text-slate-400 whitespace-nowrap"
              title="Minimum conservative EV advantage required before switching away from an active valid opportunity"
            >
              Switch &Delta;EV:
            </span>
            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
              {SWITCH_THRESHOLD_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isScanning}
                  onClick={() => onUpdateParameters({ switchingThresholdEV: opt.value })}
                  className={`min-h-[30px] px-2 py-1 rounded text-[11px] font-mono tabular-nums font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    Math.abs(currentSwitchThreshold - opt.value) < 0.001
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Duration Comparison Toggle */}
          <button
            type="button"
            disabled={isScanning}
            onClick={() =>
              onUpdateParameters({
                compareDurations: isMultiDuration
                  ? [Math.max(1, parameters.durationTicks ?? 1)]
                  : [1, 3, 5],
              })
            }
            className={`min-h-[42px] px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
              isMultiDuration
                ? 'bg-cyan-950/70 text-cyan-300 border-cyan-700/60'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
            title="Compare 1t, 3t, and 5t horizons alongside barrier contracts"
          >
            Durations: {compareDurations.map((d) => `${d}t`).join(' · ')}
          </button>

          {/* START SCANNING */}
          <button
            type="button"
            disabled={isScannerActive}
            onClick={onRunScan}
            className={`flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl text-xs font-mono font-black uppercase tracking-wider flex items-center justify-center gap-2 transition touch-manipulation cursor-pointer ${
              isScannerActive
                ? 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                : 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 shadow-[0_0_22px_rgba(16,185,129,0.4)]'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>START SCANNING</span>
          </button>

          {/* STOP SCANNING */}
          <button
            type="button"
            disabled={!isScannerActive}
            onClick={onStopScan}
            className={`flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl text-xs font-mono font-black uppercase tracking-wider flex items-center justify-center gap-2 transition touch-manipulation cursor-pointer ${
              !isScannerActive
                ? 'bg-slate-900/50 text-slate-600 border border-slate-800 cursor-not-allowed'
                : 'bg-rose-950 hover:bg-rose-900 text-rose-200 border border-rose-500/60 shadow-[0_0_18px_rgba(244,63,94,0.3)]'
            }`}
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            <span>STOP SCANNING</span>
          </button>

          {/* RESCAN MARKETS */}
          <button
            type="button"
            disabled={isScanning}
            onClick={onRunScan}
            className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-mono font-bold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-45"
            title="Fetch fresh live ticks and re-scan markets"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
            <span>Rescan</span>
          </button>
        </div>
      </div>

      {/* Live Scan Status, Live Monitoring Feed, or Error Banner */}
      {(isScannerActive || scannerStatus === 'ERROR') && (
        <div
          className={`px-4 sm:px-6 py-3 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono ${
            scannerStatus === 'ERROR'
              ? 'bg-rose-950/45 border-rose-500/40 text-rose-200'
              : 'bg-slate-900/95 border-slate-800 text-emerald-300'
          }`}
        >
          <div className="space-y-0.5">
            <div className="font-bold">
              {scannerStatus === 'ERROR'
                ? `ERROR: ${scannerError || 'Connection or analysis error during live scan.'}`
                : isLiveMonitoring && report
                ? `LIVE MONITORING (${report.marketsScanned} indices): ${report.liveStatusReason ?? scanProgress.phaseMessage}`
                : scanProgress.phaseMessage}
            </div>
            {isScanning && (
              <div className="text-[11px] text-slate-300 tabular-nums">
                Markets: <strong className="text-white">{scanProgress.current}/{scanProgress.total}</strong> &middot;
                Combinations Analyzed:{' '}
                <strong className="text-emerald-300">
                  {scanProgress.combosAnalyzed}/{scanProgress.totalCombos}
                </strong>{' '}
                ({comboPct}%)
              </div>
            )}
          </div>
          {isScanning ? (
            <div className="w-full sm:w-52 h-2 bg-slate-800 rounded-full overflow-hidden border border-slate-700 shrink-0">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-amber-400 transition-all duration-300"
                style={{ width: `${Math.max(6, comboPct)}%` }}
              />
            </div>
          ) : (
            isLiveMonitoring &&
            report?.lastTickProcessedAt && (
              <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                Last tick eval: {new Date(report.lastTickProcessedAt).toLocaleTimeString()}
              </span>
            )
          )}
        </div>
      )}

      {/* Historical / Potentially Stale Notice when Stopped */}
      {report && isLastResultHistorical && (
        <div className="px-4 sm:px-6 py-2 bg-amber-950/35 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-amber-200">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>POTENTIALLY STALE / HISTORICAL</strong> (last evaluated {new Date(report.scannedAt).toLocaleTimeString()}).{' '}
              {isScanning
                ? 'Fresh live re-scan running...'
                : 'Scanner stopped — live market feed halted; press START SCANNING for continuous live validation.'}
            </span>
          </div>
          <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold text-amber-300">
            STALE / HISTORICAL
          </span>
        </div>
      )}

      <div className="p-4 sm:p-6 space-y-5">
        {/* Empty / Initial State */}
        {!report && !isScanning && (
          <div className="py-6 px-4 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-bold text-white">
                Scanner Idle &mdash; Ready for Live Multi-Market Deriv Evaluation
              </p>
              <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
                Press <strong className="text-emerald-400">START SCANNING</strong> to fetch fresh live ticks and proposals across Rise/Fall, Over/Under, Even/Odd, Matches/Differs, and barrier contracts using conservative EV safety margins and out-of-sample walk-forward validation.
              </p>
            </div>
            <button
              type="button"
              onClick={onRunScan}
              className="shrink-0 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 font-mono text-xs font-bold uppercase tracking-wider flex items-center gap-2 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>START SCANNING</span>
            </button>
          </div>
        )}

        {/* Explicit Verdict Banner when scan ran */}
        {report && (
          <>
            {top ? (
              <div className="p-5 rounded-xl bg-gradient-to-br from-emerald-950/35 via-slate-900 to-slate-950 border border-emerald-500/50 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      <span className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 font-black uppercase">
                        BEST VALIDATED OPPORTUNITY
                      </span>
                      <span className="text-emerald-300 font-bold">
                        {top.marketName} ({top.marketSymbol})
                      </span>
                      <span className="text-slate-600">&middot;</span>
                      {renderLiveOpportunityBadge(report.liveStatus, isLastResultHistorical)}
                      {top.isProposalVerified && (
                        <>
                          <span className="text-slate-600">&middot;</span>
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Deriv Quote Verified
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-baseline gap-3">
                      <span className="text-2xl sm:text-3xl font-black font-mono text-white tabular-nums">
                        {top.predictionValue}
                      </span>
                      <span className="text-lg font-black font-mono text-amber-300 tabular-nums">
                        ${top.breakdown.actualPayout.toFixed(2)} Payout ({top.breakdown.payoutMultiplier}x)
                      </span>
                      <span className="text-sm font-mono text-emerald-400 font-bold tabular-nums">
                        Net +${top.breakdown.potentialNetProfit.toFixed(2)} on ${top.stake.toFixed(2)} stake
                      </span>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                      <span className="text-slate-400 font-mono">
                        Selection Reason:
                      </span>{' '}
                      {top.selectionReason ?? top.rationale}
                    </p>
                  </div>

                  {/* Primary Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onApplyCandidate(top)}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 font-mono text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Apply To Dashboard</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isSimulating}
                      onClick={() => onSimulateCandidate(top)}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 font-mono text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Simulate (${top.stake.toFixed(2)})</span>
                    </button>
                  </div>
                </div>

                {/* Full 16-Point Quantitative Best Opportunity Specification Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 pt-3 border-t border-slate-800/80 font-mono text-xs tabular-nums">
                  <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80">
                    <span className="text-[10px] text-slate-400 block uppercase">Market &amp; Family</span>
                    <span className="text-white font-bold block">{top.marketSymbol}</span>
                    <span className="text-[10px] text-slate-400 block">{top.strategyLabel} ({top.contractCategory})</span>
                  </div>
                  <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80">
                    <span className="text-[10px] text-slate-400 block uppercase">Direction &amp; Barrier</span>
                    <span className="text-amber-300 font-bold block">{top.recommendedDirection} ({top.contractType})</span>
                    <span className="text-[10px] text-slate-300 block">{top.barrierDisplay}</span>
                  </div>
                  <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80">
                    <span className="text-[10px] text-slate-400 block uppercase">Duration &amp; Stake</span>
                    <span className="text-white font-bold block">
                      {top.duration}
                      {top.durationUnit === 'm' ? ' min' : ' ticks'}
                    </span>
                    <span className="text-[10px] text-slate-300 block">Stake: ${top.stake.toFixed(2)} (Fixed)</span>
                  </div>
                  <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80">
                    <span className="text-[10px] text-slate-400 block uppercase">Verified Payout</span>
                    <span className="text-amber-300 font-bold block">
                      ${top.breakdown.actualPayout.toFixed(2)} ({top.breakdown.payoutMultiplier}x)
                    </span>
                    <span className="text-[10px] text-emerald-400 block">
                      Net: +${top.breakdown.potentialNetProfit.toFixed(2)}
                    </span>
                  </div>
                  <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80">
                    <span className="text-[10px] text-slate-400 block uppercase">Est Prob vs Break-Even</span>
                    <span className="text-white font-bold block">
                      {top.breakdown.estimatedWinProbPct.toFixed(1)}% <span className="text-slate-500 font-normal">/ BE {top.breakdown.breakEvenProbPct.toFixed(1)}%</span>
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      Cons: {top.breakdown.conservativeWinProbPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80">
                    <span className="text-[10px] text-slate-400 block uppercase">Expected Value</span>
                    <span className="text-emerald-400 font-black block">
                      +${top.breakdown.expectedNetValue.toFixed(3)} / trade
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      Cons EV: +${top.breakdown.conservativeEV.toFixed(3)}
                    </span>
                  </div>
                  <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80">
                    <span className="text-[10px] text-slate-400 block uppercase">OOS Performance</span>
                    <span className="text-cyan-300 font-bold block">
                      {top.breakdown.oosWinRatePct.toFixed(1)}% ({top.breakdown.oosSampleCount}t)
                    </span>
                    <span className="text-[10px] text-emerald-400 block">
                      OOS EV: +${top.breakdown.oosEV.toFixed(3)}
                    </span>
                  </div>
                  <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80">
                    <span className="text-[10px] text-slate-400 block uppercase">Sample &amp; Z-Score</span>
                    <span className="text-white font-bold block">{top.sampleSize} ticks</span>
                    <span className="text-[10px] text-slate-400 block">
                      z = {top.breakdown.reliabilityZScore.toFixed(2)} (&plusmn;{top.breakdown.uncertaintyMarginPct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80 col-span-2">
                    <span className="text-[10px] text-slate-400 block uppercase">Market Regime &amp; Volatility</span>
                    <span className="text-cyan-300 font-bold block">
                      {top.volatilityMetrics?.regimeLabel ?? top.regimeStatus}
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      Vol Ratio: {top.volatilityMetrics?.volatilityRatio.toFixed(2) ?? '1.00'}x &middot; Risk Index: {top.breakdown.marketRiskScore}/100
                    </span>
                  </div>
                  <div className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80 col-span-2">
                    <span className="text-[10px] text-slate-400 block uppercase">Freshness &amp; Last Analysis</span>
                    <span className="text-emerald-300 font-bold block">
                      {isLastResultHistorical ? 'STALE / HISTORICAL (STOPPED)' : report.liveStatus ?? 'FRESH'}
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      Analyzed: {new Date(top.lastEvaluatedAt ?? report.scannedAt).toLocaleTimeString()}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-5 rounded-xl bg-slate-900/90 border border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono">
                      <span className="text-sm sm:text-base font-black text-amber-300 uppercase">
                        {report.liveStatus === 'INVALIDATED' ? 'PREVIOUS SIGNAL INVALIDATED — NO TRADE' : 'NO QUALIFIED OPPORTUNITY'}
                      </span>
                      {renderLiveOpportunityBadge(report.liveStatus, isLastResultHistorical)}
                      <span className="text-xs text-slate-400 tabular-nums">
                        Target &ge;{report.minPayoutTarget}x &middot; {report.contractsEvaluated} contracts across {report.marketsScanned} markets
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                      {report.liveStatusReason ?? report.statusReason}
                    </p>
                  </div>
                </div>
                <div className="text-xs font-mono text-slate-400 shrink-0 tabular-nums">
                  {isLastResultHistorical ? 'Stale · ' : ''}Evaluated {new Date(report.scannedAt).toLocaleTimeString()}
                </div>
              </div>
            )}

            {/* Cross-Market Volatility Overview + Dynamic Switch Log + Suspended Strategies */}
            {(report.volatilityOverview?.length || report.switchHistory?.length || report.suspendedStrategies?.length) && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs font-mono">
                {report.volatilityOverview && report.volatilityOverview.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
                    <div className="text-[10px] font-bold uppercase text-cyan-300 flex items-center justify-between">
                      <span>Cross-Market Volatility &amp; Regime</span>
                      <span className="text-slate-500">{report.volatilityOverview.length} indices</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {report.volatilityOverview.slice(0, 10).map((vm) => (
                        <span
                          key={vm.marketSymbol}
                          title={`${vm.marketName}: ${vm.regimeLabel} (short ${vm.shortVolatility}, long ${vm.longVolatility})`}
                          className={`px-2 py-0.5 rounded text-[10px] border tabular-nums ${
                            vm.isVolatilityShift || vm.regimeStatus === 'REGIME_SHIFT_DETECTED'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                              : 'bg-slate-950 text-slate-300 border-slate-800'
                          }`}
                        >
                          {vm.marketSymbol} {vm.volatilityRatio.toFixed(2)}x
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {report.switchHistory && report.switchHistory.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase text-emerald-300">
                      Dynamic Switch History
                    </div>
                    <div className="space-y-1 max-h-24 overflow-y-auto">
                      {report.switchHistory.slice(0, 4).map((ev, i) => (
                        <div key={`${ev.timestamp}-${i}`} className="text-[10px] text-slate-300 leading-snug">
                          <span className="text-slate-500">{new Date(ev.timestamp).toLocaleTimeString()}</span>{' '}
                          <span className="text-amber-300 font-bold">{ev.eventType}</span>: {ev.reason}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {report.suspendedStrategies && report.suspendedStrategies.length > 0 && (
                  <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/40 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase text-rose-300">
                      Loss-Prevention Strategy Suspensions ({report.suspendedStrategies.length})
                    </div>
                    <div className="space-y-1.5 max-h-24 overflow-y-auto">
                      {report.suspendedStrategies.map((sus) => (
                        <div key={sus.strategyKeyId} className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="text-rose-200 truncate" title={sus.reason}>
                            {sus.marketSymbol} {sus.contractType} ({sus.consecutiveLosses}L, WR {sus.recentWinRatePct}%)
                          </span>
                          {onReactivateStrategy && (
                            <button
                              type="button"
                              onClick={() => onReactivateStrategy(sus.strategyKeyId)}
                              className="px-2 py-0.5 rounded bg-slate-900 hover:bg-emerald-500 hover:text-slate-950 text-emerald-300 border border-emerald-500/40 font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                              title="Reset consecutive-loss window and require fresh statistical validation"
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
              </div>
            )}

            {/* Ranked Multi-Contract Comparison Table */}
            <div className="space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                  <span className="font-bold uppercase">
                    Ranked Contract Evaluations (Top {filteredCandidates.length} of{' '}
                    {report.contractsEvaluated})
                  </span>
                  <span className="text-slate-600">&middot;</span>
                  <span className="text-emerald-400 font-bold tabular-nums">
                    {report.qualifiedCount} validated
                  </span>
                </div>

                <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-[11px] font-mono">
                  <button
                    type="button"
                    onClick={() => setTableFilter('ALL')}
                    className={`px-2.5 py-1 rounded cursor-pointer ${
                      tableFilter === 'ALL'
                        ? 'bg-slate-800 text-white font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    All Ranked
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableFilter('PAYOUT_TARGET')}
                    className={`px-2.5 py-1 rounded cursor-pointer ${
                      tableFilter === 'PAYOUT_TARGET'
                        ? 'bg-amber-500/20 text-amber-300 font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    &ge;{report.minPayoutTarget}x Target
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableFilter('QUALIFIED')}
                    className={`px-2.5 py-1 rounded cursor-pointer ${
                      tableFilter === 'QUALIFIED'
                        ? 'bg-emerald-500/20 text-emerald-300 font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Qualified ({report.qualifiedCount})
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto max-h-80 overflow-y-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-[11px] font-mono tabular-nums border-collapse">
                  <thead className="bg-slate-900 text-slate-400 uppercase text-[10px] border-b border-slate-800 sticky top-0">
                    <tr>
                      <th className="py-2 px-2.5">#</th>
                      <th className="py-2 px-2.5">Market</th>
                      <th className="py-2 px-2.5">Contract &amp; Prediction</th>
                      <th className="py-2 px-2.5 text-center">Dur</th>
                      <th className="py-2 px-2.5 text-right">Payout</th>
                      <th className="py-2 px-2.5 text-right">Net Profit</th>
                      <th className="py-2 px-2.5 text-right">Est / B.E.</th>
                      <th className="py-2 px-2.5 text-right">EV (Cons)</th>
                      <th className="py-2 px-2.5 text-right">OOS Trades &middot; Rate</th>
                      <th className="py-2 px-2.5">Status / Rejection</th>
                      <th className="py-2 px-2.5 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 bg-slate-950/80 text-slate-200">
                    {filteredCandidates.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-6 text-center text-slate-500">
                          No candidates match the selected filter.
                        </td>
                      </tr>
                    ) : (
                      filteredCandidates.map((c, idx) => (
                        <tr
                          key={c.id}
                          className={`hover:bg-slate-900/70 transition-colors ${
                            c.isQualified ? 'bg-emerald-950/20' : ''
                          }`}
                        >
                          <td className="py-2 px-2.5 text-slate-500">{idx + 1}</td>
                          <td className="py-2 px-2.5">
                            <span className="font-bold text-white block">{c.marketSymbol}</span>
                            <span className="text-[10px] text-slate-500 block truncate max-w-[110px]">
                              {c.isProposalVerified ? 'Deriv Quote' : 'Unverified'}
                            </span>
                          </td>
                          <td className="py-2 px-2.5">
                            <span className="font-bold text-amber-300">{c.predictionValue}</span>
                            <span className="text-[10px] text-slate-400 block">
                              {c.contractType} &middot; {c.barrierDisplay}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-center text-slate-300">
                            {c.duration}
                            {c.durationUnit}
                          </td>
                          <td className="py-2 px-2.5 text-right font-bold text-amber-300">
                            ${c.breakdown.actualPayout.toFixed(2)}
                            <span className="block text-[10px] text-slate-400 font-normal">
                              {c.breakdown.payoutMultiplier}x
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-right text-emerald-300 font-bold">
                            +${c.breakdown.potentialNetProfit.toFixed(2)}
                          </td>
                          <td className="py-2 px-2.5 text-right">
                            <span className="text-white font-bold block">
                              {c.breakdown.estimatedWinProbPct.toFixed(1)}%
                            </span>
                            <span className="text-[10px] text-slate-400 block">
                              BE {c.breakdown.breakEvenProbPct.toFixed(1)}%
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-right">
                            <span
                              className={`font-bold block ${
                                c.breakdown.expectedNetValue > 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {c.breakdown.expectedNetValue >= 0 ? '+' : ''}$
                              {c.breakdown.expectedNetValue.toFixed(3)}
                            </span>
                            <span
                              className={`text-[10px] block ${
                                c.breakdown.conservativeEV > 0 ? 'text-emerald-300' : 'text-slate-500'
                              }`}
                            >
                              C: {c.breakdown.conservativeEV >= 0 ? '+' : ''}$
                              {c.breakdown.conservativeEV.toFixed(3)}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-right">
                            <span className="text-cyan-300 block">
                              {c.breakdown.oosSampleCount}t ({c.breakdown.oosWinRatePct.toFixed(1)}%)
                            </span>
                            <span className="text-[10px] text-slate-400 block">
                              Max {c.breakdown.maxObservedLossStreak}L &middot; z=
                              {c.breakdown.reliabilityZScore.toFixed(1)}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 max-w-[220px]">
                            {c.isQualified ? (
                              <span className="text-emerald-400 font-bold">
                                VALIDATED (+EV &amp; OOS)
                              </span>
                            ) : (
                              <span className="text-slate-400 line-clamp-2" title={c.rejectionReasons.join(' | ')}>
                                {c.rejectionReasons[0] ?? 'Not qualified'}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => onApplyCandidate(c)}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 text-slate-200 border border-slate-700 text-[10px] font-bold transition cursor-pointer"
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
          </>
        )}
      </div>
    </section>
  );
};
