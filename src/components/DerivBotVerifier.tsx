/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  Bot,
  Sliders,
  ShieldAlert,
  ArrowRight,
  Info,
  ShieldCheck,
  RotateCcw,
} from 'lucide-react';
import { AuthoritativeRecommendation } from '../types/strategy';

interface DerivBotVerifierProps {
  recommendation: AuthoritativeRecommendation;
  onCopyParameters: () => void;
  isCopied: boolean;
}

interface ParameterMismatch {
  field: string;
  expected: string;
  actual: string;
  hint: string;
  severity: 'CRITICAL' | 'WARNING';
}

export const DerivBotVerifier: React.FC<DerivBotVerifierProps> = ({
  recommendation,
  onCopyParameters,
  isCopied,
}) => {
  const expectedBarrierStr =
    recommendation.barrier_string ??
    (recommendation.barrier !== null
      ? String(recommendation.barrier)
      : recommendation.target_digit !== null
      ? String(recommendation.target_digit)
      : '');
  const expectedUnitCode: 't' | 's' | 'm' =
    recommendation.duration_unit === 'ticks'
      ? 't'
      : recommendation.duration_unit === 'minutes'
      ? 'm'
      : 's';

  // Configured Deriv Bot inputs
  const [botMarket, setBotMarket] = useState<string>(recommendation.market_symbol);
  const [botContractType, setBotContractType] = useState<string>(recommendation.contract_type);
  const [botBarrierOrTarget, setBotBarrierOrTarget] = useState<string>(expectedBarrierStr);
  const [botDuration, setBotDuration] = useState<number>(recommendation.duration_value);
  const [botDurationUnit, setBotDurationUnit] = useState<'t' | 's' | 'm'>(expectedUnitCode);
  const [lastSyncedRecId, setLastSyncedRecId] = useState<string>(
    `${recommendation.market_symbol}-${recommendation.contract_type}-${recommendation.prediction_value}-${recommendation.duration_value}-${recommendation.duration_unit}-${recommendation.analysis_timestamp}`
  );

  // Sync inputs when the authoritative recommendation changes market or strategy target
  useEffect(() => {
    const recId = `${recommendation.market_symbol}-${recommendation.contract_type}-${recommendation.prediction_value}-${recommendation.duration_value}-${recommendation.duration_unit}-${recommendation.analysis_timestamp}`;
    if (recId !== lastSyncedRecId) {
      setBotMarket(recommendation.market_symbol);
      setBotContractType(recommendation.contract_type);
      setBotBarrierOrTarget(expectedBarrierStr);
      setBotDuration(recommendation.duration_value);
      setBotDurationUnit(expectedUnitCode);
      setLastSyncedRecId(recId);
    }
  }, [recommendation, lastSyncedRecId, expectedBarrierStr, expectedUnitCode]);

  // Comprehensive contract validation engine
  const verification = useMemo(() => {
    const mismatches: ParameterMismatch[] = [];

    // 1. Market Symbol Validation
    const cleanBotMarket = botMarket.trim().toUpperCase();
    const cleanExpectedMarket = recommendation.market_symbol.trim().toUpperCase();
    if (cleanBotMarket !== cleanExpectedMarket) {
      mismatches.push({
        field: 'Market Symbol',
        expected: recommendation.market_symbol,
        actual: botMarket.trim() || 'Empty / Unset',
        hint: `Configure Deriv Bot market to "${recommendation.market_symbol}" (${recommendation.market_name}).`,
        severity: 'CRITICAL',
      });
    }

    // 2. Contract Type Validation (Matches: DIGITMATCH, Differs: DIGITDIFF, Over: DIGITOVER, Under: DIGITUNDER, Even: DIGITEVEN, Odd: DIGITODD)
    const cleanBotType = botContractType.trim().toUpperCase();
    const cleanExpectedType = recommendation.contract_type.trim().toUpperCase();
    if (cleanBotType !== cleanExpectedType) {
      mismatches.push({
        field: 'Contract Trade Type',
        expected: recommendation.contract_type,
        actual: botContractType || 'Empty / Unset',
        hint: `Change trade type in Deriv Bot to "${recommendation.contract_type}". Current odds assume ${cleanExpectedType}.`,
        severity: 'CRITICAL',
      });
    }

    // 3. Target Digit or Barrier Validation
    const isOverUnder = cleanExpectedType === 'DIGITOVER' || cleanExpectedType === 'DIGITUNDER';
    const isMatchesDiffers = cleanExpectedType === 'DIGITMATCH' || cleanExpectedType === 'DIGITDIFF';
    const isOffsetBarrier =
      cleanExpectedType === 'HIGHER' ||
      cleanExpectedType === 'LOWER' ||
      cleanExpectedType === 'ONETOUCH' ||
      cleanExpectedType === 'NOTOUCH' ||
      cleanExpectedType === 'EXPIRYRANGE' ||
      cleanExpectedType === 'EXPIRYMISS';

    if (isOverUnder) {
      const expectedBarrier = recommendation.barrier !== null ? String(recommendation.barrier) : null;
      if (expectedBarrier !== null && botBarrierOrTarget.trim() !== expectedBarrier) {
        mismatches.push({
          field: 'Barrier Digit',
          expected: expectedBarrier,
          actual: botBarrierOrTarget.trim() || 'Unset',
          hint: `Set barrier digit in Deriv Bot strictly to ${expectedBarrier}. In Deriv contracts, equality to barrier loses on both Over and Under!`,
          severity: 'CRITICAL',
        });
      }
    } else if (isMatchesDiffers) {
      const expectedTarget = recommendation.target_digit !== null ? String(recommendation.target_digit) : null;
      if (expectedTarget !== null && botBarrierOrTarget.trim() !== expectedTarget) {
        mismatches.push({
          field: 'Target Digit (Prediction Digit)',
          expected: expectedTarget,
          actual: botBarrierOrTarget.trim() || 'Unset',
          hint: `Set target digit in Deriv Bot strictly to ${expectedTarget}. ${
            cleanExpectedType === 'DIGITDIFF'
              ? 'Differs wins only when the next digit is NOT this target.'
              : 'Matches wins only when the next digit MATCHES this exact target.'
          }`,
          severity: 'CRITICAL',
        });
      }
    } else if (isOffsetBarrier && expectedBarrierStr) {
      if (botBarrierOrTarget.trim() !== expectedBarrierStr) {
        mismatches.push({
          field: 'Price Barrier Offset',
          expected: expectedBarrierStr,
          actual: botBarrierOrTarget.trim() || 'Unset',
          hint: `Configure Deriv barrier offset strictly to ${expectedBarrierStr} for ${cleanExpectedType}.`,
          severity: 'CRITICAL',
        });
      }
    }

    // 4. Duration & Duration Unit Validation
    const expectedDuration = recommendation.duration_value;
    const expectedUnit = expectedUnitCode;
    if (botDuration !== expectedDuration || botDurationUnit !== expectedUnit) {
      mismatches.push({
        field: 'Duration & Unit',
        expected: `${expectedDuration} ${recommendation.duration_unit}`,
        actual: `${botDuration} ${botDurationUnit === 't' ? 'ticks' : botDurationUnit === 'm' ? 'minutes' : 'seconds'}`,
        hint: `Statistical edge was evaluated for ${expectedDuration} ${recommendation.duration_unit}. Multi-tick duration changes probability distribution!`,
        severity: 'CRITICAL',
      });
    }

    const isMatch = mismatches.length === 0;
    return { isMatch, mismatches };
  }, [botMarket, botContractType, botBarrierOrTarget, botDuration, botDurationUnit, recommendation, expectedBarrierStr, expectedUnitCode]);

  // Reset to Recommendation
  const handleResetToRecommendation = () => {
    setBotMarket(recommendation.market_symbol);
    setBotContractType(recommendation.contract_type);
    setBotBarrierOrTarget(expectedBarrierStr);
    setBotDuration(recommendation.duration_value);
    setBotDurationUnit(expectedUnitCode);
  };

  // Copy parameters & synchronize
  const handleCopyAndSync = () => {
    handleResetToRecommendation();
    onCopyParameters();
  };

  const isBarrierRequired = recommendation.barrier !== null || Boolean(recommendation.barrier_string);
  const isTargetRequired = recommendation.target_digit !== null;
  const isDigitConfigRequired = isBarrierRequired || isTargetRequired;

  return (
    <div className="bg-slate-950/95 border border-slate-800 rounded-xl p-4 sm:p-5 mt-4 space-y-4 shadow-xl">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-sky-950 border border-sky-800/80 flex items-center justify-center text-sky-400 shadow-md">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white tracking-wide flex items-center gap-2 font-mono">
              <span>Deriv Bot Parameter Match Verifier</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-950 border border-sky-800 text-sky-300">
                Anti-Mismatch Engine
              </span>
            </h3>
            <p className="text-xs text-slate-400">
              Validates that your configured Deriv Bot parameters strictly match the evaluated contract to prevent unintended losses.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyAndSync}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-mono text-xs font-bold shadow-lg shadow-emerald-950/60 transition-all cursor-pointer"
            title="Copy exact specification and synchronize verifier"
          >
            {isCopied ? <Check className="w-3.5 h-3.5 text-white" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{isCopied ? 'COPIED & SYNCED!' : 'COPY PARAMETERS'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetToRecommendation}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-slate-850 text-slate-300 hover:text-white font-mono text-xs border border-slate-700 transition-colors cursor-pointer"
            title="Restore every parameter to the exact evaluated recommendation"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Rec</span>
          </button>
        </div>
      </div>

      {/* Mismatch Alert or Verified Banner */}
      {!verification.isMatch ? (
        <div className="p-4 rounded-xl bg-rose-950/80 border border-rose-800 text-rose-200 text-xs space-y-3 shadow-inner">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-rose-300 text-sm">
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
              <span>STRATEGY MISMATCH DETECTED ({verification.mismatches.length} conflict{verification.mismatches.length > 1 ? 's' : ''})</span>
            </div>
            <span className="text-[10px] font-mono font-bold bg-rose-900/80 text-rose-300 px-2 py-0.5 rounded border border-rose-700">
              EXECUTION BLOCKED
            </span>
          </div>

          <p className="text-[11px] text-rose-200/90 leading-relaxed">
            Your configured Deriv Bot parameters do not match the evaluated contract. Running Deriv Bot with mismatched parameters (e.g. trading target digit 3 when the statistical edge was validated for target 0) will execute trades against unfavorable odds and cause consecutive losses!
          </p>

          <div className="grid grid-cols-1 gap-2 pt-1 font-mono text-xs">
            {verification.mismatches.map((m, i) => (
              <div
                key={i}
                className="p-3 rounded-lg bg-black/60 border border-rose-900/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <span className="text-slate-400 font-bold">{m.field}:</span>
                  <span className="text-amber-400 line-through bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-900/50">
                    {m.actual}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span className="text-emerald-400 font-bold bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-800">
                    {m.expected}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 font-sans italic">
                  {m.hint}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-rose-300 font-medium">
              Click &quot;Reset to Rec&quot; or &quot;COPY PARAMETERS&quot; to restore all fields immediately.
            </span>
            <button
              type="button"
              onClick={handleResetToRecommendation}
              className="text-xs font-bold text-amber-300 hover:text-white underline cursor-pointer"
            >
              Fix All Conflicts Now &rarr;
            </button>
          </div>
        </div>
      ) : (
        <div className="p-3.5 rounded-xl bg-emerald-950/70 border border-emerald-800/80 text-emerald-200 text-xs flex items-center justify-between gap-3 shadow-md shadow-emerald-950/40">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <div>
              <div className="font-bold text-emerald-300 text-xs uppercase tracking-wide font-mono">
                PERFECT PARAMETER MATCH (0 Conflicts)
              </div>
              <div className="text-[11px] text-emerald-200/90 font-sans mt-0.5">
                All 5 contract parameters match the authoritative recommendation ({recommendation.market_symbol} &middot; {recommendation.contract_type} {recommendation.prediction_value} &middot; {recommendation.duration_value} {recommendation.duration_unit}).
              </div>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2.5 py-1 rounded bg-emerald-900/80 text-emerald-200 border border-emerald-700">
            <ShieldCheck className="w-3.5 h-3.5" />
            VERIFIED FOR BOT EXECUTION
          </span>
        </div>
      )}

      {/* Interactive Parameter Form with Live Revalidation */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs font-mono">
        {/* 1. Market Symbol */}
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 uppercase tracking-wider block font-bold">
            1. Bot Market
          </label>
          <input
            type="text"
            value={botMarket}
            onChange={(e) => setBotMarket(e.target.value)}
            className={`w-full bg-slate-900 border rounded-lg px-2.5 py-2 text-white font-mono focus:outline-none transition-colors ${
              botMarket.trim().toUpperCase() === recommendation.market_symbol.toUpperCase()
                ? 'border-emerald-600/80 focus:border-emerald-500'
                : 'border-rose-600 focus:border-rose-500'
            }`}
            placeholder="e.g. R_100"
          />
          <div className="text-[10px] text-slate-500 flex items-center justify-between">
            <span>Expected:</span>
            <strong className="text-emerald-400 font-bold">{recommendation.market_symbol}</strong>
          </div>
        </div>

        {/* 2. Contract Trade Type */}
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 uppercase tracking-wider block font-bold">
            2. Bot Trade Type
          </label>
          <select
            value={botContractType}
            onChange={(e) => setBotContractType(e.target.value)}
            className={`w-full bg-slate-900 border rounded-lg px-2.5 py-2 text-white font-mono focus:outline-none transition-colors ${
              botContractType.toUpperCase() === recommendation.contract_type.toUpperCase()
                ? 'border-emerald-600/80 focus:border-emerald-500'
                : 'border-rose-600 focus:border-rose-500'
            }`}
          >
            <option value="DIGITMATCH">DIGITMATCH (Matches)</option>
            <option value="DIGITDIFF">DIGITDIFF (Differs)</option>
            <option value="DIGITOVER">DIGITOVER (Over)</option>
            <option value="DIGITUNDER">DIGITUNDER (Under)</option>
            <option value="DIGITEVEN">DIGITEVEN (Even)</option>
            <option value="DIGITODD">DIGITODD (Odd)</option>
            <option value="CALL">CALL (Rise)</option>
            <option value="PUT">PUT (Fall)</option>
            <option value="HIGHER">HIGHER</option>
            <option value="LOWER">LOWER</option>
            <option value="ONETOUCH">ONETOUCH (Touch)</option>
            <option value="NOTOUCH">NOTOUCH (No Touch)</option>
            <option value="EXPIRYRANGE">EXPIRYRANGE (Ends Between)</option>
            <option value="EXPIRYMISS">EXPIRYMISS (Ends Outside)</option>
          </select>
          <div className="text-[10px] text-slate-500 flex items-center justify-between">
            <span>Expected:</span>
            <strong className="text-emerald-400 font-bold">{recommendation.contract_type}</strong>
          </div>
        </div>

        {/* 3. Target Digit / Barrier */}
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 uppercase tracking-wider block font-bold">
            3. {recommendation.barrier_string ? 'Barrier Offset' : isBarrierRequired ? 'Barrier (0-9)' : isTargetRequired ? 'Target Digit (0-9)' : 'Target / Barrier'}
          </label>
          <input
            type={recommendation.barrier_string ? 'text' : 'number'}
            min={recommendation.barrier_string ? undefined : '0'}
            max={recommendation.barrier_string ? undefined : '9'}
            disabled={!isDigitConfigRequired}
            value={isDigitConfigRequired ? botBarrierOrTarget : ''}
            onChange={(e) => setBotBarrierOrTarget(e.target.value)}
            placeholder={isDigitConfigRequired ? (recommendation.barrier_string || '0-9') : 'N/A (Spot/Parity)'}
            className={`w-full bg-slate-900 border rounded-lg px-2.5 py-2 text-white font-mono focus:outline-none transition-colors ${
              !isDigitConfigRequired
                ? 'opacity-40 border-slate-800 cursor-not-allowed bg-slate-950'
                : botBarrierOrTarget.trim() === expectedBarrierStr
                ? 'border-emerald-600/80 focus:border-emerald-500'
                : 'border-rose-600 focus:border-rose-500'
            }`}
          />
          <div className="text-[10px] text-slate-500 flex items-center justify-between">
            <span>Expected:</span>
            <strong className="text-emerald-400 font-bold">
              {expectedBarrierStr || 'N/A'}
            </strong>
          </div>
        </div>

        {/* 4. Duration & Unit */}
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 uppercase tracking-wider block font-bold">
            4. Duration &amp; Unit
          </label>
          <div className="flex gap-1.5">
            <input
              type="number"
              min="1"
              max="10"
              value={botDuration}
              onChange={(e) => setBotDuration(parseInt(e.target.value, 10) || 1)}
              className={`w-2/3 bg-slate-900 border rounded-lg px-2.5 py-2 text-white font-mono focus:outline-none transition-colors ${
                botDuration === recommendation.duration_value
                  ? 'border-emerald-600/80 focus:border-emerald-500'
                  : 'border-rose-600 focus:border-rose-500'
              }`}
            />
            <select
              value={botDurationUnit}
              onChange={(e) => setBotDurationUnit(e.target.value as 't' | 's' | 'm')}
              className="w-1/3 bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-white font-mono focus:outline-none"
            >
              <option value="t">t</option>
              <option value="s">s</option>
              <option value="m">m</option>
            </select>
          </div>
          <div className="text-[10px] text-slate-500 flex items-center justify-between">
            <span>Expected:</span>
            <strong className="text-emerald-400 font-bold">
              {recommendation.duration_value} {recommendation.duration_unit}
            </strong>
          </div>
        </div>
      </div>
    </div>
  );
};
