import { useState, useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { router } from "expo-router";
import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import * as Location from "expo-location";
import { Calendar, ChevronDown, MapPin } from "lucide-react-native";
import { getSupabaseClient } from "../../lib/supabase";
import type { VerifyDraft } from "./types";

const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#D9DCE3";
const ERROR_RED = "#D64545";

const REGIONS = ["Region III (Central Luzon)"];
const PROVINCES_BY_REGION: Record<string, string[]> = {
  "Region III (Central Luzon)": ["Bulacan"],
};
const MUNICIPALITIES_BY_PROVINCE: Record<string, string[]> = {
  Bulacan: ["Balagtas", "Bocaue", "Guiguinto", "Malolos", "Marilao", "Meycauayan"],
};
const BARANGAYS_BY_MUNICIPALITY: Record<string, string[]> = {
  Balagtas: ["Borol 1st", "Borol 2nd", "Dalig", "Longos", "Panginay", "San Juan", "Wawa"],
  Bocaue: [
    "Antipona",
    "Bagumbayan",
    "Bambang",
    "Batia",
    "Biñang 1st",
    "Biñang 2nd",
    "Bolacan",
    "Bundukan",
    "Bunlo",
    "Caingin",
    "Duhat",
    "Igulot",
    "Lolomboy",
    "Poblacion",
    "Sulucan",
    "Taal",
    "Tambobong",
    "Turo",
    "Wakas",
  ],
  Guiguinto: ["Cutcut", "Ilang-Ilang", "Malis", "Poblacion"],
  Malolos: ["Anilao", "Bagna", "Caingin", "Sumapang Matanda"],
  Marilao: [
    "Abangan Norte",
    "Abangan Sur",
    "Ibayo",
    "Lambakin",
    "Lias",
    "Loma de Gato",
    "Nagbalon",
    "Patubig",
    "Poblacion I",
    "Poblacion II",
    "Prenza I",
    "Prenza II",
    "Santa Rosa I",
    "Santa Rosa II",
    "Saog",
    "Tabing Ilog",
  ],
  Meycauayan: ["Bahay Pare", "Calvario", "Poblacion", "Saluysoy"],
};

type DropdownKey = "region" | "province" | "municipality" | "barangay";

type Props = {
  draft: VerifyDraft;
  onUpdate: (patch: Partial<VerifyDraft>) => void;
  onNext: () => void;
  scale: number;
};

function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return "";
  const [year, month, day] = isoDate.split("-");
  return `${month}/${day}/${year}`;
}

function parseDraftBirthDate(isoDate: string): Date {
  if (!isoDate) return new Date(2000, 0, 1);
  const [year, month, day] = isoDate.split("-").map(Number);
  const parsed = new Date(year, month - 1, day);
  return Number.isNaN(parsed.getTime()) ? new Date(2000, 0, 1) : parsed;
}

function formatDateToIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function useKeyboardHeight() {
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      (e) => setKeyboardHeight(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardHeight(0),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return keyboardHeight;
}

export default function PersonalInfoStep({ draft, onUpdate, onNext, scale }: Props) {
  const styles = createStyles(scale);
  const scrollRef = useRef<ScrollView>(null);
  const keyboardHeight = useKeyboardHeight();

  const [isSaving, setIsSaving] = useState(false);
  const [isLocatingAddress, setIsLocatingAddress] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openDropdown, setOpenDropdown] = useState<DropdownKey | null>(null);
  const [showBirthDatePicker, setShowBirthDatePicker] = useState(false);

  const provinceOptions = draft.region ? PROVINCES_BY_REGION[draft.region] ?? [] : [];
  const municipalityOptions = draft.province
    ? MUNICIPALITIES_BY_PROVINCE[draft.province] ?? []
    : [];
  const barangayOptions = draft.municipality
    ? BARANGAYS_BY_MUNICIPALITY[draft.municipality] ?? []
    : [];

  const handleBirthDateChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    setShowBirthDatePicker(Platform.OS === "ios");
    if (event.type === "set" && selectedDate) {
      onUpdate({ birthDate: formatDateToIso(selectedDate) });
    }
  };

  const useMyAddress = async () => {
    setIsLocatingAddress(true);
    setError(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setError("Location permission is needed to use your address.");
        return;
      }

      const currentLocation =
        (await Location.getLastKnownPositionAsync({
          maxAge: 5 * 60 * 1000,
          requiredAccuracy: 1000,
        })) ??
        (await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }));
      const [place] = await Location.reverseGeocodeAsync(currentLocation.coords);
      const address = [place?.name, place?.street, place?.city, place?.region, place?.postalCode]
        .filter(Boolean)
        .join(", ");

      if (!address) {
        setError("We could not find an address for your current location.");
        return;
      }
      onUpdate({ completeAddress: address });
    } catch (locationError) {
      console.error("Failed to get current address:", locationError);
      setError("Unable to get your address right now. Please enter it manually.");
    } finally {
      setIsLocatingAddress(false);
    }
  };

  const handleContinue = async () => {
    setError(null);

    if (
      !draft.firstName.trim() ||
      !draft.lastName.trim() ||
      !draft.birthDate ||
      !draft.region ||
      !draft.province ||
      !draft.municipality ||
      !draft.barangay ||
      !draft.completeAddress.trim()
    ) {
      setError("Please fill in all required fields.");
      return;
    }

    setIsSaving(true);
    try {
      const supabase = getSupabaseClient();
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;

      if (!userId) {
        setError("You must be signed in to continue.");
        return;
      }

      const updatePayload: Record<string, string | null> = {
        first_name: draft.firstName.trim(),
        middle_name: draft.middleName.trim() || null,
        last_name: draft.lastName.trim(),
        birth_date: draft.birthDate,
        region: draft.region,
        province: draft.province,
        municipality: draft.municipality,
        barangay: draft.barangay,
        complete_address: draft.completeAddress.trim(),
      };

      const { error: updateError } = await supabase
        .from("users_table")
        .update(updatePayload as never)
        .eq("id", userId);

      if (updateError) throw updateError;

      onNext();
    } catch (err) {
      console.error("Failed to save personal information:", err);
      setError("Something went wrong saving your information. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const renderDropdown = (
    key: DropdownKey,
    label: string,
    value: string,
    placeholder: string,
    options: string[],
    onSelect: (value: string) => void,
    disabled?: boolean
  ) => {
    const isOpen = openDropdown === key;

    return (
      <View style={styles.dropdownControlGroup}>
        <Text style={styles.fieldLabel}>
          {label}
          <Text style={styles.required}>*</Text>
        </Text>
        <View style={styles.dropdownWrapper}>
          <TouchableOpacity
            style={[
              styles.dropdownTrigger, 
              disabled && styles.dropdownDisabled,
              isOpen && styles.dropdownOpen
            ]}
            activeOpacity={0.85}
            disabled={disabled}
            onPress={() => setOpenDropdown((prev) => (prev === key ? null : key))}
          >
            <Text style={value ? styles.dropdownValue : styles.dropdownPlaceholder}>
              {value || placeholder}
            </Text>
            <ChevronDown 
              size={16} 
              color={isOpen ? ORANGE : TEXT_MUTED} 
              style={isOpen && styles.chevronUp}
            />
          </TouchableOpacity>

          {isOpen && (
            <ScrollView 
              style={styles.dropdownOptions} 
              nestedScrollEnabled 
              keyboardShouldPersistTaps="handled"
            >
              {options.map((option, index) => (
                <TouchableOpacity
                  key={option}
                  style={[
                    styles.dropdownOptionRow,
                    index === options.length - 1 && styles.dropdownOptionRowLast
                  ]}
                  activeOpacity={0.7}
                  onPress={() => {
                    onSelect(option);
                    setOpenDropdown(null);
                  }}
                >
                  <Text style={[styles.dropdownOptionText, value === option && styles.dropdownOptionSelected]}>
                    {option}
                  </Text>
                  {value === option && <Text style={styles.dropdownCheckmark}>✓</Text>}
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.keyboardContainer}>
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: keyboardHeight > 0 ? keyboardHeight + Math.round(24 * scale) : Math.round(60 * scale) }
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Personal Information</Text>
        <Text style={styles.subtitle}>This information is required to increase your credibility.</Text>
        <Text style={styles.subtitle}>Make sure your information matches your ID to get verified faster.</Text>

        <Text style={styles.fieldLabel}>
          First Name<Text style={styles.required}>*</Text>
        </Text>
        <TextInput
          style={styles.input}
          value={draft.firstName}
          onChangeText={(text) => onUpdate({ firstName: text })}
          placeholder="First Name"
          placeholderTextColor="#B7BDCC"
        />

        <Text style={styles.fieldLabel}>Middle Name</Text>
        <TextInput
          style={styles.input}
          value={draft.middleName}
          onChangeText={(text) => onUpdate({ middleName: text })}
          placeholder="Middle Name"
          placeholderTextColor="#B7BDCC"
        />

        <Text style={styles.fieldLabel}>
          Last Name<Text style={styles.required}>*</Text>
        </Text>
        <TextInput
          style={styles.input}
          value={draft.lastName}
          onChangeText={(text) => onUpdate({ lastName: text })}
          placeholder="Last Name"
          placeholderTextColor="#B7BDCC"
        />

        <Text style={styles.fieldLabel}>
          Birth Date<Text style={styles.required}>*</Text>
        </Text>
        <TouchableOpacity
          style={styles.dateTrigger}
          activeOpacity={0.85}
          onPress={() => {
            setOpenDropdown(null);
            setShowBirthDatePicker(true);
          }}
        >
          <Text style={draft.birthDate ? styles.dropdownValue : styles.dropdownPlaceholder}>
            {formatDisplayDate(draft.birthDate) || "MM/DD/YYYY"}
          </Text>
          <Calendar size={16} color={TEXT_MUTED} />
        </TouchableOpacity>
        {showBirthDatePicker && (
          <DateTimePicker
            value={parseDraftBirthDate(draft.birthDate)}
            mode="date"
            maximumDate={new Date()}
            display={Platform.OS === "ios" ? "inline" : "default"}
            onChange={handleBirthDateChange}
          />
        )}

        {renderDropdown(
          "region",
          "Region",
          draft.region,
          "Select your region",
          REGIONS,
          (value) =>
            onUpdate({ region: value, province: "", municipality: "", barangay: "" })
        )}

        {renderDropdown(
          "province",
          "Province",
          draft.province,
          "Select your province",
          provinceOptions,
          (value) => onUpdate({ province: value, municipality: "", barangay: "" }),
          !draft.region
        )}

        {renderDropdown(
          "municipality",
          "Municipality",
          draft.municipality,
          "Select your municipality",
          municipalityOptions,
          (value) => onUpdate({ municipality: value, barangay: "" }),
          !draft.province
        )}

        {renderDropdown(
          "barangay",
          "Barangay",
          draft.barangay,
          "Select your barangay",
          barangayOptions,
          (value) => onUpdate({ barangay: value }),
          !draft.municipality
        )}

        <Text style={styles.fieldLabel}>
          Complete Address<Text style={styles.required}>*</Text>
        </Text>
        <View style={styles.addressInput}>
          <TextInput
            style={styles.addressTextInput}
            value={draft.completeAddress}
            onChangeText={(text) => onUpdate({ completeAddress: text })}
            placeholder="1234 Street, Barangay, City, Province, ZIP"
            placeholderTextColor="#B7BDCC"
            onFocus={() =>
              setTimeout(
                () => scrollRef.current?.scrollToEnd({ animated: true }),
                150,
              )
            }
          />
          <TouchableOpacity
            style={styles.useAddressButton}
            onPress={useMyAddress}
            disabled={isLocatingAddress}
            activeOpacity={0.75}
            accessibilityLabel="Use my current location"
          >
            {isLocatingAddress ? (
              <ActivityIndicator size="small" color={SLATE} />
            ) : (
              <MapPin size={16} color={SLATE} />
            )}
          </TouchableOpacity>
        </View>

        {error && <Text style={styles.errorText}>{error}</Text>}

        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={styles.returnButton}
            activeOpacity={0.85}
            onPress={() => router.back()}
          >
            <Text style={styles.returnButtonText}>Return</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.continueButton, isSaving && styles.buttonDisabled]}
            activeOpacity={0.85}
            onPress={handleContinue}
            disabled={isSaving}
          >
            <Text style={styles.continueButtonText}>{isSaving ? "Saving..." : "Continue"}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(20 * scale);

  return StyleSheet.create({
    keyboardContainer: {
      flex: 1,
      backgroundColor: "#FFFFFF",
    },
    container: {
      flex: 1,
    },
    scrollContent: {
      paddingHorizontal: horizontalPad,
      paddingTop: Math.round(16 * scale),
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

    fieldLabel: {
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
      color: TEXT_DARK,
      marginTop: Math.round(16 * scale),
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
      backgroundColor: "#FFFFFF",
    },
    addressInput: {
      minHeight: Math.round(42 * scale),
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: Math.round(8 * scale),
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: "#FFFFFF",
      overflow: "hidden",
    },
    addressTextInput: {
      flex: 1,
      minWidth: 0,
      paddingHorizontal: Math.round(14 * scale),
      paddingVertical: Math.round(10 * scale),
      fontSize: Math.round(13 * scale),
      color: TEXT_DARK,
    },
    useAddressButton: {
      minHeight: Math.round(40 * scale),
      paddingHorizontal: Math.round(12 * scale),
      borderLeftWidth: 1,
      borderLeftColor: "#EAEBEF",
      alignItems: "center",
      justifyContent: "center",
    },

    dateTrigger: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: Math.round(8 * scale),
      paddingHorizontal: Math.round(14 * scale),
      paddingVertical: Math.round(10 * scale),
    },

    dropdownControlGroup: {
      position: "relative",
    },
    dropdownWrapper: {
      position: "relative",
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
      backgroundColor: "#FFFFFF",
    },
    dropdownOpen: {
      borderColor: "#B7BDCC",
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
    },
    chevronUp: {
      transform: [{ rotate: "180deg" }],
    },
    dropdownDisabled: {
      opacity: 0.5,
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
      position: "relative", // Changed from absolute to flow naturally inline
      borderWidth: 1,
      borderTopWidth: 0,
      borderColor: "#B7BDCC",
      borderBottomLeftRadius: Math.round(8 * scale),
      borderBottomRightRadius: Math.round(8 * scale),
      backgroundColor: "#FFFFFF",
      maxHeight: Math.round(200 * scale),
    },
    dropdownOptionRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: Math.round(12 * scale),
      paddingHorizontal: Math.round(14 * scale),
      borderBottomWidth: 1,
      borderBottomColor: "#F0F0F0",
    },
    dropdownOptionRowLast: {
      borderBottomWidth: 0,
    },
    dropdownOptionText: {
      fontSize: Math.round(13 * scale),
      color: TEXT_DARK,
    },
    dropdownOptionSelected: {
      color: ORANGE,
      fontWeight: "600",
    },
    dropdownCheckmark: {
      fontSize: Math.round(13 * scale),
      color: ORANGE,
      fontWeight: "700",
    },

    errorText: {
      color: ERROR_RED,
      fontSize: Math.round(12 * scale),
      marginTop: Math.round(14 * scale),
    },

    buttonRow: {
      flexDirection: "row",
      gap: Math.round(12 * scale),
      marginTop: Math.round(40 * scale),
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