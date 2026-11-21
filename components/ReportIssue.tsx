import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { Check, ChevronDown, Flag, ImagePlus, X } from "lucide-react-native";
import { getSupabaseClient } from "../lib/supabase";

const ORANGE = "#E87B3E";
const SLATE = "#3F4C6B";
const TEXT = "#1A1A1A";
const MUTED = "#7A7F8C";
const BORDER = "#D8DBE3";
const ATTACHMENTS_BUCKET = "report-attachments";
const MAX_IMAGES = 3;
const SCREEN_HEIGHT = Dimensions.get("screen").height;
const MODAL_HEIGHT = Math.min(SCREEN_HEIGHT * 0.68, 640);
const MODAL_TOP = (SCREEN_HEIGHT - MODAL_HEIGHT) / 2;

export type ReportTargetType =
  | "profile"
  | "job_post"
  | "job_proposal"
  | "job_match"
  | "equipment_listing"
  | "equipment_rental"
  | "equipment_request";

type ReportIssueButtonProps = {
  targetType: ReportTargetType;
  targetId: string;
  targetTitle: string;
  reportTitle: string;
  compact?: boolean;
};

type PickedImage = {
  uri: string;
  mimeType: string | null;
};

const ISSUE_OPTIONS: Record<ReportTargetType, string[]> = {
  profile: [
    "Harassment or abusive behavior",
    "Fake or impersonating profile",
    "Inappropriate profile content",
    "Spam or scam",
    "Safety concern",
    "Other",
  ],
  job_post: [
    "Misleading or false job details",
    "Inappropriate or discriminatory content",
    "Suspicious payment request",
    "Spam or duplicate job post",
    "Unsafe or illegal work",
    "Other",
  ],
  job_proposal: [
    "Misleading proposal",
    "Spam or unwanted solicitation",
    "Inappropriate message or content",
    "Suspicious payment request",
    "Other",
  ],
  job_match: [
    "Harassment or abusive behavior",
    "No-show or attendance issue",
    "Payment dispute",
    "Work scope or quality dispute",
    "Safety concern",
    "Other",
  ],
  equipment_listing: [
    "Misleading listing details",
    "Inaccurate condition or availability",
    "Inappropriate listing content",
    "Suspected stolen or fraudulent equipment",
    "Unsafe equipment",
    "Other",
  ],
  equipment_rental: [
    "Payment or security deposit dispute",
    "Equipment delivery or return issue",
    "Damage or condition dispute",
    "Harassment or unsafe conduct",
    "Other",
  ],
  equipment_request: [
    "Misleading or invalid request",
    "Suspicious payment or contact request",
    "Harassment or abusive behavior",
    "Spam or duplicate request",
    "Other",
  ],
};

export function ReportIssueButton({
  targetType,
  targetId,
  targetTitle,
  reportTitle,
  compact = false,
}: ReportIssueButtonProps) {
  const [visible, setVisible] = useState(false);
  const [selectedIssue, setSelectedIssue] = useState("");
  const [comment, setComment] = useState("");
  const [images, setImages] = useState<PickedImage[]>([]);
  const [isIssuePickerOpen, setIsIssuePickerOpen] = useState(false);
  const [isPickingImages, setIsPickingImages] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSuccessVisible, setIsSuccessVisible] = useState(false);
  const [isAlreadyReportedVisible, setIsAlreadyReportedVisible] = useState(false);
  const [checkedTargetKey, setCheckedTargetKey] = useState<string | null>(null);
  const [hasReported, setHasReported] = useState(false);
  const targetKey = `${targetType}:${targetId}`;
  const isCheckingReport = checkedTargetKey !== targetKey;

  useEffect(() => {
    let isActive = true;

    const checkExistingReport = async () => {
      try {
        const supabase = getSupabaseClient();
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();
        if (userError) throw userError;

        if (!user) {
          if (isActive) setHasReported(false);
          return;
        }

        const { data: existingReport, error: reportError } = await supabase
          .from("issue_reports")
          .select("report_id")
          .eq("reporter_id", user.id)
          .eq("target_type", targetType)
          .eq("target_id", targetId)
          .limit(1)
          .maybeSingle();

        if (reportError) throw reportError;
        if (isActive) setHasReported(Boolean(existingReport));
      } catch (error) {
        console.error("Failed to check existing issue report:", error);
        if (isActive) setHasReported(false);
      } finally {
        if (isActive) setCheckedTargetKey(targetKey);
      }
    };

    void checkExistingReport();
    return () => {
      isActive = false;
    };
  }, [targetId, targetKey, targetType]);

  const closeForm = () => {
    if (isSubmitting) return;
    setVisible(false);
    setSelectedIssue("");
    setComment("");
    setImages([]);
    setIsIssuePickerOpen(false);
    setFormError(null);
  };

  const pickImages = async () => {
    if (isPickingImages || isSubmitting) return;
    setIsPickingImages(true);
    setFormError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: MAX_IMAGES - images.length,
        quality: 0.8,
      });
      if (result.canceled) return;

      const selected = result.assets.slice(0, MAX_IMAGES - images.length);
      setImages((current) => [
        ...current,
        ...selected.map((asset) => ({ uri: asset.uri, mimeType: asset.mimeType ?? null })),
      ]);
    } catch (error) {
      console.error("Failed to select report attachments:", error);
      setFormError("Could not select images. Please try again.");
    } finally {
      setIsPickingImages(false);
    }
  };

  const submitReport = async () => {
    setFormError(null);
    if (!selectedIssue || !comment.trim()) {
      setFormError("Select an issue type and add a comment before submitting.");
      return;
    }

    setIsSubmitting(true);
    const uploadedPaths: string[] = [];
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Sign in to submit a report.");

      for (const [index, image] of images.entries()) {
        const base64 = await FileSystem.readAsStringAsync(image.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) {
          bytes[byteIndex] = binary.charCodeAt(byteIndex);
        }

        const extension = image.mimeType?.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "jpg";
        const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}-${index}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from(ATTACHMENTS_BUCKET)
          .upload(path, bytes, {
            contentType: image.mimeType ?? "image/jpeg",
            upsert: false,
          });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
      }

      const { error: insertError } = await supabase.from("issue_reports").insert({
        reporter_id: user.id,
        target_type: targetType,
        target_id: targetId,
        issue_type: selectedIssue,
        comment: comment.trim(),
        attachment_paths: uploadedPaths,
      });
      if (insertError) throw insertError;

      setVisible(false);
      setSelectedIssue("");
      setComment("");
      setImages([]);
      setIsIssuePickerOpen(false);
      setFormError(null);
      setHasReported(true);
      setIsSuccessVisible(true);
    } catch (error) {
      console.error("Failed to submit issue report:", error);
      if (uploadedPaths.length > 0) {
        try {
          const { error: cleanupError } = await getSupabaseClient()
            .storage.from(ATTACHMENTS_BUCKET).remove(uploadedPaths);
          if (cleanupError) console.error("Failed to remove report attachments after submission failed:", cleanupError);
        } catch (cleanupError) {
          console.error("Failed to remove report attachments after submission failed:", cleanupError);
        }
      }
      setFormError(error instanceof Error ? error.message : "Could not submit report. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <TouchableOpacity
        style={[
          styles.trigger,
          compact && styles.compactTrigger,
        ]}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={reportTitle}
        disabled={isCheckingReport}
        onPress={() => {
          if (hasReported) {
            setIsAlreadyReportedVisible(true);
            return;
          }
          setFormError(null);
          setVisible(true);
        }}
      >
        {isCheckingReport ? (
          <ActivityIndicator size="small" color={MUTED} />
        ) : (
          <Flag size={compact ? 15 : 17} color={compact ? "#8A94A6" : ORANGE} />
        )}
        {!compact && <Text style={styles.triggerText}>{reportTitle}</Text>}
      </TouchableOpacity>

      <Modal
        visible={isAlreadyReportedVisible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setIsAlreadyReportedVisible(false)}
      >
        <View style={styles.successOverlay}>
          <View style={styles.successModal}>
            <View style={styles.successIcon}>
              <Check size={22} color="#FFFFFF" strokeWidth={3} />
            </View>
            <Text style={styles.successTitle}>Already Reported</Text>
            <Text style={styles.successMessage}>
              You already submitted a report for this.
            </Text>
            <TouchableOpacity
              style={styles.successButton}
              onPress={() => setIsAlreadyReportedVisible(false)}
              activeOpacity={0.85}
            >
              <Text style={styles.successButtonText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={visible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={closeForm}
      >
        <View style={styles.overlay}>
          <View style={[styles.modal, { height: MODAL_HEIGHT, top: MODAL_TOP }]}>
            <TouchableOpacity
              style={styles.closeButton}
              onPress={closeForm}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Close report form"
            >
              <X size={20} color={MUTED} />
            </TouchableOpacity>
            <ScrollView
              style={styles.formScroll}
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.title}>{reportTitle}</Text>
              <Text style={styles.subtitle}>Let us know what went wrong so we can help resolve it.</Text>
              <Text style={styles.fieldLabel}>
                Issue Type<Text style={styles.required}>*</Text>
              </Text>
              <View style={styles.dropdown}>
                <TouchableOpacity
                  style={styles.dropdownTrigger}
                  activeOpacity={0.8}
                  onPress={() => setIsIssuePickerOpen((open) => !open)}
                  disabled={isSubmitting}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isIssuePickerOpen }}
                >
                  <Text style={selectedIssue ? styles.fieldValue : styles.placeholder}>
                    {selectedIssue || "Select an issue type"}
                  </Text>
                  <ChevronDown size={20} color={SLATE} />
                </TouchableOpacity>
                {isIssuePickerOpen && (
                  <ScrollView style={styles.options} nestedScrollEnabled>
                    {ISSUE_OPTIONS[targetType].map((option) => (
                      <Pressable
                        key={option}
                        style={styles.option}
                        onPress={() => {
                          setFormError(null);
                          setSelectedIssue(option);
                          setIsIssuePickerOpen(false);
                        }}
                      >
                        <Text style={styles.optionText}>{option}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                )}
              </View>
              <Text style={styles.fieldLabel}>
                Comment<Text style={styles.required}>*</Text>
              </Text>
              <TextInput
                style={styles.comment}
                placeholder={`Describe your experience with ${targetTitle}`}
                placeholderTextColor="#9A9DA6"
                value={comment}
                onChangeText={(value) => {
                  setComment(value);
                  setFormError(null);
                }}
                multiline
                maxLength={2000}
                textAlignVertical="top"
                editable={!isSubmitting}
              />
              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>Supporting Images</Text>
                <Text style={styles.optionalLabel}>Optional</Text>
              </View>
              <View style={styles.imageRow}>
                {images.map((image, index) => (
                  <View key={`${image.uri}-${index}`} style={styles.imageWrapper}>
                    <Image source={{ uri: image.uri }} style={styles.image} />
                    <TouchableOpacity
                      style={styles.removeImage}
                      onPress={() => setImages((current) => current.filter((_, i) => i !== index))}
                      disabled={isSubmitting}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove image ${index + 1}`}
                    >
                      <X size={13} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                ))}
                {images.length < MAX_IMAGES && (
                  <TouchableOpacity
                    style={styles.addImage}
                    onPress={() => void pickImages()}
                    disabled={isPickingImages || isSubmitting}
                    accessibilityRole="button"
                    accessibilityLabel="Add supporting image"
                  >
                    {isPickingImages
                      ? <ActivityIndicator color={ORANGE} />
                      : <ImagePlus size={25} color={SLATE} />}
                  </TouchableOpacity>
                )}
              </View>
              {formError && (
                <Text style={styles.errorNote} accessibilityRole="alert">
                  {formError}
                </Text>
              )}
              <TouchableOpacity
                style={[styles.submitButton, isSubmitting && styles.disabled]}
                onPress={() => void submitReport()}
                disabled={isSubmitting || isPickingImages}
                activeOpacity={0.85}
              >
                {isSubmitting
                  ? <ActivityIndicator color="#FFFFFF" />
                  : <Text style={styles.submitText}>Submit Report</Text>}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={closeForm}
                disabled={isSubmitting}
                activeOpacity={0.8}
              >
                <Text style={styles.cancelText}>Return</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isSuccessVisible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setIsSuccessVisible(false)}
      >
        <View style={styles.successOverlay}>
          <View style={styles.successModal}>
            <View style={styles.successIcon}>
              <Check size={22} color="#FFFFFF" strokeWidth={3} />
            </View>
            <Text style={styles.successTitle}>Report Submitted</Text>
            <Text style={styles.successMessage}>
              Thank you. We will review your report.
            </Text>
            <TouchableOpacity
              style={styles.successButton}
              onPress={() => setIsSuccessVisible(false)}
              activeOpacity={0.85}
            >
              <Text style={styles.successButtonText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 8,
    backgroundColor: "#FFFFFF",
  },
  compactTrigger: {
    width: 28,
    minHeight: 28,
    paddingHorizontal: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
  },
  triggerText: { color: SLATE, fontSize: 13, fontWeight: "600" },
  overlay: {
    flex: 1,
    alignItems: "center",
    backgroundColor: "rgba(20, 24, 36, 0.45)",
  },
  modal: {
    width: "100%",
    maxWidth: 380,
    position: "absolute",
    padding: 22,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
  },
  closeButton: { position: "absolute", zIndex: 2, top: 12, right: 12, padding: 5, opacity: 0 },
  formScroll: { flex: 1 },
  content: { gap: 12, paddingBottom: 2 },
  title: { color: TEXT, fontSize: 18, fontWeight: "800", textAlign: "center" },
  subtitle: { marginBottom: 4, color: "#606675", fontSize: 13, lineHeight: 20, textAlign: "center" },
  fieldLabel: { marginBottom: -5, color: MUTED, fontSize: 11, fontWeight: "700" },
  required: { color: ORANGE, fontWeight: "700" },
  dropdown: { borderWidth: 1, borderColor: BORDER, borderRadius: 7, overflow: "hidden" },
  dropdownTrigger: { minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12 },
  fieldValue: { flex: 1, paddingRight: 8, color: TEXT, fontSize: 13 },
  placeholder: { color: MUTED, fontSize: 13 },
  options: { maxHeight: 164, borderTopWidth: 1, borderTopColor: BORDER, backgroundColor: "#FFFFFF" },
  option: { minHeight: 41, justifyContent: "center", paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: BORDER },
  optionText: { color: TEXT, fontSize: 13 },
  comment: { minHeight: 88, padding: 11, borderWidth: 1, borderColor: BORDER, borderRadius: 7, color: TEXT, fontSize: 13 },
  labelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 2 },
  optionalLabel: { color: MUTED, fontSize: 11 },
  errorNote: { color: "#B42318", fontSize: 12, lineHeight: 17 },
  imageRow: { flexDirection: "row", gap: 8 },
  imageWrapper: { position: "relative", width: 64, height: 64 },
  image: { width: "100%", height: "100%", borderWidth: 1, borderColor: BORDER, borderRadius: 7 },
  removeImage: { position: "absolute", top: -6, right: -6, width: 21, height: 21, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: SLATE },
  addImage: { width: 64, height: 64, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER, borderRadius: 7 },
  submitButton: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: ORANGE, marginTop: 22 },
  disabled: { opacity: 0.65 },
  submitText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  cancelButton: { minHeight: 42, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER, borderRadius: 7 },
  cancelText: { color: "#343434", fontSize: 12, fontWeight: "700" },
  successOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    backgroundColor: "rgba(20, 24, 36, 0.45)",
  },
  successModal: {
    width: "100%",
    maxWidth: 380,
    alignItems: "center",
    gap: 12,
    padding: 22,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
  },
  successIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: "#2E9B5B",
  },
  successTitle: { color: TEXT, fontSize: 18, fontWeight: "800", textAlign: "center" },
  successMessage: { color: "#606675", fontSize: 13, lineHeight: 20, textAlign: "center" },
  successButton: {
    width: "100%",
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
    borderRadius: 7,
    backgroundColor: ORANGE,
  },
  successButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
});
