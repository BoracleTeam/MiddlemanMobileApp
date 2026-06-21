/**
 * BarChart - Victory Native XL (với horizontal scroll)
 * Biểu đồ cột cho các chỉ số đơn lẻ như Step, Calories, etc.
 */

import { useFont, Path, Skia } from "@shopify/react-native-skia";
import { ChartSkeleton } from './ChartSkeleton';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CartesianChart, Line, Scatter } from 'victory-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface BarChartDataPoint {
  hourSlot: number;
  value: number | null;
  measurementCount?: number; // Số lần đo trong slot này
}

interface BarChartProps {
  data: BarChartDataPoint[];
  accentColor?: string;
  backgroundColor?: string;
  isDark?: boolean;
  lang?: 'vi' | 'en';
  unit?: string;
  metricName?: string;
  description?: string;
  // Chart config
  totalSlots?: number;
  slotWidth?: number;
  barWidth?: number;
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
  // Goal line
  goalValue?: number;
  goalColor?: string;
  // Time range type để hiển thị stats phù hợp
  rangeType?: '1d' | '1w' | '1m' | '1y';
  // Thông báo phân tích
  analysisAlert?: {
    type: 'info' | 'warning' | 'success' | 'error';
    message: string;
  };
}

// ─── Mock Data Generator ──────────────────────────────────────────────────────

export function generateMockBarData(): BarChartDataPoint[] {
  const data: BarChartDataPoint[] = [];
  
  for (let i = 0; i < 7; i++) {
    const baseValue = 5000 + Math.random() * 5000;
    const isNull = Math.random() < 0.1;
    
    data.push({
      hourSlot: i,
      value: isNull ? null : Math.round(baseValue),
      measurementCount: Math.floor(Math.random() * 10) + 1,
    });
  }
  
  return data;
}

// ─── Main Component ───────────────────────────────────────────────────────────

export const BarChart: React.FC<BarChartProps> = ({
  data,
  accentColor = '#22c55e',
  backgroundColor = '#0f172a',
  isDark = false,
  lang = 'vi',
  unit = 'steps',
  metricName = 'Step Count',
  description,
  totalSlots = 7,
  slotWidth = 15,
  barWidth = 12,
  chartHeight = 180,
  xTickCount = 7,
  yTickCount = 5,
  xAxisLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
  tooltipLabels,
  showMeasurementCount = true,
  yDomainMin = 0,
  yDomainMax = 10000,
  goalValue,
  goalColor = '#f59e0b',
  rangeType = '1w',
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

  // Reset tooltip when data changes
  useEffect(() => {
    setActiveSlot(null);
  }, [data]);

  // Calculate summary stats (activity-specific: sum, slots reached goal, best)
  const summaryStats = useMemo(() => {
    const validData = data.filter(d => d.value !== null);
    if (validData.length === 0) return { sum: 0, slotsReachedGoal: 0, best: 0, totalSlots: data.length };

    const sum = Math.round(validData.reduce((acc, d) => acc + (d.value || 0), 0));
    const slotsReachedGoal = goalValue ? validData.filter(d => (d.value || 0) >= goalValue).length : 0;
    const best = Math.max(...validData.map(d => d.value || 0));

    return { sum, slotsReachedGoal, best, totalSlots: data.length };
  }, [data, goalValue]);

  // Animation refs
  const sumAnim = useRef(new Animated.Value(0)).current;
  const bestAnim = useRef(new Animated.Value(0)).current;
  const [displaySum, setDisplaySum] = useState(0);
  const [displayBest, setDisplayBest] = useState(0);

  // Animate stats on mount/data change
  useEffect(() => {
    Animated.parallel([
      Animated.timing(sumAnim, {
        toValue: summaryStats.sum,
        duration: 600,
        useNativeDriver: false,
      }),
      Animated.timing(bestAnim, {
        toValue: summaryStats.best,
        duration: 600,
        useNativeDriver: false,
      }),
    ]).start();

    // Update display values
    const sumListener = sumAnim.addListener(({ value: v }) => {
      setDisplaySum(Math.round(v));
    });
    const bestListener = bestAnim.addListener(({ value: v }) => {
      setDisplayBest(Math.round(v));
    });

    return () => {
      sumAnim.removeListener(sumListener);
      bestAnim.removeListener(bestListener);
    };
  }, [summaryStats]);

  // Get tooltip label for a slot index
  const getTooltipLabel = (slot: number): string => {
    if (tooltipLabels && tooltipLabels.length > 0) {
      return tooltipLabels[Math.min(slot, tooltipLabels.length - 1)] || `Slot ${slot}`;
    }
    return `Slot ${slot}`;
  };

  // Handle touch start
  const handleTouchStart = (e: any) => {
    setTouchStartX(e.nativeEvent.pageX);
  };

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

  // Prepare chart data
  const chartData = useMemo(() => {
    return data.map(d => ({ x: d.hourSlot, value: d.value }));
  }, [data]);

  // Y-axis tick values (evenly spaced, same as Victory Native computes)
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

  const formatYTick = (value: number): string => {
    if (value >= 10000) return `${Math.round(value / 1000)}k`;
    if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
    return value % 1 === 0 ? String(Math.round(value)) : value.toFixed(1);
  };


  return (
    <View style={[styles.container, { backgroundColor }]}>
      {/* Legend */}
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendBar, { backgroundColor: accentColor }]} />
          <Text style={styles.legendText}>{metricName}</Text>
        </View>
        {goalValue !== undefined && (
          <View style={styles.legendItem}>
            <View style={[styles.legendLine, { backgroundColor: goalColor }]} />
            <Text style={styles.legendText}>{lang === 'vi' ? 'Mục tiêu' : 'Goal'}: {goalValue.toLocaleString()}</Text>
          </View>
        )}
      </View>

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

      {/* Summary Stats */}
      <View style={styles.statsRow}>
        <StatCard
          label={lang === 'vi' ? 'Tổng' : 'Total'}
          value={displaySum}
          unit={unit}
          color={accentColor}
          isDark={isDark}
        />
        {rangeType !== '1d' && rangeType !== '1y' && (
          <StatCard
            label={lang === 'vi' ? 'Đạt mục tiêu' : 'Goals Met'}
            value={summaryStats.slotsReachedGoal}
            unit={lang === 'vi' ? 'ngày' : 'days'}
            color="#22c55e"
            isDark={isDark}
          />
        )}
        <StatCard
          label={lang === 'vi' ? 'Cao nhất' : 'Best'}
          value={displayBest}
          unit={unit}
          color="#ef4444"
          isDark={isDark}
        />
      </View>

      {/* Chart with Horizontal Scroll */}
      <View style={[styles.chartWrapper, { position: 'relative' }]}>
        {!font ? <ChartSkeleton height={chartHeight} isDark={isDark} /> : <View style={styles.chartWithGoalLabel}>
          <ScrollView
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
              domain={{ x: [totalSlots === 48 ? -4 : -0.5, totalSlots === 48 ? totalSlots + 3 : totalSlots - 0.5], y: [yDomainMin, yDomainMax] }}
              xAxis={{
                font,
                tickValues: totalSlots === 48
                  ? [0, 12, 24, 36, 47]
                  : Array.from({ length: xTickCount }, (_, i) => Math.floor(i * (totalSlots - 1) / (xTickCount - 1))),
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
                const barPoints = points.value;

                return (
                  <>
                    {/* Goal line (dashed) */}
                    {goalValue !== undefined && (
                      (() => {
                        // Tính pixel Y từ goalValue
                        const chartHeight = chartBounds.bottom - chartBounds.top;
                        const goalY = chartBounds.bottom - (goalValue / yDomainMax) * chartHeight;
                        const startX = chartBounds.left - 50;
                        const endX = chartBounds.right + 50;

                        // Vẽ nét đứt bằng Skia Path
                        const dashPath = Skia.Path.Make();
                        const dashWidth = 10;
                        const dashGap = 6;
                        let x = startX;
                        while (x < endX) {
                          const dashEnd = Math.min(x + dashWidth, endX);
                          dashPath.moveTo(x, goalY);
                          dashPath.lineTo(dashEnd, goalY);
                          x += dashWidth + dashGap;
                        }

                        return (
                          <Path
                            path={dashPath}
                            color={goalColor}
                            style="stroke"
                            strokeWidth={2}
                            opacity={0.8}
                          />
                        );
                      })()
                    )}

                    {/* Bar columns */}
                    {barPoints.map((point, i) => {
                      if (point.y == null) return null;

                      const barX = point.x - barWidth / 2;
                      const barY = point.y;
                      const isActive = activeSlot === i;
                      const barColor = isActive ? accentColor : accentColor + '80';

                      return (
                        <React.Fragment key={i}>
                          {/* Bar - dùng Line với strokeWidth lớn */}
                          <Line
                            points={[
                              { x: point.x, y: chartBounds.bottom, xValue: i, yValue: yDomainMin },
                              { x: point.x, y: barY, xValue: i, yValue: barY as number },
                            ]}
                            color={barColor}
                            strokeWidth={barWidth}
                            strokeCap="round"
                          />

                          {/* Active indicator line */}
                          {isActive && (
                            <Line
                              points={[
                                { x: point.x, y: chartBounds.top, xValue: i, yValue: yDomainMax },
                                { x: point.x, y: chartBounds.bottom, xValue: i, yValue: yDomainMin },
                              ]}
                              color={accentColor}
                              strokeWidth={2}
                              opacity={0.5}
                            />
                          )}
                        </React.Fragment>
                      );
                    })}

                    {/* Invisible touch targets for each slot (skip null/gap slots) */}
                    {barPoints.map((point, i) => {
                      // Skip touch target for null/gap slots
                      if (point.y == null) return null;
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
                  </>
                );
              }}
            </CartesianChart>
          </View>
        </ScrollView>
        </View>}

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
  legendBar: {
    width: 12,
    height: 12,
    borderRadius: 3,
  },
  legendLine: {
    width: 16,
    height: 3,
    borderRadius: 1.5,
  },
  goalLabel: {
    fontSize: 10,
    fontWeight: '600',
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
  pillContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    gap: 6,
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
    justifyContent: 'space-between',
    marginBottom: 12,
    marginTop: 8,
    paddingHorizontal: 4,
    gap: 8,
  },
  statCard: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 8,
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
      setDisplayValue(Math.round(v));
    });
    return () => value.removeListener(listener);
  }, [value]);

  return (
    <View style={[styles.statCard, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)' }]}>
      <Text style={[styles.statLabel, { color }]}>{label}</Text>
      <View style={styles.statValueRow}>
        <Text style={[styles.statValue, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>{displayValue.toLocaleString()}</Text>
        <Text style={[styles.statUnit, { color: isDark ? '#94a3b8' : '#64748b' }]}>{unit}</Text>
      </View>
    </View>
  );
};

// ─── Simple Stat Card (non-animated) ─────────────────────────────────────────

const StatCard: React.FC<{
  label: string;
  value: number | string;
  unit: string;
  color: string;
  isText?: boolean;
  isDark?: boolean;
}> = ({ label, value, unit, color, isText, isDark = false }) => {
  return (
    <View style={[styles.statCard, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)' }]}>
      <Text style={[styles.statLabel, { color }]}>{label}</Text>
      <View style={styles.statValueRow}>
        <Text style={[styles.statValue, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>
          {isText ? value : (typeof value === 'number' ? value.toLocaleString() : value)}
        </Text>
        <Text style={[styles.statUnit, { color: isDark ? '#94a3b8' : '#64748b' }]}>{unit}</Text>
      </View>
    </View>
  );
};

export default BarChart;
