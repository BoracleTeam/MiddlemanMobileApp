/**
 * RangePicker - Modern segmented control for time range selection
 */

import React, { useRef, useState, useEffect } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

type MetricRange = '1d' | '1w' | '1m' | '1y';

interface RangePickerProps {
  selected: MetricRange;
  onChange: (range: MetricRange) => void;
  options: MetricRange[];
  labelsVi: Record<MetricRange, string>;
  labelsEn: Record<MetricRange, string>;
  lang: 'vi' | 'en';
  accentColor: string;
  isDark: boolean;
}

export const RangePicker: React.FC<RangePickerProps> = ({
  selected,
  onChange,
  options,
  labelsVi,
  labelsEn,
  lang,
  accentColor,
  isDark,
}) => {
  const labels = lang === 'vi' ? labelsVi : labelsEn;
  const selectedIndex = options.indexOf(selected);

  const translateX = useRef(new Animated.Value(0)).current;
  const segmentWidth = useRef(0);
  const containerWidth = useRef(0);
  const [indicatorWidth, setIndicatorWidth] = useState(0);

  const measureContainer = (event: any) => {
    const { width } = event.nativeEvent.layout;
    containerWidth.current = width;
    segmentWidth.current = width / options.length;
    setIndicatorWidth(segmentWidth.current);
    updateIndicator(selectedIndex, width);
  };

  const updateIndicator = (index: number, width?: number) => {
    const containerW = width || containerWidth.current;
    if (containerW === 0) return;
    const segW = containerW / options.length;
    segmentWidth.current = segW;
    setIndicatorWidth(segW);
    const targetX = index * segW;
    Animated.spring(translateX, {
      toValue: targetX,
      useNativeDriver: true,
      friction: 8,
      tension: 100,
    }).start();
  };

  useEffect(() => {
    updateIndicator(selectedIndex);
  }, [selected]);

  const handlePress = (option: MetricRange, index: number) => {
    onChange(option);
    updateIndicator(index);
  };

  const textColorSelected = '#fff';
  const textColorUnselected = isDark ? '#94a3b8' : '#64748b';

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: isDark ? 'rgba(30,41,59,0.8)' : 'rgba(226,232,240,0.8)',
          borderWidth: 1,
          borderColor: isDark ? '#334155' : '#cbd5e1',
        },
      ]}
      onLayout={measureContainer}
    >
      {/* Sliding indicator */}
      <Animated.View
        style={[
          styles.indicator,
          {
            backgroundColor: accentColor,
            transform: [{ translateX }],
            width: indicatorWidth,
          },
        ]}
      />

      {/* Options */}
      {options.map((option, index) => {
        const isSelected = option === selected;
        return (
          <Pressable
            key={option}
            style={styles.option}
            onPress={() => handlePress(option, index)}
          >
            <Text
              style={[
                styles.optionText,
                {
                  color: isSelected ? textColorSelected : textColorUnselected,
                  fontWeight: isSelected ? '800' : '600',
                },
              ]}
            >
              {labels[option]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    position: 'relative',
    marginHorizontal: 14,
    marginVertical: 6,
  },
  indicator: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    borderRadius: 7,
  },
  option: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  optionText: {
    fontSize: 12,
  },
});

export default RangePicker;
