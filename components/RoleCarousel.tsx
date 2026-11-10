import { useRef, useState } from "react";
import {
  Dimensions,
  Image,
  ImageSourcePropType,
  NativeScrollEvent,
  NativeSyntheticEvent,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

const ORANGE = "#E87B3E";
const NAVY = "#282C3E";
const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get("window");

// Base device used as the design reference (e.g. iPhone 13/14 width)
const BASE_WIDTH = 390;
const scale = SCREEN_WIDTH / BASE_WIDTH;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const scaleFont = (size: number) => Math.round(clamp(size * scale, size * 0.85, size * 1.25));

interface Slide {
  eyebrow: string;
  role: string;
  description: string;
  image: ImageSourcePropType;
}

// Drop your illustration files into assets/images/roles/
const SLIDES: Slide[] = [
  {
    eyebrow: "Join as a",
    role: "Client",
    description: "Hire. Rent equipment. Get things done.",
    image: require("../assets/images/roles/client.png"),
  },
  {
    eyebrow: "Join as a",
    role: "Talent",
    description: "Find tasks. Show your skills. Get hired.",
    image: require("../assets/images/roles/talent.png"),
  },
  {
    eyebrow: "Join as an",
    role: "Equipment Owner",
    description: "List your tools and equipment. Get paid.",
    image: require("../assets/images/roles/equipment-owner.png"),
  },
  {
    eyebrow: "Join as a",
    role: "Contractor",
    description: "Manage big projects. Get hired.",
    image: require("../assets/images/roles/contractor.png"),
  },
];

function Dots({ index }: { index: number }) {
  return (
    <View style={styles.dotsRow}>
      {SLIDES.map((_, i) => (
        <View key={i} style={[styles.dot, i === index && styles.dotActive]} />
      ))}
    </View>
  );
}

export default function RoleCarousel({ onFinish }: { onFinish: () => void }) {
  const [index, setIndex] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const isLast = index === SLIDES.length - 1;
  const isContractor = SLIDES[index]?.role === "Contractor";

  const handleScrollEndDrag = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // On the last slide, a left swipe indicates intent to continue.
    if (isLast && (e.nativeEvent.velocity?.x ?? 0) < -0.2) {
      onFinish();
    }
  };

  const handleScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const newIndex = Math.round(
      e.nativeEvent.contentOffset.x / SCREEN_WIDTH,
    );
    setIndex(newIndex);
  };

  return (
    <SafeAreaView style={styles.container}>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScrollEndDrag={handleScrollEndDrag}
        onMomentumScrollEnd={handleScrollEnd}
      >
        {SLIDES.map((slide) => (
          <View key={slide.role} style={styles.slide}>
            <Text style={styles.eyebrow}>{slide.eyebrow}</Text>
            <Text style={styles.role}>{slide.role}</Text>
            <Text style={styles.description}>{slide.description}</Text>

            <View style={styles.illustrationWrap}>
              <Image
                source={slide.image}
                style={styles.illustrationImage}
                resizeMode="contain"
              />
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        {!isContractor && <Dots index={index} />}
        {isLast && (
          <TouchableOpacity
            style={styles.signUpNowBtn}
            onPress={onFinish}
            activeOpacity={0.7}
          >
            <Text style={styles.signUpNowText}>Sign Up Now</Text>
            <Text style={styles.signUpNowArrow}>→</Text>
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  slide: {
    width: SCREEN_WIDTH,
    alignItems: "center",
    paddingTop: clamp(SCREEN_HEIGHT * 0.134, 64, 100),
    paddingHorizontal: clamp(SCREEN_WIDTH * 0.082, 24, 36),
  },
  eyebrow: {
    fontSize: scaleFont(16),
    fontWeight: "800",
    color: "#6B6B6B",
    marginBottom: 4,
  },
  role: {
    fontSize: scaleFont(32),
    fontWeight: "700",
    color: ORANGE,
    marginBottom: 12,
  },
  description: {
    fontSize: scaleFont(13),
    color: "#6B6B6B",
    textAlign: "center",
    marginBottom: clamp(SCREEN_HEIGHT * 0.047, 32, 48),
  },
  illustrationWrap: {
    width: clamp(SCREEN_WIDTH * 0.97, 300, 420),
    height: clamp(SCREEN_WIDTH * 0.97, 300, 420),
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  illustrationImage: {
    width: "100%",
    height: "100%",
  },
  footer: {
    paddingBottom: clamp(SCREEN_HEIGHT * 0.038, 24, 40),
    paddingHorizontal: clamp(SCREEN_WIDTH * 0.062, 18, 28),
    alignItems: "center",
    gap: 20,
  },
  dotsRow: {
    flexDirection: "row",
    gap: 6,
    paddingBottom: clamp(SCREEN_HEIGHT * 0.08, 50, 80),
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#E5E5E5",
  },
  dotActive: {
    backgroundColor: NAVY,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  signUpNowBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "center",
    paddingTop: clamp(SCREEN_HEIGHT * 0.028, 18, 28),
    paddingBottom: clamp(SCREEN_HEIGHT * 0.095, 60, 96),
  },
  signUpNowText: {
    fontSize: scaleFont(14),
    fontWeight: "600",
    color: "#ABABAB",
  },
  signUpNowArrow: {
    fontSize: scaleFont(15),
    fontWeight: "700",
    color: ORANGE,
    paddingBottom: 3,
  },
});