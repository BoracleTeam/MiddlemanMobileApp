import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';

interface PulsingDotProps {
  color: string;
  size?: number;
}

export function PulsingDot({ color, size = 10 }: PulsingDotProps) {
  const pulseAnim = React.useRef(new Animated.Value(1)).current;

  React.useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.3,
          duration: 800,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 800,
          useNativeDriver: true,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [pulseAnim]);

  return (
    <View style={styles.container}>
      <Animated.View
        style={[
          styles.outer,
          {
            backgroundColor: color + '30',
            width: size * 2,
            height: size * 2,
            borderRadius: size,
            transform: [{ scale: pulseAnim }],
          },
        ]}
      />
      <View
        style={[
          styles.inner,
          { backgroundColor: color, width: size, height: size, borderRadius: size / 2 },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 25,
    height: 25,
    justifyContent: 'center',
    alignItems: 'center',
  },
  outer: {
    position: 'absolute',
  },
  inner: {
    position: 'absolute',
  },
});
