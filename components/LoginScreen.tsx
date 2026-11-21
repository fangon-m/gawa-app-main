import { MaterialCommunityIcons } from "@expo/vector-icons";
import { router } from "expo-router";
import * as Linking from "expo-linking";
import { useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { getSupabaseClient } from "../lib/supabase";
import { enforceUserSuspension } from "../lib/suspension";
import LogoMark from "./LogoMark";

const NAVY = "#282C3E";
const SLATE = "#3F4C6B";
const SLATE_LIGHT = "#56638A";
const ORANGE = "#E87B3E";

const { width, height } = Dimensions.get("window");

const BASE_WIDTH = 390;
const scale = width / BASE_WIDTH;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const scaleFont = (size: number) =>
  Math.round(clamp(size * scale, size * 0.85, size * 1.25));

const ALL_ROLES_IMAGE = require("../assets/images/roles/all.png");

// Maps the value stored in users_table.role to the Expo Router group
// that owns that role's screens. Adjust the keys to match whatever
// exact strings your signup flow writes into the role column.
const ROLE_ROUTES: Record<string, string> = {
  client: "/client/dashboard",
  talent: "/talent/dashboard",
  contractor: "/contractor/dashboard",
  equipment_owner: "/equipment-owner/dashboard",
};

function normalizeRole(role: string | null | undefined): string | undefined {
  const normalized = role
    ?.trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return normalized || undefined;
}

function isValidEmail(value: string) {
  return /^\S+@\S+\.\S+$/.test(value);
}

function formatAuthError(error: unknown, fallback: string) {
  if (typeof error === "string") {
    return error;
  }

  if (error && typeof error === "object") {
    const typedError = error as {
      message?: unknown;
      error_description?: unknown;
      details?: unknown;
      hint?: unknown;
      status?: unknown;
      code?: unknown;
    };

    const message =
      typeof typedError.message === "string"
        ? typedError.message
        : typeof typedError.error_description === "string"
          ? typedError.error_description
          : typeof typedError.details === "string"
            ? typedError.details
            : fallback;

    const extras = [
      typeof typedError.code === "string" ? `code: ${typedError.code}` : "",
      typeof typedError.status === "number"
        ? `status: ${typedError.status}`
        : "",
      typeof typedError.hint === "string" ? `hint: ${typedError.hint}` : "",
    ].filter(Boolean);

    return extras.length > 0 ? `${message} (${extras.join(", ")})` : message;
  }

  return fallback;
}

export default function LoginScreen({
  onBack,
  onSignUp,
}: {
  onBack: () => void;
  onSignUp: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isArchivedModalVisible, setIsArchivedModalVisible] = useState(false);
  const [isAccountArchived, setIsAccountArchived] = useState(false);
  const [isRecoveryModalVisible, setIsRecoveryModalVisible] = useState(false);
  const [recoveryStage, setRecoveryStage] = useState<"contact" | "email-sent">(
    "contact",
  );
  const [recoveryContact, setRecoveryContact] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [isRecoveryProcessing, setIsRecoveryProcessing] = useState(false);

  const trimmedEmail = email.trim();
  const contactIsValid = isValidEmail(trimmedEmail);
  const passwordIsValid = password.trim().length > 0;
  const isValid = !isProcessing && contactIsValid && passwordIsValid;
  const recoveryAddress = recoveryContact.trim().toLowerCase();
  const recoveryContactIsValid = isValidEmail(recoveryAddress);

  const openRecoveryModal = () => {
    setRecoveryContact(email.trim());
    setRecoveryError("");
    setRecoveryMessage("");
    setRecoveryStage("contact");
    setIsRecoveryModalVisible(true);
  };

  const isArchivedContact = async () => {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from("users_table")
      .select("is_archived, account_status")
      .eq("email", trimmedEmail)
      .limit(1);

    if (error) throw error;
    const account = data?.[0];
    if (account?.account_status === "archived") {
      setIsAccountArchived(true);
      setIsArchivedModalVisible(true);
      return true;
    }
    if (account?.is_archived !== true) return false;

    setIsAccountArchived(false);
    setErrorMessage("");
    setIsArchivedModalVisible(true);
    return true;
  };

  // Looks up users_table.role for the signed-in user and routes into
  // that role's Expo Router group (e.g. app/(client)/_layout.tsx).
  const routeByRole = async (userId: string) => {
    const supabase = getSupabaseClient();

    console.log("🔍 Running profile lookup for UID:", userId);

    // Query without the 'as any' wrapper to see if your client library catches anything
    const { data, error } = await supabase
      .from("users_table")
      .select("role")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      console.error("❌ Supabase Database Error Details:", error);
      throw error;
    }

    console.log("📦 Supabase Returned Data Payload:", data);

    if (!data) {
      throw new Error(
        `Profile not found. Verification details:\nAuthenticated UID: ${userId}\nDatabase check failed. Verify your table's RLS policies.`,
      );
    }

    // Cast 'data' as 'any' or an explicit shape to bypass the 'never' type error
    const profile = data as { role?: string } | null;

    const role = profile?.role;
    const normalizedRole = normalizeRole(role);
    const destination = normalizedRole
      ? ROLE_ROUTES[normalizedRole]
      : undefined;

    if (!destination) {
      throw new Error(
        `No route configured for role "${role ?? "unknown"}". Check ROLE_ROUTES mapping.`,
      );
    }

    router.replace(destination as any);
  };

  const sendPasswordResetLink = async () => {
    if (!recoveryContactIsValid) {
      setRecoveryError("Enter a valid email address.");
      return;
    }

    setIsRecoveryProcessing(true);
    setRecoveryError("");
    setRecoveryMessage("");
    try {
      const supabase = getSupabaseClient();
      const { error } = await supabase.auth.resetPasswordForEmail(
        recoveryAddress,
        { redirectTo: Linking.createURL("reset-password") },
      );
      if (error) throw error;

      setRecoveryStage("email-sent");
      setRecoveryMessage(
        "A password reset link was sent. Open it on this device to choose a new password.",
      );
    } catch (error) {
      console.error("Failed to send password reset email:", error);
      setRecoveryError(
        formatAuthError(error, "Unable to send a password reset email."),
      );
    } finally {
      setIsRecoveryProcessing(false);
    }
  };

  const closeRecoveryModal = () => {
    if (isRecoveryProcessing) return;
    setIsRecoveryModalVisible(false);
    setRecoveryError("");
    setRecoveryMessage("");
  };

  const handleSubmit = async () => {
    if (!isValid) {
      return;
    }

    setIsProcessing(true);
    setErrorMessage("");

    try {
      const supabase = getSupabaseClient();
      if (await isArchivedContact()) return;

      const result = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password: password.trim(),
      });

      if (result.error) {
        throw result.error;
      }

      const user = result.data.user;
      if (!user) {
        throw new Error("Signed in, but no user session was returned.");
      }

      if (await enforceUserSuspension(user.id)) return;

      await routeByRole(user.id);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : formatAuthError(error, "Unable to sign in.");
      setErrorMessage(message);

      if (!/invalid login credentials|invalid credentials/i.test(message)) {
        console.error("Login failed:", error);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.header}>
        <LogoMark size={clamp(width * 0.18, 56, 84)} />
      </SafeAreaView>

      <View style={styles.content}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.5}
        >
          <Text style={styles.backArrow}>←</Text>
          <Text style={styles.backText}>Return</Text>
        </TouchableOpacity>

        <Text style={styles.heading}>Sign In</Text>

        {errorMessage ? (
          <Text style={styles.errorText}>{errorMessage}</Text>
        ) : null}

        <TextInput
          style={styles.emailInput}
          value={email}
          onChangeText={setEmail}
          placeholder="Email Address"
          placeholderTextColor="#C7CBDA"
          keyboardType="email-address"
          autoCapitalize="none"
          editable={!isProcessing}
        />

        <View style={styles.passwordField}>
          <TextInput
            style={styles.passwordInput}
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            placeholderTextColor="#C7CBDA"
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            editable={!isProcessing}
          />
          <TouchableOpacity
            style={styles.eyeButton}
            onPress={() => setShowPassword((value) => !value)}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons
              name={showPassword ? "eye" : "eye-off"}
              size={22}
              color="#FFFFFF"
            />
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[
            styles.submitBtn,
            (!isValid || isProcessing) && styles.submitBtnDisabled,
          ]}
          onPress={handleSubmit}
          activeOpacity={isValid && !isProcessing ? 0.85 : 1}
          disabled={!isValid || isProcessing}
        >
          <Text style={styles.submitBtnText}>
            {isProcessing ? "Please wait..." : "Sign In"}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.forgotPasswordRow}
          onPress={openRecoveryModal}
          activeOpacity={0.7}
          disabled={isProcessing}
        >
          <Text style={styles.forgotPasswordText}>Forgot Password?</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.signUpRow}
          onPress={onSignUp}
          activeOpacity={0.6}
        >
          <Text style={styles.signUpPrompt}>
            Don&apos;t have an account yet?{" "}
          </Text>
          <Text style={styles.signUpLink}>Sign Up Here</Text>
        </TouchableOpacity>

        <View style={styles.illustrationRow} pointerEvents="none">
          <Image
            source={ALL_ROLES_IMAGE}
            style={styles.illustrationImage}
            resizeMode="contain"
          />
        </View>
      </View>
      <Modal
        visible={isRecoveryModalVisible}
        transparent
        animationType="fade"
        onRequestClose={closeRecoveryModal}
      >
        <View style={styles.recoveryOverlay}>
          <KeyboardAvoidingView
            style={styles.recoveryKeyboard}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <View style={styles.recoveryCard}>
              <View style={styles.recoveryHeader}>
                <Text style={styles.recoveryTitle}>
                  {recoveryStage === "email-sent"
                    ? "Check your email"
                    : "Reset Password"}
                </Text>
                <TouchableOpacity
                  onPress={closeRecoveryModal}
                  disabled={isRecoveryProcessing}
                  accessibilityRole="button"
                  accessibilityLabel="Close password reset"
                >
                  <MaterialCommunityIcons name="close" size={24} color={NAVY} />
                </TouchableOpacity>
              </View>

              {recoveryStage === "contact" ? (
                <>
                  <Text style={styles.recoveryDescription}>
                    Enter the email linked to your account. We&apos;ll send a
                    password reset link.
                  </Text>
                  <TextInput
                    style={styles.recoveryInput}
                    value={recoveryContact}
                    onChangeText={setRecoveryContact}
                    placeholder="Email address"
                    placeholderTextColor="#A9B0C4"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!isRecoveryProcessing}
                  />

                  <TouchableOpacity
                    style={[
                      styles.recoveryPrimaryButton,
                      (!recoveryContactIsValid || isRecoveryProcessing) &&
                        styles.recoveryButtonDisabled,
                    ]}
                    onPress={() => void sendPasswordResetLink()}
                    disabled={!recoveryContactIsValid || isRecoveryProcessing}
                    activeOpacity={0.85}
                  >
                    {isRecoveryProcessing ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={styles.recoveryPrimaryButtonText}>
                        Send Reset Link
                      </Text>
                    )}
                  </TouchableOpacity>
                </>
              ) : null}

              {recoveryStage === "email-sent" ? (
                <TouchableOpacity
                  style={styles.recoveryPrimaryButton}
                  onPress={closeRecoveryModal}
                  disabled={isRecoveryProcessing}
                  activeOpacity={0.85}
                >
                  <Text style={styles.recoveryPrimaryButtonText}>Close</Text>
                </TouchableOpacity>
              ) : null}

              {recoveryMessage ? (
                <Text style={styles.recoveryMessage}>{recoveryMessage}</Text>
              ) : null}
              {recoveryError ? (
                <Text style={styles.recoveryError}>{recoveryError}</Text>
              ) : null}
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
      <Modal
        visible={isArchivedModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsArchivedModalVisible(false)}
      >
        <View style={styles.accountBlockedOverlay}>
          <View style={styles.accountBlockedCard}>
            <Text style={styles.accountBlockedTitle}>
              {isAccountArchived ? "Account archived" : "Account banned"}
            </Text>
            <Text style={styles.accountBlockedMessage}>
              {isAccountArchived
                ? "This account has been archived and can no longer be accessed. Its records remain in GAWA's database."
                : "This account has been banned due to a violation of GAWA's terms and policies. If you believe this was a mistake, please contact support."}
            </Text>
            <TouchableOpacity
              style={styles.accountBlockedButton}
              activeOpacity={0.85}
              onPress={() => setIsArchivedModalVisible(false)}
            >
              <Text style={styles.accountBlockedButtonText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
    paddingTop: clamp(height * 0.023, 16, 24),
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    paddingVertical: 4,
    paddingRight: 8,
    marginBottom: 20,
    marginTop: 8,
  },
  backArrow: {
    fontSize: scaleFont(24),
    color: "#1a1a1a83",
    marginTop: -9,
  },
  backText: {
    fontSize: scaleFont(14),
    color: "#1a1a1a83",
    marginLeft: 4,
  },
  heading: {
    fontSize: scaleFont(16),
    fontWeight: "700",
    color: "#1A1A1A",
    textAlign: "center",
    marginBottom: clamp(height * 0.028, 18, 28),
  },
  emailInput: {
    height: clamp(height * 0.06, 46, 54),
    backgroundColor: SLATE_LIGHT,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: scaleFont(14),
    color: "#FFFFFF",
    marginBottom: 20,
  },
  passwordField: {
    position: "relative",
    justifyContent: "center",
    marginBottom: 20,
  },
  passwordInput: {
    height: clamp(height * 0.06, 46, 54),
    backgroundColor: SLATE_LIGHT,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingRight: 56,
    fontSize: scaleFont(14),
    color: "#FFFFFF",
  },
  eyeButton: {
    position: "absolute",
    right: 0,
    width: clamp(height * 0.06, 46, 54),
    height: clamp(height * 0.06, 46, 54),
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  submitBtn: {
    backgroundColor: ORANGE,
    borderRadius: 10,
    paddingVertical: clamp(height * 0.019, 14, 18),
    alignItems: "center",
    marginBottom: 16,
  },
  submitBtnDisabled: {
    backgroundColor: "#F0C4A8",
  },
  submitBtnText: {
    fontSize: scaleFont(14),
    fontWeight: "700",
    color: "#FFFFFF",
  },
  forgotPasswordRow: {
    alignSelf: "center",
    marginBottom: 40,
  },
  forgotPasswordText: {
    fontSize: scaleFont(11),
    color: "#ABABAB",
  },
  signUpRow: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 8,
    marginBottom: -100,
  },
  signUpPrompt: {
    fontSize: scaleFont(14),
    color: "#6B6B6B",
  },
  signUpLink: {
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
  errorText: {
    fontSize: 12,
    color: "#B93D2D",
    textAlign: "center",
    marginBottom: 14,
    lineHeight: 18,
  },
  accountBlockedOverlay: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  accountBlockedCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 22,
    alignItems: "center",
  },
  accountBlockedTitle: {
    color: NAVY,
    fontSize: scaleFont(18),
    fontWeight: "700",
    marginBottom: 10,
    textAlign: "center",
  },
  accountBlockedMessage: {
    color: "#6B6B6B",
    fontSize: scaleFont(13),
    lineHeight: 20,
    marginBottom: 18,
    textAlign: "center",
    width: "100%",
  },
  accountBlockedButton: {
    alignItems: "center",
    backgroundColor: ORANGE,
    borderRadius: 10,
    paddingVertical: 13,
    width: "100%",
  },
  accountBlockedButtonText: {
    color: "#FFFFFF",
    fontSize: scaleFont(14),
    fontWeight: "700",
  },
  recoveryOverlay: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  recoveryKeyboard: {
    width: "100%",
  },
  recoveryCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 22,
  },
  recoveryHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  recoveryTitle: {
    color: NAVY,
    fontSize: scaleFont(18),
    fontWeight: "700",
  },
  recoveryDescription: {
    color: "#6B6B6B",
    fontSize: scaleFont(13),
    lineHeight: 19,
    marginBottom: 16,
  },
  recoveryInput: {
    minHeight: 48,
    alignSelf: "stretch",
    backgroundColor: "#F1F2F6",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#D9DCE3",
    paddingHorizontal: 14,
    color: NAVY,
    fontSize: scaleFont(14),
    marginBottom: 14,
  },
  recoveryPrimaryButton: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ORANGE,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginTop: 2,
  },
  recoveryButtonDisabled: {
    opacity: 0.55,
  },
  recoveryPrimaryButtonText: {
    color: "#FFFFFF",
    fontSize: scaleFont(14),
    fontWeight: "700",
  },
  recoveryMessage: {
    color: SLATE,
    fontSize: scaleFont(12),
    lineHeight: 18,
    textAlign: "center",
    marginTop: 12,
  },
  recoveryError: {
    color: "#B93D2D",
    fontSize: scaleFont(12),
    lineHeight: 18,
    textAlign: "center",
    marginTop: 12,
  },
});
