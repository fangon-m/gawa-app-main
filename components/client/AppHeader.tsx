// components/AppHeader.tsx
import { StyleSheet, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { router } from "expo-router";
import { MessageCircle, type LucideIcon } from "lucide-react-native";

const NAVY = "#282C3E";

type AppHeaderProps = {
  /** Called when the floating button is pressed. Defaults to navigating to /messages */
  onIconPress?: () => void;
  /** Icon shown in the floating button. Defaults to MessageCircle */
  icon?: LucideIcon;
  /** Set to false to hide the floating button entirely */
  showIconButton?: boolean;
};

export default function AppHeader({
  onIconPress,
  icon: Icon = MessageCircle,
  showIconButton = true,
}: AppHeaderProps) {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);

  const handlePress = onIconPress ?? (() => router.push("/messages" as never));

  return (
    <View style={styles.headerWrapper}>
      <View style={styles.header} />

      {showIconButton && (
        <TouchableOpacity
          style={styles.chatButton}
          onPress={handlePress}
          activeOpacity={0.7}
        >
          <Icon size={22} color={NAVY} />
        </TouchableOpacity>
      )}
    </View>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(20 * scale);
  const topPad = Math.round(56 * scale);
  const chatButtonSize = Math.round(50 * scale);

  return StyleSheet.create({
    headerWrapper: {
      position: "relative",
    },
    header: {
      backgroundColor: NAVY,
      paddingTop: topPad,
      paddingBottom: Math.round(18 * scale),
      paddingHorizontal: horizontalPad,
    },
    chatButton: {
      position: "absolute",
      bottom: -(chatButtonSize / 2),
      right: horizontalPad,
      width: chatButtonSize,
      height: chatButtonSize,
      borderRadius: chatButtonSize / 2,
      backgroundColor: "#FFFFFF",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 10,
    },
  });
}