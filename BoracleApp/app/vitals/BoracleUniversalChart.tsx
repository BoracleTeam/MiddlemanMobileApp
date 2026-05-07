import { useColorScheme } from '@/hooks/use-color-scheme';
import React, { useCallback, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

// ============================================================
// TYPES
// ============================================================

export type ChartType = 'week' | 'month' | 'year';

export interface RangeItem {
  source: string;
  min: number;
  max: number;
  avg: number;
  color: string;
  unit?: string;
}

export interface ChartDay {
  day: string;       // "Mon", "Tue", ...
  label: string;     // "T2", "T3", ...
  date?: string;     // "2026-05-04"
  ranges: RangeItem[];
  globalMin: number;
  globalMax: number;
}

export interface ChartMonth {
  label: string;     // "Jan", "Feb", ...
  ranges: RangeItem[];
  globalMin: number;
  globalMax: number;
}

export type ChartDataItem = ChartDay | ChartMonth;

export interface BoracleUniversalChartProps {
  data: ChartDataItem[];
  type: ChartType;
  unit: string;
  chartHeight?: number;
  accentColor?: string;
  onSelectItem?: (item: ChartDataItem | null) => void;
  selectedItem?: ChartDataItem | null;
  forcedYMin?: number;
  forcedYMax?: number;
}

// ============================================================
// CONSTANTS
// ============================================================

const COL_WIDTH_WEEK = -1;            // -1 = equal split via flex
const COL_WIDTH_MONTH = 44;
const COL_WIDTH_YEAR = -1;
const COL_MIN_HEIGHT = 32;
const TOOLTIP_PADDING = 8;

// ============================================================
// SUB-COMPONENTS
// ============================================================

interface ChartBarProps {
  ranges: RangeItem[];
  globalMin: number;
  globalMax: number;
  chartHeight: number;
  columnWidth: number;
  isSelected: boolean;
  onPress: () => void;
}

const ChartBar: React.FC<ChartBarProps> = React.memo(({
  ranges,
  globalMin,
  globalMax,
  chartHeight,
  columnWidth,
  isSelected,
  onPress,
}) => {
  const yRange = globalMax - globalMin;

  // Luôn hiện 3 source (max), fill empty slots
  const sourceCount = Math.max(1, ranges.length); // Chia theo số nguồn thực tế truyền vào
  const sourceWidth = columnWidth / sourceCount;

  // Filter ranges có data (để check empty state)
  const barsVisible = ranges.filter(r => r.min > 0 || r.max > 0);

  const calcBottom = (val: number) => {
    if (yRange === 0) return 0;
    return ((val - globalMin) / yRange) * chartHeight;
  };

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.barContainer,
        { width: columnWidth, height: chartHeight },
        isSelected && styles.barSelected,
      ]}
    >
      {/* Background track */}
      <View style={[styles.barTrack, { height: chartHeight }]} />

      {/* Luôn 3 column, columnWidth chia đều, dính nhau */}
      {ranges.map((r, idx) => {
        const src = r.source;
        const left = idx * sourceWidth;
        const barWidth = sourceWidth - 2; // 1px margin mỗi bên

        const bottom = calcBottom(r.min);
        const height = Math.max(4, ((r.max - r.min) / yRange) * chartHeight);

        return (
          <View
            key={src}
            style={[
              styles.sourceCol,
              { left, width: sourceWidth },
            ]}
          >
            {/* Range bar */}
            <View
              style={[
                styles.rangeBarCol,
                {
                  bottom,
                  left: 1,
                  width: barWidth,
                  height,
                  backgroundColor: r.color,
                  opacity: isSelected ? 1 : 0.85,
                },
              ]}
            />
            {/* Avg dot */}
            <View
              style={[
                styles.avgDot,
                {
                  bottom: calcBottom(r.avg) - 3,
                  left: (sourceWidth - 6) / 2,
                  borderColor: r.color,
                },
              ]}
            />
          </View>
        );
      })}

      {/* Empty state */}
      {barsVisible.length === 0 && (
        <View style={styles.emptyBar} />
      )}
    </Pressable>
  );
});

ChartBar.displayName = 'ChartBar';

// -----------

interface AxisYProps {
  globalMin: number;
  globalMax: number;
  chartHeight: number;
  accentColor: string;
  unit: string;
}

const AxisY: React.FC<AxisYProps> = React.memo(({
  globalMin,
  globalMax,
  chartHeight,
  accentColor,
  unit,
}) => {
  const isDark = useColorScheme() === 'dark';
  const textColor = isDark ? '#94a3b8' : '#64748b';

  const ticks = useMemo(() => {
    const yRange = globalMax - globalMin;
    if (yRange === 0) return [globalMin];

    const step = yRange / 4;
    return [
      globalMin,
      globalMin + step,
      globalMin + step * 2,
      globalMin + step * 3,
      globalMax,
    ];
  }, [globalMin, globalMax]);

  return (
    <View style={[styles.axisY, { height: chartHeight }]}>
      {ticks.map((val, i) => {
        const bottom = ((val - globalMin) / (globalMax - globalMin)) * chartHeight;
        return (
          <View key={i} style={[styles.axisTick, { bottom }]}>
            <Text style={[styles.axisLabel, { color: textColor }]}>
              {Math.round(val)}
            </Text>
          </View>
        );
      })}
      <Text style={[styles.axisUnit, { color: textColor }]}>{unit}</Text>
    </View>
  );
});

AxisY.displayName = 'AxisY';

// -----------

interface TooltipProps {
  item: ChartDataItem;
  unit: string;
  accentColor: string;
  visible: boolean;
}

const Tooltip: React.FC<TooltipProps> = React.memo(({
  item,
  unit,
  accentColor,
  visible,
}) => {
  const isDark = useColorScheme() === 'dark';
  const bgColor = isDark ? '#1e293b' : '#ffffff';
  const borderColor = isDark ? '#334155' : '#e2e8f0';
  const textPrimary = isDark ? '#f1f5f9' : '#0f172a';
  const textSecondary = isDark ? '#94a3b8' : '#64748b';

  const dayLabel = 'label' in item ? item.label : item.label;
  const ranges = item.ranges ?? [];

  if (!visible) return null;

  return (
    <View style={[styles.tooltipContainer]}>
      {/* Date/Day label */}
      <View style={[styles.tooltipHeader, { backgroundColor: accentColor }]}>
        <Text style={styles.tooltipHeaderText}>{dayLabel}</Text>
      </View>

      {/* Ranges list */}
      <View style={[styles.tooltipBody, { backgroundColor: bgColor, borderColor }]}>
        {ranges.length === 0 ? (
          <Text style={[styles.tooltipEmpty, { color: textSecondary }]}>
            No data
          </Text>
        ) : (
          ranges.map((r, idx) => (
            <View key={idx} style={styles.tooltipRow}>
              <View style={[styles.tooltipDot, { backgroundColor: r.color }]} />
              <Text style={[styles.tooltipSource, { color: textPrimary }]}>
                {r.source}
              </Text>
              <Text style={[styles.tooltipRange, { color: textSecondary }]}>
                {Math.round(r.min)} – {Math.round(r.max)} {unit}
              </Text>
              <Text style={[styles.tooltipAvg, { color: accentColor }]}>
                avg {Math.round(r.avg)}
              </Text>
            </View>
          ))
        )}
      </View>
    </View>
  );
});

Tooltip.displayName = 'Tooltip';

// ============================================================
// MAIN COMPONENT
// ============================================================

const BoracleUniversalChart: React.FC<BoracleUniversalChartProps> = ({
  data,
  type,
  unit,
  chartHeight = 180,
  accentColor = '#3b82f6',
  onSelectItem,
  selectedItem,
  forcedYMin,
  forcedYMax,
}) => {
  const { width: screenWidth } = useWindowDimensions();
  const isDark = useColorScheme() === 'dark';

  const [internalSelected, setInternalSelected] = useState<ChartDataItem | null>(null);
  const activeSelection = selectedItem !== undefined ? selectedItem : internalSelected;

  // Column width logic
  const columnWidth = useMemo(() => {
    switch (type) {
      case 'week':
        return (screenWidth / data.length) * 0.5; // Giảm 20%
      case 'month':
        return COL_WIDTH_MONTH * 0.8;
      case 'year':
        return Math.max(48, (screenWidth - 60) / 12) * 0.8;
      default:
        return COL_WIDTH_MONTH * 0.8;
    }
  }, [type, screenWidth, data.length]);

  // Y-axis domain: use forced range or calculate from data
  const { globalMin, globalMax } = useMemo(() => {
    // Force scale 0-200 for better visibility
    return { globalMin: 0, globalMax: 200 };
  }, []);

  const handleSelect = useCallback((item: ChartDataItem) => {
    const isSame = activeSelection && 'label' in activeSelection && 'label' in item
      ? activeSelection.label === item.label
      : false;

    if (isSame) {
      setInternalSelected(null);
      onSelectItem?.(null);
    } else {
      setInternalSelected(item);
      onSelectItem?.(item);
    }
  }, [activeSelection, onSelectItem]);

  const isSelected = (item: ChartDataItem) => {
    return activeSelection && 'label' in activeSelection && 'label' in item
      ? activeSelection.label === item.label
      : false;
  };

  // ScrollView content width
  const scrollContentWidth = useMemo(() => {
    if (type === 'month') {
      return data.length * COL_WIDTH_MONTH;
    }
    return screenWidth;
  }, [type, data.length, screenWidth]);

  return (
    <View style={styles.container}>
      {/* Tooltip — fixed above chart */}
      <Tooltip
        item={activeSelection ?? (data[0] as ChartDataItem)}
        unit={unit}
        accentColor={accentColor}
        visible={!!activeSelection}
      />

      {/* Chart area */}
      <View style={styles.chartRow}>
        {/* Y-axis */}
        <AxisY
          globalMin={globalMin}
          globalMax={globalMax}
          chartHeight={chartHeight}
          accentColor={accentColor}
          unit={unit}
        />

        {/* Scrollable columns */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { width: scrollContentWidth },
          ]}
        >
          {data.map((item, idx) => {
            const dayLabel = 'label' in item ? item.label : item.label;

            return (
              <View
                key={`col-${idx}`}
                style={[
                  styles.columnWrap,
                  idx > 0 && styles.daySeparator, // Separator giữa các day
                ]}
              >
                {/* X-axis label */}
                <Text style={[styles.xLabel, isDark && styles.xLabelDark]}>
                  {dayLabel}
                </Text>

                {/* Bar */}
                <ChartBar
                  ranges={item.ranges ?? []}
                  globalMin={item.globalMin || globalMin}
                  globalMax={item.globalMax || globalMax}
                  chartHeight={chartHeight}
                  columnWidth={columnWidth}
                  isSelected={isSelected(item)}
                  onPress={() => handleSelect(item)}
                />
              </View>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
};

export default BoracleUniversalChart;

// ============================================================
// STYLES
// ============================================================

const styles = StyleSheet.create({
  container: {
    paddingVertical: 8,
  },

  // ---- Tooltip ----
  tooltipContainer: {
    marginBottom: 12,
    borderRadius: 12,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 12,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  tooltipHeader: {
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  tooltipHeaderText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
    textAlign: 'center',
  },
  tooltipBody: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderTopWidth: 0,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  tooltipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  tooltipDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  tooltipSource: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  tooltipRange: {
    fontSize: 12,
    marginRight: 8,
  },
  tooltipAvg: {
    fontSize: 11,
    fontWeight: '700',
    minWidth: 60,
    textAlign: 'right',
  },
  tooltipEmpty: {
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 8,
  },

  // ---- Chart Row ----
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },

  // ---- Y-Axis ----
  axisY: {
    width: 40,
    marginRight: 4,
    position: 'relative',
  },
  axisTick: {
    position: 'absolute',
    right: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  axisLabel: {
    fontSize: 9,
    fontWeight: '500',
  },
  axisUnit: {
    position: 'absolute',
    bottom: -16,
    right: 4,
    fontSize: 8,
    fontWeight: '500',
  },

  // ---- Scroll ----
  scrollContent: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },

  // ---- Column ----
  columnWrap: {
    alignItems: 'center',
  },
  daySeparator: {
    marginLeft: 8, // Khoảng trắng tách biệt giữa các day
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(128,128,128,0.2)',
    paddingLeft: 8,
  },
  sourceCol: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  rangeBarCol: {
    position: 'absolute',
    borderRadius: 20,
  },
  avgDot: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
    borderWidth: 2,
    backgroundColor: '#fff',
  },
  xLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748b',
    marginBottom: 4,
  },
  xLabelDark: {
    color: '#94a3b8',
  },

  // ---- Bar ----
  barContainer: {
    justifyContent: 'flex-end',
    alignItems: 'center',
    overflow: 'visible',
  },
  barSelected: {
    backgroundColor: 'rgba(59, 130, 246, 0.08)',
    borderRadius: 6,
  },
  barTrack: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(0,0,0,0.04)',
    borderRadius: 4,
  },
  gridLine: {
    position: 'absolute',
    width: 1,
    backgroundColor: 'rgba(128,128,128,0.15)',
    top: 0,
  },
  rangeBar: {},
  emptyBar: {},
});
