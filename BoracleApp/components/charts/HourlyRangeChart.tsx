/**
 * HourlyRangeChart - Victory Native XL (với horizontal scroll)
 */

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Path, Skia, useFont } from "@shopify/react-native-skia";
import { ChartSkeleton } from './ChartSkeleton';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CartesianChart, Line, Scatter } from 'victory-native';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface HourlyRangeDataPoint {
  hourSlot: number;
  min: number | null;
  max: number | null;
  baseline?: number | null;
  measurementCount?: number; // Số lần đo trong slot này
}

interface HourlyRangeChartProps {
  data: HourlyRangeDataPoint[];
  accentColor?: string;
  baselineColor?: string;
  backgroundColor?: string;
  isDark?: boolean;
  unit?: string;
  metricName?: string;
  description?: string;
  lang?: 'vi' | 'en';
  // Baseline zone config
  baselineMin?: number;
  baselineMax?: number;
  yDomainMin?: number;
  yDomainMax?: number;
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
  // Thông báo phân tích (ví dụ: "Nhịp tim bình thường", "Cảnh báo: Cao hơn bình thường")
  analysisAlert?: {
    type: 'info' | 'warning' | 'success' | 'error';
    message: string;
  };
}

// ─── Main Component ───────────────────────────────────────────────────────────

export const HourlyRangeChart: React.FC<HourlyRangeChartProps> = ({
  data,
  accentColor = '#ef4444',
  baselineColor = '#22c55e',
  backgroundColor = '#0f172a',
  isDark = false,
  unit = 'bpm',
  metricName = 'Heart Rate',
  description,
  baselineMin,
  baselineMax,
  yDomainMin = 0,
  yDomainMax = 210,
  totalSlots = 48,
  slotWidth = 12,
  dotSize = 4,
  chartHeight = 220,
  xTickCount,
  yTickCount = 5,
  xAxisLabels,
  tooltipLabels,
  showMeasurementCount = true,
  analysisAlert,
  lang = 'vi',
}) => {
  const { width: screenWidth } = Dimensions.get('window');
  const chartPadding = 50;
  const minSlotWidth = Math.floor((screenWidth - chartPadding * 2) / totalSlots);
  const computedChartWidth = totalSlots * Math.max(slotWidth, minSlotWidth);

  // Load font for axis labels
  const font = useFont(require('../../assets/Arial-Bold.ttf'), 12);

  // Colors for dark/light mode
  const colors = {
    tooltipBg: isDark ? '#1e293b' : '#ffffff',
    tooltipBorder: isDark ? '#334155' : '#e2e8f0',
    tooltipTime: isDark ? '#94a3b8' : '#64748b',
    tooltipValue: isDark ? '#f1f5f9' : '#0f172a',
    tooltipUnit: isDark ? '#94a3b8' : '#64748b',
    tooltipMeta: isDark ? '#64748b' : '#94a3b8',
    tooltipLabel: isDark ? '#94a3b8' : '#64748b',
    statCardBg: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)',
    statLabel: isDark ? '#64748b' : '#94a3b8',
    legendText: isDark ? '#64748b' : '#94a3b8',
  };

  // Tooltip state
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [chartLeftOffset, setChartLeftOffset] = useState<number>(0);
  const [measuredChartWidth, setMeasuredChartWidth] = useState<number>(computedChartWidth);
  const [chartBoundsY, setChartBoundsY] = useState({ top: 10, bottom: chartHeight + 20 });
  const [boundsLeft, setBoundsLeft] = useState(35);

  // ScrollView ref to reset position on data change
  const scrollViewRef = useRef<ScrollView>(null);

  // Animation refs
  const avgAnim = useRef(new Animated.Value(0)).current;
  const minAnim = useRef(new Animated.Value(0)).current;
  const maxAnim = useRef(new Animated.Value(0)).current;

  // Calculate summary stats
  const summaryStats = useMemo(() => {
    const validData = data.filter(d => d.min !== null && d.max !== null);
    if (validData.length === 0) return { avg: 0, min: 0, max: 0, totalReadings: 0 };
    
    const allValues = validData.flatMap(d => [d.min, d.max]).filter(v => v !== null) as number[];
    const avg = Math.round(allValues.reduce((a, b) => a + b, 0) / allValues.length);
    const min = Math.min(...allValues);
    const max = Math.max(...allValues);
    const totalReadings = validData.reduce((sum, d) => sum + (d.measurementCount || 0), 0);
    
    return { avg, min, max, totalReadings };
  }, [data]);

  // Animate stats on mount/data change
  useEffect(() => {
    const animation = Animated.stagger(100, [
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
    ]);
    animation.start();
  }, [summaryStats]);

  // Reset tooltip and scroll position when data changes (e.g., date range change, filter change)
  useEffect(() => {
    setActiveSlot(null);
    // Scroll to start when chart data changes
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

  // Calculate Y axis domain
  const yDomain = useMemo(() => {
    const validValues = data
      .flatMap(d => [d.min, d.max])
      .filter((v): v is number => v !== null);
    
    if (validValues.length === 0) return { min: 40, max: 110 };
    
    const minVal = Math.min(...validValues) - 10;
    const maxVal = Math.max(...validValues) + 10;
    return { min: Math.floor(minVal / 10) * 10, max: Math.ceil(maxVal / 10) * 10 };
  }, [data]);

  // Chart data for victory-native (keep all 48 slots, but lines won't draw for null)
  const chartData = useMemo(() => {
    return data.map((d, i) => ({
      x: i,
      min: d.min,
      max: d.max,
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

  const formatYTick = (value: number): string =>
    value % 1 === 0 ? String(Math.round(value)) : value.toFixed(1);

  // Baseline Y position
  const baselineY = useMemo(() => {
    return (1 - (72 - yDomain.min) / (yDomain.max - yDomain.min)) * chartHeight;
  }, [yDomain, chartHeight]);

  // Generate hour labels (show based on xTickCount)
  const hourLabels = useMemo(() => {
    const labels = [];
    const step = Math.ceil(totalSlots / xTickCount);
    for (let i = 0; i <= totalSlots; i += step) {
      labels.push({
        label: `${Math.floor(i / 2).toString().padStart(2, '0')}:${(i % 2) * 30 === 0 ? '00' : '30'}`,
        position: i,
      });
    }
    return labels;
  }, [totalSlots, xTickCount]);

  // Handle chart press - maps screen X to slot index
  const handleChartPress = useCallback((dataX: number) => {
    const actualSlotWidth = measuredChartWidth / totalSlots;
    const rawSlot = Math.floor(dataX / actualSlotWidth);
    const slot = Math.min(Math.max(rawSlot, 0), data.length - 1);
    setActiveSlot(slot);
  }, [data, measuredChartWidth, totalSlots]);

  // Track scroll position for accurate touch mapping
  const [scrollOffset, setScrollOffset] = useState(0);

  // Track touch start for tap vs scroll detection
  const [touchStartX, setTouchStartX] = useState<number | null>(null);

  // Handle chart tap vs scroll
  const handleTouchStart = (e: any) => {
    setTouchStartX(e.nativeEvent.pageX);
  };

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
          if (data[s]?.min !== null && data[s]?.max !== null) {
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
        <AnimatedStatCard
          label={lang === 'vi' ? 'Thấp nhất' : 'Min'}
          value={minAnim}
          unit={unit}
          color="#22c55e"
          isDark={isDark}
        />
        <AnimatedStatCard
          label={lang === 'vi' ? 'Cao nhất' : 'Max'}
          value={maxAnim}
          unit={unit}
          color="#ef4444"
          isDark={isDark}
        />
      </View>

      {/* Legend */}
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: accentColor }]} />
          <Text style={styles.legendText}>{lang === 'vi' ? 'Khoảng đo' : 'Range'}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: baselineColor }]} />
          <Text style={styles.legendText}>{lang === 'vi' ? 'Vùng nền' : 'Base Zone'}</Text>
        </View>
      </View>

      {/* Chart with Horizontal Scroll */}
      <View style={[styles.chartWrapper, { position: 'relative' }]}>
        {!font ? <ChartSkeleton height={chartHeight} isDark={isDark} /> : <ScrollView
          ref={scrollViewRef}
          horizontal
          showsHorizontalScrollIndicator={true}
          bounces={true}
          scrollEventThrottle={16}
          onContentSizeChange={() => {
            // Auto-scroll to start when content size changes (e.g., different range)
            scrollViewRef.current?.scrollTo({ x: 0, animated: false });
          }}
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
              yKeys={['min', 'max']}
              padding={{ left: 0, right: 0, top: 0, bottom: 20 }}
              domain={{ x: [totalSlots === 48 ? -4 : -0.5, totalSlots === 48 ? totalSlots + 3 : totalSlots], y: [yDomainMin, yDomainMax] }}
              xAxis={{
                font,
                tickValues: totalSlots === 48
                  ? [0, 12, 24, 36, 47]
                  : Array.from({ length: xTickCount ?? 12 }, (_, i) => {
                      const tickCount = xTickCount ?? 12;
                      return Math.round(i * (totalSlots - 1) / (tickCount - 1));
                    }),
                tickCount: xTickCount ?? 12,
                labelColor: '#94a3b8',
                labelOffset: 8,
                formatXLabel: (val: number) => {
                  if (xAxisLabels && xAxisLabels.length > 0) {
                    // Map slot index to label based on proportional position
                    const tickCount = xTickCount ?? 12;
                    const idx = Math.round((val / (totalSlots - 1)) * (tickCount - 1));
                    const labelIdx = Math.round((idx / (tickCount - 1)) * (xAxisLabels.length - 1));
                    return xAxisLabels[Math.min(labelIdx, xAxisLabels.length - 1)] || '';
                  }
                  const hour = Math.floor(val / 2);
                  const min = (val % 2) * 30;
                  return `${hour.toString().padStart(2, '0')}:${min === 0 ? '00' : '30'}`;
                },
              }}
              yAxis={[{ font, tickCount: yTickCount, labelColor: 'transparent', lineWidth: 0 }]}
              onChartBoundsChange={(bounds) => {
                setChartBoundsY({ top: bounds.top, bottom: bounds.bottom });
                setBoundsLeft(bounds.left);
                setChartLeftOffset(bounds.left);
                setMeasuredChartWidth(bounds.right - bounds.left);
              }}
            >
              {({ points, chartBounds }) => {
                const minPoints = points.min;
                const maxPoints = points.max;

                const strokeW = dotSize;

                // Get actual x position from data points
                const activeX = activeSlot !== null && minPoints[activeSlot] ? minPoints[activeSlot].x : null;

                return (
                  <>
                    {/* Active slot vertical line */}
                    {activeSlot !== null && activeX !== null && (
                      <Line
                        points={[
                          { x: activeX, y: chartBounds.top, xValue: activeSlot, yValue: yDomain.max },
                          { x: activeX, y: chartBounds.bottom, xValue: activeSlot, yValue: yDomain.min },
                        ]}
                        color={accentColor}
                        strokeWidth={2}
                        opacity={0.5}
                      />
                    )}

                    {/* Base Zone - chỉ vẽ khi user đã set baseline */}
                    {baselineMin != null && baselineMax != null && (() => {
                      const chartHeight = chartBounds.bottom - chartBounds.top;
                      const y1 = chartBounds.top + (1 - baselineMin / yDomainMax) * chartHeight;
                      const y2 = chartBounds.top + (1 - baselineMax / yDomainMax) * chartHeight;

                      // Tạo filled rect bằng Path (deprecated nhưng vẫn hoạt động)
                      const path = Skia.Path.Make();
                      path.moveTo(chartBounds.left - 50, y1);
                      path.lineTo(chartBounds.right + 50, y1);
                      path.lineTo(chartBounds.right + 50, y2);
                      path.lineTo(chartBounds.left - 50, y2);
                      path.close();

                      return (
                        <Path
                          path={path}
                          color={baselineColor}
                          opacity={0.2}
                        />
                      );
                    })()}

                    {/* Invisible touch targets for each slot (skip null/gap slots) */}
                    {minPoints.map((point, i) => {
                      // Skip touch target for null/gap slots
                      if (data[i]?.min === null || data[i]?.max === null) return null;
                      return (
                        <Scatter
                          key={`touch-${i}`}
                          points={[point]}
                          radius={slotWidth}
                          color="transparent"
                          onPress={() => {
                            setActiveSlot(i);
                          }}
                        />
                      );
                    })}

                    {/* Range bars - Line nối min và max */}
                    {minPoints.map((minPoint, i) => {
                      const maxPoint = maxPoints[i];
                      // Skip null values (gaps)
                      if (data[i]?.min === null || data[i]?.max === null) return null;
                      if (!minPoint || !maxPoint) return null;
                      return (
                        <Line
                          key={i}
                          points={[minPoint, maxPoint]}
                          color={accentColor}
                          strokeWidth={strokeW}
                        />
                      );
                    })}

                    {/* Max points */}
                    <Scatter
                      points={maxPoints.filter((_, i) => data[i]?.max !== null && typeof data[i]?.max === 'number')}
                      radius={dotSize / 2}
                      shape="circle"
                      color={accentColor}
                    />

                    {/* Min points */}
                    <Scatter
                      points={minPoints.filter((_, i) => data[i]?.min !== null && typeof data[i]?.min === 'number')}
                      radius={dotSize / 2}
                      shape="circle"
                      color={accentColor}
                    />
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
      {activeSlot !== null && (
        <View style={[styles.pillTooltipBottom, {
          backgroundColor: colors.tooltipBg,
          borderColor: accentColor,
        }]}>
          <Text style={[styles.pillTime, { color: accentColor }]}>
            {getTooltipLabel(activeSlot)}
          </Text>
          <Text style={[styles.pillValue, { color: colors.tooltipValue }]}>
            {data[activeSlot]?.min != null
              ? data[activeSlot].min === data[activeSlot].max
                ? `${data[activeSlot].min}`
                : `${data[activeSlot].min}-${data[activeSlot].max}`
              : 'N/A'}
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
    width: 20,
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
  yAxisChart: {},
  yAxisLabel: {
    fontSize: 10,
    color: '#94a3b8',
    fontWeight: '600',
  },
  xAxisContainer: {
    height: 20,
    marginTop: 4,
    position: 'relative',
  },
  xAxisLabel: {
    position: 'absolute',
    fontSize: 10,
    color: '#64748b',
  },
  scrollHint: {
    alignItems: 'center',
    marginTop: 8,
  },
  scrollHintText: {
    fontSize: 11,
    color: '#475569',
    fontStyle: 'italic',
  },
  tooltipContainer: {
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    minWidth: 130,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  tooltipTime: {
    fontSize: 11,
    color: '#94a3b8',
    marginBottom: 4,
  },
  tooltipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 2,
  },
  tooltipDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  tooltipLabel: {
    fontSize: 12,
    color: '#94a3b8',
    flex: 1,
  },
  tooltipValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#f1f5f9',
  },
  slotListContainer: {
    marginTop: 12,
  },
  pillTooltip: {
    position: 'absolute',
    top: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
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
  pillTooltipBottom: {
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
  slotListTitle: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 8,
  },
  slotBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    minWidth: 55,
    alignItems: 'center',
  },
  slotBtnText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '600',
  },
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
        <Text style={[styles.statValue, { color: isDark ? '#f1f5f9' : '#0f172a' }]}>{displayValue}</Text>
        <Text style={[styles.statUnit, { color: isDark ? '#94a3b8' : '#64748b' }]}>{unit}</Text>
      </View>
    </View>
  );
};

export default HourlyRangeChart;
