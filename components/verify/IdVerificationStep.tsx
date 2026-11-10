import { useState } from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { ChevronDown, ImagePlus } from "lucide-react-native";
import type { VerifyDraft } from "./types";

const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#D9DCE3";
const ERROR_RED = "#D64545";

const ACCEPTED_ID_TYPES = [
  "PhilSys ID",
  "Digital National ID",
  "Driver's License",
  "Passport",
  "PRC ID",
  "Postal ID",
  "UMID",
  "Voter's ID",
  "PhilHealth ID",
];

type ImageSlotKey = "frontImageUri" | "backImageUri" | "selfieImageUri";

type Props = {
  draft: VerifyDraft;
  onUpdate: (patch: Partial<VerifyDraft>) => void;
  onNext: () => void;
  onBack: () => void;
  scale: number;
};

export default function IdVerificationStep({ draft, onUpdate, onNext, onBack, scale }: Props) {
  const styles = createStyles(scale);
  const [isTypeDropdownOpen, setIsTypeDropdownOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickImage = async (slot: ImageSlotKey) => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError("Photo library permission is required to upload ID images.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      allowsEditing: true,
    });

    if (!result.canceled && result.assets[0]) {
      onUpdate({ [slot]: result.assets[0].uri } as Partial<VerifyDraft>);
    }
  };

  const handleContinue = () => {
    setError(null);

    if (!draft.governmentIdType) {
      setError("Please select your ID type.");
      return;
    }
    if (!draft.frontImageUri || !draft.backImageUri || !draft.selfieImageUri) {
      setError("Please upload all three required images.");
      return;
    }
    onNext();
  };

  const renderImageSlot = (label: string, slot: ImageSlotKey) => {
    const uri = draft[slot];
    return (
      <View style={styles.imageSlotColumn}>
        <Text style={styles.imageSlotLabel}>
          {label}
          <Text style={styles.required}>*</Text>
        </Text>
        <TouchableOpacity
          style={styles.imageSlot}
          activeOpacity={0.8}
          onPress={() => pickImage(slot)}
        >
          {uri ? (
            <Image source={{ uri }} style={styles.imagePreview} resizeMode="cover" />
          ) : (
            <ImagePlus size={22} color={TEXT_MUTED} />
          )}
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <Text style={styles.title}>ID Verification</Text>
      <Text style={styles.subtitle}>
        Your ID is used only to verify your identity and keep GAWA safe for everyone.
      </Text>

      <Text style={styles.acceptedLabel}>Accepted IDs</Text>
      <View style={styles.acceptedBox}>
        <View style={styles.acceptedGrid}>
          {ACCEPTED_ID_TYPES.map((idType) => (
            <Text key={idType} style={styles.acceptedItem}>
              {idType}
            </Text>
          ))}
        </View>
      </View>

      <Text style={styles.fieldLabel}>
        Government ID Type<Text style={styles.required}>*</Text>
      </Text>
      <View style={styles.dropdownWrapper}>
        <TouchableOpacity
          style={styles.dropdownTrigger}
          activeOpacity={0.85}
          onPress={() => setIsTypeDropdownOpen((prev) => !prev)}
        >
          <Text style={draft.governmentIdType ? styles.dropdownValue : styles.dropdownPlaceholder}>
            {draft.governmentIdType || "Select your ID"}
          </Text>
          <ChevronDown size={16} color={TEXT_MUTED} />
        </TouchableOpacity>

        {isTypeDropdownOpen && (
          <View style={styles.dropdownOptions}>
            {ACCEPTED_ID_TYPES.map((idType) => (
              <TouchableOpacity
                key={idType}
                style={styles.dropdownOptionRow}
                activeOpacity={0.7}
                onPress={() => {
                  onUpdate({ governmentIdType: idType });
                  setIsTypeDropdownOpen(false);
                }}
              >
                <Text style={styles.dropdownOptionText}>{idType}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      <View style={styles.imagesRow}>
        {renderImageSlot("Front of your ID", "frontImageUri")}
        {renderImageSlot("Back of your ID", "backImageUri")}
        {renderImageSlot("Selfie holding your ID", "selfieImageUri")}
      </View>

      {error && <Text style={styles.errorText}>{error}</Text>}

      <View style={styles.buttonRow}>
        <TouchableOpacity style={styles.returnButton} activeOpacity={0.85} onPress={onBack}>
          <Text style={styles.returnButtonText}>Return</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.continueButton}
          activeOpacity={0.85}
          onPress={handleContinue}
        >
          <Text style={styles.continueButtonText}>Review</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(20 * scale);
  const imageSlotSize = Math.round(80 * scale);

  return StyleSheet.create({
    container: {
      flex: 1,
      paddingHorizontal: horizontalPad,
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

    acceptedLabel: {
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
      color: TEXT_DARK,
      marginTop: Math.round(20 * scale),
      marginBottom: Math.round(8 * scale),
    },
    acceptedBox: {
      backgroundColor: SLATE,
      borderRadius: Math.round(10 * scale),
      padding: Math.round(14 * scale),
    },
    acceptedGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
    },
    acceptedItem: {
      color: "#FFFFFF",
      fontSize: Math.round(11 * scale),
      width: "33%",
      marginBottom: Math.round(10 * scale),
    },

    fieldLabel: {
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
      color: TEXT_DARK,
      marginTop: Math.round(20 * scale),
      marginBottom: Math.round(6 * scale),
    },
    required: {
      color: ERROR_RED,
    },

    dropdownWrapper: {
      zIndex: 5,
    },
    dropdownTrigger: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: Math.round(8 * scale),
      paddingHorizontal: Math.round(14 * scale),
      paddingVertical: Math.round(10 * scale),
    },
    dropdownValue: {
      fontSize: Math.round(13 * scale),
      color: TEXT_DARK,
    },
    dropdownPlaceholder: {
      fontSize: Math.round(13 * scale),
      color: "#B7BDCC",
    },
    dropdownOptions: {
      position: "absolute",
      top: "100%",
      left: 0,
      right: 0,
      marginTop: Math.round(4 * scale),
      backgroundColor: "#FFFFFF",
      borderRadius: Math.round(8 * scale),
      borderWidth: 1,
      borderColor: BORDER,
      maxHeight: Math.round(240 * scale),
      zIndex: 50,
      elevation: 20,
      shadowColor: "#000",
      shadowOpacity: 0.15,
      shadowRadius: Math.round(8 * scale),
      shadowOffset: { width: 0, height: Math.round(4 * scale) },
    },
    dropdownOptionRow: {
      paddingVertical: Math.round(10 * scale),
      paddingHorizontal: Math.round(14 * scale),
      borderBottomWidth: 1,
      borderBottomColor: "#F1F2F5",
    },
    dropdownOptionText: {
      fontSize: Math.round(13 * scale),
      color: TEXT_DARK,
    },

    imagesRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      marginTop: Math.round(22 * scale),
      gap: Math.round(10 * scale),
    },
    imageSlotColumn: {
      flex: 1,
      alignItems: "center",
    },
    imageSlotLabel: {
      fontSize: Math.round(10 * scale),
      color: TEXT_MUTED,
      textAlign: "center",
      marginBottom: Math.round(8 * scale),
    },
    imageSlot: {
      width: imageSlotSize,
      height: imageSlotSize,
      borderRadius: Math.round(10 * scale),
      borderWidth: 1,
      borderColor: BORDER,
      backgroundColor: "#F7F8FA",
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    },
    imagePreview: {
      width: "100%",
      height: "100%",
    },

    errorText: {
      color: ERROR_RED,
      fontSize: Math.round(12 * scale),
      marginTop: Math.round(16 * scale),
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