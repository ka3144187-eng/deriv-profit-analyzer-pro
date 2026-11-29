/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

interface AKLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showLabel?: boolean;
  className?: string;
}

export const AKLogo: React.FC<AKLogoProps> = ({
  size = 'md',
  showLabel = true,
  className = '',
}) => {
  const dimensions = {
    sm: { box: 36, svg: 32, text: 'text-[9px]', subtitle: 'text-[7px]' },
    md: { box: 48, svg: 44, text: 'text-xs', subtitle: 'text-[8px]' },
    lg: { box: 64, svg: 58, text: 'text-sm', subtitle: 'text-[9px]' },
    xl: { box: 80, svg: 72, text: 'text-base', subtitle: 'text-[10px]' },
  }[size];

  return (
    <div className={`flex flex-col items-center justify-center select-none ${className}`}>
      {/* Crown + Intertwined AK Emblem */}
      <div className="relative flex items-center justify-center">
        {/* Ambient Emerald Glow Backing */}
        <div className="absolute inset-0 rounded-full bg-emerald-500/20 blur-md animate-pulse" />

        <svg
          width={dimensions.box}
          height={dimensions.box}
          viewBox="0 0 100 100"
          className="relative drop-shadow-[0_0_12px_rgba(16,185,129,0.45)]"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            {/* Metallic Gold Gradient */}
            <linearGradient id="goldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fef08a" />
              <stop offset="35%" stopColor="#f59e0b" />
              <stop offset="70%" stopColor="#d97706" />
              <stop offset="100%" stopColor="#fbbf24" />
            </linearGradient>

            {/* Emerald Glowing Border Gradient */}
            <linearGradient id="emeraldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#34d399" />
              <stop offset="50%" stopColor="#10b981" />
              <stop offset="100%" stopColor="#047857" />
            </linearGradient>

            {/* Inner Dark Radial Gradient */}
            <radialGradient id="darkCore" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#041a12" />
              <stop offset="70%" stopColor="#020907" />
              <stop offset="100%" stopColor="#010403" />
            </radialGradient>

            {/* Gold Crown Gradient */}
            <linearGradient id="crownGrad" x1="0%" y1="0%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#fffbeb" />
              <stop offset="40%" stopColor="#fbbf24" />
              <stop offset="80%" stopColor="#b45309" />
              <stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
          </defs>

          {/* Outer Emerald Glow Ring */}
          <circle
            cx="50"
            cy="50"
            r="46"
            stroke="url(#emeraldGrad)"
            strokeWidth="2.5"
            strokeDasharray="140 6 30 6"
            className="opacity-95"
          />

          {/* Inner Accent Ring */}
          <circle
            cx="50"
            cy="50"
            r="42.5"
            stroke="url(#goldGrad)"
            strokeWidth="0.8"
            strokeOpacity="0.6"
          />

          {/* Dark Disc Base */}
          <circle cx="50" cy="50" r="41" fill="url(#darkCore)" />

          {/* Subtle Grid / Hex Pattern in background */}
          <circle cx="50" cy="50" r="32" stroke="#10b981" strokeWidth="0.5" strokeOpacity="0.25" strokeDasharray="3 3" />

          {/* Royal Gold Crown (Positioned above AK initials) */}
          <g id="crown" transform="translate(0, 0)">
            {/* Crown Base */}
            <path
              d="M32 31.5 L68 31.5 L66 33.5 L34 33.5 Z"
              fill="url(#crownGrad)"
            />
            {/* Crown Peaks: 5 Points with jewels */}
            <path
              d="M32 31.5 L28 20 L39 26 L50 16 L61 26 L72 20 L68 31.5 Z"
              fill="url(#crownGrad)"
              stroke="#fbbf24"
              strokeWidth="0.75"
              strokeLinejoin="round"
            />
            {/* Crown Jewels */}
            <circle cx="28" cy="19.5" r="1.6" fill="#fef08a" stroke="#d97706" strokeWidth="0.5" />
            <circle cx="39" cy="25.5" r="1.3" fill="#34d399" />
            <circle cx="50" cy="15.5" r="2.2" fill="#fef08a" stroke="#d97706" strokeWidth="0.6" />
            <circle cx="61" cy="25.5" r="1.3" fill="#34d399" />
            <circle cx="72" cy="19.5" r="1.6" fill="#fef08a" stroke="#d97706" strokeWidth="0.5" />
          </g>

          {/* Intertwined Letters A and K */}
          <g id="intertwined-ak" transform="translate(0, 3)">
            {/* Letter 'A' Left Stem & Peak */}
            <path
              d="M36 74 L46 38 L54 38 L64 74 L57 74 L52.5 57 L41.5 57 L37.5 74 Z"
              fill="url(#goldGrad)"
              stroke="#78350f"
              strokeWidth="0.5"
            />
            {/* Letter 'A' Inner Cutout */}
            <path
              d="M47 44 L43 53 L51 53 Z"
              fill="#030c08"
            />

            {/* Letter 'K' Vertical Stem and Arms - Intertwined with A */}
            {/* Left spine of K aligns with crossbar/right side of A */}
            <path
              d="M50 38 L57 38 L57 74 L50 74 Z"
              fill="url(#emeraldGrad)"
              fillOpacity="0.25"
            />
            {/* Upper Arm of K */}
            <path
              d="M54 55 L69 38 L78 38 L62 56 Z"
              fill="url(#goldGrad)"
              stroke="#78350f"
              strokeWidth="0.5"
            />
            {/* Lower Leg of K (overlaps bottom of A's right leg) */}
            <path
              d="M58 53 L74 74 L65 74 L52 57 Z"
              fill="url(#goldGrad)"
              stroke="#78350f"
              strokeWidth="0.5"
            />

            {/* Interlacing Highlight Bar */}
            <path
              d="M40 57 L58 57 L57 60 L41 60 Z"
              fill="url(#goldGrad)"
              stroke="#fbbf24"
              strokeWidth="0.3"
            />
          </g>

          {/* Base Platform Ring Sparkles */}
          <circle cx="50" cy="88" r="1.5" fill="#34d399" />
          <circle cx="36" cy="86" r="1" fill="#f59e0b" />
          <circle cx="64" cy="86" r="1" fill="#f59e0b" />
        </svg>
      </div>

      {/* Label underneath if requested */}
      {showLabel && (
        <div className="mt-1.5 text-center flex flex-col items-center">
          <span
            className={`${dimensions.text} font-extrabold tracking-[0.2em] uppercase bg-gradient-to-r from-amber-200 via-amber-400 to-amber-200 bg-clip-text text-transparent drop-shadow-sm font-sans`}
          >
            ALLAN KIBET
          </span>
          <span
            className={`${dimensions.subtitle} tracking-[0.25em] text-emerald-400 font-mono font-bold uppercase -mt-0.5`}
          >
            SIGNATURE EDITION
          </span>
        </div>
      )}
    </div>
  );
};
