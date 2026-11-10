import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import LogoMark from "./LogoMark";

const ORANGE = "#E87B3E";
const NAVY = "#282C3E";

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get("window");
const SPLASH_DURATION = 1800;

// Base device used as the design reference (e.g. iPhone 13/14 width)
const BASE_WIDTH = 390;
const scale = SCREEN_WIDTH / BASE_WIDTH;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const scaleFont = (size: number) => Math.round(clamp(size * scale, size * 0.85, size * 1.25));

// ─── Screen 1: Splash (logo only) ─────────────────────────────────────────────

function SplashScreen() {
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.85)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(logoOpacity, {
        toValue: 1,
        duration: 500,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(logoScale, {
        toValue: 1,
        duration: 500,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    ]).start();
  }, [logoOpacity, logoScale]);

  return (
    <View style={styles.splashContainer}>
      <StatusBar style="light" />
      <Animated.View
        style={{ opacity: logoOpacity, transform: [{ scale: logoScale }] }}
      >
        <LogoMark size={clamp(SCREEN_WIDTH * 0.246, 84, 112)} />
      </Animated.View>
    </View>
  );
}

// ─── Screen 2: Onboarding (logo + title + sheet) ──────────────────────────────

function OnboardingScreen({
  onSkip,
  onGetStarted,
}: {
  onSkip: () => void;
  onGetStarted: () => void;
}) {
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const sheetTranslateY = useRef(new Animated.Value(SCREEN_HEIGHT)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.timing(contentOpacity, {
        toValue: 1,
        duration: 400,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(sheetTranslateY, {
        toValue: 0,
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [contentOpacity, sheetTranslateY]);

  return (
    <View style={styles.onboardContainer}>
      <StatusBar style="light" />

      <Animated.View style={[styles.header, { opacity: contentOpacity }]}>
        <View style={{ marginBottom: 16 }}>
          <LogoMark size={clamp(SCREEN_WIDTH * 0.308, 100, 140)} />
        </View>
        <Text style={styles.brandName}>GAWA</Text>
        <Text style={styles.brandTagline}>Hanap. Gawa. Tapos.</Text>
      </Animated.View>

      <Animated.View
        style={[styles.sheet, { transform: [{ translateY: sheetTranslateY }] }]}
      >
        <SafeAreaView style={styles.sheetSafeArea}>
          <Text style={styles.sheetDescription}>
            Connect. Hire. Rent. Get work done—all in one platform.
          </Text>

          <View style={styles.sheetActions}>
            <TouchableOpacity onPress={onSkip} activeOpacity={0.6}>
              <Text style={styles.skipText}>Skip</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.getStartedBtn}
              onPress={onGetStarted}
              activeOpacity={0.85}
            >
              <Text style={styles.getStartedText}>Get Started</Text>
              <Text style={styles.getStartedArrow}>→</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}

// ─── Root: Intro Flow Orchestrator ─────────────────────────────────────────────

export default function IntroFlow({
  onSkip,
  onGetStarted,
}: {
  onSkip: () => void;
  onGetStarted: () => void;
}) {
  const [showOnboarding, setShowOnboarding] = useState(false);
  const splashOpacity = useRef(new Animated.Value(1)).current;
  const onboardOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const timer = setTimeout(() => {
      setShowOnboarding(true);
      Animated.parallel([
        Animated.timing(splashOpacity, {
          toValue: 0,
          duration: 350,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(onboardOpacity, {
          toValue: 1,
          duration: 350,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
      ]).start();
    }, SPLASH_DURATION);

    return () => clearTimeout(timer);
  }, [splashOpacity, onboardOpacity]);

  return (
    <View style={styles.root}>
      {showOnboarding && (
        <Animated.View
          style={[StyleSheet.absoluteFill, { opacity: onboardOpacity }]}
        >
          <OnboardingScreen onSkip={onSkip} onGetStarted={onGetStarted} />
        </Animated.View>
      )}

      <Animated.View
        style={[StyleSheet.absoluteFill, { opacity: splashOpacity }]}
        pointerEvents={showOnboarding ? "none" : "auto"}
      >
        <SplashScreen />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: NAVY },
  splashContainer: {
    flex: 1,
    backgroundColor: NAVY,
    alignItems: "center",
    justifyContent: "center",
  },
  onboardContainer: { flex: 1, backgroundColor: NAVY },
  header: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: clamp(SCREEN_HEIGHT * 0.076, 48, 76),
    paddingHorizontal: clamp(SCREEN_WIDTH * 0.082, 24, 36),
    paddingTop: clamp(SCREEN_HEIGHT * 0.073, 48, 74),
  },
  brandName: {
    fontSize: scaleFont(32),
    fontFamily: "MirandaSans-Bold",
    color: "#FFFFFF",
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  brandTagline: {
    fontSize: scaleFont(18),
    fontFamily: "MirandaSans-Medium",
    color: "#FFFFFF",
  },
  sheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: clamp(SCREEN_WIDTH * 0.1, 32, 44),
    borderTopRightRadius: clamp(SCREEN_WIDTH * 0.1, 32, 44),
    paddingHorizontal: clamp(SCREEN_WIDTH * 0.072, 20, 32),
    paddingTop: clamp(SCREEN_HEIGHT * 0.038, 24, 38),
    minHeight: SCREEN_HEIGHT * 0.36,
  },
  sheetSafeArea: { flex: 1, justifyContent: "space-between" },
  sheetDescription: {
    fontSize: scaleFont(15),
    fontStyle: "italic",
    color: "#4A4A4A",
    textAlign: "center",
    lineHeight: scaleFont(22),
    paddingHorizontal: 8,
  },
  sheetActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: clamp(SCREEN_HEIGHT * 0.119, 76, 120),
    paddingTop: clamp(SCREEN_HEIGHT * 0.028, 18, 28),
  },
  skipText: { fontSize: scaleFont(16), color: "#ABABAB", fontWeight: "500" },
  getStartedBtn: { flexDirection: "row", alignItems: "center", gap: 6 },
  getStartedText: { fontSize: scaleFont(16), fontWeight: "700", color: "#1A1A1A" },
  getStartedArrow: { paddingBottom: 5, fontSize: scaleFont(18), fontWeight: "700", color: ORANGE },
});