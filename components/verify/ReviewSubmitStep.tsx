import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { Check } from "lucide-react-native";
import { getSupabaseClient } from "../../lib/supabase";
import { getVerificationSummary, isVerificationRetryAvailable } from "../../lib/verification";
import type { VerifyDraft } from "./types";

const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const ERROR_RED = "#D64545";
const STORAGE_BUCKET = "id-verifications";

type Props = {
  draft: VerifyDraft;
  onBack: () => void;
  onSubmitted: () => void;
  scale: number;
};

export default function ReviewSubmitStep({ draft, onBack, onSubmitted, scale }: Props) {
  const styles = createStyles(scale);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasAgreedToTerms, setHasAgreedToTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uploadImage = async (uri: string, fileName: string): Promise<string> => {
    const fileExt = uri.split("?")[0].split(".").pop()?.toLowerCase() ?? "jpg";
    const safeExtension = /^[a-z0-9]+$/.test(fileExt) ? fileExt : "jpg";
    const path = `${fileName}.${safeExtension}`;
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }

    const supabase = getSupabaseClient();
    const { error: uploadError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(path, bytes, {
        upsert: false,
        contentType: `image/${safeExtension === "jpg" ? "jpeg" : safeExtension}`,
      });
    if (uploadError) throw uploadError;

    return supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path).data.publicUrl;
  };

  const handleSubmit = async () => {
    setError(null);
    if (!hasAgreedToTerms) {
      setError("Please confirm the Terms and Conditions and verify that your information is accurate.");
      return;
    }
    if (!draft.frontImageUri || !draft.backImageUri || !draft.selfieImageUri) {
      setError("Go back to ID Verification and add all three required images.");
      return;
    }

    setIsSubmitting(true);
    const uploadedPaths: string[] = [];
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("You must be signed in to submit verification.");

      const verification = await getVerificationSummary(user.id);
      if (verification.status === "pending") {
        throw new Error("Your verification is still under review.");
      }
      if (verification.status === "rejected" && !isVerificationRetryAvailable(verification)) {
        throw new Error("You can submit another verification after the 24-hour retry period.");
      }

      const timestamp = Date.now();
      const imageUris = [
        { uri: draft.frontImageUri, name: `${user.id}/front-${timestamp}` },
        { uri: draft.backImageUri, name: `${user.id}/back-${timestamp}` },
        { uri: draft.selfieImageUri, name: `${user.id}/selfie-${timestamp}` },
      ];
      const imageUrls: string[] = [];
      for (const { uri, name } of imageUris) {
        const imageUrl = await uploadImage(uri, name);
        imageUrls.push(imageUrl);
        const bucketMarker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
        const markerIndex = imageUrl.indexOf(bucketMarker);
        if (markerIndex >= 0) {
          uploadedPaths.push(decodeURIComponent(imageUrl.slice(markerIndex + bucketMarker.length)));
        }
      }

      const { error: insertError } = await (supabase.from("id_verifications") as any).insert({
        user_id: user.id,
        first_name: draft.firstName.trim(),
        middle_name: draft.middleName.trim() || null,
        last_name: draft.lastName.trim(),
        birth_date: draft.birthDate,
        region: draft.region,
        province: draft.province,
        municipality: draft.municipality,
        barangay: draft.barangay,
        complete_address: draft.completeAddress.trim(),
        email: draft.email || null,
        phone: draft.phone || null,
        government_id_type: draft.governmentIdType,
        front_image_url: imageUrls[0],
        back_image_url: imageUrls[1],
        selfie_image_url: imageUrls[2],
        status: "pending",
      });
      if (insertError) throw insertError;

      onSubmitted();
    } catch (submitError) {
      console.error("Failed to submit ID verification:", submitError);
      if (uploadedPaths.length > 0) {
        try {
          const { error: cleanupError } = await getSupabaseClient()
            .storage.from(STORAGE_BUCKET).remove(uploadedPaths);
          if (cleanupError) {
            console.error("Failed to clean up ID images after submission failure:", cleanupError);
          }
        } catch (cleanupError) {
          console.error("Failed to clean up ID images after submission failure:", cleanupError);
        }
      }
      setError(submitError instanceof Error
        ? submitError.message
        : "Something went wrong submitting your ID. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const address = [
    draft.completeAddress.trim(),
    draft.barangay,
    draft.municipality,
    draft.province,
    draft.region,
  ].filter(Boolean).join(", ");

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title}>Review & Submit</Text>
      <Text style={styles.subtitle}>
        Check your information and ID images before sending them for review.
      </Text>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Personal Information</Text>
        <ReviewRow label="Name" value={[draft.firstName, draft.middleName, draft.lastName].filter(Boolean).join(" ")} styles={styles} />
        <ReviewRow label="Birth date" value={draft.birthDate} styles={styles} />
        <ReviewRow label="Address" value={address} styles={styles} />
        <ReviewRow label="Email" value={draft.email || "Not provided"} styles={styles} />
        <ReviewRow label="Phone" value={draft.phone || "Not provided"} styles={styles} />
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Identity Document</Text>
        <ReviewRow label="ID type" value={draft.governmentIdType} styles={styles} />
        <View style={styles.images}>
          {[
            { label: "Front", uri: draft.frontImageUri },
            { label: "Back", uri: draft.backImageUri },
            { label: "Selfie", uri: draft.selfieImageUri },
          ].map(({ label, uri }) => (
            <View key={label} style={styles.imageItem}>
              <Text style={styles.imageLabel}>{label}</Text>
              {uri ? (
                <Image source={{ uri }} style={styles.image} resizeMode="cover" />
              ) : (
                <View style={[styles.image, styles.missingImage]}>
                  <Text style={styles.missingImageText}>Missing</Text>
                </View>
              )}
            </View>
          ))}
        </View>
      </View>

      <Pressable
        style={styles.agreementRow}
        onPress={() => setHasAgreedToTerms((agreed) => !agreed)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: hasAgreedToTerms }}
        disabled={isSubmitting}
      >
        <View style={[styles.checkbox, hasAgreedToTerms && styles.checkboxChecked]}>
          {hasAgreedToTerms && <Check size={14} color="#FFFFFF" />}
        </View>
        <Text style={styles.agreementText}>
          I agree to the Terms and Conditions and confirm that the information I provided is
          true, accurate, and honestly entered.
        </Text>
      </Pressable>
      {error && <Text style={styles.errorText}>{error}</Text>}

      <View style={styles.buttons}>
        <TouchableOpacity
          style={styles.returnButton}
          activeOpacity={0.85}
          onPress={onBack}
          disabled={isSubmitting}
        >
          <Text style={styles.returnButtonText}>Return</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.submitButton,
            (!hasAgreedToTerms || isSubmitting) && styles.buttonDisabled,
          ]}
          activeOpacity={0.85}
          onPress={() => void handleSubmit()}
          disabled={!hasAgreedToTerms || isSubmitting}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.submitButtonText}>Submit for review</Text>
          )}
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

type ReviewStyles = ReturnType<typeof createStyles>;

function ReviewRow({
  label,
  value,
  styles,
}: {
  label: string;
  value: string;
  styles: ReviewStyles;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value || "Not provided"}</Text>
    </View>
  );
}

function createStyles(scale: number) {
  const horizontalPadding = Math.round(20 * scale);
  return StyleSheet.create({
    container: {
      flex: 1,
      paddingHorizontal: horizontalPadding,
    },
    content: {
      paddingBottom: Math.round(30 * scale),
    },
    title: {
      marginTop: Math.round(16 * scale),
      color: TEXT_DARK,
      fontSize: Math.round(19 * scale),
      fontWeight: "700",
    },
    subtitle: {
      marginTop: Math.round(6 * scale),
      color: TEXT_MUTED,
      fontSize: Math.round(12 * scale),
      lineHeight: Math.round(17 * scale),
    },
    section: {
      gap: Math.round(10 * scale),
      marginTop: Math.round(20 * scale),
      padding: Math.round(14 * scale),
      borderWidth: 1,
      borderColor: "#E5E7EC",
      borderRadius: Math.round(10 * scale),
    },
    sectionTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
      marginBottom: Math.round(2 * scale),
    },
    row: {
      gap: Math.round(3 * scale),
    },
    rowLabel: {
      color: TEXT_MUTED,
      fontSize: Math.round(11 * scale),
      fontWeight: "600",
    },
    rowValue: {
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
      lineHeight: Math.round(18 * scale),
    },
    images: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: Math.round(8 * scale),
      marginTop: Math.round(4 * scale),
    },
    imageItem: {
      flex: 1,
      alignItems: "center",
      gap: Math.round(6 * scale),
    },
    imageLabel: {
      color: TEXT_MUTED,
      fontSize: Math.round(11 * scale),
    },
    image: {
      width: "100%",
      aspectRatio: 1,
      borderRadius: Math.round(8 * scale),
      backgroundColor: "#F0F1F4",
    },
    missingImage: {
      alignItems: "center",
      justifyContent: "center",
    },
    missingImageText: {
      color: ERROR_RED,
      fontSize: Math.round(10 * scale),
    },
    notice: {
      marginTop: Math.round(16 * scale),
      color: TEXT_MUTED,
      fontSize: Math.round(11 * scale),
      lineHeight: Math.round(16 * scale),
    },
    agreementRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: Math.round(10 * scale),
      marginTop: Math.round(18 * scale),
    },
    checkbox: {
      width: Math.round(20 * scale),
      height: Math.round(20 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#8B91A1",
      borderRadius: Math.round(4 * scale),
      backgroundColor: "#FFFFFF",
      marginTop: Math.round(1 * scale),
    },
    checkboxChecked: {
      borderColor: ORANGE,
      backgroundColor: ORANGE,
    },
    agreementText: {
      flex: 1,
      color: TEXT_DARK,
      fontSize: Math.round(12 * scale),
      lineHeight: Math.round(18 * scale),
    },
    errorText: {
      marginTop: Math.round(12 * scale),
      color: ERROR_RED,
      fontSize: Math.round(12 * scale),
      lineHeight: Math.round(18 * scale),
    },
    buttons: {
      flexDirection: "row",
      gap: Math.round(12 * scale),
      marginTop: Math.round(22 * scale),
      marginBottom: Math.round(20 * scale),
    },
    returnButton: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      minHeight: Math.round(44 * scale),
      borderWidth: 1.5,
      borderColor: SLATE,
      borderRadius: Math.round(9 * scale),
    },
    returnButtonText: {
      color: SLATE,
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },
    submitButton: {
      flex: 1.5,
      alignItems: "center",
      justifyContent: "center",
      minHeight: Math.round(44 * scale),
      borderRadius: Math.round(9 * scale),
      backgroundColor: ORANGE,
    },
    submitButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
      textAlign: "center",
    },
    buttonDisabled: {
      opacity: 0.65,
    },
  });
}
