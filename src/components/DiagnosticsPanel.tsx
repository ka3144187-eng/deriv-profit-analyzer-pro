/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Globe,
  Radio,
  RefreshCw,
  Terminal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { ConnectionDiagnostics } from '../types/deriv';

interface DiagnosticsPanelProps {
  diagnostics: ConnectionDiagnostics;
  onSendPing: () => void;
  onReconnect: () => void;
}

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  diagnostics,
  onSendPing,
  onReconnect,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);

  const handleCopyDiagnostics = () => {
    navigator.clipboard.writeText(JSON.stringify(diagnostics, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getFailureCauseBadge = () => {
    switch (diagnostics.failureCause) {
      case 'NETWORK_FAILURE':
        return (
          <span className="text-rose-400 font-mono font-semibold bg-rose-950/60 px-2 py-0.5 rounded border border-rose-800/60">
            NETWORK FAILURE (Connection dropped or offline)
          </span>
        );
      case 'INVALID_ENDPOINT':
        return (
          <span className="text-amber-400 font-mono font-semibold bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/60">
            INVALID ENDPOINT (DNS / URL failure)
          </span>
        );
      case 'BROWSER_RESTRICTION':
        return (
          <span className="text-amber-400 font-mono font-semibold bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/60">
            BROWSER RESTRICTION (CORS / Adblocker / Security policy)
          </span>
        );
      case 'API_RESPONSE_ERROR':
        return (
          <span className="text-rose-400 font-mono font-semibold bg-rose-950/60 px-2 py-0.5 rounded border border-rose-800/60">
            API ERROR (Deriv API rejected request)
          </span>
        );
      case 'NONE':
      default:
        return (
          <span className="text-emerald-400 font-mono font-semibold bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800/60">
            NONE (Healthy)
          </span>
        );
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-lg">
      {/* Header bar of Diagnostics */}
      <div
        onClick={() => setIsExpanded(!isExpanded)}
        className="px-4 py-3 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between cursor-pointer select-none hover:bg-slate-950 transition-colors"
      >
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-emerald-400" />
          <h2 className="text-xs font-bold text-white uppercase tracking-wider">
            Connection Diagnostics Monitor
          </h2>
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold border ${
              diagnostics.connectionState === 'CONNECTED'
                ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800/60'
                : diagnostics.connectionState === 'RECONNECTING'
                ? 'bg-amber-950/80 text-amber-300 border-amber-800/60'
                : 'bg-rose-950/80 text-rose-300 border-rose-800/60'
            }`}
          >
            {diagnostics.connectionState}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">
            Active Markets: <strong className="text-white">{diagnostics.activeMarketCount}</strong>
          </span>
          <button
            type="button"
            className="text-slate-400 hover:text-white transition-colors"
            aria-label="Toggle diagnostics panel"
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Expanded Diagnostics Body */}
      {isExpanded && (
        <div className="p-4 sm:p-5 space-y-4 text-xs font-mono">
          {/* Main Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* 1. WebSocket Endpoint */}
            <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/80">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">
                WebSocket Endpoint
              </span>
              <span className="text-slate-200 break-all text-[11px] font-semibold block">
                {diagnostics.endpoint}
              </span>
            </div>

            {/* 2. Connection State & Reconnects */}
            <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/80">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">
                Connection State / Retries
              </span>
              <div className="flex items-center gap-2">
                <span
                  className={`text-sm font-bold ${
                    diagnostics.connectionState === 'CONNECTED'
                      ? 'text-emerald-400'
                      : diagnostics.connectionState === 'RECONNECTING'
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  {diagnostics.connectionState}
                </span>
                <span className="text-slate-500 text-[11px]">
                  (Retries: {diagnostics.reconnectAttempts})
                </span>
              </div>
            </div>

            {/* 3. Last Successful Connection Time */}
            <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/80">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1 flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-500" />
                <span>Last Connected Time</span>
              </span>
              <span className="text-slate-300 text-[11px] block truncate">
                {diagnostics.lastSuccessfulConnectionTime
                  ? new Date(diagnostics.lastSuccessfulConnectionTime).toLocaleTimeString()
                  : 'Never'}
              </span>
            </div>

            {/* 4. Active Market Count & Selected Symbol */}
            <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/80">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">
                Active Markets / Symbol
              </span>
              <div className="flex items-baseline justify-between">
                <span className="text-slate-200 text-sm font-bold">
                  {diagnostics.activeMarketCount} markets
                </span>
                <span className="text-emerald-400 font-bold text-xs">
                  {diagnostics.selectedSymbol || 'None selected'}
                </span>
              </div>
            </div>
          </div>

          {/* Messages & Responses Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/80">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">
                Last Message Received
              </span>
              <div className="flex items-center justify-between text-slate-300 text-[11px]">
                <span className="font-bold text-emerald-400">
                  {diagnostics.lastMessageType || 'None yet'}
                </span>
                <span className="text-slate-500">
                  {diagnostics.lastMessageReceivedTime
                    ? new Date(diagnostics.lastMessageReceivedTime).toLocaleTimeString()
                    : '--'}
                </span>
              </div>
            </div>

            <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/80">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">
                Diagnostic Failure Classification
              </span>
              <div>{getFailureCauseBadge()}</div>
            </div>
          </div>

          {/* Last API Response Preview */}
          <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/80">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">
              Last Received API Raw Response Preview
            </span>
            <pre className="text-[11px] text-slate-300 font-mono whitespace-pre-wrap break-all overflow-x-auto max-h-20 bg-slate-900/60 p-2 rounded border border-slate-800/50">
              {diagnostics.lastReceivedApiResponse || 'No response recorded yet.'}
            </pre>
          </div>

          {/* Error Message and Close Codes (if present) */}
          {(diagnostics.lastErrorMessage || diagnostics.lastCloseCode) && (
            <div className="p-3 bg-rose-950/30 rounded-lg border border-rose-800/60 text-rose-200">
              <div className="flex items-center gap-2 mb-1">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span className="font-bold text-xs text-rose-300 uppercase">
                  Connection Error &amp; Close Status
                </span>
              </div>
              {diagnostics.lastErrorMessage && (
                <p className="text-xs text-rose-200">{diagnostics.lastErrorMessage}</p>
              )}
              {diagnostics.lastCloseCode !== null && (
                <p className="text-[11px] text-rose-300 mt-1">
                  Close Code: <strong>{diagnostics.lastCloseCode}</strong> &middot; Reason:{' '}
                  <strong>{diagnostics.lastCloseReason || 'None given'}</strong>
                </p>
              )}
            </div>
          )}

          {/* Quick Actions Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/60">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onSendPing}
                disabled={diagnostics.connectionState !== 'CONNECTED'}
                className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  diagnostics.connectionState === 'CONNECTED'
                    ? 'bg-slate-800 hover:bg-slate-700 text-white'
                    : 'bg-slate-900 text-slate-600 cursor-not-allowed'
                }`}
              >
                <Radio className="w-3.5 h-3.5 text-emerald-400" />
                <span>Test Ping ({'{"ping":1}'})</span>
              </button>

              <button
                type="button"
                onClick={onReconnect}
                className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                <span>Force Reconnect</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopyDiagnostics}
              className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copied ? 'Copied JSON!' : 'Copy Diagnostics'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
