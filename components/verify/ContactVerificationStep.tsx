import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { getSupabaseClient } from "../../lib/supabase";
import type { VerifyDraft } from "./types";

const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#D9DCE3";
const ERROR_RED = "#D64545";
const VERIFIED_GREEN = "#2FA84F";

type Props = {
  draft: VerifyDraft;
  onUpdate: (patch: Partial<VerifyDraft>) => void;
  onNext: () => void;
  onBack: () => void;
  scale: number;
};

// Which contact field is missing determines what this step collects.
// If the user already has both on file, no OTP step is needed at all.
type MissingField = "phone" | "email" | "none";

export default function ContactVerificationStep({
  draft,
  onUpdate,
  onNext,
  onBack,
  scale,
}: Props) {
  const styles = createStyles(scale);

  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [missingField, setMissingField] = useState<MissingField>("none");
  const [inputValue, setInputValue] = useState("");
  const [otp, setOtp] = useState("");
  const [generatedOtp, setGeneratedOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadExistingContact = useCallback(async () => {
    setIsLoadingProfile(true);
    try {
      const supabase = getSupabaseClient();
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;

      if (!userId) {
        setError("You must be signed in to continue.");
        return;
      }

      const { data, error: fetchError } = (await supabase
        .from("users_table")
        .select("email, phone")
        .eq("id", userId)
        .maybeSingle()) as { data: { email: string | null; phone: string | null } | null; error: Error | null };

      if (fetchError) throw fetchError;

      // Sync whatever's already on file into the draft right away — the
      // draft is what gets submitted as the id_verifications snapshot, so
      // if we only ever write the field the user newly verifies here, the
      // other one stays blank when it didn't need re-verifying.
      onUpdate({
        email: data?.email ?? "",
        phone: data?.phone ?? "",
      });

      const hasEmail = Boolean(data?.email);
      const hasPhone = Boolean(data?.phone);

      if (!hasPhone && hasEmail) {
        setMissingField("phone");
      } else if (!hasEmail && hasPhone) {
        setMissingField("email");
      } else if (!hasEmail && !hasPhone) {
        // Edge case: neither on file. Defaulting to asking for phone —
        // flag this assumption if it's not the right call for your flow.
        setMissingField("phone");
      } else {
        setMissingField("none");
      }
    } catch (err) {
      console.error("Failed to load contact info:", err);
      setError("Could not load your contact information.");
    } finally {
      setIsLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    loadExistingContact();
  }, [loadExistingContact]);

  const handleSendOtp = async () => {
    setError(null);

    if (!inputValue.trim()) {
      setError(missingField === "phone" ? "Enter your phone number." : "Enter your email.");
      return;
    }

    if (missingField === "phone" && !/^\d{10}$/.test(inputValue)) {
      setError("Enter a 10-digit phone number.");
      return;
    }

    setIsSendingOtp(true);
    try {
      const supabase = getSupabaseClient();
      const { data: userData } = await supabase.auth.getUser();
      const contactValue =
        missingField === "phone"
          ? `+63${inputValue.trim()}`
          : inputValue.trim().toLowerCase();
      const currentUserId = userData.user?.id ?? "";
      const contactColumn = missingField;
      const phoneVariants =
        missingField === "phone"
          ? [inputValue.trim(), contactValue]
          : [contactValue];
      const duplicateQuery = supabase
        .from("users_table")
        .select("id")
        .neq("id", currentUserId)
        .limit(1);
      const { data: existingContact, error: lookupError } =
        phoneVariants.length > 1
          ? await duplicateQuery.or(
              phoneVariants.map((value) => `${contactColumn}.eq.${value}`).join(","),
            )
          : await duplicateQuery.eq(contactColumn, contactValue);

      if (lookupError) throw lookupError;
      if ((existingContact ?? []).length > 0) {
        setError(
          `This ${missingField === "phone" ? "phone number" : "email address"} is already registered to another GAWA account. Please use a different one.`,
        );
        return;
      }

      const nextOtp = Array.from({ length: 6 }, () =>
        Math.floor(Math.random() * 10),
      ).join("");
      setGeneratedOtp(nextOtp);
      setOtp("");
      setOtpSent(true);
    } catch (err) {
      console.error("Failed to send contact verification OTP:", err);
      setError("Unable to send OTP. Please check the contact and try again.");
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleContinue = async () => {
    setError(null);

    // Nothing to verify — both contact fields already on file
    if (missingField === "none") {
      onNext();
      return;
    }

    if (!otpSent) {
      setError("Please send and enter the OTP first.");
      return;
    }
    if (!otp.trim()) {
      setError("Enter the OTP sent to you.");
      return;
    }
    setIsVerifying(true);
    try {
      const supabase = getSupabaseClient();
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;

      if (!userId) {
        setError("You must be signed in to continue.");
        return;
      }

      const contactValue =
        missingField === "phone"
          ? `+63${inputValue.trim()}`
          : inputValue.trim().toLowerCase();
      if (otp.trim() !== generatedOtp) {
        setError("Invalid OTP. Please try again.");
        return;
      }

      onUpdate(
        missingField === "phone" ? { phone: contactValue } : { email: contactValue }
      );
      onNext();
    } catch (err) {
      console.error("Failed to verify OTP:", err);
      setError(err instanceof Error ? err.message : "Invalid or expired OTP. Please try again.");
    } finally {
      setIsVerifying(false);
    }
  };

  if (isLoadingProfile) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator color={SLATE} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <Text style={styles.title}>Contact Verification</Text>
      <Text style={styles.subtitle}>
        Your contact information will be used for OTP and authentication.
      </Text>
      <Text style={styles.contactNote}>
        Each phone number and email address can belong to only one GAWA account.
        Do not use a contact already linked to another account.
      </Text>

      {missingField === "none" ? (
        <View style={styles.alreadyVerifiedBox}>
          <Text style={styles.alreadyVerifiedText}>
            Your contact information is already on file. You can continue to the next step.
          </Text>
        </View>
      ) : (
        <>
          <Text style={styles.fieldLabel}>
            {missingField === "phone" ? "Phone Number" : "Email"}
            <Text style={styles.required}>*</Text>
          </Text>

          <View style={styles.inputRow}>
            {missingField === "phone" && (
              <View style={styles.countryCodeBox}>
                <Text style={styles.countryCodeText}>🇵🇭 +63</Text>
              </View>
            )}
            <TextInput
              style={styles.inputFlex}
              value={inputValue}
              onChangeText={(value) =>
                setInputValue(
                  missingField === "phone"
                    ? value.replace(/\D/g, "").slice(0, 10)
                    : value
                )
              }
              placeholder={missingField === "phone" ? "Enter your number" : "Enter your email"}
              placeholderTextColor="#B7BDCC"
              keyboardType={missingField === "phone" ? "phone-pad" : "email-address"}
              maxLength={missingField === "phone" ? 10 : undefined}
              autoCapitalize="none"
              editable={!otpSent}
            />
            <TouchableOpacity
              style={[styles.sendOtpButton, (isSendingOtp || otpSent) && styles.buttonDisabled]}
              activeOpacity={0.85}
              onPress={handleSendOtp}
              disabled={isSendingOtp || otpSent}
            >
              <Text style={styles.sendOtpButtonText}>
                {isSendingOtp ? "..." : otpSent ? "Sent" : "Send\nOTP"}
              </Text>
            </TouchableOpacity>
          </View>

          {otpSent && (
            <>
              <Text style={styles.fieldLabel}>
                Enter your OTP here<Text style={styles.required}>*</Text>
              </Text>
              <Text style={styles.otpHint}>Demo OTP: {generatedOtp}</Text>
              <TextInput
                style={styles.input}
                value={otp}
                onChangeText={setOtp}
                placeholder="XXXXXX"
                placeholderTextColor="#B7BDCC"
                keyboardType="number-pad"
                maxLength={6}
              />
            </>
          )}
        </>
      )}

      {error && <Text style={styles.errorText}>{error}</Text>}

      <View style={styles.buttonRow}>
        <TouchableOpacity style={styles.returnButton} activeOpacity={0.85} onPress={onBack}>
          <Text style={styles.returnButtonText}>Return</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.continueButton, isVerifying && styles.buttonDisabled]}
          activeOpacity={0.85}
          onPress={handleContinue}
          disabled={isVerifying}
        >
          <Text style={styles.continueButtonText}>
            {isVerifying ? "Verifying..." : "Continue"}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(20 * scale);

  return StyleSheet.create({
    container: {
      flex: 1,
      paddingHorizontal: horizontalPad,
    },
    loadingContainer: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    title: {
      fontSize: Math.round(19 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
      marginTop: Math.round(16 * scale),
    },
    subtitle: {
      fontSize: Math.round(12 * scale),
      color: TEXT_MUTED,
      marginTop: Math.round(6 * scale),
      lineHeight: Math.round(17 * scale),
    },
    contactNote: {
      fontSize: Math.round(11 * scale),
      color: TEXT_MUTED,
      marginTop: Math.round(8 * scale),
      lineHeight: Math.round(16 * scale),
    },

    alreadyVerifiedBox: {
      backgroundColor: "#E4F3E9",
      borderRadius: Math.round(10 * scale),
      padding: Math.round(14 * scale),
      marginTop: Math.round(20 * scale),
    },
    alreadyVerifiedText: {
      fontSize: Math.round(12 * scale),
      color: VERIFIED_GREEN,
      lineHeight: Math.round(18 * scale),
    },

    fieldLabel: {
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
      color: TEXT_DARK,
      marginTop: Math.round(18 * scale),
      marginBottom: Math.round(6 * scale),
    },
    required: {
      color: ERROR_RED,
    },
    input: {
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: Math.round(8 * scale),
      paddingHorizontal: Math.round(14 * scale),
      paddingVertical: Math.round(10 * scale),
      fontSize: Math.round(13 * scale),
      color: TEXT_DARK,
    },
    inputRow: {
      flexDirection: "row",
      alignItems: "stretch",
      gap: Math.round(8 * scale),
    },
    countryCodeBox: {
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: Math.round(8 * scale),
      paddingHorizontal: Math.round(10 * scale),
      alignItems: "center",
      justifyContent: "center",
    },
    countryCodeText: {
      fontSize: Math.round(13 * scale),
      color: TEXT_DARK,
    },
    inputFlex: {
      flex: 1,
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: Math.round(8 * scale),
      paddingHorizontal: Math.round(14 * scale),
      fontSize: Math.round(13 * scale),
      color: TEXT_DARK,
    },
    sendOtpButton: {
      backgroundColor: ORANGE,
      borderRadius: Math.round(8 * scale),
      paddingHorizontal: Math.round(14 * scale),
      alignItems: "center",
      justifyContent: "center",
    },
    sendOtpButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(11 * scale),
      fontWeight: "700",
      textAlign: "center",
    },
    otpHint: {
      color: VERIFIED_GREEN,
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
      marginBottom: Math.round(8 * scale),
    },

    errorText: {
      color: ERROR_RED,
      fontSize: Math.round(12 * scale),
      marginTop: Math.round(14 * scale),
    },

    buttonRow: {
      flexDirection: "row",
      gap: Math.round(12 * scale),
      marginTop: Math.round(24 * scale),
      marginBottom: Math.round(30 * scale),
    },
    returnButton: {
      flex: 1,
      borderWidth: 1.5,
      borderColor: SLATE,
      borderRadius: Math.round(10 * scale),
      paddingVertical: Math.round(12 * scale),
      alignItems: "center",
    },
    returnButtonText: {
      color: SLATE,
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
    },
    continueButton: {
      flex: 1,
      backgroundColor: ORANGE,
      borderRadius: Math.round(10 * scale),
      paddingVertical: Math.round(12 * scale),
      alignItems: "center",
    },
    buttonDisabled: {
      opacity: 0.6,
    },
    continueButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
    },
  });
}