/**
 * AreaChart - Victory Native XL (với horizontal scroll)
 * Biểu đồ area cho các chỉ số như cân nặng, chiều cao
 */

import { useFont, Path, Skia } from "@shopify/react-native-skia";
import { ChartSkeleton } from './ChartSkeleton';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CartesianChart, Line, Scatter } from 'victory-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AreaChartDataPoint {
  hourSlot: number;
  value: number | null;
  measurementCount?: number;
}

interface AreaChartProps {
  data: AreaChartDataPoint[];
  accentColor?: string;
  backgroundColor?: string;
  isDark?: boolean;
  unit?: string;
  metricName?: string;
  description?: string;
  lang?: 'vi' | 'en';
  // Chart config
  totalSlots?: number;
  slotWidth?: number;
  chartHeight?: number;
  // Axis config
  xTickCount?: number;
  yTickCount?: number;
  // Custom axis labels
  xAxisLabels?: string[];
  // Labels cho tooltip (định dạng đầy đủ từ ngoài)
  tooltipLabels?: string[];
  // Hiển thị số lần đo trong tooltip
  showMeasurementCount?: boolean;
  // Y domain
  yDomainMin?: number;
  yDomainMax?: number;
  // Thông báo phân tích
  analysisAlert?: {
    type: 'info' | 'warning' | 'success' | 'error';
    message: string;
  };
}

// ─── Mock Data Generator ──────────────────────────────────────────────────────

export function generateMockAreaData(): AreaChartDataPoint[] {
  const data: AreaChartDataPoint[] = [];
  
  for (let i = 0; i < 7; i++) {
    // Weight pattern: nhẹ nhất cuối tuần, nặng nhất sau ăn tối
    const baseWeight = 70;
    const variation = Math.sin(i * 0.5) * 2 + Math.random() * 0.5;
    const isNull = Math.random() < 0.05;
    
    data.push({
      hourSlot: i,
      value: isNull ? null : Math.round((baseWeight + variation) * 10) / 10,
      measurementCount: Math.floor(Math.random() * 3) + 1,
    });
  }
  
  return data;
}

// Mock data with explicit nulls
export function generateMockAreaDataWithNulls(): AreaChartDataPoint[] {
  const data: AreaChartDataPoint[] = [];
  
  for (let i = 0; i < 7; i++) {
    // Ngày 2 và 5 không có dữ liệu
    const isNull = i === 2 || i === 5;
    const baseWeight = 70;
    const variation = Math.sin(i * 0.5) * 2;
    
    data.push({
      hourSlot: i,
      value: isNull ? null : Math.round((baseWeight + variation) * 10) / 10,
      measurementCount: isNull ? 0 : Math.floor(Math.random() * 3) + 1,
    });
  }
  
  return data;
}

// ─── Main Component ───────────────────────────────────────────────────────────

export const AreaChart: React.FC<AreaChartProps> = ({
  data,
  accentColor = '#8b5cf6',
  backgroundColor = '#0f172a',
  isDark = false,
  unit = 'kg',
  metricName = 'Weight',
  description,
  lang = 'vi',
  totalSlots = 7,
  slotWidth = 15,
  chartHeight = 180,
  xTickCount = 7,
  yTickCount = 5,
  xAxisLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
  tooltipLabels,
  showMeasurementCount = true,
  yDomainMin = 0,
  yDomainMax = 100,
  analysisAlert,
}) => {
  const { width: screenWidth } = Dimensions.get('window');
  const chartPadding = 50;
  const minSlotWidth = Math.floor((screenWidth - chartPadding * 2) / totalSlots);
  const computedChartWidth = totalSlots * Math.max(slotWidth, minSlotWidth);

  const font = useFont(require('../../assets/Arial-Bold.ttf'), 12);

  // Colors for dark/light mode
  const colors = {
    tooltipBg: isDark ? '#1e293b' : '#ffffff',
    tooltipBorder: isDark ? '#334155' : '#e2e8f0',
    tooltipTime: isDark ? '#94a3b8' : '#64748b',
    tooltipValue: isDark ? '#f1f5f9' : '#0f172a',
    tooltipUnit: isDark ? '#94a3b8' : '#64748b',
    tooltipMeta: isDark ? '#64748b' : '#94a3b8',
    statCardBg: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)',
    statLabel: isDark ? '#64748b' : '#94a3b8',
    legendText: isDark ? '#64748b' : '#94a3b8',
  };

  // Active slot state
  const [activeSlot, setActiveSlot] = useState<number | null>(null);

  // Chart bounds
  const [measuredChartWidth, setMeasuredChartWidth] = useState<number>(computedChartWidth);
  const [chartLeftOffset, setChartLeftOffset] = useState<number>(0);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [chartBoundsY, setChartBoundsY] = useState({ top: 10, bottom: chartHeight + 20 });
  const [boundsLeft, setBoundsLeft] = useState(35);

  // Track touch start for tap vs scroll detection
  const [touchStartX, setTouchStartX] = useState<number | null>(null);

  // Animation refs for all stats
  const avgAnim = useRef(new Animated.Value(0)).current;
  const minAnim = useRef(new Animated.Value(0)).current;
  const maxAnim = useRef(new Animated.Value(0)).current;
  const [displayMin, setDisplayMin] = useState(0);
  const [displayMax, setDisplayMax] = useState(0);

  // Calculate summary stats
  const summaryStats = useMemo(() => {
    const validData = data.filter(d => d.value !== null);
    if (validData.length === 0) return { avg: 0, min: 0, max: 0, totalReadings: 0 };
    
    const allValues = validData.map(d => d.value).filter(v => v !== null) as number[];
    const avg = Math.round(allValues.reduce((a, b) => a + b, 0) / allValues.length);
    const min = Math.min(...allValues);
    const max = Math.max(...allValues);
    const totalReadings = validData.reduce((sum, d) => sum + (d.measurementCount || 0), 0);
    
    return { avg, min, max, totalReadings };
  }, [data]);

  // Animate stats on mount/data change
  useEffect(() => {
    Animated.parallel([
      Animated.timing(avgAnim, {
        toValue: summaryStats.avg,
        duration: 600,
        useNativeDriver: false,
      }),
      Animated.timing(minAnim, {
        toValue: summaryStats.min,
        duration: 600,
        useNativeDriver: false,
      }),
      Animated.timing(maxAnim, {
        toValue: summaryStats.max,
        duration: 600,
        useNativeDriver: false,
      }),
    ]).start();

    // Update display values for min/max
    const minListener = minAnim.addListener(({ value: v }) => {
      setDisplayMin(Math.round(v * 10) / 10);
    });
    const maxListener = maxAnim.addListener(({ value: v }) => {
      setDisplayMax(Math.round(v * 10) / 10);
    });

    return () => {
      minAnim.removeListener(minListener);
      maxAnim.removeListener(maxListener);
    };
  }, [summaryStats]);

  // Get tooltip label for a slot index
  const getTooltipLabel = (slot: number): string => {
    if (tooltipLabels && tooltipLabels.length > 0) {
      return tooltipLabels[Math.min(slot, tooltipLabels.length - 1)] || `Slot ${slot}`;
    }
    return `Slot ${slot}`;
  };

  // Prepare chart data
  const chartData = useMemo(() => {
    return data.map(d => ({ x: d.hourSlot, value: d.value }));
  }, [data]);

  // Y-axis tick values for the sticky overlay
  const yTickValues = useMemo(() => {
    const result: number[] = [];
    for (let i = 0; i < yTickCount; i++) {
      result.push(yDomainMin + (i / (yTickCount - 1)) * (yDomainMax - yDomainMin));
    }
    return result;
  }, [yDomainMin, yDomainMax, yTickCount]);

  const yPixelFor = (value: number) => {
    const pct = (value - yDomainMin) / (yDomainMax - yDomainMin);
    return chartBoundsY.bottom - pct * (chartBoundsY.bottom - chartBoundsY.top);
  };

  const formatYTick = (value: number): string =>
    value % 1 === 0 ? String(Math.round(value)) : value.toFixed(1);

  // Handle touch start
  const handleTouchStart = (e: any) => {
    setTouchStartX(e.nativeEvent.pageX);
  };

  // Reset tooltip when data changes
  useEffect(() => {
    setActiveSlot(null);
  }, [data]);

  // Handle touch end
  const handleTouchEnd = (e: any) => {
    if (touchStartX !== null) {
      const deltaX = Math.abs(e.nativeEvent.pageX - touchStartX);
      if (deltaX < 15) {
        const locationX = e.nativeEvent.locationX;
        const dataX = locationX + scrollOffset - chartLeftOffset;
        const actualSlotWidth = measuredChartWidth / totalSlots;
        const rawSlot = Math.floor(dataX / actualSlotWidth);
        const slot = Math.min(Math.max(rawSlot, 0), data.length - 1);

        // Only show tooltip if slot has valid data (not null)
        if (data[slot]?.value !== null) {
          setActiveSlot(slot);
        } else {
          setActiveSlot(null);
        }
      }
      setTouchStartX(null);
    }
  };


  return (
    <View style={[styles.container, { backgroundColor }]}>
      {/* Analysis Alert */}
      {analysisAlert && (
        <View style={[styles.alertBanner, alertStyles[analysisAlert.type]]}>
          <MaterialIcons
            name={alertIcons[analysisAlert.type].name as any}
            size={18}
            color={alertIcons[analysisAlert.type].color}
          />
          <Text style={[styles.alertMessage, alertTextStyles[analysisAlert.type]]}>
            {analysisAlert.message}
          </Text>
        </View>
      )}

      {/* Animated Summary Stats */}
      <View style={styles.statsRow}>
        <AnimatedStatCard
          label={lang === 'vi' ? 'Trung bình' : 'Avg'}
          value={avgAnim}
          unit={unit}
          color={accentColor}
          isDark={isDark}
        />
        <StatCard
          label={lang === 'vi' ? 'Thấp nhất' : 'Min'}
          value={displayMin}
          unit={unit}
          color="#22c55e"
          isDark={isDark}
        />
        <StatCard
          label={lang === 'vi' ? 'Cao nhất' : 'Max'}
          value={displayMax}
          unit={unit}
          color="#ef4444"
          isDark={isDark}
        />
      </View>

      {/* Legend */}
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: accentColor }]} />
          <Text style={styles.legendText}>{metricName}</Text>
        </View>
      </View>

      {/* Chart with Horizontal Scroll */}
      <View style={[styles.chartWrapper, { position: 'relative' }]}>
        {!font ? <ChartSkeleton height={chartHeight} isDark={isDark} /> : <ScrollView
          horizontal
          showsHorizontalScrollIndicator={true}
          bounces={true}
          scrollEventThrottle={16}
          onScroll={(e) => setScrollOffset(e.nativeEvent.contentOffset.x)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          contentContainerStyle={{ paddingHorizontal: 0 }}
        >
          <View style={{ width: computedChartWidth + 50, height: chartHeight + 50 }}>
            <CartesianChart
              data={chartData}
              xKey="x"
              yKeys={['value']}
              padding={{ left: 0, right: 0, top: 0, bottom: 0 }}
              domain={{ x: [-0.5, totalSlots - 0.5], y: [yDomainMin, yDomainMax] }}
              xAxis={{
                font,
                tickValues: Array.from({ length: xTickCount }, (_, i) => Math.floor(i * (totalSlots - 1) / (xTickCount - 1))),
                tickCount: xTickCount,
                labelColor: '#94a3b8',
                formatXLabel: (val: number) => {
                  if (xAxisLabels && xAxisLabels.length > 0) {
                    const idx = Math.round((val / (totalSlots - 1)) * (xAxisLabels.length - 1));
                    return xAxisLabels[Math.min(idx, xAxisLabels.length - 1)] || '';
                  }
                  return `${val}`;
                },
              }}
              yAxis={[{ font, tickCount: yTickCount, labelColor: 'transparent', lineWidth: 0 }]}
              onChartBoundsChange={(bounds) => {
                setChartBoundsY({ top: bounds.top, bottom: bounds.bottom });
                setBoundsLeft(bounds.left);
                setMeasuredChartWidth(bounds.right - bounds.left);
                setChartLeftOffset(bounds.left);
              }}
            >
              {({ points, chartBounds }) => {
                const valuePoints = points.value;
                const validPoints = valuePoints.filter(p => typeof p.y === 'number');

                return (
                  <>
                    {/* Filled area */}
                    {validPoints.length >= 2 && (
                      (() => {
                        const path = Skia.Path.Make();
                        // Start at bottom-left of first valid point
                        const firstPoint = validPoints[0];
                        const lastPoint = validPoints[validPoints.length - 1];
                        
                        // Move to bottom of first point
                        path.moveTo(firstPoint.x, chartBounds.bottom);
                        // Line up to first point
                        path.lineTo(firstPoint.x, firstPoint.y);
                        // Draw line through all valid points
                        validPoints.forEach((point, idx) => {
                          if (idx > 0) {
                            path.lineTo(point.x, point.y);
                          }
                        });
                        // Line down to bottom of last point
                        path.lineTo(lastPoint.x, chartBounds.bottom);
                        path.close();
                        
                        return (
                          <Path
                            path={path}
                            color={accentColor}
                            opacity={0.3}
                          />
                        );
                      })()
                    )}

                    {/* Line connecting points */}
                    <Line
                      points={validPoints}
                      color={accentColor}
                      strokeWidth={2.5}
                    />

                    {/* Data points */}
                    <Scatter
                      points={validPoints}
                      radius={5}
                      shape="circle"
                      color={accentColor}
                    />

                    {/* Invisible touch targets for each slot (skip null/gap slots) */}
                    {data.map((d, i) => {
                      // Skip touch target for null/gap slots
                      if (d.value === null) return null;
                      const point = valuePoints[i];
                      if (!point) return null;
                      return (
                        <Scatter
                          key={`touch-${i}`}
                          points={[point]}
                          radius={slotWidth}
                          shape="circle"
                          color="transparent"
                          onPress={() => setActiveSlot(i)}
                        />
                      );
                    })}

                    {/* Active indicator */}
                    {activeSlot !== null && valuePoints[activeSlot] && typeof valuePoints[activeSlot].y === 'number' && (
                      <Line
                        points={[
                          { x: valuePoints[activeSlot].x, y: chartBounds.top, xValue: activeSlot, yValue: yDomainMax },
                          { x: valuePoints[activeSlot].x, y: chartBounds.bottom, xValue: activeSlot, yValue: yDomainMin },
                        ]}
                        color={accentColor}
                        strokeWidth={1}
                        opacity={0.4}
                      />
                    )}
                  </>
                );
              }}
            </CartesianChart>
          </View>
        </ScrollView>}

        {/* Sticky Y-axis overlay — sits on top of ScrollView, doesn't scroll */}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: boundsLeft + 2,
            height: chartHeight + 50,
          }}
        >
          <View style={{ ...StyleSheet.absoluteFillObject, backgroundColor }} />
          {yTickValues.map((tick) => (
            <Text
              key={String(tick)}
              style={{
                position: 'absolute',
                top: yPixelFor(tick) - 6,
                left: 0,
                right: 4,
                textAlign: 'right',
                fontSize: 10,
                color: '#94a3b8',
                fontWeight: '600',
              }}
            >
              {formatYTick(tick)}
            </Text>
          ))}
        </View>
      </View>

      {/* Pill Tooltip - 1 viên */}
      {activeSlot !== null && data[activeSlot] && (
        <View style={[styles.pillTooltip, {
          backgroundColor: colors.tooltipBg,
          borderColor: accentColor,
        }]}>
          <Text style={[styles.pillTime, { color: accentColor }]}>
            {getTooltipLabel(activeSlot)}
          </Text>
          <Text style={[styles.pillValue, { color: colors.tooltipValue }]}>
            {data[activeSlot]?.value !== null ? data[activeSlot]?.value?.toLocaleString() : 'N/A'}
          </Text>
          <Text style={[styles.pillUnit, { color: colors.tooltipUnit }]}> {unit}</Text>
          {showMeasurementCount && data[activeSlot]?.measurementCount ? (
            <Text style={[styles.pillMeta, { color: colors.tooltipMeta }]}> ({data[activeSlot].measurementCount}x)</Text>
          ) : null}
        </View>
      )}
    </View>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    borderRadius: 16,
    padding: 16,
    marginVertical: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  headerLeft: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  indicator: {
    width: 4,
    height: 22,
    borderRadius: 2,
  },
  metricName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#f1f5f9',
  },
  description: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 4,
    marginLeft: 12,
  },
  statsBadge: {
    flexDirection: 'row',
    alignItems: 'baseline',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statsValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#f1f5f9',
  },
  statsLabel: {
    fontSize: 10,
    color: '#64748b',
    marginLeft: 2,
  },
  legend: {
    flexDirection: 'row',
    gap: 20,
    marginBottom: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendLine: {
    width: 16,
    height: 3,
    borderRadius: 1.5,
  },
  legendText: {
    fontSize: 12,
    color: '#64748b',
  },
  chartWrapper: {
    height: 250,
  },
  pillTooltip: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 25,
    borderWidth: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 4,
  },
  pillTime: {
    fontSize: 12,
    fontWeight: '700',
  },
  pillValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#f1f5f9',
  },
  pillUnit: {
    fontSize: 12,
    color: '#94a3b8',
  },
  pillMeta: {
    fontSize: 10,
    color: '#64748b',
  },
  // Stats Row
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 12,
    marginTop: 8,
  },
  statCard: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    minWidth: 80,
  },
  statLabel: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '600',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  statValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#f1f5f9',
  },
  statValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  statUnit: {
    fontSize: 12,
    color: '#94a3b8',
    marginLeft: 2,
  },
  // Alert Banner
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    marginBottom: 12,
    gap: 10,
  },
  alertIcon: {
    fontSize: 16,
  },
  alertMessage: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
});

// ─── Alert Config ───────────────────────────────────────────────────────────────

const alertStyles: Record<string, object> = {
  info: { backgroundColor: '#0ea5e920', borderWidth: 1, borderColor: '#0ea5e9' },
  success: { backgroundColor: '#22c55e20', borderWidth: 1, borderColor: '#22c55e' },
  warning: { backgroundColor: '#f59e0b20', borderWidth: 1, borderColor: '#f59e0b' },
  error: { backgroundColor: '#ef444420', borderWidth: 1, borderColor: '#ef4444' },
};

const alertIcons: Record<string, { name: string; color: string }> = {
  info: { name: 'info-outline', color: '#0ea5e9' },
  success: { name: 'check-circle', color: '#22c55e' },
  warning: { name: 'warning-amber', color: '#f59e0b' },
  error: { name: 'error-outline', color: '#ef4444' },
};

const alertTextStyles: Record<string, { color: string }> = {
  info: { color: '#0ea5e9' },
  success: { color: '#22c55e' },
  warning: { color: '#f59e0b' },
  error: { color: '#ef4444' },
};

// ─── Animated Stat Card Component ─────────────────────────────────────────────

const AnimatedStatCard: React.FC<{
  label: string;
  value: Animated.Value;
  unit: string;
  color: string;
  isDark?: boolean;
}> = ({ label, value, unit, color, isDark = false }) => {
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    const listener = value.addListener(({ value: v }) => {
      setDisplayValue(Math.round(v * 10) / 10);
    });
    return () => value.removeListener(listener);
  }, [value]);

  return (
    <View style={[styles.statCard, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)' }]}>
      <Text style={[styles.statLabel, { color }]}>{label}</Text>
      <View style={styles.statValueRow}>
        <Text style={[styles.statValue, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>{displayValue}</Text>
        <Text style={[styles.statUnit, { color: isDark ? '#94a3b8' : '#64748b' }]}>{unit}</Text>
      </View>
    </View>
  );
};

// ─── Simple Stat Card (non-animated) ─────────────────────────────────────────

const StatCard: React.FC<{
  label: string;
  value: number;
  unit: string;
  color: string;
  isDark?: boolean;
}> = ({ label, value, unit, color, isDark = false }) => {
  return (
    <View style={[styles.statCard, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)' }]}>
      <Text style={[styles.statLabel, { color }]}>{label}</Text>
      <View style={styles.statValueRow}>
        <Text style={[styles.statValue, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>{value}</Text>
        <Text style={[styles.statUnit, { color: isDark ? '#94a3b8' : '#64748b' }]}>{unit}</Text>
      </View>
    </View>
  );
};

export default AreaChart;
