// components/AppHeader.tsx
import { router } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import { MessageCircle, type LucideIcon } from "lucide-react-native";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { getSupabaseClient } from "../../lib/supabase";
import {
  getIdentityVerificationStatus,
  type IdentityVerificationStatus,
} from "../../lib/verification";

const NAVY = "#282C3E";
const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const VERIFY_ILLUSTRATION = require("../../assets/images/illustrations/verify.png");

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
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const [verificationStatus, setVerificationStatus] =
    useState<IdentityVerificationStatus>("unverified");
  const [isCheckingVerification, setIsCheckingVerification] = useState(false);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);

  const loadUnreadMessageCount = useCallback(async () => {
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) throw userError;
      if (!user) {
        setUnreadMessageCount(0);
        return;
      }

      const { count, error } = await supabase
        .from("messages")
        .select("message_id", { count: "exact", head: true })
        .eq("receiver_id", user.id)
        .is("read_at", null);

      if (error) throw error;
      setUnreadMessageCount(count ?? 0);
    } catch (error) {
      console.error("Failed to load unread message count:", error);
      setUnreadMessageCount(0);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadUnreadMessageCount();
    }, [loadUnreadMessageCount]),
  );

  const handlePress = async () => {
    if (onIconPress) {
      onIconPress();
      return;
    }

    if (isCheckingVerification) return;
    setIsCheckingVerification(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) throw userError;
      if (!user) {
        router.push("/login" as never);
        return;
      }

      const status = await getIdentityVerificationStatus(user.id);
      if (status !== "accepted") {
        setVerificationStatus(status);
        setShowVerificationModal(true);
        return;
      }

      router.push("/messages" as never);
    } catch (error) {
      console.error("Failed to check message access verification:", error);
    } finally {
      setIsCheckingVerification(false);
    }
  };

  return (
    <View style={styles.headerWrapper}>
      <View style={styles.header} />

      {showIconButton && (
        <View style={styles.logoButton}>
          <Image
            source={require("../../assets/images/logo.png")}
            style={styles.logoImage}
            resizeMode="contain"
          />
        </View>
      )}

      {showIconButton && (
        <TouchableOpacity
          style={styles.chatButton}
          onPress={() => void handlePress()}
          disabled={isCheckingVerification}
          activeOpacity={0.7}
        >
          {isCheckingVerification ? (
            <ActivityIndicator size="small" color={NAVY} />
          ) : (
            <>
              <Icon size={22} color={NAVY} />
              {unreadMessageCount > 0 && (
                <View style={styles.unreadBadge}>
                  <Text style={styles.unreadBadgeText}>
                    {unreadMessageCount > 99 ? "99+" : unreadMessageCount}
                  </Text>
                </View>
              )}
            </>
          )}
        </TouchableOpacity>
      )}

      <Modal
        visible={showVerificationModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowVerificationModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Image
              source={VERIFY_ILLUSTRATION}
              style={styles.verifyIllustration}
              resizeMode="contain"
            />
            <Text style={styles.modalTitle}>
              {verificationStatus === "pending"
                ? "Verification Pending"
                : verificationStatus === "rejected"
                  ? "Verification Rejected"
                  : "Get Verified to Use Messages"}
            </Text>
            <Text style={styles.modalMessage}>
              {verificationStatus === "pending"
                ? "Your verification is being reviewed. You’ll be able to use messages once it’s approved."
                : verificationStatus === "rejected"
                  ? "Your verification was not accepted. Please review it and resubmit before using messages."
                  : "Please verify your identity before using messages."}
            </Text>
            {verificationStatus !== "pending" && (
              <TouchableOpacity
                style={styles.modalPrimaryButton}
                activeOpacity={0.85}
                onPress={() => {
                  setShowVerificationModal(false);
                  router.push("/verify" as never);
                }}
              >
                <Text style={styles.modalPrimaryButtonText}>
                  {verificationStatus === "rejected"
                    ? "Review Verification"
                    : "Verify Now"}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.modalSecondaryButton}
              activeOpacity={0.85}
              onPress={() => setShowVerificationModal(false)}
            >
              <Text style={styles.modalSecondaryButtonText}>
                {verificationStatus === "pending" ? "Close" : "Not Now"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
    unreadBadge: {
      position: "absolute",
      top: Math.round((chatButtonSize - 32 * scale) / 2),
      right: Math.round(6 * scale),
      minWidth: Math.round(18 * scale),
      height: Math.round(18 * scale),
      paddingHorizontal: Math.round(4 * scale),
      borderRadius: Math.round(9 * scale),
      backgroundColor: ORANGE,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1.5,
      borderColor: "#FFFFFF",
    },
    unreadBadgeText: {
      color: "#FFFFFF",
      fontSize: Math.round(8 * scale),
      fontWeight: "700",
      lineHeight: Math.round(12 * scale),
      textAlign: "center",
    },
    logoButton: {
      position: "absolute",
      bottom: -(chatButtonSize / 2),
      left: horizontalPad,
      width: chatButtonSize,
      height: chatButtonSize,
      borderRadius: chatButtonSize / 2,
      backgroundColor: "#FFFFFF",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 10,
    },
    logoImage: {
      width: Math.round(30 * scale),
      height: Math.round(30 * scale),
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: "rgba(0, 0, 0, 0.45)",
      justifyContent: "center",
      alignItems: "center",
      paddingHorizontal: Math.round(24 * scale),
    },
    modalCard: {
      width: "100%",
      maxWidth: Math.round(360 * scale),
      borderRadius: Math.round(16 * scale),
      backgroundColor: "#FFFFFF",
      padding: Math.round(24 * scale),
      alignItems: "center",
    },
    verifyIllustration: {
      width: Math.round(124 * scale),
      height: Math.round(124 * scale),
      marginBottom: Math.round(8 * scale),
    },
    modalTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(18 * scale),
      fontWeight: "700",
      textAlign: "center",
      marginBottom: Math.round(8 * scale),
    },
    modalMessage: {
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      lineHeight: Math.round(19 * scale),
      textAlign: "center",
      marginBottom: Math.round(20 * scale),
    },
    modalPrimaryButton: {
      width: "100%",
      borderRadius: Math.round(8 * scale),
      backgroundColor: ORANGE,
      paddingVertical: Math.round(12 * scale),
      alignItems: "center",
      marginBottom: Math.round(10 * scale),
    },
    modalPrimaryButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
    },
    modalSecondaryButton: {
      paddingVertical: Math.round(8 * scale),
    },
    modalSecondaryButtonText: {
      color: TEXT_MUTED,
      fontSize: Math.round(14 * scale),
      fontWeight: "600",
    },
  });
}
