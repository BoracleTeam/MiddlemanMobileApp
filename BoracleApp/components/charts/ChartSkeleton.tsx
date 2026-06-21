import React, { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';

interface ChartSkeletonProps {
  height: number;
  isDark?: boolean;
}

export const ChartSkeleton: React.FC<ChartSkeletonProps> = ({ height, isDark = false }) => {
  const opacity = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.7, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.3, duration: 700, useNativeDriver: true }),
      ])
    );
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);

  const base = isDark ? '#1e293b' : '#e2e8f0';
  const shimmer = isDark ? '#334155' : '#cbd5e1';

  return (
    <Animated.View style={{ width: '100%', height, opacity, paddingHorizontal: 8, justifyContent: 'flex-end', gap: 6 }}>
      {/* Giả bars */}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, flex: 1, paddingBottom: 24 }}>
        {[0.4, 0.7, 0.5, 0.9, 0.6, 0.8, 0.45, 0.75, 0.55, 0.85].map((h, i) => (
          <View
            key={i}
            style={{ flex: 1, height: `${h * 100}%`, backgroundColor: shimmer, borderRadius: 3 }}
          />
        ))}
      </View>
      {/* X-axis line */}
      <View style={{ height: 1, backgroundColor: base, marginBottom: 4 }} />
    </Animated.View>
  );
};
