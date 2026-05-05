import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { router } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/contexts/AuthContext';
import { getIntroOnboardingCompleted } from '@/shared/preferences/AppPreferencesStore';

const replaceRoute = (href: string) => {
  router.replace(href as Parameters<typeof router.replace>[0]);
};

export default function LaunchScreen() {
  const { isLoading, isLoggedIn } = useAuth();
  const logoOpacity = useSharedValue(0);
  const logoScale = useSharedValue(0.3);
  const textOpacity = useSharedValue(0);
  const textTranslateY = useSharedValue(12);
  const textScale = useSharedValue(0.92);

  useEffect(() => {
    logoOpacity.value = withTiming(1, {
      duration: 800,
      easing: Easing.out(Easing.cubic),
    });

    logoScale.value = withSequence(
      withSpring(1.1, {
        damping: 8,
        stiffness: 100,
      }),
      withSpring(1, {
        damping: 10,
        stiffness: 100,
      })
    );

    textOpacity.value = withTiming(1, {
      duration: 700,
      easing: Easing.out(Easing.cubic),
    });

    textTranslateY.value = withTiming(0, {
      duration: 700,
      easing: Easing.out(Easing.cubic),
    });

    textScale.value = withSequence(
      withSpring(1.04, {
        damping: 9,
        stiffness: 110,
      }),
      withSpring(1, {
        damping: 11,
        stiffness: 110,
      })
    );

    if (isLoading) {
      return;
    }

    const timer = setTimeout(() => {
      const routeFromLaunch = async () => {
        if (isLoggedIn) {
          replaceRoute('/(tabs)');
          return;
        }

        const introDone = await getIntroOnboardingCompleted();
        replaceRoute(introDone ? '/signin' : '/onboarding');
      };

      void routeFromLaunch();
    }, 2500);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, isLoggedIn]);

  const logoAnimatedStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));

  const textAnimatedStyle = useAnimatedStyle(() => ({
    opacity: textOpacity.value,
    transform: [{ translateY: textTranslateY.value }, { scale: textScale.value }],
  }));

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.logoContainer, logoAnimatedStyle]}>
        <Image
          source={require('@/assets/images/logo_no_text.png')}
          style={styles.logo}
          contentFit="contain"
          placeholder={{ blurhash: 'L6PZfSi_.AyE_3t7t7R**0o#DgR4' }}
          transition={200}
        />
      </Animated.View>

      <Animated.View style={[styles.textContainer, textAnimatedStyle]}>
        <ThemedText type="title" style={styles.title}>
          Boracle
        </ThemedText>
        <ThemedText style={styles.subtitle}>Health Data Platform</ThemedText>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoContainer: {
    alignItems: 'center',
    marginBottom: 52,
  },
  logo: {
    width: 180,
    height: 180,
  },
  textContainer: {
    alignItems: 'center',
    marginTop: 0,
  },
  title: {
    fontSize: 40,
    lineHeight: 46,
    fontWeight: 'bold',
    color: '#1e3a8a',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#60a5fa',
    letterSpacing: 1,
  },
});
