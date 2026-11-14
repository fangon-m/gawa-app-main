import { MaterialCommunityIcons } from "@expo/vector-icons";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { router } from "expo-router";
import { useState } from "react";
import {
  Dimensions,
  Image,
  Modal,
  SafeAreaView,
  ScrollView,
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

// Base device used as the design reference (e.g. iPhone 13/14 width)
const BASE_WIDTH = 390;
const scale = width / BASE_WIDTH;

// Clamp helper so scaling doesn't blow up on tablets or shrink too much on tiny phones
const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const scaleFont = (size: number) =>
  Math.round(clamp(size * scale, size * 0.85, size * 1.25));

const ALL_ROLES_IMAGE = require("../assets/images/roles/all.png");

type Method = "phone" | "email";
type Stage = "contact" | "verification" | "password";
type LegalDocument = "terms" | "privacy";

const legalDocumentDetails = {
  terms: {
    title: "GAWA Terms of Service",
    content:
      "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer nec odio. Praesent libero. Sed cursus ante dapibus diam. Sed nisi. Nulla quis sem at nibh elementum imperdiet.\n\n" +
      "Duis sagittis ipsum. Praesent mauris. Fusce nec tellus sed augue semper porta. Mauris massa. Vestibulum lacinia arcu eget nulla. Class aptent taciti sociosqu ad litora torquent per conubia nostra, per inceptos himenaeos.\n\n" +
      "Curabitur sodales ligula in libero. Sed dignissim lacinia nunc. Curabitur tortor. Pellentesque nibh. Aenean quam. In scelerisque sem at dolor. Maecenas mattis. Sed convallis tristique sem.\n\n" +
      "Proin ut ligula vel nunc egestas porttitor. Morbi lectus risus, iaculis vel, suscipit quis, luctus non, massa. Fusce ac turpis quis ligula lacinia aliquet. Mauris ipsum. Nulla metus metus, ullamcorper vel, tincidunt sed, euismod in, nibh.\n\n" +
      "Quisque volutpat condimentum velit. Class aptent taciti sociosqu ad litora torquent per conubia nostra, per inceptos himenaeos. Nam nec ante. Sed lacinia, urna non tincidunt mattis, tortor neque adipiscing diam, a cursus ipsum ante quis turpis.",
  },
  privacy: {
    title: "GAWA Privacy Policy",
    content:
      "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Donec quam felis, ultricies nec, pellentesque eu, pretium quis, sem. Nulla consequat massa quis enim. Donec pede justo, fringilla vel, aliquet nec.\n\n" +
      "Nullam dictum felis eu pede mollis pretium. Integer tincidunt. Cras dapibus. Vivamus elementum semper nisi. Aenean vulputate eleifend tellus. Aenean leo ligula, porttitor eu, consequat vitae, eleifend ac, enim.\n\n" +
      "Aliquam lorem ante, dapibus in, viverra quis, feugiat a, tellus. Phasellus viverra nulla ut metus varius laoreet. Quisque rutrum. Aenean imperdiet. Etiam ultricies nisi vel augue. Curabitur ullamcorper ultricies nisi.\n\n" +
      "Nam eget dui. Etiam rhoncus. Maecenas tempus, tellus eget condimentum rhoncus, sem quam semper libero, sit amet adipiscing sem neque sed ipsum. Nam quam nunc, blandit vel, luctus pulvinar, hendrerit id, lorem.\n\n" +
      "Maecenas nec odio et ante tincidunt tempus. Donec vitae sapien ut libero venenatis faucibus. Nullam quis ante. Etiam sit amet orci eget eros faucibus tincidunt. Duis leo. Sed fringilla mauris sit amet nibh.",
  },
} as const;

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

async function readFunctionError(error: FunctionsHttpError): Promise<Error> {
  const response = error.context as Response;
  const body = await response.clone().text();

  if (body) {
    try {
      const payload: unknown = JSON.parse(body);
      if (payload && typeof payload === "object") {
        const details = payload as { error?: unknown; message?: unknown };
        if (typeof details.error === "string" && details.error)
          return new Error(details.error);
        if (typeof details.message === "string" && details.message)
          return new Error(details.message);
      }
    } catch {
      return new Error(body);
    }
  }

  const statusText = response.statusText ? ` ${response.statusText}` : "";
  return new Error(`${error.message} (HTTP ${response.status}${statusText})`);
}

// Edge Functions return { error: string } on failure instead of throwing,
// so we normalize both shapes into a single thrown Error.
function assertNoFunctionError(data: unknown) {
  if (
    data &&
    typeof data === "object" &&
    "error" in data &&
    (data as { error?: unknown }).error
  ) {
    throw new Error(String((data as { error: unknown }).error));
  }
}

function isAlreadyRegisteredResponse(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  const response = data as Record<string, unknown>;
  return (
    response.alreadyRegistered === true ||
    response.already_registered === true ||
    response.accountExists === true ||
    response.account_exists === true
  );
}

function isAlreadyRegisteredError(error: unknown): boolean {
  const message = formatAuthError(error, "").toLowerCase();
  return (
    /already\s+(been\s+)?(registered|exists|in use)/.test(message) ||
    /(email|phone|contact).*(already|registered|exists|in use)/.test(message) ||
    /\b(user_already_exists|email_exists|phone_exists|contact_exists|duplicate_contact)\b/.test(
      message,
    )
  );
}

export default function SignUpScreen({
  role,
  onBack,
  onSubmit,
  onSignIn,
}: {
  role: string;
  onBack: () => void;
  onSubmit: (payload: {
    method: Method;
    contact: string;
    password: string;
  }) => void | Promise<void>;
  onSignIn?: () => void;
}) {
  const [method, setMethod] = useState<Method>("phone");
  const [stage, setStage] = useState<Stage>("contact");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [confirmationCode, setConfirmationCode] = useState("");
  const [sentContact, setSentContact] = useState("");
  const [verificationToken, setVerificationToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [hasAgreedToTerms, setHasAgreedToTerms] = useState(false);
  const [legalDocument, setLegalDocument] = useState<LegalDocument | null>(
    null,
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [showSuccessModal, setShowSuccessModal] = useState(false);

  const trimmedEmail = email.trim();
  const normalizedPhone = normalizePhoneNumber(phone);
  const currentContact = method === "email" ? trimmedEmail : normalizedPhone;
  const hasSentCode = Boolean(sentContact);
  const contactHasChanged = hasSentCode && currentContact !== sentContact;
  const contactIsValid =
    method === "email"
      ? isValidEmail(trimmedEmail)
      : phone.replace(/\D/g, "").length >= 10;

  const isValid = isProcessing
    ? false
    : stage === "password"
      ? password.trim().length > 0 &&
        confirmPassword.trim().length > 0 &&
        password === confirmPassword &&
        hasAgreedToTerms
      : stage === "verification"
        ? contactHasChanged
          ? contactIsValid
          : confirmationCode.trim().length > 0
        : contactIsValid;

  const submitLabel =
    stage === "password"
      ? "Create Account"
      : stage === "verification"
        ? contactHasChanged
          ? "Send Confirmation Code"
          : "Continue"
        : "Send Confirmation Code";

  const contactLabel =
    method === "email" ? "Email Address" : "Enter your number";

  // Stage 1: request a code. This ONLY writes to public.otp_codes via the
  // send-otp Edge Function — no Supabase Auth call, so no auth.users row yet.
  const sendConfirmationCode = async () => {
    if (!contactIsValid) {
      return;
    }

    setIsProcessing(true);
    setErrorMessage("");
    const contact =
      method === "email" ? trimmedEmail.toLowerCase() : normalizedPhone;

    try {
      const supabase = getSupabaseClient();
      const contactColumn = method === "email" ? "email" : "phone";
      const { data: existingAccount, error: lookupError } = await supabase
        .from("users_table")
        .select("id")
        .eq(contactColumn, contact)
        .limit(1)
        .maybeSingle();

      if (lookupError) throw lookupError;
      if (existingAccount) {
        setErrorMessage(
          `This ${method === "email" ? "email address" : "phone number"} is already registered. Sign in to your account instead.`,
        );
        return;
      }

      const { data, error } = await supabase.functions.invoke("send-otp", {
        body: { contact, method },
      });

      if (error) {
        if (error instanceof FunctionsHttpError)
          throw await readFunctionError(error);
        throw error;
      }
      if (isAlreadyRegisteredResponse(data)) {
        setErrorMessage(
          `This ${method === "email" ? "email address" : "phone number"} is already registered. Sign in to your account instead.`,
        );
        return;
      }
      assertNoFunctionError(data);
      setSentContact(contact);
      setConfirmationCode("");
      setVerificationToken("");
      setStage("verification");
    } catch (error) {
      if (isAlreadyRegisteredError(error)) {
        setErrorMessage(
          `This ${method === "email" ? "email address" : "phone number"} is already registered. Sign in to your account instead.`,
        );
      } else {
        console.error("OTP send request failed:", error);
        setErrorMessage(
          formatAuthError(
            error,
            "Unable to send confirmation code. Please try again.",
          ),
        );
      }
    } finally {
      setIsProcessing(false);
    }
  };

  // Stage 2: verify the code against public.otp_codes. On success we get a
  // one-time verification_token that authorizes the final create-account call.
  const verifyConfirmationCode = async () => {
    if (!confirmationCode.trim()) {
      return;
    }

    setIsProcessing(true);
    setErrorMessage("");

    try {
      const supabase = getSupabaseClient();
      const contact = sentContact || currentContact;

      const { data, error } = await supabase.functions.invoke("verify-otp", {
        body: { contact, code: confirmationCode.trim() },
      });

      if (error) {
        if (error instanceof FunctionsHttpError)
          throw await readFunctionError(error);
        throw error;
      }
      assertNoFunctionError(data);

      setVerificationToken(data.verificationToken as string);
      setStage("password");
    } catch (error) {
      console.error("OTP verify failed:", error);
      setErrorMessage(formatAuthError(error, "Invalid confirmation code."));
    } finally {
      setIsProcessing(false);
    }
  };

  // Stage 3 (final step): only here does auth.users actually get created,
  // inside the create-account Edge Function, gated by the verification token.
  const createAccount = async () => {
    if (!isValid || !verificationToken) {
      return;
    }

    setIsProcessing(true);
    setErrorMessage("");

    try {
      const supabase = getSupabaseClient();
      const contact = sentContact || currentContact;
      const trimmedPassword = password.trim();

      const { data, error } = await supabase.functions.invoke(
        "create-account",
        {
          body: {
            contact,
            method,
            password: trimmedPassword,
            verificationToken,
          },
        },
      );

      if (error) {
        if (error instanceof FunctionsHttpError)
          throw await readFunctionError(error);
        throw error;
      }
      assertNoFunctionError(data);

      // auth.users now exists — establish a client session.
      const signInResult =
        method === "email"
          ? await supabase.auth.signInWithPassword({
              email: contact,
              password: trimmedPassword,
            })
          : await supabase.auth.signInWithPassword({
              phone: contact,
              password: trimmedPassword,
            });

      if (signInResult.error) {
        throw signInResult.error;
      }

      const user = signInResult.data.user;
      if (!user) {
        throw new Error("User session could not be established.");
      }

      // Insert the profile row now that auth.users + session both exist.
      const { error: insertError } = await (
        supabase.from("users_table") as any
      ).insert([
        {
          id: user.id,
          email: user.email || null,
          phone: user.phone || null,
          role: role,
          first_name: null,
          middle_name: null,
          last_name: null,
          birth_date: null,
          region: null,
          province: null,
          municipality: null,
          barangay: null,
          complete_address: null,
        },
      ]);

      if (insertError) {
        throw insertError;
      }

      if (await enforceUserSuspension(user.id)) return;

      await onSubmit({
        method,
        contact,
        password: trimmedPassword,
      });

      const normalizedRole = role.trim().toLowerCase().replace(/\s+/g, "_");
      if (normalizedRole === "talent" || normalizedRole === "contractor") {
        router.replace(`/${normalizedRole}/dashboard` as never);
        return;
      }

      setShowSuccessModal(true);
    } catch (error) {
      console.error("Account creation failed:", error);
      setErrorMessage(formatAuthError(error, "Unable to create account."));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGoToLogin = () => {
    setShowSuccessModal(false);

    if (onSignIn) {
      onSignIn();
      return;
    }

    router.push("/login");
  };

  const handleSubmit = async () => {
    if (!isValid) {
      return;
    }

    if (stage === "password") {
      await createAccount();
      return;
    }

    if (stage === "verification" && !contactHasChanged) {
      await verifyConfirmationCode();
      return;
    }

    await sendConfirmationCode();
  };

  const handleResendCode = async () => {
    if (!contactIsValid) {
      return;
    }

    await sendConfirmationCode();
  };

  return (
    <View style={styles.container}>
      {/* Navy header */}
      <SafeAreaView style={styles.header}>
        <LogoMark size={clamp(width * 0.18, 56, 84)} />
      </SafeAreaView>

      {/* White content */}
      <View style={styles.content}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.5}
        >
          <Text style={styles.backArrow}>←</Text>
          <Text style={styles.backText}>Return</Text>
        </TouchableOpacity>

        <Text style={styles.heading}>
          {stage === "password"
            ? "Create Account"
            : stage === "verification"
              ? "OTP Verification"
              : `Signing Up as a ${role}`}
        </Text>

        {errorMessage ? (
          <Text style={styles.errorText}>{errorMessage}</Text>
        ) : null}

        {/* Phone / Email toggle */}
        {stage === "contact" && (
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
        )}

        {/* Input row */}
        {stage === "password" ? (
          <View style={styles.passwordFlow}>
            <View style={styles.passwordField}>
              <TextInput
                style={styles.passwordInput}
                value={password}
                onChangeText={setPassword}
                placeholder="Password"
                placeholderTextColor="#C7CBDA"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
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

            <View style={styles.passwordField}>
              <TextInput
                style={styles.passwordInput}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Confirm Password"
                placeholderTextColor="#C7CBDA"
                secureTextEntry={!showConfirmPassword}
                autoCapitalize="none"
              />
              <TouchableOpacity
                style={styles.eyeButton}
                onPress={() => setShowConfirmPassword((value) => !value)}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons
                  name={showConfirmPassword ? "eye" : "eye-off"}
                  size={22}
                  color="#FFFFFF"
                />
              </TouchableOpacity>
            </View>
          </View>
        ) : method === "phone" ? (
          <>
            <View style={styles.inputRow}>
              <View style={styles.countryBadge}>
                <Text style={styles.flagEmoji}>🇵🇭</Text>
                <Text style={styles.countryCode}>+63</Text>
              </View>
              <TextInput
                style={styles.phoneInput}
                value={phone}
                onChangeText={setPhone}
                placeholder={contactLabel}
                placeholderTextColor="#C7CBDA"
                keyboardType="phone-pad"
                maxLength={10}
                editable={!isProcessing}
              />
            </View>
          </>
        ) : (
          <>
            <View style={styles.emailFlow}>
              <TextInput
                style={styles.emailInput}
                value={email}
                onChangeText={setEmail}
                placeholder={contactLabel}
                placeholderTextColor="#C7CBDA"
                keyboardType="email-address"
                autoCapitalize="none"
                editable={!isProcessing}
              />

              {stage === "verification" && (
                <View style={styles.codeRow}>
                  <TextInput
                    style={styles.codeInput}
                    value={confirmationCode}
                    onChangeText={setConfirmationCode}
                    placeholder="XXXXXX"
                    placeholderTextColor="#C7CBDA"
                    keyboardType="number-pad"
                    maxLength={6}
                    editable={!isProcessing}
                  />
                  <TouchableOpacity
                    style={[
                      styles.resendButton,
                      styles.resendButtonInline,
                      isProcessing && styles.resendButtonDisabled,
                    ]}
                    onPress={handleResendCode}
                    activeOpacity={0.7}
                    disabled={isProcessing}
                  >
                    <Text style={styles.resendLink}>Resend OTP</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </>
        )}

        {method === "phone" && stage === "verification" && (
          <View style={styles.codeOnlyRow}>
            <View style={styles.codeRow}>
              <TextInput
                style={styles.codeInput}
                value={confirmationCode}
                onChangeText={setConfirmationCode}
                placeholder="XXXX"
                placeholderTextColor="#C7CBDA"
                keyboardType="number-pad"
                maxLength={6}
                editable={!isProcessing}
              />
              <TouchableOpacity
                style={[
                  styles.resendButton,
                  styles.resendButtonInline,
                  isProcessing && styles.resendButtonDisabled,
                ]}
                onPress={handleResendCode}
                activeOpacity={0.7}
                disabled={isProcessing}
              >
                <Text style={styles.resendLink}>Resend OTP</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {stage === "password" && (
          <View style={styles.termsRow}>
            <TouchableOpacity
              onPress={() => setHasAgreedToTerms((value) => !value)}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: hasAgreedToTerms }}
            >
              <View
                style={[
                  styles.checkbox,
                  hasAgreedToTerms && styles.checkboxChecked,
                ]}
              >
                {hasAgreedToTerms && (
                  <MaterialCommunityIcons
                    name="check"
                    size={14}
                    color="#FFFFFF"
                  />
                )}
              </View>
            </TouchableOpacity>
            <Text style={styles.termsText}>
              By signing up, you agree to{" "}
              <Text
                style={styles.termsLink}
                onPress={() => setLegalDocument("terms")}
              >
                GAWA Terms of Service
              </Text>{" "}
              and{" "}
              <Text
                style={styles.termsLink}
                onPress={() => setLegalDocument("privacy")}
              >
                Privacy Policy
              </Text>
              .
            </Text>
          </View>
        )}

        {/* Submit */}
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
            {isProcessing ? "Please wait..." : submitLabel}
          </Text>
        </TouchableOpacity>



        {stage !== "password" && (
          <TouchableOpacity
            style={styles.signInRow}
            onPress={() => {
              if (onSignIn) {
                onSignIn();
                return;
              }

              router.push("/login");
            }}
            activeOpacity={0.6}
          >
            <Text style={styles.signInPrompt}>Already have an account? </Text>
            <Text style={styles.signInLink}>Sign In Here</Text>
          </TouchableOpacity>
        )}

        {stage !== "verification" && (
          <View style={styles.illustrationRow} pointerEvents="none">
            <Image
              source={ALL_ROLES_IMAGE}
              style={styles.illustrationImage}
              resizeMode="contain"
            />
          </View>
        )}
      </View>

      <Modal
        visible={showSuccessModal}
        transparent
        animationType="fade"
        onRequestClose={handleGoToLogin}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIconCircle}>
              <MaterialCommunityIcons
                name="check-bold"
                size={32}
                color="#FFFFFF"
              />
            </View>

            <Text style={styles.modalTitle}>Account Created!</Text>
            <Text style={styles.modalMessage}>
              Your GAWA account has been successfully created. You can now log
              in to get started.
            </Text>

            <TouchableOpacity
              style={styles.modalButton}
              onPress={handleGoToLogin}
              activeOpacity={0.85}
            >
              <Text style={styles.modalButtonText}>Go to Login</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={legalDocument !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setLegalDocument(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.legalModalCard}>
            <View style={styles.legalModalHeader}>
              <Text style={styles.legalModalTitle}>
                {legalDocument
                  ? legalDocumentDetails[legalDocument].title
                  : ""}
              </Text>
              <TouchableOpacity
                style={styles.legalModalCloseButton}
                onPress={() => setLegalDocument(null)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Close document"
              >
                <MaterialCommunityIcons
                  name="close"
                  size={18}
                  color="#1A1A1A"
                />
              </TouchableOpacity>
            </View>
            <ScrollView
              style={styles.legalModalScroll}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.legalModalBody}>
                {legalDocument
                  ? legalDocumentDetails[legalDocument].content
                  : ""}
              </Text>
            </ScrollView>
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
    // Scale with screen height instead of a fixed 84 — taller phones get proportionally more top space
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

  // Method toggle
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

  // Phone row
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
    marginBottom: 0,
  },
  emailFlow: {
    gap: 10,
    marginBottom: 20,
  },
  contactNote: {
    color: "#7A7F8C",
    fontSize: scaleFont(11),
    lineHeight: scaleFont(16),
    marginTop: -12,
    marginBottom: 20,
  },
  passwordFlow: {
    gap: 10,
    marginBottom: 20,
  },
  passwordField: {
    position: "relative",
    justifyContent: "center",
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
  codeInput: {
    flex: 1,
    height: clamp(height * 0.06, 46, 54),
    backgroundColor: SLATE_LIGHT,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: scaleFont(14),
    color: "#FFFFFF",
  },
  codeOnlyRow: {
    marginBottom: 20,
  },
  codeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },

  // Submit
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
  termsText: {
    fontSize: scaleFont(11),
    color: "#ABABAB",
    textAlign: "left",
    lineHeight: scaleFont(17),
    paddingHorizontal: 12,
  },
  termsRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 16,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderWidth: 1,
    borderColor: "#B8C0CD",
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
    marginTop: 1,
  },
  checkboxChecked: {
    borderColor: ORANGE,
    backgroundColor: ORANGE,
  },
  termsLink: {
    fontWeight: "700",
    color: "#6B6B6B",
    textDecorationLine: "underline",
  },
  errorText: {
    fontSize: 12,
    color: "#B93D2D",
    textAlign: "center",
    marginBottom: 14,
    lineHeight: 18,
  },
  resendButton: {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: ORANGE,
    borderRadius: 10,
    paddingHorizontal: 24,
    paddingVertical: 12,
    marginBottom: 14,
    marginTop: 24,
  },
  resendButtonInline: {
    flexShrink: 0,
    marginTop: 0,
    marginBottom: 0,
    paddingHorizontal: 14,
    paddingVertical: 15,
  },
  resendButtonDisabled: {
    opacity: 0.55,
  },
  resendLink: {
    fontSize: scaleFont(11),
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

  // Success modal
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  modalCard: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: "center",
  },
  modalIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#3EA86B",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  modalTitle: {
    fontSize: scaleFont(18),
    fontWeight: "700",
    color: "#1A1A1A",
    marginBottom: 8,
    textAlign: "center",
  },
  modalMessage: {
    fontSize: scaleFont(13),
    color: "#6B6B6B",
    textAlign: "center",
    lineHeight: scaleFont(19),
    marginBottom: 24,
  },
  modalButton: {
    width: "100%",
    backgroundColor: ORANGE,
    borderRadius: 10,
    paddingVertical: clamp(height * 0.017, 13, 16),
    alignItems: "center",
  },
  modalButtonText: {
    fontSize: scaleFont(14),
    fontWeight: "700",
    color: "#FFFFFF",
  },
  legalModalCard: {
    width: "100%",
    maxWidth: 360,
    maxHeight: "75%",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
  },
  legalModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 16,
  },
  legalModalTitle: {
    flex: 1,
    fontSize: scaleFont(17),
    fontWeight: "700",
    color: "#1A1A1A",
  },
  legalModalCloseButton: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#D7DAE2",
    borderRadius: 17,
  },
  legalModalScroll: {
    flexGrow: 0,
  },
  legalModalBody: {
    color: "#3F4C6B",
    fontSize: scaleFont(14),
    lineHeight: scaleFont(22),
  },
});
