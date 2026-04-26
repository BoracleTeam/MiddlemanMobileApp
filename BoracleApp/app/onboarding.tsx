import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { MaterialIcons } from "@expo/vector-icons";
import Animated, {
  Extrapolation,
  type SharedValue,
  interpolate,
  interpolateColor,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { setIntroOnboardingCompleted } from "@/shared/preferences/AppPreferencesStore";

// Boracle Color Palette
const BORACLE_BLUE = "#0F9FCE";
const BORACLE_DARK = "#0A5F7F";

type Slide = {
  eyebrow: string;
  title: string;
  body: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  accentColor: string;
  accentColorDark: string;
  gradientStart: string;
  gradientEnd: string;
  lightBg: string;
  orbGradient: [string, string];
};

const SLIDES: Slide[] = [
  {
    eyebrow: "🏥 Health Hub",
    title: "Track Every Heartbeat",
    body: "Connect your wearable devices and integrate Apple Health or Google Health Connect. All your vital signs flow seamlessly into one beautiful dashboard.",
    icon: "monitor-heart",
    accentColor: "#0F9FCE",
    accentColorDark: "#0A5F7F",
    gradientStart: "#E0F7FF",
    gradientEnd: "#A8E6F2",
    lightBg: "#F0FAFE",
    orbGradient: ["#0F9FCE", "#0DB8E8"],
  },
  {
    eyebrow: "⚡ Real-Time Sync",
    title: "Live Data Anywhere",
    body: "Watch your heart rate, oxygen levels, and activity metrics update instantly. Your health data is always at your fingertips, wherever you go.",
    icon: "sensors",
    accentColor: "#8B5CF6",
    accentColorDark: "#6D28D9",
    gradientStart: "#F3E8FF",
    gradientEnd: "#E9D5FF",
    lightBg: "#FAF5FF",
    orbGradient: ["#8B5CF6", "#A78BFA"],
  },
  {
    eyebrow: "🔒 Privacy First",
    title: "Your Data, Your Control",
    body: "Every setting is in your hands. Manage permissions, control sync preferences, and keep your health information secure and completely private.",
    icon: "shield-lock",
    accentColor: "#10B981",
    accentColorDark: "#047857",
    gradientStart: "#ECFDF5",
    gradientEnd: "#D1FAE5",
    lightBg: "#F0FDF4",
    orbGradient: ["#10B981", "#34D399"],
  },
];

const AnimatedScrollView = Animated.createAnimatedComponent(ScrollView);
const AnimatedText = Animated.createAnimatedComponent(Text);

// Responsive scaling utility
function getResponsiveStyles(width: number, height: number) {
  // Scale factor based on screen width (normalized to iPhone 12 width of 390px)
  const baseWidth = 390;
  const widthScale = width / baseWidth;

  // Height scale for vertical spacing
  const baseHeight = 844;
  const heightScale = height / baseHeight;

  // Average scale for overall sizing
  const scale = (widthScale + heightScale) / 2;

  return {
    // Hero section
    heroHeight: Math.max(220, Math.min(height * 0.34, 340)),
    heroMarginVertical: 8 * scale,
    heroBorderRadius: 20 * scale,

    // Orb sizing
    orbSize: 140 * scale,
    orbBorderRadius: 70 * scale,
    logoBackdropSize: 100 * scale,
    logoBackdropBorderRadius: 50 * scale,
    orbLogoSize: 85 * scale,

    // Decorative blobs
    blobSize1: 240 * scale,
    blobRadius1: 120 * scale,
    blob1Bottom: -60 * scale,
    blob1Right: -45 * scale,

    blobSize2: 210 * scale,
    blobRadius2: 105 * scale,
    blob2Top: -52 * scale,
    blob2Left: -38 * scale,

    pulseRingSize: 210 * scale,
    pulseRingRadius: 105 * scale,

    // Metrics positioning
    metricTopRight: 30 * scale,
    metricBottomLeft: 30 * scale,
    metricHorizontal: 18 * scale,

    // Typography
    titleSize: Math.max(24, Math.min(32 * scale, 36)),
    titleLineHeight: Math.max(30, Math.min(40 * scale, 44)),
    bodySize: Math.max(13, Math.min(15 * scale, 17)),
    bodyLineHeight: Math.max(20, Math.min(24 * scale, 28)),
    eyebrowSize: Math.max(10, Math.min(12 * scale, 14)),

    // Spacing
    paddingHorizontal: Math.max(16, Math.min(24 * scale, 32)),
    paddingVertical: Math.max(12, Math.min(18 * scale, 24)),
    marginVertical: 8 * scale,

    // TopBar padding
    topBarPaddingTop: Math.max(22, Math.min(30 * scale, 42)),
    topBarPaddingBottom: Math.max(8, Math.min(12 * scale, 16)),

    // Buttons
    buttonHeight: 50 * scale,
    buttonRadius: 12 * scale,
    buttonFontSize: Math.max(13, Math.min(15 * scale, 17)),
  };
}

// Floating animated metric card
function FloatingMetric({
  label,
  value,
  delay,
  color,
  style,
  responsiveStyles,
}: {
  label: string;
  value: string;
  delay: number;
  color: string;
  style: object;
  responsiveStyles: ReturnType<typeof getResponsiveStyles>;
}) {
  const lift = useSharedValue(0);

  React.useEffect(() => {
    lift.value = withRepeat(
      withSequence(
        withTiming(-12, { duration: 2400 + delay * 2 }),
        withTiming(0, { duration: 2400 + delay * 2 }),
      ),
      -1,
      true,
    );
  }, [delay, lift]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: lift.value }],
  }));

  return (
    <Animated.View style={[styles.floatingMetric, style, animatedStyle]}>
      <View
        style={[
          styles.metricBadge,
          {
            backgroundColor: `${color}15`,
            borderColor: color,
            paddingHorizontal: responsiveStyles.paddingHorizontal * 0.6,
            paddingVertical: responsiveStyles.paddingVertical * 0.5,
          },
        ]}
      >
        <Text
          style={[
            styles.metricValue,
            { color, fontSize: responsiveStyles.bodySize },
          ]}
        >
          {value}
        </Text>
        <Text
          style={[
            styles.metricLabel,
            { fontSize: responsiveStyles.eyebrowSize },
          ]}
        >
          {label}
        </Text>
      </View>
    </Animated.View>
  );
}

// Enhanced hero visual with gradient background
function HeroVisual({
  slide,
  index,
  responsiveStyles,
}: {
  slide: Slide;
  index: number;
  responsiveStyles: ReturnType<typeof getResponsiveStyles>;
}) {
  const pulse = useSharedValue(0);
  const rotate = useSharedValue(0);
  const float = useSharedValue(0);

  React.useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 3000 }), -1, false);
    rotate.value = withRepeat(withTiming(1, { duration: 12000 }), -1, false);
    float.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 3000 }),
        withTiming(0, { duration: 3000 }),
      ),
      -1,
      true,
    );
  }, [pulse, rotate, float]);

  const ringStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pulse.value, [0, 1], [0.8, 0.2]),
    transform: [{ scale: interpolate(pulse.value, [0, 1], [0.7, 1.4]) }],
  }));

  const centerStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(pulse.value, [0, 0.5, 1], [1, 1.12, 1]) }],
  }));

  const bgStyle = useAnimatedStyle(() => ({
    transform: [
      {
        rotate: `${interpolate(rotate.value, [0, 1], [0, 360])}deg`,
      },
    ],
  }));

  const floatingStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(float.value, [0, 1], [0, -16]),
      },
    ],
  }));

  return (
    <View
      style={[
        styles.heroContainer,
        {
          height: responsiveStyles.heroHeight,
          marginVertical: responsiveStyles.heroMarginVertical,
          borderRadius: responsiveStyles.heroBorderRadius,
        },
      ]}
    >
      {/* Gradient background */}
      <View
        style={[styles.heroGradient, { backgroundColor: slide.gradientStart }]}
      />
      <View
        style={[
          styles.heroGradientSecondary,
          { backgroundColor: slide.gradientEnd },
        ]}
      />

      {/* Large decorative blob - rotating */}
      <Animated.View
        style={[
          styles.decorativeBlob,
          {
            width: responsiveStyles.blobSize1,
            height: responsiveStyles.blobSize1,
            borderRadius: responsiveStyles.blobRadius1,
            bottom: responsiveStyles.blob1Bottom,
            right: responsiveStyles.blob1Right,
            backgroundColor: slide.accentColor + "12",
          },
          bgStyle,
        ]}
      />

      {/* Secondary blob accent */}
      <View
        style={[
          styles.decorativeBlob2,
          {
            width: responsiveStyles.blobSize2,
            height: responsiveStyles.blobSize2,
            borderRadius: responsiveStyles.blobRadius2,
            top: responsiveStyles.blob2Top,
            left: responsiveStyles.blob2Left,
            backgroundColor: slide.accentColor + "08",
          },
        ]}
      />

      {/* Pulsing outer ring */}
      <Animated.View
        style={[
          styles.pulseRing,
          {
            width: responsiveStyles.pulseRingSize,
            height: responsiveStyles.pulseRingSize,
            borderRadius: responsiveStyles.pulseRingRadius,
            borderColor: slide.accentColor + "40",
          },
          ringStyle,
        ]}
      />

      {/* Floating icon/logo container */}
      <Animated.View style={[floatingStyle]}>
        <Animated.View
          style={[
            styles.centerOrb,
            {
              width: responsiveStyles.orbSize,
              height: responsiveStyles.orbSize,
              borderRadius: responsiveStyles.orbBorderRadius,
              backgroundColor: slide.accentColor,
              shadowColor: slide.accentColor,
            },
            centerStyle,
          ]}
        >
          {/* Inner gradient for premium look */}
          <View
            style={[
              styles.orbInnerGradient,
              {
                borderRadius: responsiveStyles.orbBorderRadius,
                backgroundColor: slide.accentColorDark + "20",
              },
            ]}
          />

          {index === 0 ? (
            <>
              {/* White backdrop for logo */}
              <View
                style={[
                  styles.logoBackdrop,
                  {
                    width: responsiveStyles.logoBackdropSize,
                    height: responsiveStyles.logoBackdropSize,
                    borderRadius: responsiveStyles.logoBackdropBorderRadius,
                  },
                ]}
              />
              <Image
                source={require("@/assets/images/logo_no_text.png")}
                style={[
                  styles.orbLogo,
                  {
                    width: responsiveStyles.orbLogoSize,
                    height: responsiveStyles.orbLogoSize,
                  },
                ]}
                contentFit="contain"
              />
            </>
          ) : (
            <MaterialIcons
              name={slide.icon}
              size={responsiveStyles.orbSize * 0.5}
              color="#FFFFFF"
            />
          )}
        </Animated.View>
      </Animated.View>

      {/* Floating metric cards - context aware */}
      {index === 0 && (
        <>
          <FloatingMetric
            label="Devices"
            value="5+"
            delay={0}
            color={slide.accentColor}
            responsiveStyles={responsiveStyles}
            style={{
              top: responsiveStyles.metricTopRight,
              right: responsiveStyles.metricHorizontal,
            }}
          />
          <FloatingMetric
            label="Synced"
            value="100%"
            delay={200}
            color={slide.accentColor}
            responsiveStyles={responsiveStyles}
            style={{
              bottom: responsiveStyles.metricBottomLeft,
              left: responsiveStyles.metricHorizontal,
            }}
          />
        </>
      )}
      {index === 1 && (
        <>
          <FloatingMetric
            label="Updates"
            value="RT"
            delay={0}
            color={slide.accentColor}
            responsiveStyles={responsiveStyles}
            style={{
              top: responsiveStyles.metricTopRight,
              right: responsiveStyles.metricHorizontal,
            }}
          />
          <FloatingMetric
            label="Heart Rate"
            value="72"
            delay={200}
            color={slide.accentColor}
            responsiveStyles={responsiveStyles}
            style={{
              bottom: responsiveStyles.metricBottomLeft,
              left: responsiveStyles.metricHorizontal,
            }}
          />
        </>
      )}
      {index === 2 && (
        <>
          <FloatingMetric
            label="Encryption"
            value="AES"
            delay={0}
            color={slide.accentColor}
            responsiveStyles={responsiveStyles}
            style={{
              top: responsiveStyles.metricTopRight,
              right: responsiveStyles.metricHorizontal,
            }}
          />
          <FloatingMetric
            label="Privacy"
            value="100%"
            delay={200}
            color={slide.accentColor}
            responsiveStyles={responsiveStyles}
            style={{
              bottom: responsiveStyles.metricBottomLeft,
              left: responsiveStyles.metricHorizontal,
            }}
          />
        </>
      )}
    </View>
  );
}

function PaginationDot({
  index,
  scrollX,
  width,
  color,
}: {
  index: number;
  scrollX: SharedValue<number>;
  width: number;
  color: string;
}) {
  const dotStyle = useAnimatedStyle(() => {
    const inputRange = [
      (index - 1) * width,
      index * width,
      (index + 1) * width,
    ];
    return {
      width: interpolate(
        scrollX.value,
        inputRange,
        [8, 28, 8],
        Extrapolation.CLAMP,
      ),
      opacity: interpolate(
        scrollX.value,
        inputRange,
        [0.35, 1, 0.35],
        Extrapolation.CLAMP,
      ),
    };
  });

  return (
    <Animated.View style={[styles.dot, { backgroundColor: color }, dotStyle]} />
  );
}

export default function OnboardingScreen() {
  const { width, height } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const scrollX = useSharedValue(0);
  const [page, setPage] = useState(0);
  const isLast = page === SLIDES.length - 1;

  const pageWidth = useMemo(() => Math.max(width, 1), [width]);

  // Get responsive styles based on current screen dimensions
  const responsiveStyles = useMemo(
    () => getResponsiveStyles(width, height),
    [width, height],
  );

  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollX.value = event.contentOffset.x;
    },
  });

  const markDoneAndGo = useCallback(async (target: "/signup" | "/signin") => {
    await setIntroOnboardingCompleted(true);
    router.replace(target);
  }, []);

  const handleNext = useCallback(() => {
    void Haptics.selectionAsync();
    if (isLast) {
      void markDoneAndGo("/signup");
      return;
    }
    scrollRef.current?.scrollTo({ x: pageWidth * (page + 1), animated: true });
  }, [isLast, markDoneAndGo, page, pageWidth]);

  const handleMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const nextPage = Math.round(
        event.nativeEvent.contentOffset.x / pageWidth,
      );
      setPage(Math.min(Math.max(nextPage, 0), SLIDES.length - 1));
    },
    [pageWidth],
  );

  // Animated styles for smooth color transitions during scroll
  const primaryButtonStyle = useAnimatedStyle(() => {
    const inputRange = [0, pageWidth, pageWidth * 2];
    const backgroundColor = interpolateColor(
      scrollX.value,
      inputRange,
      [SLIDES[0].accentColor, SLIDES[1].accentColor, SLIDES[2].accentColor],
      "RGB",
    );
    return { backgroundColor };
  });

  const secondaryButtonStyle = useAnimatedStyle(() => {
    const inputRange = [0, pageWidth, pageWidth * 2];
    const borderColor = interpolateColor(
      scrollX.value,
      inputRange,
      [SLIDES[0].accentColor, SLIDES[1].accentColor, SLIDES[2].accentColor],
      "RGB",
    );
    return { borderColor };
  });

  const secondaryTextStyle = useAnimatedStyle(() => {
    const inputRange = [0, pageWidth, pageWidth * 2];
    const color = interpolateColor(
      scrollX.value,
      inputRange,
      [SLIDES[0].accentColor, SLIDES[1].accentColor, SLIDES[2].accentColor],
      "RGB",
    );
    return { color };
  });

  return (
    <View style={styles.screen}>
      <View
        style={[
          styles.topBar,
          {
            paddingTop: responsiveStyles.topBarPaddingTop,
            paddingBottom: responsiveStyles.topBarPaddingBottom,
          },
        ]}
      >
        <View style={styles.brand}>
          <Image
            source={require("@/assets/images/logo_no_text.png")}
            style={styles.brandLogo}
            contentFit="contain"
          />
          <View>
            <Text style={styles.brandName}>Boracle</Text>
            <Text style={styles.brandTagline}>Health Data Platform</Text>
          </View>
        </View>

        <Pressable
          onPress={() => void markDoneAndGo("/signin")}
          style={({ pressed }) => [
            styles.textButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.textButtonLabel}>Skip</Text>
        </Pressable>
      </View>

      <AnimatedScrollView
        ref={scrollRef}
        style={styles.carousel}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        onMomentumScrollEnd={handleMomentumEnd}
        scrollEventThrottle={16}
      >
        {SLIDES.map((slide, index) => (
          <View
            key={slide.title}
            style={[
              styles.slide,
              {
                width: pageWidth,
                paddingHorizontal: responsiveStyles.paddingHorizontal,
                paddingVertical: responsiveStyles.paddingVertical,
              },
            ]}
          >
            <HeroVisual
              slide={slide}
              index={index}
              responsiveStyles={responsiveStyles}
            />

            <View
              style={[
                styles.copy,
                {
                  marginBottom: responsiveStyles.paddingVertical,
                  paddingHorizontal: responsiveStyles.paddingHorizontal * 0.3,
                },
              ]}
            >
              <Text
                style={[
                  styles.eyebrow,
                  {
                    color: slide.accentColor,
                    fontSize: responsiveStyles.eyebrowSize,
                    marginBottom: responsiveStyles.marginVertical,
                  },
                ]}
              >
                {slide.eyebrow}
              </Text>
              <Text
                style={[
                  styles.title,
                  {
                    fontSize: responsiveStyles.titleSize,
                    lineHeight: responsiveStyles.titleLineHeight,
                    marginBottom: responsiveStyles.marginVertical,
                  },
                ]}
              >
                {slide.title}
              </Text>
              <Text
                style={[
                  styles.body,
                  {
                    fontSize: responsiveStyles.bodySize,
                    lineHeight: responsiveStyles.bodyLineHeight,
                  },
                ]}
              >
                {slide.body}
              </Text>
            </View>
          </View>
        ))}
      </AnimatedScrollView>

      <View
        style={[
          styles.footer,
          {
            paddingHorizontal: responsiveStyles.paddingHorizontal,
            paddingBottom: responsiveStyles.paddingVertical * 2,
          },
        ]}
      >
        <View style={styles.dots}>
          {SLIDES.map((slide, index) => (
            <PaginationDot
              key={slide.title}
              index={index}
              scrollX={scrollX}
              width={pageWidth}
              color={slide.accentColor}
            />
          ))}
        </View>

        <Animated.View
          style={[
            styles.primaryButtonShell,
            {
              height: responsiveStyles.buttonHeight,
              borderRadius: responsiveStyles.buttonRadius,
            },
            primaryButtonStyle,
          ]}
        >
          <Pressable
            onPress={handleNext}
            style={({ pressed }) => [
              styles.primaryButton,
              {
                height: responsiveStyles.buttonHeight,
                borderRadius: responsiveStyles.buttonRadius,
              },
              pressed && styles.pressed,
            ]}
          >
            <Text
              style={[
                styles.primaryButtonText,
                { fontSize: responsiveStyles.buttonFontSize },
              ]}
            >
              {isLast ? "Get Started" : "Next"}
            </Text>
            <MaterialIcons
              name={isLast ? "arrow-forward" : "chevron-right"}
              size={Math.max(20, responsiveStyles.buttonHeight * 0.4)}
              color="#FFFFFF"
            />
          </Pressable>
        </Animated.View>

        <Animated.View
          style={[
            styles.secondaryButtonShell,
            secondaryButtonStyle,
            {
              height: responsiveStyles.buttonHeight,
              borderRadius: responsiveStyles.buttonRadius,
            },
          ]}
        >
          <Pressable
            onPress={() => void markDoneAndGo("/signin")}
            style={({ pressed }) => [
              styles.signInButton,
              {
                height: responsiveStyles.buttonHeight,
                borderRadius: responsiveStyles.buttonRadius,
              },
              pressed && styles.pressed,
            ]}
          >
            <AnimatedText
              style={[
                styles.signInText,
                secondaryTextStyle,
                {
                  fontSize: responsiveStyles.buttonFontSize,
                },
              ]}
            >
              I already have an account
            </AnimatedText>
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  topBar: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    zIndex: 10,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  brandLogo: {
    width: 32,
    height: 32,
  },
  brandName: {
    color: BORACLE_DARK,
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  brandTagline: {
    color: BORACLE_BLUE,
    fontSize: 10,
    fontWeight: "700",
    marginTop: 2,
    letterSpacing: 0.3,
  },
  textButton: {
    width: 40,
    height: 40,
    justifyContent: "center",
    alignItems: "center",
  },
  textButtonLabel: {
    color: "#666666",
    fontSize: 13,
    fontWeight: "600",
  },
  carousel: {
    flex: 1,
  },
  slide: {
    flex: 1,
    justifyContent: "flex-start",
  },
  // Hero visual styles
  heroContainer: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    position: "relative",
  },
  heroGradient: {
    position: "absolute",
    width: "100%",
    height: "50%",
    top: 0,
    left: 0,
  },
  heroGradientSecondary: {
    position: "absolute",
    width: "100%",
    height: "50%",
    bottom: 0,
    left: 0,
  },
  decorativeBlob: {
    position: "absolute",
    opacity: 0.6,
  },
  decorativeBlob2: {
    position: "absolute",
    opacity: 0.4,
  },
  pulseRing: {
    position: "absolute",
    borderWidth: 2,
    zIndex: 2,
  },
  centerOrb: {
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 12 },
    elevation: 16,
    zIndex: 3,
    overflow: "hidden",
  },
  orbInnerGradient: {
    position: "absolute",
    width: "100%",
    height: "100%",
  },
  logoBackdrop: {
    position: "absolute",
    backgroundColor: "rgba(255, 255, 255, 0.98)",
    zIndex: 2,
  },
  orbLogo: {
    zIndex: 3,
  },
  floatingMetric: {
    position: "absolute",
  },
  metricBadge: {
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
    backgroundColor: "#FFFFFF",
  },
  metricTopRight: {
    top: 40,
    right: 24,
  },
  metricBottomLeft: {
    bottom: 40,
    left: 24,
  },
  metricValue: {
    fontWeight: "900",
    lineHeight: 24,
  },
  metricLabel: {
    color: "#666666",
    fontWeight: "700",
    marginTop: 4,
    letterSpacing: 0.3,
  },
  // Text content styles
  copy: {
    alignItems: "center",
  },
  eyebrow: {
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  title: {
    color: "#111827",
    fontWeight: "900",
    textAlign: "center",
    letterSpacing: -0.5,
  },
  body: {
    color: "#666666",
    fontWeight: "500",
    textAlign: "center",
  },
  // Footer and buttons
  footer: {
    paddingTop: 10,
  },
  dots: {
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginBottom: 14,
  },
  dot: {
    height: 8,
    borderRadius: 4,
    backgroundColor: BORACLE_BLUE,
  },
  primaryButtonShell: {
    marginBottom: 12,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  secondaryButtonShell: {
    backgroundColor: "#FFFFFF",
    borderWidth: 2,
    overflow: "hidden",
  },
  primaryButton: {
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 10,
    width: "100%",
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  signInButton: {
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
  },
  signInText: {
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  pressed: {
    opacity: 0.75,
  },
});
