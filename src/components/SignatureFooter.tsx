/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Crown, ShieldCheck } from 'lucide-react';
import { DERIV_PUBLIC_ENDPOINT } from '../services/derivWebSocket';
import { AKLogo } from './AKLogo';

export const SignatureFooter: React.FC = () => {
  return (
    <footer className="relative mt-8 border-t border-slate-900 bg-gradient-to-b from-slate-950 via-[#030712] to-black text-slate-400 overflow-hidden">
      {/* Top Gold & Emerald Gradient Accent Line */}
      <div className="h-[2px] w-full bg-gradient-to-r from-emerald-600 via-amber-400 to-emerald-600 opacity-90 shadow-[0_0_12px_rgba(245,158,11,0.5)]" />

      {/* Signature Banner Strip */}
      <div className="bg-gradient-to-r from-emerald-950/40 via-amber-950/30 to-emerald-950/40 border-b border-slate-800/60 py-3.5 px-4 text-center">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <Crown className="w-4 h-4 text-amber-400 animate-pulse" />
            <span className="text-xs sm:text-sm font-extrabold uppercase tracking-[0.2em] bg-gradient-to-r from-amber-200 via-amber-400 to-amber-200 bg-clip-text text-transparent font-sans">
              SMART ANALYSIS. BETTER DECISIONS. HIGHER SUCCESS.
            </span>
            <span className="text-amber-500 font-bold hidden sm:inline">—</span>
            <span className="text-xs sm:text-sm font-black tracking-widest text-emerald-400 uppercase font-sans">
              ALLAN KIBET
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Detailed Info Strip */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5">
        <div className="flex flex-col md:flex-row items-center justify-between gap-4 text-center md:text-left">
          {/* Logo & Copyright */}
          <div className="flex items-center gap-3">
            <AKLogo size="sm" showLabel={false} />
            <div>
              <div className="text-xs font-bold text-slate-200 tracking-wide font-sans">
                DERIV PROFIT ANALYZER <span className="text-emerald-400">PRO</span>
                <span className="text-amber-400 ml-2 font-mono text-[10px]">SIGNATURE EDITION</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Proprietary Quantitative Decision Platform © {new Date().getFullYear()} Allan Kibet. All rights reserved.
              </p>
            </div>
          </div>

          {/* Deriv Official Integration Details */}
          <div className="flex flex-col sm:flex-row items-center gap-3 text-xs text-slate-500">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Official Deriv Public WebSocket API Client</span>
            </div>
            <div className="text-[10px] text-slate-600 font-mono">
              Endpoint: <code className="text-slate-400">{DERIV_PUBLIC_ENDPOINT}</code>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};
