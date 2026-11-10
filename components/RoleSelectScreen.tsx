import { Dimensions, Image, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import LogoMark from "./LogoMark";

const NAVY = "#282C3E";
const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";

const { width, height } = Dimensions.get("window");

// Base device used as the design reference (e.g. iPhone 13/14 width)
const BASE_WIDTH = 390;
const scale = width / BASE_WIDTH;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const scaleFont = (size: number) => Math.round(clamp(size * scale, size * 0.85, size * 1.25));

const ROLES = ["Client", "Talent", "Equipment Owner", "Contractor"];

const ALL_ROLES_IMAGE = require("../assets/images/roles/all.png");

export default function RoleSelectScreen({
  onSelectRole,
  onSignIn,
}: {
  onSelectRole: (role: string) => void;
  onSignIn: () => void;
}) {
  return (
    <View style={styles.container}>
      {/* Navy header */}
      <SafeAreaView style={styles.header}>
        <LogoMark size={clamp(width * 0.18, 56, 84)} />
      </SafeAreaView>

      {/* White content */}
      <View style={styles.content}>
        <Text style={styles.heading}>Join as a</Text>

        <View style={styles.roleList}>
          {ROLES.map((role) => (
            <TouchableOpacity
              key={role}
              style={styles.roleBtn}
              onPress={() => onSelectRole(role)}
              activeOpacity={0.8}
            >
              <Text style={styles.roleBtnText}>{role}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <TouchableOpacity
          style={styles.signInRow}
          onPress={onSignIn}
          activeOpacity={0.6}
        >
          <Text style={styles.signInPrompt}>Already have an account? </Text>
          <Text style={styles.signInLink}>Sign In Here</Text>
        </TouchableOpacity>

        <View style={styles.illustrationRow} pointerEvents="none">
          <Image
            source={ALL_ROLES_IMAGE}
            style={styles.illustrationImage}
            resizeMode="contain"
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  header: {
    backgroundColor: NAVY,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: clamp(height * 0.1, 60, 110),
    paddingBottom: clamp(height * 0.038, 24, 40),
    borderBottomLeftRadius: clamp(width * 0.08, 24, 40),
    borderBottomRightRadius: clamp(width * 0.08, 24, 40),
  },
  content: {
    flex: 1,
    paddingHorizontal: clamp(width * 0.072, 20, 32),
    paddingTop: clamp(height * 0.052, 32, 50),
  },
  heading: {
    fontSize: scaleFont(15),
    fontWeight: "600",
    color: "#1A1A1A",
    textAlign: "center",
    marginBottom: clamp(height * 0.024, 16, 24),
  },
  roleList: {
    gap: 14,
    paddingBottom: 24,
  },
  roleBtn: {
    backgroundColor: SLATE,
    borderRadius: 10,
    paddingVertical: clamp(height * 0.019, 14, 18),
    alignItems: "center",
  },
  roleBtnText: {
    fontSize: scaleFont(14),
    fontWeight: "700",
    color: "#FFFFFF",
  },
  signInRow: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 24,
    marginBottom: -100,
  },
  signInPrompt: {
    fontSize: scaleFont(14),
    color: "#6B6B6B",
  },
  signInLink: {
    fontSize: scaleFont(14),
    fontWeight: "700",
    color: ORANGE,
  },
  illustrationRow: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 0,
    paddingBottom: clamp(height * 0.095, 60, 100),
  },
  illustrationImage: {
    width: clamp(width * 1.25, 260, 400),
    height: clamp(width * 1.25, 260, 400),
  },
});