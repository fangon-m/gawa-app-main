import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
  type TextInputProps,
} from "react-native";
import { router } from "expo-router";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { Check, ChevronDown, ImagePlus, X } from "lucide-react-native";
import { getSupabaseClient } from "../../lib/supabase";
import { isIdentityVerified } from "../../lib/verification";

const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#E3E5EA";
const IMAGES_BUCKET = "equipment-listing-images";
const MAX_IMAGES = 3;
const CONDITION_OPTIONS = ["Brand New", "Like New", "Good Condition", "Fair Condition"];
const PAYMENT_METHODS = ["Cash on Delivery", "GCash", "Maya", "Bank Transfer"];

type EquipmentDraft = {
  equipmentName: string;
  condition: string;
  description: string;
  stock: string;
  size: string;
  weight: string;
  numberOfItems: string;
  skillLevel: string;
  dayPricing: string;
  weekPricing: string;
  equipmentValue: string;
  paymentMethod: string[];
};

type Skill = {
  skill_id: string;
  skill_name: string;
};

type EditableEquipmentListing = {
  owner_id: string;
  equipment_name: string;
  equipment_condition: string;
  equipment_description: string | null;
  equipment_images_url: string[] | null;
  stock: number;
  size: string | null;
  weight: number | string | null;
  number_of_items: number;
  skill_level: string | null;
  day_pricing: number | string;
  week_pricing: number | string | null;
  equipment_value: number | string | null;
  payment_method: string;
};

const INITIAL_DRAFT: EquipmentDraft = {
  equipmentName: "",
  condition: "",
  description: "",
  stock: "1",
  size: "",
  weight: "",
  numberOfItems: "1",
  skillLevel: "",
  dayPricing: "",
  weekPricing: "",
  equipmentValue: "",
  paymentMethod: [],
};

function getListingImagePath(publicUrl: string): string | null {
  const marker = `/storage/v1/object/public/${IMAGES_BUCKET}/`;
  const markerIndex = publicUrl.indexOf(marker);
  if (markerIndex < 0) return null;
  return decodeURIComponent(publicUrl.slice(markerIndex + marker.length).split("?")[0]);
}

export default function ListEquipmentScreen({ listingId }: { listingId?: string }) {
  const isEditing = Boolean(listingId);
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const scrollRef = useRef<ScrollView>(null);
  const [draft, setDraft] = useState(INITIAL_DRAFT);
  const [imageUris, setImageUris] = useState<string[]>([]);
  const [originalImageUris, setOriginalImageUris] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingListing, setIsLoadingListing] = useState(isEditing);
  const [listingLoadFailed, setListingLoadFailed] = useState(false);
  const [isConditionDropdownOpen, setIsConditionDropdownOpen] = useState(false);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);
  const [isLoadingSkills, setIsLoadingSkills] = useState(true);
  const [isSkillsDropdownOpen, setIsSkillsDropdownOpen] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [hasAcceptedTerms, setHasAcceptedTerms] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    const loadSkills = async () => {
      try {
        const { data, error } = await getSupabaseClient()
          .from("skills")
          .select("skill_id, skill_name")
          .order("skill_name", { ascending: true });
        if (error) throw error;
        if (isCurrent) setSkills((data ?? []) as Skill[]);
      } catch (error) {
        console.error("Failed to load equipment skills:", error);
        if (isCurrent) setErrorMessage("Could not load equipment categories. Please try again.");
      } finally {
        if (isCurrent) setIsLoadingSkills(false);
      }
    };

    void loadSkills();
    return () => {
      isCurrent = false;
    };
  }, []);

  useEffect(() => {
    if (!listingId) return;
    let isCurrent = true;
    const loadListingForEdit = async () => {
      setIsLoadingListing(true);
      setListingLoadFailed(false);
      try {
        const supabase = getSupabaseClient();
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!user) {
          router.replace("/login" as never);
          return;
        }

        const { data, error } = await supabase
          .from("equipment_listings")
          .select("owner_id, equipment_name, equipment_condition, equipment_description, equipment_images_url, stock, size, weight, number_of_items, skill_level, day_pricing, week_pricing, equipment_value, payment_method")
          .eq("listing_id", listingId)
          .eq("owner_id", user.id)
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("Equipment listing not found or you do not have permission to edit it.");

        const { count, error: requestError } = await supabase
          .from("equipment_requests")
          .select("request_id", { count: "exact", head: true })
          .eq("listing_id", listingId)
          .eq("owner_id", user.id)
          .in("request_status", ["pending", "approved"])
          .is("returned_at", null);
        if (requestError) throw requestError;
        if ((count ?? 0) > 0) {
          throw new Error("This listing has a rental request and can no longer be edited.");
        }

        const { data: listingSkills, error: skillsError } = await supabase
          .from("equipment_listing_skills")
          .select("skill_id")
          .eq("listing_id", listingId);
        if (skillsError) throw skillsError;

        const listing = data as EditableEquipmentListing;
        const images = listing.equipment_images_url ?? [];
        if (isCurrent) {
          setDraft({
            equipmentName: listing.equipment_name,
            condition: listing.equipment_condition,
            description: listing.equipment_description ?? "",
            stock: String(listing.stock),
            size: listing.size ?? "",
            weight: listing.weight === null ? "" : String(listing.weight),
            numberOfItems: String(listing.number_of_items),
            skillLevel: listing.skill_level ?? "",
            dayPricing: String(listing.day_pricing),
            weekPricing: listing.week_pricing === null ? "" : String(listing.week_pricing),
            equipmentValue: listing.equipment_value === null ? "" : String(listing.equipment_value),
            paymentMethod: listing.payment_method.split(",").map((method) => method.trim()).filter(Boolean),
          });
          setImageUris(images);
          setOriginalImageUris(images);
          setSelectedSkillIds(
            ((listingSkills ?? []) as { skill_id: string }[]).map((skill) => skill.skill_id)
          );
        }
      } catch (error) {
        console.error("Failed to load equipment listing for editing:", error);
        if (isCurrent) {
          setErrorMessage(error instanceof Error ? error.message : "Could not load this listing for editing.");
          setListingLoadFailed(true);
        }
      } finally {
        if (isCurrent) setIsLoadingListing(false);
      }
    };

    void loadListingForEdit();
    return () => {
      isCurrent = false;
    };
  }, [listingId]);

  const updateDraft = <Field extends keyof EquipmentDraft>(
    field: Field,
    value: EquipmentDraft[Field],
  ) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrorMessage(null);
  };

  const togglePaymentMethod = (method: string) => {
    const nextMethods = draft.paymentMethod.includes(method)
      ? draft.paymentMethod.filter((selected) => selected !== method)
      : [...draft.paymentMethod, method];
    updateDraft("paymentMethod", nextMethods);
  };

  const toggleSkill = (skillId: string) => {
    setSelectedSkillIds((current) =>
      current.includes(skillId)
        ? current.filter((selectedId) => selectedId !== skillId)
        : [...current, skillId]
    );
    setErrorMessage(null);
  };

  const pickImages = async () => {
    if (imageUris.length >= MAX_IMAGES) return;
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setErrorMessage("Photo library permission is required to add equipment images.");
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.8,
        allowsEditing: true,
      });
      if (!result.canceled && result.assets[0]) {
        setImageUris((current) => [...current, result.assets[0].uri].slice(0, MAX_IMAGES));
        setErrorMessage(null);
      }
    } catch (error) {
      console.error("Failed to select equipment listing image:", error);
      setErrorMessage("Could not open your photo library. Please try again.");
    }
  };

  const continueToPricing = () => {
    setErrorMessage(null);
    if (
      !draft.equipmentName.trim() ||
      !draft.condition ||
      !draft.description.trim()
    ) {
      setErrorMessage("Please fill in the required equipment details.");
      return;
    }
    if (imageUris.length < 2) {
      setErrorMessage("Please add at least 2 equipment images.");
      return;
    }

    const stock = Number(draft.stock);
    const numberOfItems = Number(draft.numberOfItems);
    if (
      !Number.isInteger(stock) ||
      stock < 1 ||
      !Number.isInteger(numberOfItems) ||
      numberOfItems < 1
    ) {
      setErrorMessage("Available stock and number of items must be whole numbers greater than zero.");
      return;
    }
    const weight = draft.weight.trim() ? Number(draft.weight) : null;
    if (weight !== null && (!Number.isFinite(weight) || weight < 0)) {
      setErrorMessage("Weight must be a valid number greater than or equal to zero.");
      return;
    }
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    setStep(2);
  };

  const submitListing = async () => {
    setErrorMessage(null);
    if (draft.paymentMethod.length === 0) {
      setErrorMessage("Select at least one payment method.");
      return;
    }
    if (!isEditing && !hasAcceptedTerms) {
      setErrorMessage("Please agree to the Terms & Conditions before publishing.");
      return;
    }

    const parseNumber = (value: string, label: string, required: boolean, integer = false) => {
      if (!value.trim() && !required) return null;
      const number = Number(value);
      if (!Number.isFinite(number) || number < 0 || (integer && !Number.isInteger(number))) {
        throw new Error(`${label} must be ${integer ? "a whole number" : "a valid number"} greater than or equal to zero.`);
      }
      if (required && number === 0) throw new Error(`${label} must be greater than zero.`);
      return number;
    };

    let stock: number;
    let numberOfItems: number;
    let dayPricing: number;
    let weekPricing: number | null;
    let weight: number | null;
    let equipmentValue: number;
    let securityDeposit: number;
    try {
      stock = parseNumber(draft.stock, "Available stock", true, true)!;
      numberOfItems = parseNumber(draft.numberOfItems, "Number of items", true, true)!;
      dayPricing = parseNumber(draft.dayPricing, "Day price", true)!;
      weekPricing = parseNumber(draft.weekPricing, "Week price", false);
      weight = parseNumber(draft.weight, "Weight", false);
      equipmentValue = parseNumber(draft.equipmentValue, "Equipment value", true)!;
      securityDeposit = Number((equipmentValue * 0.2).toFixed(2));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Check the numeric fields and try again.");
      return;
    }

    setIsSubmitting(true);
    const uploadedImagePaths: string[] = [];
    let listingSaved = false;
    let savedListingId: string | null = isEditing && listingId ? listingId : null;
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        router.replace("/login" as never);
        return;
      }

      if (isEditing && listingId) {
        const { data: listing, error: listingError } = await supabase
          .from("equipment_listings")
          .select("listing_id")
          .eq("listing_id", listingId)
          .eq("owner_id", user.id)
          .maybeSingle();
        if (listingError) throw listingError;
        if (!listing) throw new Error("You do not have permission to edit this listing.");
        const { count, error: requestError } = await supabase
          .from("equipment_requests")
          .select("request_id", { count: "exact", head: true })
          .eq("listing_id", listingId)
          .eq("owner_id", user.id)
          .in("request_status", ["pending", "approved"])
          .is("returned_at", null);
        if (requestError) throw requestError;
        if ((count ?? 0) > 0) throw new Error("This listing has a rental request and can no longer be edited.");
      } else {
        let isVerified: boolean;
        try {
          isVerified = await isIdentityVerified(user.id);
        } catch (error) {
          console.error("Failed to check equipment owner verification before publishing:", error);
          Alert.alert("Unable to verify identity", "Please try again.");
          return;
        }
        if (!isVerified) {
          Alert.alert("Identity verification required", "Verify your identity to list equipment.", [
            { text: "Not now", style: "cancel" },
            { text: "Verify now", onPress: () => router.push("/verify" as never) },
          ]);
          return;
        }
      }

      const storage = supabase.storage.from(IMAGES_BUCKET);
      const imageUrls: string[] = [];
      const timestamp = Date.now();
      for (const [index, uri] of imageUris.entries()) {
        if (uri.startsWith("http://") || uri.startsWith("https://")) {
          imageUrls.push(uri);
          continue;
        }
        const extensionFromUri = uri.split("?")[0].split(".").pop()?.toLowerCase() ?? "jpg";
        const extension = ["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(extensionFromUri)
          ? extensionFromUri
          : "jpg";
        const contentType = extension === "jpg" || extension === "jpeg" ? "image/jpeg" : `image/${extension}`;
        const path = `${user.id}/${timestamp}-${index}.${extension}`;
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) {
          bytes[byteIndex] = binary.charCodeAt(byteIndex);
        }

        const { error: uploadError } = await storage.upload(path, bytes, { contentType, upsert: false });
        if (uploadError) throw uploadError;
        uploadedImagePaths.push(path);
        imageUrls.push(storage.getPublicUrl(path).data.publicUrl);
      }

      const listingValues = {
        equipment_name: draft.equipmentName.trim(),
        equipment_condition: draft.condition.trim(),
        equipment_description: draft.description.trim() || null,
        equipment_images_url: imageUrls.length > 0 ? imageUrls : null,
        stock,
        size: draft.size.trim() || null,
        weight,
        number_of_items: numberOfItems,
        skill_level: draft.skillLevel.trim() || null,
        day_pricing: dayPricing,
        week_pricing: weekPricing,
        equipment_value: equipmentValue,
        security_deposit: securityDeposit,
        payment_method: draft.paymentMethod.join(", "),
      };

      if (isEditing && listingId) {
        const { count, error: latestRequestError } = await supabase
          .from("equipment_requests")
          .select("request_id", { count: "exact", head: true })
          .eq("listing_id", listingId)
          .eq("owner_id", user.id)
          .in("request_status", ["pending", "approved"])
          .is("returned_at", null);
        if (latestRequestError) throw latestRequestError;
        if ((count ?? 0) > 0) {
          throw new Error("This listing has a rental request and can no longer be edited.");
        }

        const { data, error: updateError } = await supabase
          .from("equipment_listings")
          .update({ ...listingValues, equipment_images_url: imageUrls.length > 0 ? imageUrls : null })
          .eq("listing_id", listingId)
          .eq("owner_id", user.id)
          .select("listing_id")
          .maybeSingle();
        if (updateError) throw updateError;
        if (!data) throw new Error("The listing could not be updated.");
        savedListingId = data.listing_id;
      } else {
        const { data, error: insertError } = await supabase
          .from("equipment_listings")
          .insert({
            owner_id: user.id,
            ...listingValues,
            equipment_images_url: imageUrls.length > 0 ? imageUrls : null,
            status: "available",
          })
          .select("listing_id")
          .single();
        if (insertError) throw insertError;
        if (!data) throw new Error("The listing could not be created.");
        savedListingId = data.listing_id;
      }

      if (!savedListingId) {
        throw new Error("The listing ID was not returned.");
      }

      const { error: deleteSkillsError } = await supabase
        .from("equipment_listing_skills")
        .delete()
        .eq("listing_id", savedListingId);
      if (deleteSkillsError) throw deleteSkillsError;

      if (selectedSkillIds.length > 0) {
        const { error: insertSkillsError } = await supabase
          .from("equipment_listing_skills")
          .insert(
            selectedSkillIds.map((skillId) => ({
              listing_id: savedListingId,
              skill_id: skillId,
            }))
          );
        if (insertSkillsError) throw insertSkillsError;
      }
      listingSaved = true;

      if (isEditing && listingId) {
        const removedImagePaths = originalImageUris
          .filter((uri) => !imageUris.includes(uri))
          .map(getListingImagePath)
          .filter((path): path is string => path !== null);
        if (removedImagePaths.length > 0) {
          const { error: cleanupError } = await storage.remove(removedImagePaths);
          if (cleanupError) console.error("Failed to remove replaced equipment listing images:", cleanupError);
        }
        router.replace({
          pathname: "/listings/[equipmentId]" as never,
          params: { equipmentId: listingId, ownerView: "true" },
        });
      } else {
        router.replace("/equipment-owner/listings" as never);
      }
    } catch (error) {
      console.error(isEditing ? "Failed to update equipment listing:" : "Failed to create equipment listing:", error);
      if (!listingSaved && uploadedImagePaths.length > 0) {
        const { error: cleanupError } = await getSupabaseClient()
          .storage.from(IMAGES_BUCKET).remove(uploadedImagePaths);
        if (cleanupError) console.error("Failed to clean up equipment listing images:", cleanupError);
      }
      if (!listingSaved && savedListingId && !isEditing) {
        const { error: listingCleanupError } = await getSupabaseClient()
          .from("equipment_listings")
          .delete()
          .eq("listing_id", savedListingId);
        if (listingCleanupError) {
          console.error("Failed to clean up equipment listing after save failure:", listingCleanupError);
        }
      }
      setErrorMessage(error instanceof Error && error.message.includes("rental request")
        ? error.message
        : "Could not save your equipment listing. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>
          {isEditing ? "Edit Information" : step === 1 ? "Describe your equipment" : "Price your equipment"}
        </Text>
        {errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}
        {isLoadingListing ? (
          <ActivityIndicator color={ORANGE} style={styles.loading} />
        ) : listingLoadFailed ? (
          <View style={styles.loadError}>
            <TouchableOpacity style={styles.returnButton} onPress={() => router.back()} activeOpacity={0.85}>
              <Text style={styles.returnButtonText}>Return to listing</Text>
            </TouchableOpacity>
          </View>
        ) : step === 1 ? (
          <>
            <View style={styles.form}>
              <FormField label="Equipment Name" required value={draft.equipmentName} onChangeText={(value) => updateDraft("equipmentName", value)} placeholder="e.g. Concrete mixer" styles={styles} />
              <View style={styles.field}>
                <Text style={styles.label}>Equipment Condition<Text style={styles.required}>*</Text></Text>
                <View style={styles.dropdownWrapper}>
                  <TouchableOpacity
                    style={styles.dropdownTrigger}
                    onPress={() => setIsConditionDropdownOpen((isOpen) => !isOpen)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Select equipment condition"
                    accessibilityState={{ expanded: isConditionDropdownOpen }}
                  >
                    <Text style={draft.condition ? styles.dropdownValue : styles.dropdownPlaceholder}>
                      {draft.condition || "Select Equipment Condition"}
                    </Text>
                    <ChevronDown
                      size={18}
                      color={TEXT_MUTED}
                      style={isConditionDropdownOpen ? styles.chevronUp : undefined}
                    />
                  </TouchableOpacity>
                  {isConditionDropdownOpen && (
                    <View style={styles.dropdownOptions}>
                      {CONDITION_OPTIONS.map((condition) => (
                        <TouchableOpacity
                          key={condition}
                          style={styles.dropdownOption}
                          onPress={() => {
                            updateDraft("condition", condition);
                            setIsConditionDropdownOpen(false);
                          }}
                          activeOpacity={0.75}
                        >
                          <Text style={styles.dropdownOptionText}>{condition}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              </View>
              <FormField label="Equipment Description" required value={draft.description} onChangeText={(value) => updateDraft("description", value)} placeholder="Be as detailed as possible" multiline styles={styles} />

              <View style={styles.field}>
                <Text style={styles.label}>Equipment Categories / Trades</Text>
                {isLoadingSkills ? (
                  <ActivityIndicator color={ORANGE} />
                ) : skills.length === 0 ? (
                  <Text style={styles.emptySkillsText}>No categories available.</Text>
                ) : (
                  <View style={styles.dropdownWrapper}>
                    <TouchableOpacity
                      style={styles.dropdownTrigger}
                      onPress={() => setIsSkillsDropdownOpen((isOpen) => !isOpen)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel="Select equipment categories or trades"
                      accessibilityState={{ expanded: isSkillsDropdownOpen }}
                    >
                      <Text style={selectedSkillIds.length > 0 ? styles.dropdownValue : styles.dropdownPlaceholder} numberOfLines={1}>
                        {selectedSkillIds.length > 0
                          ? skills.filter((skill) => selectedSkillIds.includes(skill.skill_id)).map((skill) => skill.skill_name).join(", ")
                          : "Select categories or trades"}
                      </Text>
                      <ChevronDown
                        size={18}
                        color={TEXT_MUTED}
                        style={isSkillsDropdownOpen ? styles.chevronUp : undefined}
                      />
                    </TouchableOpacity>
                    {isSkillsDropdownOpen && (
                      <View style={styles.dropdownOptions}>
                        {skills.map((skill) => {
                          const selected = selectedSkillIds.includes(skill.skill_id);
                          return (
                            <TouchableOpacity
                              key={skill.skill_id}
                              style={styles.skillOption}
                              onPress={() => toggleSkill(skill.skill_id)}
                              activeOpacity={0.75}
                              accessibilityRole="checkbox"
                              accessibilityState={{ checked: selected }}
                            >
                              <View style={[styles.checkbox, selected && styles.checkboxChecked]}>
                                {selected && <Check size={13} color="#FFFFFF" />}
                              </View>
                              <Text style={styles.skillOptionLabel}>{skill.skill_name}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>Equipment Images<Text style={styles.required}>*</Text> <Text style={styles.helperText}>(Add at least 2 images)</Text></Text>
                <View style={styles.imageSlots}>
                  {Array.from({ length: MAX_IMAGES }, (_, index) => {
                    const uri = imageUris[index];
                    return (
                      <View key={index} style={styles.imageSlot}>
                        {uri ? (
                          <>
                            <Image source={{ uri }} style={styles.imagePreview} />
                            <TouchableOpacity
                              style={styles.removeImageButton}
                              onPress={() => setImageUris((current) => current.filter((_, imageIndex) => imageIndex !== index))}
                              accessibilityRole="button"
                              accessibilityLabel={`Remove image ${index + 1}`}
                            >
                              <X size={14} color="#FFFFFF" />
                            </TouchableOpacity>
                          </>
                        ) : (
                          <TouchableOpacity
                            style={styles.addImageButton}
                            onPress={() => { void pickImages(); }}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel={`Add equipment image ${index + 1}`}
                          >
                            <ImagePlus size={25} color={TEXT_DARK} />
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}
                </View>
              </View>

              <View style={styles.row}>
                <FormField label="Stock" required value={draft.stock} onChangeText={(value) => updateDraft("stock", value)} keyboardType="number-pad" styles={styles} />
                <FormField label="Size" value={draft.size} onChangeText={(value) => updateDraft("size", value)} placeholder="e.g. M" styles={styles} />
                <FormField label="Weight (kg)" value={draft.weight} onChangeText={(value) => updateDraft("weight", value)} keyboardType="decimal-pad" styles={styles} />
                <FormField label="No. of Items" required value={draft.numberOfItems} onChangeText={(value) => updateDraft("numberOfItems", value)} keyboardType="number-pad" styles={styles} />
              </View>
              <FormField label="Skill Level (Optional)" value={draft.skillLevel} onChangeText={(value) => updateDraft("skillLevel", value)} placeholder="e.g. Beginner to Intermediate" styles={styles} />
            </View>
            <View style={styles.actionRow}>
              <TouchableOpacity style={styles.returnButton} onPress={() => router.back()} activeOpacity={0.85}>
                <Text style={styles.returnButtonText}>Return</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.submitButton} onPress={continueToPricing} activeOpacity={0.85}>
                <Text style={styles.submitButtonText}>Continue</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            <View style={styles.form}>
              <Text style={styles.label}>Rental Pricing<Text style={styles.required}>*</Text></Text>
              <View style={styles.row}>
                <FormField label="Price / Day" required value={draft.dayPricing} onChangeText={(value) => updateDraft("dayPricing", value)} keyboardType="decimal-pad" placeholder="₱" styles={styles} />
                <FormField label="Price / Week (Optional)" value={draft.weekPricing} onChangeText={(value) => updateDraft("weekPricing", value)} keyboardType="decimal-pad" placeholder="₱ / Week" styles={styles} />
              </View>
              <FormField label="Equipment Value (Estimated item value)" required value={draft.equipmentValue} onChangeText={(value) => updateDraft("equipmentValue", value)} keyboardType="decimal-pad" placeholder="₱" styles={styles} />
              <View style={styles.field}>
                <Text style={styles.label}>Security Deposit (20% of equipment value)</Text>
                <TextInput
                  style={[styles.input, styles.disabledInput]}
                  value={draft.equipmentValue.trim() && Number.isFinite(Number(draft.equipmentValue))
                    ? `₱ ${(Number(draft.equipmentValue) * 0.2).toFixed(2)}`
                    : ""}
                  editable={false}
                  placeholder="Calculated automatically"
                  placeholderTextColor="#9A9EAA"
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>Payment Method<Text style={styles.required}>*</Text></Text>
                {PAYMENT_METHODS.map((method) => {
                  const selected = draft.paymentMethod.includes(method);
                  return (
                    <TouchableOpacity
                      key={method}
                      style={styles.paymentOption}
                      onPress={() => togglePaymentMethod(method)}
                      activeOpacity={0.75}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                    >
                      <View style={[styles.checkbox, selected && styles.checkboxChecked]}>
                        {selected && <Check size={13} color="#FFFFFF" />}
                      </View>
                      <Text style={styles.paymentLabel}>{method}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {!isEditing && (
                <TouchableOpacity
                  style={styles.termsRow}
                  onPress={() => {
                    setHasAcceptedTerms((accepted) => !accepted);
                    setErrorMessage(null);
                  }}
                  activeOpacity={0.75}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: hasAcceptedTerms }}
                >
                  <View style={[styles.checkbox, hasAcceptedTerms && styles.checkboxChecked]}>
                    {hasAcceptedTerms && <Check size={13} color="#FFFFFF" />}
                  </View>
                  <Text style={styles.termsText}>
                    By listing, I agree to the Terms & Conditions<Text style={styles.required}>*</Text> and am responsible for this listing.
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            <View style={styles.actionRow}>
              <TouchableOpacity
                style={styles.returnButton}
                onPress={() => {
                  scrollRef.current?.scrollTo({ y: 0, animated: false });
                  setStep(1);
                  setErrorMessage(null);
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.returnButtonText}>Return</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.submitButton, isSubmitting && styles.disabledButton]}
                onPress={() => { void submitListing(); }}
                disabled={isSubmitting}
                activeOpacity={0.85}
              >
                {isSubmitting
                  ? <ActivityIndicator color="#FFFFFF" />
                  : <Text style={styles.submitButtonText}>{isEditing ? "Save Changes" : "Continue"}</Text>}
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function FormField({
  label,
  required = false,
  value,
  onChangeText,
  styles,
  ...inputProps
}: {
  label: string;
  required?: boolean;
  value: string;
  onChangeText: (value: string) => void;
  styles: ReturnType<typeof createStyles>;
} & Omit<TextInputProps, "value" | "onChangeText">) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}{required && <Text style={styles.required}>*</Text>}</Text>
      <TextInput
        style={[styles.input, inputProps.multiline && styles.multilineInput, inputProps.editable === false && styles.disabledInput]}
        value={value}
        onChangeText={onChangeText}
        placeholderTextColor="#9A9EAA"
        autoCapitalize={inputProps.keyboardType ? "none" : "sentences"}
        {...inputProps}
      />
    </View>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { padding: 22 * scale, paddingTop: 24 * scale, paddingBottom: 36 * scale },
    title: { color: TEXT_DARK, fontSize: 21 * scale, fontWeight: "700" },
    loading: { marginTop: 45 * scale },
    loadError: { marginTop: 24 * scale },
    form: { gap: 12 * scale, marginTop: 18 * scale },
    row: { flexDirection: "row", gap: 8 * scale },
    field: { flex: 1, gap: 6 * scale },
    label: { color: TEXT_DARK, fontSize: 11 * scale, fontWeight: "600" },
    required: { color: ORANGE },
    input: { minHeight: 42 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 7, paddingHorizontal: 10 * scale, paddingVertical: 9 * scale, color: TEXT_DARK, fontSize: 12 * scale },
    disabledInput: { backgroundColor: "#F0F1F4", color: TEXT_MUTED },
    dropdownWrapper: { position: "relative" },
    dropdownTrigger: { minHeight: 42 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 7, paddingHorizontal: 14 * scale, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    dropdownValue: { color: TEXT_DARK, fontSize: 12 * scale },
    dropdownPlaceholder: { color: "#9A9EAA", fontSize: 12 * scale },
    chevronUp: { transform: [{ rotate: "180deg" }] },
    dropdownOptions: { borderWidth: 1, borderColor: BORDER, borderTopWidth: 0, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: "#FFFFFF" },
    dropdownOption: { minHeight: 42 * scale, justifyContent: "center", paddingHorizontal: 11 * scale, borderTopWidth: 1, borderTopColor: "#F0F1F4" },
    dropdownOptionText: { color: TEXT_DARK, fontSize: 12 * scale },
    skillOption: { flexDirection: "row", alignItems: "center", gap: 9 * scale, minHeight: 42 * scale, paddingHorizontal: 11 * scale, paddingVertical: 9 * scale, borderTopWidth: 1, borderTopColor: "#F0F1F4" },
    skillOptionLabel: { color: TEXT_DARK, fontSize: 12 * scale },
    emptySkillsText: { color: TEXT_MUTED, fontSize: 12 * scale },
    multilineInput: { minHeight: 95 * scale, textAlignVertical: "top" },
    imageSlots: { flexDirection: "row", gap: 8 * scale },
    imageSlot: { flex: 1, aspectRatio: 1, position: "relative" },
    imagePreview: { width: "100%", height: "100%", borderRadius: 7, backgroundColor: "#F0F1F4" },
    removeImageButton: { position: "absolute", top: 4 * scale, right: 4 * scale, width: 22 * scale, height: 22 * scale, borderRadius: 11, backgroundColor: "#282C3E", alignItems: "center", justifyContent: "center" },
    addImageButton: { flex: 1, borderWidth: 1, borderColor: BORDER, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
    helperText: { color: TEXT_MUTED, fontSize: 11 * scale },
    paymentOption: { flexDirection: "row", alignItems: "center", gap: 9 * scale, minHeight: 24 * scale },
    paymentLabel: { color: TEXT_DARK, fontSize: 12 * scale },
    checkbox: { width: 17 * scale, height: 17 * scale, borderWidth: 1, borderColor: "#8B91A1", borderRadius: 3, alignItems: "center", justifyContent: "center" },
    checkboxChecked: { borderColor: ORANGE, backgroundColor: ORANGE },
    termsRow: { flexDirection: "row", alignItems: "center", gap: 8 * scale, marginTop: 12 * scale },
    termsText: { flex: 1, color: TEXT_MUTED, fontSize: 10 * scale, lineHeight: 15 * scale },
    errorText: { color: "#B42318", fontSize: 12 * scale, lineHeight: 18 * scale, marginTop: 14 * scale },
    actionRow: { flexDirection: "row", gap: 12 * scale, marginTop: 28 * scale },
    returnButton: { flex: 1, minHeight: 42 * scale, borderWidth: 1, borderColor: "#3F4C6B", borderRadius: 7, alignItems: "center", justifyContent: "center" },
    returnButtonText: { color: "#3F4C6B", fontSize: 12 * scale, fontWeight: "600" },
    submitButton: { flex: 1.35, minHeight: 42 * scale, backgroundColor: ORANGE, borderRadius: 7, alignItems: "center", justifyContent: "center" },
    submitButtonText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700" },
    disabledButton: { opacity: 0.7 },
  });
}
