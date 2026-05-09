/**
 * Chart Utilities - Background Bands for Line Charts
 * Philosophy: Reusable chart components for health data visualization
 */

import React from 'react';
import { Rect } from 'react-native-svg';

// Hourly colors for 24h view
export const HOURLY_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4',
  '#3b82f6', '#8b5cf6', '#ec4899', '#f43f5e', '#fb923c', '#a3e635',
  '#4ade80', '#2dd4bf', '#22d3ee', '#60a5fa', '#a78bfa', '#f472b6',
  '#fb7185', '#fdba74', '#d9f99d', '#86efac', '#5eead4', '#67e8f9'
];

// Daily colors for 7-day view
export const DAILY_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#8b5cf6'
];

// Monthly colors for 31-day view
export const MONTHLY_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#8b5cf6',
  '#f43f5e', '#fb923c', '#facc15', '#4ade80', '#2dd4bf', '#22d3ee', '#818cf8',
  '#fb7185', '#fdba74', '#fde047', '#86efac', '#5eead4', '#67e8f9', '#a5b4fc',
  '#fda4af', '#feb272', '#fef08a', '#bbf7d0', '#99f6e4', '#a5f3fc', '#c7d2fe',
  '#fecaca', '#fed7aa', '#fef9c3', '#dcfce7', '#cffafe', '#e0e7ff', '#c4b5fd'
];

interface LineChartBackgroundBandsProps {
  since: number;
  until: number;
  pad: number;
  expandedUw: number;
  height: number;
  range: '1d' | '1w' | '1m' | '3m' | '6m' | '1y';
  opacity?: number;
  /** For range bar charts: bucket timestamps to align bands correctly */
  bucketTimestamps?: number[];
}

export const LineChartBackgroundBands: React.FC<LineChartBackgroundBandsProps> = ({
  since,
  until,
  pad,
  expandedUw,
  height,
  range,
  opacity = 0.15,
  bucketTimestamps = []
}) => {
  const periodMs = until - since;
  if (periodMs <= 0) return null;

  // For range bar charts: render as continuous gradient background
  // using time-based positioning to fill behind bars
  if (bucketTimestamps.length > 0) {
    const segments: { x: number; width: number; color: string }[] = [];
    const colors = range === '1w' ? DAILY_COLORS : range === '1m' ? MONTHLY_COLORS : HOURLY_COLORS;
    const maxColors = range === '1m' ? 31 : range === '1w' ? 7 : 24;

    for (let i = 0; i < bucketTimestamps.length; i++) {
      const ts = bucketTimestamps[i];
      const tStart = Math.max(0, (ts - since) / periodMs);
      const xStart = pad + tStart * expandedUw;

      // Next bucket position (or end)
      let xEnd: number;
      if (i < bucketTimestamps.length - 1) {
        const nextTs = bucketTimestamps[i + 1];
        const tEnd = Math.min(1, (nextTs - since) / periodMs);
        xEnd = pad + tEnd * expandedUw;
      } else {
        xEnd = pad + expandedUw;
      }

      // Use position index modulo maxColors to cycle through available colors
      const colorIdx = i % maxColors;

      segments.push({ x: xStart, width: Math.max(1, xEnd - xStart - 1), color: colors[colorIdx] });
    }

    return (
      <>
        {segments.map((seg, bi) => (
          <Rect
            key={`seg-${bi}`}
            x={seg.x}
            y={pad}
            width={seg.width}
            height={height - pad * 2}
            fill={seg.color}
            opacity={opacity}
          />
        ))}
      </>
    );
  }

  // Default time-based bands (for line/area charts)
  if (range === '1d') {
    // Hourly bands for 1 day (24 hours)
    const hourMs = 60 * 60 * 1000;
    const firstHour = Math.ceil(since / hourMs) * hourMs;
    const bands: { x: number; width: number; hour: number }[] = [];

    for (let ts = firstHour; ts <= until; ts += hourMs) {
      const tStart = (ts - since) / periodMs;
      const tEnd = Math.min(1, (ts + hourMs - since) / periodMs);
      const xStart = pad + tStart * expandedUw;
      const xEnd = pad + tEnd * expandedUw;
      const hour = new Date(ts).getHours();
      bands.push({ x: xStart, width: xEnd - xStart, hour });
    }

    return (
      <>
        {bands.map((band, bi) => (
          <Rect
            key={`hourband-${bi}`}
            x={band.x}
            y={pad}
            width={Math.max(1, band.width - 1)}
            height={height - pad * 2}
            fill={HOURLY_COLORS[band.hour]}
            opacity={opacity}
          />
        ))}
      </>
    );
  }

  if (range === '1w' || range === '1m') {
    // Daily bands for week (7 days) or month (31 days)
    const dayMs = 24 * 60 * 60 * 1000;
    const firstDay = Math.ceil(since / dayMs) * dayMs;
    const bands: { x: number; width: number; dayIdx: number }[] = [];
    const colorArray = range === '1m' ? MONTHLY_COLORS : DAILY_COLORS;
    const maxColors = range === '1m' ? 31 : 7;

    for (let ts = firstDay; ts <= until; ts += dayMs) {
      const tStart = (ts - since) / periodMs;
      const tEnd = Math.min(1, (ts + dayMs - since) / periodMs);
      const xStart = pad + tStart * expandedUw;
      const xEnd = pad + tEnd * expandedUw;
      const dayIdx = Math.floor((ts - firstDay) / dayMs) % maxColors;
      bands.push({ x: xStart, width: xEnd - xStart, dayIdx });
    }

    return (
      <>
        {bands.map((band, bi) => (
          <Rect
            key={`dayband-${bi}`}
            x={band.x}
            y={pad}
            width={Math.max(1, band.width - 1)}
            height={height - pad * 2}
            fill={colorArray[band.dayIdx]}
            opacity={opacity}
          />
        ))}
      </>
    );
  }

  return null;
};

export default LineChartBackgroundBands;
