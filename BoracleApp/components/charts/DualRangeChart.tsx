/**
 * DualRangeChart - Victory Native XL (với horizontal scroll)
 * Biểu đồ range cho huyết áp: 2 ranges (tâm thu & tâm trương)
 */

import { useFont, Path, Skia } from "@shopify/react-native-skia";
import { ChartSkeleton } from './ChartSkeleton';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CartesianChart, Line, Scatter } from 'victory-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DualRangeDataPoint {
  hourSlot: number;
  // Tâm thu (systolic) - top number
  systolicMin: number | null;
  systolicMax: number | null;
  // Tâm trương (diastolic) - bottom number
  diastolicMin: number | null;
  diastolicMax: number | null;
  measurementCount?: number;
}

interface DualRangeChartProps {
  data: DualRangeDataPoint[];
  systolicColor?: string;
  diastolicColor?: string;
  backgroundColor?: string;
  isDark?: boolean;
  lang?: 'vi' | 'en';
  unit?: string;
  metricName?: string;
  description?: string;
  // Chart config
  totalSlots?: number;
  slotWidth?: number;
  dotSize?: number;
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
  // Baseline zones riêng cho tâm thu và tâm trương
  systolicBaselineMin?: number;
  systolicBaselineMax?: number;
  diastolicBaselineMin?: number;
  diastolicBaselineMax?: number;
  baselineColor?: string;
  // Thông báo phân tích
  analysisAlert?: {
    type: 'info' | 'warning' | 'success' | 'error';
    message: string;
  };
}

// ─── Mock Data Generator ──────────────────────────────────────────────────────

export function generateMockDualRangeData(): DualRangeDataPoint[] {
  const data: DualRangeDataPoint[] = [];
  
  for (let i = 0; i < 7; i++) {
    // Blood pressure pattern
    const baseSystolic = 120 + Math.sin(i * 0.3) * 10;
    const baseDiastolic = 80 + Math.sin(i * 0.3) * 5;
    const isNull = Math.random() < 0.1;
    
    data.push({
      hourSlot: i,
      systolicMin: isNull ? null : Math.round(baseSystolic - 5 + Math.random() * 5),
      systolicMax: isNull ? null : Math.round(baseSystolic + 5 + Math.random() * 5),
      diastolicMin: isNull ? null : Math.round(baseDiastolic - 3 + Math.random() * 3),
      diastolicMax: isNull ? null : Math.round(baseDiastolic + 3 + Math.random() * 3),
      measurementCount: isNull ? 0 : Math.floor(Math.random() * 5) + 1,
    });
  }
  
  return data;
}

// ─── Main Component ───────────────────────────────────────────────────────────

export const DualRangeChart: React.FC<DualRangeChartProps> = ({
  data,
  systolicColor = '#ef4444',
  diastolicColor = '#0ea5e9',
  backgroundColor = '#0f172a',
  isDark = false,
  lang = 'vi',
  unit = 'mmHg',
  metricName = 'Blood Pressure',
  description,
  totalSlots = 7,
  slotWidth = 15,
  dotSize = 4,
  chartHeight = 180,
  xTickCount = 7,
  yTickCount = 5,
  xAxisLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
  tooltipLabels,
  showMeasurementCount = true,
  yDomainMin = 40,
  yDomainMax = 180,
  systolicBaselineMin,
  systolicBaselineMax,
  diastolicBaselineMin,
  diastolicBaselineMax,
  baselineColor = '#22c55e',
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

  // ScrollView ref to reset position on data change
  const scrollViewRef = useRef<ScrollView>(null);

  // Track touch start for tap vs scroll detection
  const [touchStartX, setTouchStartX] = useState<number | null>(null);

  // Animation refs
  const sysAvgAnim = useRef(new Animated.Value(0)).current;
  const diaAvgAnim = useRef(new Animated.Value(0)).current;

  // Calculate summary stats
  const summaryStats = useMemo(() => {
    const validData = data.filter(d => d.systolicMin !== null && d.systolicMax !== null);
    if (validData.length === 0) return { sysAvg: 0, diaAvg: 0, sysMin: 0, sysMax: 0, diaMin: 0, diaMax: 0 };
    
    const sysValues = validData.flatMap(d => [d.systolicMin, d.systolicMax]).filter(v => v !== null) as number[];
    const diaValues = validData.flatMap(d => [d.diastolicMin, d.diastolicMax]).filter(v => v !== null) as number[];
    
    const sysAvg = Math.round(sysValues.reduce((a, b) => a + b, 0) / sysValues.length);
    const diaAvg = Math.round(diaValues.reduce((a, b) => a + b, 0) / diaValues.length);
    const sysMin = Math.min(...sysValues);
    const sysMax = Math.max(...sysValues);
    const diaMin = Math.min(...diaValues);
    const diaMax = Math.max(...diaValues);
    
    return { sysAvg, diaAvg, sysMin, sysMax, diaMin, diaMax };
  }, [data]);

  // Animate stats on mount/data change
  useEffect(() => {
    Animated.parallel([
      Animated.timing(sysAvgAnim, {
        toValue: summaryStats.sysAvg,
        duration: 600,
        useNativeDriver: false,
      }),
      Animated.timing(diaAvgAnim, {
        toValue: summaryStats.diaAvg,
        duration: 600,
        useNativeDriver: false,
      }),
    ]).start();
  }, [summaryStats]);

  // Reset tooltip and scroll position when data changes
  useEffect(() => {
    setActiveSlot(null);
    if (scrollViewRef.current) {
      scrollViewRef.current.scrollTo({ x: 0, animated: false });
    }
  }, [data]);

  // Get tooltip label for a slot index
  const getTooltipLabel = (slot: number): string => {
    if (tooltipLabels && tooltipLabels.length > 0) {
      return tooltipLabels[Math.min(slot, tooltipLabels.length - 1)] || `Slot ${slot}`;
    }
    return `Slot ${slot}`;
  };

  // Prepare chart data
  const chartData = useMemo(() => {
    return data.map(d => ({
      x: d.hourSlot,
      systolicMin: d.systolicMin,
      systolicMax: d.systolicMax,
      diastolicMin: d.diastolicMin,
      diastolicMax: d.diastolicMax,
    }));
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

  const formatYTick = (value: number): string => String(Math.round(value));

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
        const rawSlot = dataX / actualSlotWidth;
        const centerSlot = Math.round(rawSlot);

        // Search nearest non-null slot within ~20px radius.
        // For narrow 1D slots (10px each), Android's ScrollView intercepts Scatter.onPress,
        // so we rely on handleTouchEnd alone and need ±2 slot tolerance.
        const slotRadius = Math.max(1, Math.ceil(20 / actualSlotWidth));
        let bestSlot: number | null = null;
        let bestDist = Infinity;
        for (
          let s = Math.max(0, centerSlot - slotRadius);
          s <= Math.min(data.length - 1, centerSlot + slotRadius);
          s++
        ) {
          if (data[s]?.systolicMin !== null) {
            const dist = Math.abs(s - rawSlot);
            if (dist < bestDist) {
              bestDist = dist;
              bestSlot = s;
            }
          }
        }
        setActiveSlot(bestSlot);
      }
      setTouchStartX(null);
    }
  };


  return (
    <View style={[styles.container, { backgroundColor }]}>
      {/* Legend */}
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: systolicColor }]} />
          <Text style={styles.legendText}>{lang === 'vi' ? 'Tâm thu' : 'Systolic'}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: diastolicColor }]} />
          <Text style={styles.legendText}>{lang === 'vi' ? 'Tâm trương' : 'Diastolic'}</Text>
        </View>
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

      {/* Animated Summary Stats */}
      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={[styles.statLabel, { color: systolicColor }]}>{lang === 'vi' ? 'Tâm thu' : 'Systolic'}</Text>
          <Text style={[styles.statValue, { color: systolicColor }]}>{summaryStats.sysMin}-{summaryStats.sysMax}</Text>
          <Text style={styles.statUnit}>{unit}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={[styles.statLabel, { color: diastolicColor }]}>{lang === 'vi' ? 'Tâm trương' : 'Diastolic'}</Text>
          <Text style={[styles.statValue, { color: diastolicColor }]}>{summaryStats.diaMin}-{summaryStats.diaMax}</Text>
          <Text style={styles.statUnit}>{unit}</Text>
        </View>
      </View>

      {/* Chart with Horizontal Scroll */}
      <View style={[styles.chartWrapper, { position: 'relative' }]}>
        {!font ? <ChartSkeleton height={chartHeight} isDark={isDark} /> : <ScrollView
          ref={scrollViewRef}
          horizontal
          showsHorizontalScrollIndicator={true}
          bounces={true}
          onContentSizeChange={() => {
            scrollViewRef.current?.scrollTo({ x: 0, animated: false });
          }}
          scrollEventThrottle={16}
          onScrollBeginDrag={() => setActiveSlot(null)}
          onScroll={(e) => setScrollOffset(e.nativeEvent.contentOffset.x)}
          onScrollEndDrag={(e) => setScrollOffset(e.nativeEvent.contentOffset.x)}
          onMomentumScrollEnd={(e) => setScrollOffset(e.nativeEvent.contentOffset.x)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          contentContainerStyle={{ paddingHorizontal: 0 }}
        >
          <View style={{ width: computedChartWidth + 50, height: chartHeight + 50 }}>
            <CartesianChart
              data={chartData}
              xKey="x"
              yKeys={['systolicMin', 'systolicMax', 'diastolicMin', 'diastolicMax']}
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
                const systolicMinPoints = points.systolicMin;
                const systolicMaxPoints = points.systolicMax;
                const diastolicMinPoints = points.diastolicMin;
                const diastolicMaxPoints = points.diastolicMax;

                return (
                  <>
                    {/* Systolic Baseline zone (tâm thu) */}
                    {(systolicBaselineMin != null && systolicBaselineMax != null) && (
                      (() => {
                        const chartH = chartBounds.bottom - chartBounds.top;
                        const y1 = chartBounds.top + (1 - systolicBaselineMin / yDomainMax) * chartH;
                        const y2 = chartBounds.top + (1 - systolicBaselineMax / yDomainMax) * chartH;

                        const path = Skia.Path.Make();
                        path.moveTo(chartBounds.left - 50, y1);
                        path.lineTo(chartBounds.right + 50, y1);
                        path.lineTo(chartBounds.right + 50, y2);
                        path.lineTo(chartBounds.left - 50, y2);
                        path.close();

                        return (
                          <Path
                            path={path}
                            color={systolicColor}
                            opacity={0.15}
                          />
                        );
                      })()
                    )}

                    {/* Diastolic Baseline zone (tâm trương) */}
                    {(diastolicBaselineMin != null && diastolicBaselineMax != null) && (
                      (() => {
                        const chartH = chartBounds.bottom - chartBounds.top;
                        const y1 = chartBounds.top + (1 - diastolicBaselineMin / yDomainMax) * chartH;
                        const y2 = chartBounds.top + (1 - diastolicBaselineMax / yDomainMax) * chartH;

                        const path = Skia.Path.Make();
                        path.moveTo(chartBounds.left - 50, y1);
                        path.lineTo(chartBounds.right + 50, y1);
                        path.lineTo(chartBounds.right + 50, y2);
                        path.lineTo(chartBounds.left - 50, y2);
                        path.close();

                        return (
                          <Path
                            path={path}
                            color={diastolicColor}
                            opacity={0.15}
                          />
                        );
                      })()
                    )}

                    {/* Invisible touch targets for each non-null slot */}
                    {systolicMinPoints.map((point, i) => {
                      if (data[i]?.systolicMin === null) return null;
                      return (
                        <Scatter
                          key={`touch-${i}`}
                          points={[point]}
                          radius={slotWidth}
                          color="transparent"
                          onPress={() => setActiveSlot(i)}
                        />
                      );
                    })}

                    {/* Systolic range bars (tâm thu) */}
                    {systolicMinPoints.map((minPoint, i) => {
                      const maxPoint = systolicMaxPoints[i];
                      if (!minPoint || !maxPoint || minPoint.y == null || maxPoint.y == null) return null;
                      
                      return (
                        <Line
                          key={`sys-${i}`}
                          points={[minPoint, maxPoint]}
                          color={systolicColor}
                          strokeWidth={dotSize}
                        />
                      );
                    })}

                    {/* Diastolic range bars (tâm trương) */}
                    {diastolicMinPoints.map((minPoint, i) => {
                      const maxPoint = diastolicMaxPoints[i];
                      if (!minPoint || !maxPoint || minPoint.y == null || maxPoint.y == null) return null;
                      
                      return (
                        <Line
                          key={`dia-${i}`}
                          points={[minPoint, maxPoint]}
                          color={diastolicColor}
                          strokeWidth={dotSize}
                        />
                      );
                    })}

                    {/* Systolic dots (max) */}
                    <Scatter
                      points={systolicMaxPoints.filter(p => typeof p.y === 'number')}
                      radius={dotSize / 2}
                      shape="circle"
                      color={systolicColor}
                    />

                    {/* Systolic dots (min) */}
                    <Scatter
                      points={systolicMinPoints.filter(p => typeof p.y === 'number')}
                      radius={dotSize / 2}
                      shape="circle"
                      color={systolicColor}
                    />

                    {/* Diastolic dots (max) */}
                    <Scatter
                      points={diastolicMaxPoints.filter(p => typeof p.y === 'number')}
                      radius={dotSize / 2}
                      shape="circle"
                      color={diastolicColor}
                    />

                    {/* Diastolic dots (min) */}
                    <Scatter
                      points={diastolicMinPoints.filter(p => typeof p.y === 'number')}
                      radius={dotSize / 2}
                      shape="circle"
                      color={diastolicColor}
                    />

                    {/* Active indicator */}
                    {activeSlot !== null && (
                      <Line
                        points={[
                          { x: systolicMinPoints[activeSlot]?.x || 0, y: chartBounds.top, xValue: activeSlot, yValue: yDomainMax },
                          { x: systolicMinPoints[activeSlot]?.x || 0, y: chartBounds.bottom, xValue: activeSlot, yValue: yDomainMin },
                        ]}
                        color={systolicColor}
                        strokeWidth={1.5}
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
          borderColor: systolicColor,
        }]}>
          <Text style={[styles.pillTime, { color: systolicColor }]}>
            {getTooltipLabel(activeSlot)}
          </Text>
          <View style={styles.pillValues}>
            <Text style={[styles.pillValue, { color: colors.tooltipValue }]}>
              {data[activeSlot]?.systolicMin != null
                ? data[activeSlot].systolicMin === data[activeSlot].systolicMax
                  ? `${data[activeSlot].systolicMin}`
                  : `${data[activeSlot].systolicMin}-${data[activeSlot].systolicMax}`
                : 'N/A'}/
              {data[activeSlot]?.diastolicMin != null
                ? data[activeSlot].diastolicMin === data[activeSlot].diastolicMax
                  ? `${data[activeSlot].diastolicMin}`
                  : `${data[activeSlot].diastolicMin}-${data[activeSlot].diastolicMax}`
                : 'N/A'}
            </Text>
            <Text style={[styles.pillUnit, { color: colors.tooltipUnit }]}> {unit}</Text>
          </View>
          {showMeasurementCount && data[activeSlot]?.measurementCount ? (
            <Text style={[styles.pillMeta, { color: colors.tooltipMeta }]}>{data[activeSlot].measurementCount}x</Text>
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
  legendText: {
    fontSize: 12,
    color: '#64748b',
  },
  chartWrapper: {
    height: 250,
  },
  pillTooltip: {
    alignSelf: 'center',
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 25,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
  pillValues: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  pillTime: {
    fontSize: 12,
    fontWeight: '700',
  },
  pillValue: {
    fontSize: 16,
    fontWeight: '700',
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
    fontSize: 24,
    fontWeight: '700',
    color: '#f1f5f9',
  },
  statUnit: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 2,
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

export default DualRangeChart;
