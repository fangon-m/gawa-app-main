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

type Method = "phone" | "email";

function normalizePhoneNumber(value: string) {
  const digits = value.replace(/\D/g, "");

  if (!digits) {
    return "";
  }

  if (digits.startsWith("63")) {
    return `+${digits}`;
  }

  if (digits.startsWith("0")) {
    return `+63${digits.slice(1)}`;
  }

  return `+63${digits}`;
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

function formatRecoverySendError(error: unknown, method: Method) {
  if (
    error &&
    typeof error === "object" &&
    "name" in error &&
    error.name === "AuthRetryableFetchError"
  ) {
    const details =
      "message" in error && typeof error.message === "string"
        ? error.message
        : "No additional error details were provided.";
    const status =
      "status" in error && typeof error.status === "number"
        ? error.status
        : undefined;

    if (status === 0) {
      return `The request did not reach Supabase Auth: ${details}. Check the device's internet connection, VPN, or DNS settings, then try again.`;
    }

    if (status === 500) {
      return method === "email"
        ? "Supabase Auth could not send the recovery email (HTTP 500). Verify the Brevo SMTP host, port, username, password, sender address, and sender-domain verification in Supabase Auth SMTP settings."
        : "Supabase Auth could not send the recovery SMS (HTTP 500). Verify the Vonage credentials, sender ID, SMS credits, and Philippine destination support.";
    }

    if (status !== undefined) {
      return `Supabase Auth returned a temporary server error (HTTP ${status}): ${details}. Try again later; if it continues, check the Supabase project's Auth logs.`;
    }

    return `Supabase Auth request failed: ${details}. Check the device's internet connection and try again.`;
  }

  return formatAuthError(
    error,
    "Unable to send a verification code. Please try again.",
  );
}

export default function LoginScreen({
  onBack,
  onSubmit,
  onSignUp,
}: {
  onBack: () => void;
  onSubmit: (payload: {
    method: Method;
    contact: string;
    password: string;
  }) => void | Promise<void>;
  onSignUp: () => void;
}) {
  const [method, setMethod] = useState<Method>("phone");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isArchivedModalVisible, setIsArchivedModalVisible] = useState(false);
  const [isAccountArchived, setIsAccountArchived] = useState(false);
  const [isRecoveryModalVisible, setIsRecoveryModalVisible] = useState(false);
  const [recoveryStage, setRecoveryStage] = useState<
    "contact" | "code" | "password" | "success" | "email-sent"
  >("contact");
  const [recoveryMethod, setRecoveryMethod] = useState<Method>("phone");
  const [recoveryContact, setRecoveryContact] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [isRecoveryProcessing, setIsRecoveryProcessing] = useState(false);

  const trimmedEmail = email.trim();
  const normalizedPhone = normalizePhoneNumber(phone);
  const contact = method === "email" ? trimmedEmail : normalizedPhone;
  const contactIsValid =
    method === "email"
      ? isValidEmail(trimmedEmail)
      : phone.replace(/\D/g, "").length >= 10;
  const passwordIsValid = password.trim().length > 0;
  const isValid = !isProcessing && contactIsValid && passwordIsValid;
  const recoveryAddress =
    recoveryMethod === "email"
      ? recoveryContact.trim().toLowerCase()
      : normalizePhoneNumber(recoveryContact);
  const recoveryContactIsValid =
    recoveryMethod === "email"
      ? isValidEmail(recoveryAddress)
      : recoveryContact.replace(/\D/g, "").length >= 10;

  const openRecoveryModal = () => {
    setRecoveryMethod("email");
    setRecoveryContact(email.trim());
    setRecoveryCode("");
    setNewPassword("");
    setConfirmNewPassword("");
    setRecoveryError("");
    setRecoveryMessage("");
    setRecoveryStage("contact");
    setIsRecoveryModalVisible(true);
  };

  const isArchivedContact = async () => {
    const supabase = getSupabaseClient();
    const contactColumn = method === "email" ? "email" : "phone";
    const contactValue = method === "email" ? trimmedEmail : normalizedPhone;
    const { data, error } = await supabase
      .from("users_table")
      .select("is_archived, account_status")
      .eq(contactColumn, contactValue)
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

  const sendRecoveryCode = async () => {
    if (!recoveryContactIsValid) {
      setRecoveryError(
        recoveryMethod === "email"
          ? "Enter a valid email address."
          : "Enter a valid 10-digit phone number.",
      );
      return;
    }

    setIsRecoveryProcessing(true);
    setRecoveryError("");
    setRecoveryMessage("");
    try {
      const supabase = getSupabaseClient();
      if (recoveryMethod === "email") {
        const { error } = await supabase.auth.resetPasswordForEmail(
          recoveryAddress,
          { redirectTo: Linking.createURL("reset-password") },
        );
        if (error) throw error;

        setRecoveryStage("email-sent");
        setRecoveryMessage(
          "A password reset link was sent. Open it on this device to choose a new password.",
        );
        return;
      }

      const { error } = await supabase.auth.signInWithOtp({
        phone: recoveryAddress,
        options: { shouldCreateUser: false },
      });

      if (error) throw error;

      setRecoveryCode("");
      setRecoveryStage("code");
      setRecoveryMessage(
        "If an account exists for this contact, a verification code has been sent.",
      );
    } catch (error) {
      console.error("Failed to send password recovery code:", error);
      setRecoveryError(formatRecoverySendError(error, recoveryMethod));
    } finally {
      setIsRecoveryProcessing(false);
    }
  };

  const verifyRecoveryCode = async () => {
    if (!/^\d{6}$/.test(recoveryCode.trim())) {
      setRecoveryError("Enter the 6-digit verification code.");
      return;
    }

    setIsRecoveryProcessing(true);
    setRecoveryError("");
    try {
      const supabase = getSupabaseClient();
      const { data, error } =
        recoveryMethod === "email"
          ? await supabase.auth.verifyOtp({
              email: recoveryAddress,
              token: recoveryCode.trim(),
              type: "email",
            })
          : await supabase.auth.verifyOtp({
              phone: recoveryAddress,
              token: recoveryCode.trim(),
              type: "sms",
            });

      if (error) throw error;
      const session =
        data.session ??
        (
          await supabase.auth.getSession()
        ).data.session;
      if (!data.user || !session) {
        throw new Error("Verification did not return an account session.");
      }
      const verifiedContact =
        recoveryMethod === "email"
          ? data.user.email?.trim().toLowerCase()
          : normalizePhoneNumber(data.user.phone ?? "");
      if (verifiedContact !== recoveryAddress) {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("The code does not match the account you entered.");
      }

      setRecoveryStage("password");
      setRecoveryMessage("");
    } catch (error) {
      console.error("Password recovery code verification failed:", error);
      setRecoveryError(
        formatAuthError(error, "Invalid or expired code. Please try again."),
      );
    } finally {
      setIsRecoveryProcessing(false);
    }
  };

  const updateRecoveredPassword = async () => {
    if (newPassword.length < 8) {
      setRecoveryError("Your new password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setRecoveryError("The passwords do not match.");
      return;
    }

    setIsRecoveryProcessing(true);
    setRecoveryError("");
    try {
      const supabase = getSupabaseClient();
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;
      if (!session) {
        throw new Error(
          "Your recovery session has expired. Request a new verification code and try again.",
        );
      }

      const { data, error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) throw error;
      if (!data.user)
        throw new Error("Your password was not updated. Please try again.");

      setNewPassword("");
      setConfirmNewPassword("");
      setRecoveryStage("success");
      setRecoveryMessage("Your password has been updated.");
    } catch (error) {
      console.error("Failed to update recovered password:", error);
      setRecoveryError(
        formatAuthError(
          error,
          "Could not update your password. Please try again.",
        ),
      );
    } finally {
      setIsRecoveryProcessing(false);
    }
  };

  const closeRecoveryModal = async () => {
    if (isRecoveryProcessing) return;

    if (recoveryStage === "password" || recoveryStage === "success") {
      setIsRecoveryProcessing(true);
      try {
        const { error } = await getSupabaseClient().auth.signOut();
        if (error) throw error;
      } catch (error) {
        console.error("Failed to close password recovery session:", error);
        setRecoveryError(
          formatAuthError(
            error,
            "Could not safely close the recovery session.",
          ),
        );
        setIsRecoveryProcessing(false);
        return;
      }
      setIsRecoveryProcessing(false);
    }

    setIsRecoveryModalVisible(false);
    setRecoveryError("");
    setRecoveryMessage("");
  };

  const continueAfterRecovery = async () => {
    setIsRecoveryProcessing(true);
    setRecoveryError("");
    try {
      const { error } = await getSupabaseClient().auth.signOut({ scope: "local" });
      if (error) throw error;
      setIsRecoveryModalVisible(false);
      setRecoveryStage("contact");
      setRecoveryContact("");
      setRecoveryCode("");
      setRecoveryMessage("Password changed. Sign in with your new password.");
    } catch (error) {
      console.error("Failed to finish password recovery:", error);
      setIsRecoveryModalVisible(true);
      setRecoveryError(
        `Password updated, but we could not close the recovery session. ${formatAuthError(error, "Please sign in again.")}`,
      );
    } finally {
      setIsRecoveryProcessing(false);
    }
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

      if (method === "email") {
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

        await onSubmit({ method, contact, password: password.trim() });
        await routeByRole(user.id);
      } else {
        const result = await supabase.auth.signInWithPassword({
          phone: normalizedPhone,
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

        await onSubmit({ method, contact, password: password.trim() });
        await routeByRole(user.id);
      }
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

        <View style={styles.methodToggle}>
          <TouchableOpacity
            style={[
              styles.methodTab,
              method === "phone" && styles.methodTabActive,
            ]}
            onPress={() => setMethod("phone")}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.methodTabText,
                method === "phone" && styles.methodTabTextActive,
              ]}
            >
              Phone
            </Text>
          </TouchableOpacity>
          <View style={styles.methodDivider} />
          <TouchableOpacity
            style={[
              styles.methodTab,
              method === "email" && styles.methodTabActive,
            ]}
            onPress={() => setMethod("email")}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.methodTabText,
                method === "email" && styles.methodTabTextActive,
              ]}
            >
              Email
            </Text>
          </TouchableOpacity>
        </View>

        {method === "phone" ? (
          <View style={styles.inputRow}>
            <View style={styles.countryBadge}>
              <Text style={styles.flagEmoji}>🇵🇭</Text>
              <Text style={styles.countryCode}>+63</Text>
            </View>
            <TextInput
              style={styles.phoneInput}
              value={phone}
              onChangeText={setPhone}
              placeholder="Phone"
              placeholderTextColor="#C7CBDA"
              keyboardType="phone-pad"
              maxLength={10}
              editable={!isProcessing}
            />
          </View>
        ) : (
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
        )}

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
        onRequestClose={() => void closeRecoveryModal()}
      >
        <View style={styles.recoveryOverlay}>
          <KeyboardAvoidingView
            style={styles.recoveryKeyboard}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <View style={styles.recoveryCard}>
              <View style={styles.recoveryHeader}>
                <Text style={styles.recoveryTitle}>
                  {recoveryStage === "success"
                    ? "Password updated"
                    : recoveryStage === "email-sent"
                      ? "Check your email"
                    : "Reset Password"}
                </Text>
                <TouchableOpacity
                  onPress={() => void closeRecoveryModal()}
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
                      Enter the email linked to your account. Email recovery uses Brevo.
                  </Text>
                  <View style={styles.recoveryMethodToggle}>
                    {(["phone", "email"] as const).map((option) => (
                      <TouchableOpacity
                        key={option}
                        style={[
                          styles.recoveryMethodTab,
                          recoveryMethod === option &&
                            styles.recoveryMethodTabActive,
                        ]}
                        onPress={() => {
                          setRecoveryMethod(option);
                          setRecoveryContact("");
                          setRecoveryError("");
                        }}
                        disabled={isRecoveryProcessing}
                      >
                        <Text
                          style={[
                            styles.recoveryMethodText,
                            recoveryMethod === option &&
                              styles.recoveryMethodTextActive,
                          ]}
                        >
                          {option === "phone" ? "Phone" : "Email"}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {recoveryMethod === "phone" ? (
                    <View style={styles.recoveryPhoneRow}>
                      <Text style={styles.recoveryCountryCode}>🇵🇭 +63</Text>
                      <TextInput
                        style={[
                          styles.recoveryInput,
                          styles.recoveryPhoneInput,
                        ]}
                        value={recoveryContact}
                        onChangeText={(value) =>
                          setRecoveryContact(
                            value.replace(/\D/g, "").slice(0, 10),
                          )
                        }
                        placeholder="Enter your number"
                        placeholderTextColor="#A9B0C4"
                        keyboardType="phone-pad"
                        maxLength={10}
                        editable={!isRecoveryProcessing}
                      />
                    </View>
                  ) : (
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
                  )}

                  <TouchableOpacity
                    style={[
                      styles.recoveryPrimaryButton,
                      (!recoveryContactIsValid || isRecoveryProcessing) &&
                        styles.recoveryButtonDisabled,
                    ]}
                    onPress={() => void sendRecoveryCode()}
                    disabled={!recoveryContactIsValid || isRecoveryProcessing}
                    activeOpacity={0.85}
                  >
                    {isRecoveryProcessing ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={styles.recoveryPrimaryButtonText}>
                        Send Confirmation Code
                      </Text>
                    )}
                  </TouchableOpacity>
                </>
              ) : null}

              {recoveryStage === "email-sent" ? (
                <TouchableOpacity
                  style={styles.recoveryPrimaryButton}
                  onPress={() => void closeRecoveryModal()}
                  disabled={isRecoveryProcessing}
                  activeOpacity={0.85}
                >
                  <Text style={styles.recoveryPrimaryButtonText}>Close</Text>
                </TouchableOpacity>
              ) : null}

              {recoveryStage === "code" ? (
                <>
                  <Text style={styles.recoveryDescription}>
                    Enter the 6-digit code sent to your{" "}
                    {recoveryMethod === "email" ? "email" : "phone"}.
                  </Text>
                  <TextInput
                    style={styles.recoveryInput}
                    value={recoveryCode}
                    onChangeText={(value) =>
                      setRecoveryCode(value.replace(/\D/g, "").slice(0, 6))
                    }
                    placeholder="6-digit code"
                    placeholderTextColor="#A9B0C4"
                    keyboardType="number-pad"
                    maxLength={6}
                    editable={!isRecoveryProcessing}
                  />
                  <TouchableOpacity
                    style={[
                      styles.recoveryPrimaryButton,
                      (recoveryCode.length !== 6 || isRecoveryProcessing) &&
                        styles.recoveryButtonDisabled,
                    ]}
                    onPress={() => void verifyRecoveryCode()}
                    disabled={recoveryCode.length !== 6 || isRecoveryProcessing}
                    activeOpacity={0.85}
                  >
                    {isRecoveryProcessing ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={styles.recoveryPrimaryButtonText}>
                        Verify Code
                      </Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.recoverySecondaryAction}
                    onPress={() => void sendRecoveryCode()}
                    disabled={isRecoveryProcessing}
                  >
                    <Text style={styles.recoverySecondaryText}>
                      Resend code
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.recoverySecondaryAction}
                    onPress={() => {
                      setRecoveryStage("contact");
                      setRecoveryMessage("");
                      setRecoveryError("");
                    }}
                    disabled={isRecoveryProcessing}
                  >
                    <Text style={styles.recoverySecondaryText}>
                      Change contact
                    </Text>
                  </TouchableOpacity>
                </>
              ) : null}

              {recoveryStage === "password" ? (
                <>
                  <Text style={styles.recoveryDescription}>
                    Choose a new password with at least 8 characters.
                  </Text>
                  <TextInput
                    style={styles.recoveryInput}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    placeholder="New password"
                    placeholderTextColor="#A9B0C4"
                    secureTextEntry
                    autoCapitalize="none"
                    editable={!isRecoveryProcessing}
                  />
                  <TextInput
                    style={styles.recoveryInput}
                    value={confirmNewPassword}
                    onChangeText={setConfirmNewPassword}
                    placeholder="Confirm new password"
                    placeholderTextColor="#A9B0C4"
                    secureTextEntry
                    autoCapitalize="none"
                    editable={!isRecoveryProcessing}
                  />
                  <TouchableOpacity
                    style={[
                      styles.recoveryPrimaryButton,
                      isRecoveryProcessing && styles.recoveryButtonDisabled,
                    ]}
                    onPress={() => void updateRecoveredPassword()}
                    disabled={isRecoveryProcessing}
                    activeOpacity={0.85}
                  >
                    {isRecoveryProcessing ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={styles.recoveryPrimaryButtonText}>
                        Update Password
                      </Text>
                    )}
                  </TouchableOpacity>
                </>
              ) : null}

              {recoveryStage === "success" ? (
                <>
                  <Text style={styles.recoveryDescription}>
                    Your password has been changed. Sign in again with your new password.
                  </Text>
                  <TouchableOpacity
                    style={[
                      styles.recoveryPrimaryButton,
                      isRecoveryProcessing && styles.recoveryButtonDisabled,
                    ]}
                    onPress={() => void continueAfterRecovery()}
                    disabled={isRecoveryProcessing}
                    activeOpacity={0.85}
                  >
                    {isRecoveryProcessing ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={styles.recoveryPrimaryButtonText}>
                        Return to Sign In
                      </Text>
                    )}
                  </TouchableOpacity>
                </>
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
  methodToggle: {
    flexDirection: "row",
    backgroundColor: SLATE,
    borderRadius: 10,
    overflow: "hidden",
    marginBottom: 14,
  },
  methodTab: {
    flex: 1,
    paddingVertical: clamp(height * 0.017, 12, 16),
    alignItems: "center",
  },
  methodTabActive: {
    backgroundColor: SLATE,
  },
  methodTabText: {
    fontSize: scaleFont(14),
    fontWeight: "600",
    color: "#A9B0C4",
  },
  methodTabTextActive: {
    color: "#FFFFFF",
  },
  methodDivider: {
    width: 1,
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  inputRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 20,
    height: clamp(height * 0.06, 46, 54),
  },
  countryBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: SLATE_LIGHT,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: clamp(height * 0.06, 46, 54),
  },
  flagEmoji: {
    fontSize: scaleFont(16),
  },
  countryCode: {
    fontSize: scaleFont(14),
    color: "#FFFFFF",
    fontWeight: "600",
  },
  phoneInput: {
    flex: 1,
    height: clamp(height * 0.06, 46, 54),
    backgroundColor: SLATE_LIGHT,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: scaleFont(14),
    color: "#FFFFFF",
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
  recoveryMethodToggle: {
    flexDirection: "row",
    backgroundColor: "#EEF0F5",
    borderRadius: 10,
    padding: 4,
    marginBottom: 14,
  },
  recoveryMethodTab: {
    flex: 1,
    alignItems: "center",
    borderRadius: 8,
    paddingVertical: 10,
  },
  recoveryMethodTabActive: {
    backgroundColor: SLATE,
  },
  recoveryMethodText: {
    color: SLATE,
    fontSize: scaleFont(13),
    fontWeight: "600",
  },
  recoveryMethodTextActive: {
    color: "#FFFFFF",
  },
  recoveryPhoneRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 14,
  },
  recoveryCountryCode: {
    color: SLATE,
    fontSize: scaleFont(13),
    fontWeight: "600",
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
  recoveryPhoneInput: {
    flex: 1,
    alignSelf: "auto",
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
  recoverySecondaryAction: {
    alignSelf: "center",
    paddingVertical: 8,
  },
  recoverySecondaryText: {
    color: SLATE,
    fontSize: scaleFont(12),
    fontWeight: "600",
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
