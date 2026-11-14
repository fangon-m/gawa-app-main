import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
  type TextInputProps,
} from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { router, useLocalSearchParams } from "expo-router";
import * as Location from "expo-location";
import * as ImagePicker from "expo-image-picker";
import MapView, { Marker } from "react-native-maps";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ImagePlus,
  House,
  MapPin,
  Wrench,
  type LucideIcon,
} from "lucide-react-native";
import * as LucideIcons from "lucide-react-native";
import { geocodeAddress, type GeocodedPoint } from "../../lib/geocoding";
import { getSupabaseClient } from "../../lib/supabase";

const NAVY = "#282C3E";
const SLATE = "#3F4C6B";
const ORANGE = "#F47F4A";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#8B91A1";

const TALENT_ILLUSTRATION = require("../../assets/images/roles/talent.png");
const CONTRACTOR_ILLUSTRATION = require("../../assets/images/roles/contractor.png");
const SUCCESS_ILLUSTRATION = require("../../assets/images/roles/all.png");
const JOB_IMAGES_BUCKET = "job-supporting-images";

const FALLBACK_ICON: LucideIcon = Wrench;

type HiringOption = "talent" | "contractor";

type Skill = {
  skill_id: string;
  skill_name: string;
  icon: string | null;
};

type JobDraft = {
  hiringOption: HiringOption | null;
  skillIds: string[];
  title: string;
  serviceType: string;
  startTime: string;
  address: string;
  description: string;
  supportingImageUris: string[];
  budget: string;
  paymentMethod: string[];
};

type SavedJobPost = {
  hiring_option: HiringOption;
  job_title: string;
  job_trades: string[] | null;
  service_type: string;
  preferred_start_time: string | null;
  job_address: string | null;
  job_latitude: number | null;
  job_longitude: number | null;
  job_description: string | null;
  budget: number | string | null;
  payment_method: string[];
  supporting_images_url: string[] | null;
};

const INITIAL_DRAFT: JobDraft = {
  hiringOption: null,
  skillIds: [],
  title: "",
  serviceType: "",
  startTime: "",
  address: "",
  description: "",
  supportingImageUris: [],
  budget: "",
  paymentMethod: [],
};

const START_TIMES = ["Within 24 hours", "Within 3 days", "Within a week"];
const SERVICE_TYPES = ["Pickup", "Home service"];
const PAYMENT_METHODS = ["Cash", "GCash", "Maya", "Bank Transfer"];

function resolveIcon(iconName: string | null): LucideIcon {
  if (!iconName) return FALLBACK_ICON;
  const resolvedIconName = iconName === "Mop" ? "BrushCleaning" : iconName;
  const Icon = (LucideIcons as unknown as Record<string, LucideIcon>)[resolvedIconName];
  return Icon ?? FALLBACK_ICON;
}

export default function JobPostFlow() {
  const { jobPostId, locationOnly } = useLocalSearchParams<{
    jobPostId?: string;
    locationOnly?: string;
  }>();
  const isLocationOnly = locationOnly === "true";
  const isEditing = Boolean(jobPostId);
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<JobDraft>(INITIAL_DRAFT);
  const [jobCoordinates, setJobCoordinates] = useState<GeocodedPoint | null>(null);
  const [locationPickerRegion, setLocationPickerRegion] = useState<{
    latitude: number;
    longitude: number;
    latitudeDelta: number;
    longitudeDelta: number;
  } | null>(null);
  const [locationPickerPoint, setLocationPickerPoint] = useState<GeocodedPoint | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [isLoadingSkills, setIsLoadingSkills] = useState(true);
  const [isLocatingAddress, setIsLocatingAddress] = useState(false);
  const [isLoadingProfileAddress, setIsLoadingProfileAddress] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [isLoadingEditPost, setIsLoadingEditPost] = useState(isEditing);
  const [editLoadError, setEditLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<"serviceType" | "startTime" | "payment" | null>(null);

  useEffect(() => {
    let isMounted = true;

    const loadSkills = async () => {
      try {
        const supabase = getSupabaseClient();
        const { data, error: skillsError } = await supabase
          .from("skills")
          .select("skill_id, skill_name, icon")
          .order("created_at", { ascending: true });

        if (skillsError) throw skillsError;
        if (isMounted) setSkills(data ?? []);
      } catch (loadError) {
        console.error("Failed to load skills for job posting:", loadError);
        if (isMounted) setSkills([]);
      } finally {
        if (isMounted) setIsLoadingSkills(false);
      }
    };

    loadSkills();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!jobPostId || isLoadingSkills) return;
    let isMounted = true;

    const loadJobPost = async () => {
      setIsLoadingEditPost(true);
      setEditLoadError(null);
      try {
        const supabase = getSupabaseClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("You must be signed in to edit a job post.");

        const { data, error: postError } = await supabase
          .from("job_posts")
          .select("hiring_option, job_title, job_trades, service_type, preferred_start_time, job_address, job_latitude, job_longitude, job_description, budget, payment_method, supporting_images_url")
          .eq("job_post_id", jobPostId)
          .eq("client_id", user.id)
          .maybeSingle();

        if (postError) throw postError;
        if (!data) throw new Error("This job post could not be found.");

        if (!isLocationOnly) {
          const { count, error: proposalError } = await supabase
            .from("job_proposals")
            .select("proposal_id", { count: "exact", head: true })
            .eq("job_post_id", jobPostId);

          if (proposalError) throw proposalError;
          if ((count ?? 0) > 0) {
            throw new Error("This job post can no longer be edited because it has proposals.");
          }
        }

        const savedPost = data as SavedJobPost;
        if (isLocationOnly && savedPost.service_type !== "Home service") {
          throw new Error("Only Home service jobs can have a map pin.");
        }
        if (!isMounted) return;
        setDraft({
          hiringOption: savedPost.hiring_option,
          skillIds: skills
            .filter((skill) => savedPost.job_trades?.includes(skill.skill_name))
            .map((skill) => skill.skill_id),
          title: savedPost.job_title,
          serviceType: savedPost.service_type,
          startTime: savedPost.preferred_start_time ?? "",
          address: savedPost.job_address ?? "",
          description: savedPost.job_description ?? "",
          supportingImageUris: savedPost.supporting_images_url ?? [],
          budget: savedPost.budget?.toString() ?? "",
          paymentMethod: savedPost.payment_method ?? [],
        });
        setJobCoordinates(
          savedPost.job_latitude !== null && savedPost.job_longitude !== null
            ? { latitude: savedPost.job_latitude, longitude: savedPost.job_longitude }
            : null
        );
        setStep(isLocationOnly ? 6 : 1);
      } catch (loadError) {
        console.error("Failed to load job post for editing:", loadError);
        if (isMounted) {
          setEditLoadError(loadError instanceof Error ? loadError.message : "Unable to load this job post for editing.");
        }
      } finally {
        if (isMounted) setIsLoadingEditPost(false);
      }
    };

    loadJobPost();
    return () => {
      isMounted = false;
    };
  }, [isLocationOnly, jobPostId, isLoadingSkills, skills]);

  const updateDraft = (patch: Partial<JobDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    if (patch.address !== undefined) setJobCoordinates(null);
    setError(null);
  };

  const toggleSkill = (skillId: string) => {
    updateDraft({
      skillIds: draft.skillIds.includes(skillId)
        ? draft.skillIds.filter((id) => id !== skillId)
        : [...draft.skillIds, skillId],
    });
  };

  const pickSupportingImage = async (slotIndex: number) => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError("Photo library permission is required to upload supporting images.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      allowsEditing: true,
    });

    if (!result.canceled && result.assets[0]) {
      const supportingImageUris = [...draft.supportingImageUris];
      supportingImageUris[slotIndex] = result.assets[0].uri;
      updateDraft({ supportingImageUris });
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
      updateDraft({ address });
      setJobCoordinates({
        latitude: currentLocation.coords.latitude,
        longitude: currentLocation.coords.longitude,
      });
    } catch (locationError) {
      console.error("Failed to get current address:", locationError);
      setError("Unable to get your address right now. Please enter it manually.");
    } finally {
      setIsLocatingAddress(false);
    }
  };

  const useProfileAddress = async () => {
    setIsLoadingProfileAddress(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) {
        setError("You must be signed in to use your profile address.");
        return;
      }

      const { data, error: profileError } = await supabase
        .from("users_table")
        .select("complete_address")
        .eq("id", userId)
        .maybeSingle();

      if (profileError) throw profileError;
      if (!data?.complete_address) {
        setError("No complete address is saved in your profile.");
        return;
      }
      updateDraft({ address: data.complete_address });
      setJobCoordinates(await geocodeAddress(data.complete_address));
    } catch (profileAddressError) {
      console.error("Failed to get profile address:", profileAddressError);
      setError("Unable to get your profile address right now. Please enter it manually.");
    } finally {
      setIsLoadingProfileAddress(false);
    }
  };

  const openLocationPicker = async () => {
    let initialPoint = jobCoordinates;
    if (!initialPoint && draft.address.trim()) {
      initialPoint = await geocodeAddress(draft.address);
    }

    if (!initialPoint) {
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (permission.granted) {
          const position =
            (await Location.getLastKnownPositionAsync({
              maxAge: 5 * 60 * 1000,
              requiredAccuracy: 1000,
            })) ??
            (await Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Balanced,
            }));
          initialPoint = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          };
        }
      } catch (locationError) {
        console.warn("Could not center the map picker on the device location:", locationError);
      }
    }

    const center = initialPoint ?? { latitude: 14.5995, longitude: 120.9842 };
    setLocationPickerPoint(center);
    setLocationPickerRegion({
      ...center,
      latitudeDelta: 0.01,
      longitudeDelta: 0.01,
    });
  };

  const confirmPickedLocation = () => {
    if (!locationPickerPoint) return;
    setJobCoordinates(locationPickerPoint);
    setLocationPickerRegion(null);
    setError(null);
  };

  const goBack = () => {
    if (step === 1) {
      router.back();
      return;
    }
    setStep((current) => current - 1);
  };

  const validateStep = () => {
    const budgetAmount = Number(draft.budget.trim());
    if (step === 1 && !draft.hiringOption) {
      setError("Select a hiring option to continue.");
      return false;
    }
    if (step === 2 && draft.skillIds.length === 0) {
      setError("Select at least one trade.");
      return false;
    }
    if (
      step === 3 &&
      (!draft.title.trim() || !draft.serviceType || !draft.startTime || (draft.serviceType === "Home service" && !draft.address.trim()) || !draft.description.trim() || !draft.budget.trim() || !Number.isFinite(budgetAmount) || budgetAmount <= 0 || draft.paymentMethod.length === 0)
    ) {
      setError("Complete all required fields to continue.");
      return false;
    }
    return true;
  };

  const continueFlow = async () => {
    if (!validateStep()) return;
    if (step < 4) {
      setStep((current) => current + 1);
      return;
    }

    setIsPosting(true);
    setError(null);
    const uploadedImagePaths: string[] = [];
    try {
      const supabase = getSupabaseClient();
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) throw new Error("You must be signed in to post a job.");

      if (isEditing && jobPostId && !isLocationOnly) {
        const { count, error: proposalError } = await supabase
          .from("job_proposals")
          .select("proposal_id", { count: "exact", head: true })
          .eq("job_post_id", jobPostId);
        if (proposalError) throw proposalError;
        if ((count ?? 0) > 0) {
          throw new Error("This job post can no longer be edited because it has proposals.");
        }
      }

      let resolvedCoordinates =
        draft.serviceType === "Home service" ? jobCoordinates : null;
      if (draft.serviceType === "Home service" && !resolvedCoordinates && draft.address.trim()) {
        resolvedCoordinates = await geocodeAddress(draft.address);
      }
      if (draft.serviceType === "Home service" && !resolvedCoordinates) {
        setError("Tap the pin beside the address to use your current location.");
        return;
      }

      if (isLocationOnly && isEditing && jobPostId) {
        if (!resolvedCoordinates) {
          setError("Choose the exact job location on the map before saving.");
          return;
        }
        const { data, error: locationError } = await supabase
          .from("job_posts")
          .update({
            job_latitude: resolvedCoordinates.latitude,
            job_longitude: resolvedCoordinates.longitude,
          })
          .eq("job_post_id", jobPostId)
          .eq("client_id", userId)
          .select("job_post_id")
          .maybeSingle();
        if (locationError) throw locationError;
        if (!data) throw new Error("This job location could not be updated.");
        router.back();
        return;
      }

      const selectedTradeNames = skills
        .filter((skill) => draft.skillIds.includes(skill.skill_id))
        .map((skill) => skill.skill_name);

      const supportingImageUrls: string[] = [];
      const imageTimestamp = Date.now();
      for (const [index, uri] of draft.supportingImageUris.filter(Boolean).entries()) {
        if (/^https?:\/\//i.test(uri)) {
          supportingImageUrls.push(uri);
          continue;
        }

        const extensionFromUri = uri.split("?")[0].split(".").pop()?.toLowerCase() ?? "jpg";
        const fileExtension = ["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(extensionFromUri)
          ? extensionFromUri
          : "jpg";
        const contentType = fileExtension === "jpg" || fileExtension === "jpeg"
          ? "image/jpeg"
          : `image/${fileExtension}`;
        const path = `${userId}/${imageTimestamp}-${index}.${fileExtension}`;
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) {
          bytes[byteIndex] = binary.charCodeAt(byteIndex);
        }

        const storage = supabase.storage.from(JOB_IMAGES_BUCKET);
        const { error: uploadError } = await storage.upload(path, bytes, { contentType });
        if (uploadError) throw uploadError;
        uploadedImagePaths.push(path);
        supportingImageUrls.push(storage.getPublicUrl(path).data.publicUrl);
      }

      const postValues = {
        hiring_option: draft.hiringOption,
        job_title: draft.title.trim(),
        job_trades: selectedTradeNames,
        service_type: draft.serviceType,
        job_address: draft.serviceType === "Home service" ? draft.address.trim() : null,
        job_latitude: resolvedCoordinates?.latitude ?? null,
        job_longitude: resolvedCoordinates?.longitude ?? null,
        preferred_start_time: draft.startTime,
        job_description: draft.description.trim(),
        budget: Number(draft.budget.trim()),
        payment_method: draft.paymentMethod,
        supporting_images_url: supportingImageUrls.length > 0 ? supportingImageUrls : null,
      };

      if (isEditing && jobPostId) {
        const updatePost = (values: typeof postValues) => supabase
          .from("job_posts")
          .update(values)
          .eq("job_post_id", jobPostId)
          .eq("client_id", userId)
          .select("job_post_id")
          .maybeSingle();
        let updateResult = await updatePost(postValues);
        if (updateResult.error?.code === "23502" && postValues.job_address === null) {
          updateResult = await updatePost({ ...postValues, job_address: "" });
        }
        if (updateResult.error) throw updateResult.error;
        if (!updateResult.data) throw new Error("This job post could not be updated.");
        router.back();
        return;
      } else {
        const insertValues = { ...postValues, client_id: userId, job_status: "open" };
        const { error: insertError } = await supabase.from("job_posts").insert(insertValues);
        if (insertError?.code === "23502" && insertValues.job_address === null) {
          const { error: retryError } = await supabase
            .from("job_posts")
            .insert({ ...insertValues, job_address: "" });
          if (retryError) throw retryError;
        } else if (insertError) {
          throw insertError;
        }
      }

      setStep(5);
    } catch (postError) {
      console.error(isEditing ? "Failed to update job post:" : "Failed to create job post:", postError);
      if (uploadedImagePaths.length > 0) {
        const { error: cleanupError } = await getSupabaseClient()
          .storage.from(JOB_IMAGES_BUCKET).remove(uploadedImagePaths);
        if (cleanupError) console.error("Failed to clean up job images:", cleanupError);
      }
      setError(isEditing ? "Unable to update your job right now. Please try again." : "Unable to post your job right now. Please try again.");
    } finally {
      setIsPosting(false);
    }
  };

  const selectedSkills = skills.filter((skill) => draft.skillIds.includes(skill.skill_id));
  const audienceLabel = draft.hiringOption === "contractor" ? "contractors" : "talents";
  const audienceSingular = draft.hiringOption === "contractor" ? "contractor" : "talent";

  if (isLoadingEditPost) {
    return (
      <View style={[styles.screen, styles.editState]}>
        <ActivityIndicator color={SLATE} />
      </View>
    );
  }

  if (editLoadError) {
    return (
      <View style={[styles.screen, styles.editState]}>
        <Text style={styles.title}>Unable to edit job post</Text>
        <Text style={styles.subtitle}>{editLoadError}</Text>
        <TouchableOpacity style={styles.returnButton} onPress={() => router.back()} activeOpacity={0.85}>
          <Text style={styles.returnText}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <View style={styles.statusBar} />
      <View style={styles.topBar}>
      </View>

      {step === 6 && (
        <View style={[styles.formContent, styles.locationOnlyContent]}>
          <Text style={styles.title}>Set the job map pin</Text>
          <Text style={styles.subtitle}>
            {draft.address || "This Home service job"}{"\n"}
            Set the exact work location here. This updates only the map pin, even if the job already has proposals.
          </Text>
          <TouchableOpacity
            style={styles.profileAddressButton}
            onPress={() => void openLocationPicker()}
            activeOpacity={0.8}
          >
            <MapPin size={16} color={SLATE} />
            <Text style={styles.useAddressText}>
              {jobCoordinates ? "Adjust location on map" : "Choose location on map"}
            </Text>
          </TouchableOpacity>
          <Text style={styles.locationPinStatus}>
            {jobCoordinates ? "A map pin is selected." : "No map pin is selected yet."}
          </Text>
          <FlowError message={error} styles={styles} />
          <FlowButtons
            onBack={() => router.back()}
            onNext={continueFlow}
            nextLabel="Save map pin"
            disabled={isPosting}
            styles={styles}
          />
        </View>
      )}

      {step === 1 && (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <Text style={styles.title}>Select a hiring option</Text>
          <View style={styles.optionList}>
            <HiringOptionCard
              title="Hire a Talent"
              subtitle="Task - Based"
              description="A simple job that can be completed quickly, usually by one worker."
              image={TALENT_ILLUSTRATION}
              selected={draft.hiringOption === "talent"}
              onPress={() => updateDraft({ hiringOption: "talent" })}
              styles={styles}
            />
            <HiringOptionCard
              title="Hire a Contractor"
              subtitle="Project - Based"
              description="A bigger job that may take several days and require a team or contractor."
              image={CONTRACTOR_ILLUSTRATION}
              selected={draft.hiringOption === "contractor"}
              onPress={() => updateDraft({ hiringOption: "contractor" })}
              styles={styles}
            />
          </View>
          <FlowError message={error} styles={styles} />
          <FlowButtons onBack={goBack} onNext={continueFlow} nextLabel="Continue" styles={styles} />
        </ScrollView>
      )}

      {step === 2 && (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <Text style={styles.title}>What kind of work do you need?</Text>
          <Text style={styles.subtitle}>Select all that apply</Text>
          {isLoadingSkills ? (
            <ActivityIndicator color={SLATE} style={styles.skillsLoading} />
          ) : skills.length === 0 ? (
            <Text style={styles.emptyText}>No trades are available yet.</Text>
          ) : (
            <View style={styles.skillGrid}>
              {skills.map((skill) => {
                const Icon = resolveIcon(skill.icon);
                const selected = draft.skillIds.includes(skill.skill_id);
                return (
                  <TouchableOpacity
                    key={skill.skill_id}
                    style={[styles.skillCard, selected && styles.skillCardSelected]}
                    activeOpacity={0.85}
                    onPress={() => toggleSkill(skill.skill_id)}
                  >
                    <Icon size={28} color={selected ? ORANGE : SLATE} />
                    <Text style={styles.skillLabel} numberOfLines={2}>{skill.skill_name}</Text>
                    {selected && (
                      <View style={styles.selectedCheck}>
                        <Check size={12} color="#FFFFFF" />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
          <FlowError message={error} styles={styles} />
          <FlowButtons onBack={goBack} onNext={continueFlow} nextLabel="Continue" styles={styles} />
        </ScrollView>
      )}

      {step === 3 && (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ScrollView contentContainerStyle={styles.formContent} showsVerticalScrollIndicator={false}>
            <Text style={styles.title}>{isEditing ? "Edit Job Post" : "Describe the Task"}</Text>
            <Field label="Job Title" value={draft.title} onChangeText={(title) => updateDraft({ title })} placeholder="e.g. Looking for an electrician to fix an outlet" styles={styles} />
            <DropdownField label="Service type" value={draft.serviceType} placeholder="Select service type" options={SERVICE_TYPES} open={openMenu === "serviceType"} onToggle={() => setOpenMenu(openMenu === "serviceType" ? null : "serviceType")} onSelect={(serviceType) => { updateDraft({ serviceType }); if (serviceType !== "Home service") setJobCoordinates(null); setOpenMenu(null); }} styles={styles} />
            <DropdownField label="Preferred Start Time" value={draft.startTime} placeholder="Select start time" options={START_TIMES} open={openMenu === "startTime"} onToggle={() => setOpenMenu(openMenu === "startTime" ? null : "startTime")} onSelect={(startTime) => { updateDraft({ startTime }); setOpenMenu(null); }} styles={styles} />
            {draft.serviceType === "Home service" && (
              <AddressField
                value={draft.address}
                onChangeText={(address) => updateDraft({ address })}
                onUseAddress={useMyAddress}
                onUseProfileAddress={useProfileAddress}
                isLoading={isLocatingAddress}
                isProfileAddressLoading={isLoadingProfileAddress}
                styles={styles}
              />
            )}
            <Field label="Job Description" value={draft.description} onChangeText={(description) => updateDraft({ description })} placeholder="Be as detailed as possible" multiline styles={styles} />
            <Field label="Budget" value={draft.budget} onChangeText={(budget) => updateDraft({ budget })} placeholder="₱" keyboardType="numeric" styles={styles} />
            <MultiSelectDropdownField
              label="Payment Method"
              values={draft.paymentMethod}
              placeholder="Select payment methods"
              options={PAYMENT_METHODS}
              open={openMenu === "payment"}
              onToggle={() => setOpenMenu(openMenu === "payment" ? null : "payment")}
              onToggleOption={(paymentMethod) => updateDraft({
                paymentMethod: draft.paymentMethod.includes(paymentMethod)
                  ? draft.paymentMethod.filter((method) => method !== paymentMethod)
                  : [...draft.paymentMethod, paymentMethod],
              })}
              styles={styles}
            />
            <View style={styles.imageSection}>
              <Text style={styles.fieldLabel}>Supporting Images</Text>
              <View style={styles.imageSlots}>
                {[1, 2, 3].map((slot) => (
                  <TouchableOpacity
                    key={slot}
                    style={styles.imageSlot}
                    onPress={() => pickSupportingImage(slot - 1)}
                    activeOpacity={0.8}
                  >
                    {draft.supportingImageUris[slot - 1] ? (
                      <Image source={{ uri: draft.supportingImageUris[slot - 1] }} style={styles.imagePreview} resizeMode="cover" />
                    ) : (
                      <ImagePlus size={20} color={TEXT_MUTED} />
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            <FlowError message={error} styles={styles} />
            <FlowButtons onBack={goBack} onNext={continueFlow} nextLabel="Continue" styles={styles} />
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      {step === 4 && (
        <ScrollView contentContainerStyle={styles.formContent} showsVerticalScrollIndicator={false}>
          <Text style={styles.title}>{isEditing ? "Review Changes" : "Review & Post"}</Text>
          <Text style={styles.subtitle}>Make sure you included everything the {audienceSingular} might need to know.</Text>
          <ReviewRow label="Hiring option" value={draft.hiringOption === "talent" ? "Hire a Talent" : "Hire a Contractor"} styles={styles} />
          <ReviewRow label="Trades needed" value={selectedSkills.map((skill) => skill.skill_name).join(", ")} styles={styles} />
          <ReviewRow label="Job title" value={draft.title} styles={styles} />
          <ReviewRow label="Service type" value={draft.serviceType} styles={styles} />
          <ReviewRow label="Preferred start time" value={draft.startTime} styles={styles} />
          {draft.serviceType === "Home service" && <ReviewRow label="Complete address" value={draft.address} styles={styles} />}
          <ReviewRow label="Job description" value={draft.description} styles={styles} />
          <ReviewRow label="Budget" value={`₱${draft.budget}`} styles={styles} />
          <ReviewRow label="Payment methods" value={draft.paymentMethod.join(", ")} styles={styles} />
          {draft.supportingImageUris.filter(Boolean).length > 0 && (
            <View style={styles.reviewImageSection}>
              <Text style={styles.reviewLabel}>Supporting images</Text>
              <View style={styles.reviewImageSlots}>
                {draft.supportingImageUris.filter(Boolean).map((uri) => (
                  <Image key={uri} source={{ uri }} style={styles.reviewImage} resizeMode="cover" />
                ))}
              </View>
            </View>
          )}
          <FlowError message={error} styles={styles} />
          <FlowButtons onBack={goBack} onNext={continueFlow} nextLabel={isPosting ? (isEditing ? "Saving..." : "Posting...") : (isEditing ? "Save Changes" : "Post")} disabled={isPosting} styles={styles} />
        </ScrollView>
      )}

      {step === 5 && (
        <ScrollView contentContainerStyle={styles.successContent} showsVerticalScrollIndicator={false}>
          <View style={styles.successCopy}>
            <Text style={styles.successTitle}>{isEditing ? "Job Post Updated" : "Job Posted!"}</Text>
            {isEditing ? (
              <Text style={styles.successText}>Your changes have been saved.</Text>
            ) : (
              <>
                <Text style={styles.successText}>Your post is live. We will notify you when a {audienceSingular} sends a proposal.</Text>
                <Text style={styles.successText}>Your post will be shown to {audienceLabel} who match:</Text>
                {selectedSkills.map((skill) => <Text key={skill.skill_id} style={styles.successBullet}>• {skill.skill_name}</Text>)}
                <Text style={styles.successText}>Consider these tips when hiring:</Text>
                <Text style={styles.successBullet}>• Choose your {audienceLabel} by comparing multiple proposals.</Text>
                <Text style={styles.successBullet}>• Chat with {audienceLabel} to further discuss your job.</Text>
                <Text style={styles.successBullet}>• Keep everything in the app so we can assist you when needed.</Text>
              </>
            )}
          </View>
          <TouchableOpacity style={styles.exploreButton} onPress={() => router.replace(isEditing ? "/client/job-posts" as never : "/client/hire" as never)} activeOpacity={0.85}>
            <Text style={styles.exploreButtonText}>{isEditing ? "Back to Job Posts" : "Explore GAWA"}</Text>
          </TouchableOpacity>
          <Image source={SUCCESS_ILLUSTRATION} style={styles.successIllustration} resizeMode="contain" />
        </ScrollView>
      )}

      <Modal
        visible={locationPickerRegion !== null}
        animationType="slide"
        onRequestClose={() => setLocationPickerRegion(null)}
      >
        <View style={styles.locationPicker}>
          <View style={styles.locationPickerHeader}>
            <Text style={styles.locationPickerTitle}>Set job location</Text>
            <Text style={styles.locationPickerHint}>
              Drag the pin or tap the map to mark the exact work location.
            </Text>
          </View>
          {locationPickerRegion && locationPickerPoint && (
            <MapView
              key={`${locationPickerRegion.latitude},${locationPickerRegion.longitude}`}
              style={styles.locationPickerMap}
              mapType="standard"
              initialRegion={locationPickerRegion}
              onPress={({ nativeEvent }) => setLocationPickerPoint(nativeEvent.coordinate)}
            >
              <Marker
                coordinate={locationPickerPoint}
                draggable
                onDragEnd={({ nativeEvent }) => setLocationPickerPoint(nativeEvent.coordinate)}
                title="Work location"
              />
            </MapView>
          )}
          <View style={styles.locationPickerActions}>
            <TouchableOpacity
              style={styles.locationPickerCancel}
              onPress={() => setLocationPickerRegion(null)}
              activeOpacity={0.8}
            >
              <Text style={styles.locationPickerCancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.locationPickerConfirm}
              onPress={confirmPickedLocation}
              activeOpacity={0.8}
              disabled={!locationPickerPoint}
            >
              <Text style={styles.locationPickerConfirmText}>Use this location</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

type SharedStyles = ReturnType<typeof createStyles>;

type OptionProps = {
  title: string;
  subtitle: string;
  description: string;
  image: number;
  selected: boolean;
  onPress: () => void;
  styles: SharedStyles;
};

function HiringOptionCard({ title, subtitle, description, image, selected, onPress, styles }: OptionProps) {
  return (
    <View style={styles.optionWrapper}>
      <View style={styles.optionCardShadow}>
        <TouchableOpacity style={[styles.optionCard, selected && styles.optionCardSelected]} onPress={onPress} activeOpacity={0.85}>
          <Image source={image} style={styles.optionImage} resizeMode="contain" />
          <Text style={styles.optionTitle}>{title}</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.optionSubtitle}>{subtitle}</Text>
      <Text style={styles.optionDescription}>{description}</Text>
    </View>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  multiline?: boolean;
  keyboardType?: TextInputProps["keyboardType"];
  styles: SharedStyles;
};

function Field({ label, value, onChangeText, placeholder, multiline, keyboardType, styles }: FieldProps) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}<Text style={styles.required}>*</Text></Text>
      <TextInput style={[styles.input, multiline && styles.textArea]} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#9CA2AF" multiline={multiline} keyboardType={keyboardType} />
    </View>
  );
}

function AddressField({
  value,
  onChangeText,
  onUseAddress,
  onUseProfileAddress,
  isLoading,
  isProfileAddressLoading,
  styles,
}: {
  value: string;
  onChangeText: (value: string) => void;
  onUseAddress: () => void;
  onUseProfileAddress: () => void;
  isLoading: boolean;
  isProfileAddressLoading: boolean;
  styles: SharedStyles;
}) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>Complete Address<Text style={styles.required}>*</Text></Text>
      <View style={styles.addressInput}>
        <TextInput
          style={styles.addressTextInput}
          value={value}
          onChangeText={onChangeText}
          placeholder="1234 Street, Barangay, Municipality"
          placeholderTextColor="#9CA2AF"
        />
        <TouchableOpacity
          style={styles.useAddressButton}
          onPress={onUseAddress}
          disabled={isLoading}
          activeOpacity={0.75}
        >
          {isLoading ? <ActivityIndicator size="small" color={SLATE} /> : <MapPin size={14} color={SLATE} />}
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        style={styles.profileAddressButton}
        onPress={onUseProfileAddress}
        disabled={isProfileAddressLoading}
        activeOpacity={0.75}
        accessibilityLabel="Use my profile address"
      >
        {isProfileAddressLoading ? <ActivityIndicator size="small" color={SLATE} /> : <House size={14} color={SLATE} />}
        <Text style={styles.useAddressText}>Use my profile address</Text>
      </TouchableOpacity>
    </View>
  );
}

type DropdownFieldProps = {
  label: string;
  value: string;
  placeholder: string;
  options: string[];
  open: boolean;
  onToggle: () => void;
  onSelect: (value: string) => void;
  styles: SharedStyles;
};

function DropdownField({ label, value, placeholder, options, open, onToggle, onSelect, styles }: DropdownFieldProps) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}<Text style={styles.required}>*</Text></Text>
      <TouchableOpacity style={[styles.input, styles.dropdown]} onPress={onToggle} activeOpacity={0.85}>
        <Text style={value ? styles.inputValue : styles.inputPlaceholder}>{value || placeholder}</Text>
        <ChevronDown size={18} color={TEXT_MUTED} />
      </TouchableOpacity>
      {open && <View style={styles.dropdownOptions}>{options.map((option: string) => <TouchableOpacity key={option} style={styles.dropdownOption} onPress={() => onSelect(option)}><Text style={styles.inputValue}>{option}</Text></TouchableOpacity>)}</View>}
    </View>
  );
}

function MultiSelectDropdownField({
  label,
  values,
  placeholder,
  options,
  open,
  onToggle,
  onToggleOption,
  styles,
}: {
  label: string;
  values: string[];
  placeholder: string;
  options: string[];
  open: boolean;
  onToggle: () => void;
  onToggleOption: (value: string) => void;
  styles: SharedStyles;
}) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}<Text style={styles.required}>*</Text></Text>
      <TouchableOpacity style={[styles.input, styles.dropdown]} onPress={onToggle} activeOpacity={0.85}>
        <Text style={values.length > 0 ? styles.inputValue : styles.inputPlaceholder} numberOfLines={1}>
          {values.length > 0 ? values.join(", ") : placeholder}
        </Text>
        <ChevronDown size={18} color={TEXT_MUTED} />
      </TouchableOpacity>
      {open && (
        <View style={styles.dropdownOptions}>
          {options.map((option) => {
            const selected = values.includes(option);
            return (
              <TouchableOpacity
                key={option}
                style={[styles.dropdownOption, selected && styles.dropdownOptionSelected]}
                onPress={() => onToggleOption(option)}
                activeOpacity={0.8}
              >
                <Text style={styles.inputValue}>{option}</Text>
                {selected && <Check size={16} color={ORANGE} />}
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}

function ReviewRow({ label, value, styles }: { label: string; value: string; styles: SharedStyles }) {
  return <View style={styles.reviewRow}><Text style={styles.reviewLabel}>{label}</Text><Text style={styles.reviewValue}>{value || "Not provided"}</Text></View>;
}

function FlowButtons({ onBack, onNext, nextLabel, disabled, styles }: { onBack: () => void; onNext: () => void; nextLabel: string; disabled?: boolean; styles: SharedStyles }) {
  return <View style={styles.flowButtons}><TouchableOpacity style={styles.returnButton} onPress={onBack} activeOpacity={0.85}><Text style={styles.returnText}>Return</Text></TouchableOpacity><TouchableOpacity style={[styles.continueButton, disabled && styles.buttonDisabled]} onPress={onNext} disabled={disabled} activeOpacity={0.85}><Text style={styles.continueText}>{nextLabel}</Text></TouchableOpacity></View>;
}

function FlowError({ message, styles }: { message: string | null; styles: SharedStyles }) {
  return message ? <Text style={styles.errorText}>{message}</Text> : null;
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(22 * scale);
  const cardRadius = Math.round(16 * scale);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    editState: { alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
    flex: { flex: 1 },
    statusBar: { height: Math.round(24 * scale), backgroundColor: NAVY },
    topBar: { height: Math.round(58 * scale), backgroundColor: NAVY, flexDirection: "row", alignItems: "center", paddingHorizontal: horizontalPad },
    backButton: { width: 30, alignItems: "flex-start" },
    topBarTitle: { flex: 1, color: "#FFFFFF", fontSize: Math.round(16 * scale), fontWeight: "700" },
    stepCount: { color: "#C9CEDA", fontSize: Math.round(12 * scale) },
    scrollContent: { paddingHorizontal: horizontalPad, paddingTop: Math.round(38 * scale), paddingBottom: Math.round(30 * scale) },
    formContent: { paddingHorizontal: horizontalPad, paddingTop: Math.round(28 * scale), paddingBottom: Math.round(36 * scale) },
    locationOnlyContent: { flex: 1 },
    title: { color: TEXT_DARK, fontSize: Math.round(17 * scale), fontWeight: "700", marginBottom: Math.round(16 * scale) },
    subtitle: { color: TEXT_MUTED, fontSize: Math.round(12 * scale), lineHeight: Math.round(17 * scale), marginBottom: Math.round(18 * scale) },
    optionList: { alignItems: "center", gap: Math.round(60 * scale), marginTop: Math.round(14 * scale) },
    optionWrapper: { alignItems: "center", width: Math.round(220 * scale) },
    optionCardShadow: { width: Math.round(140 * scale), height: Math.round(158 * scale), borderRadius: cardRadius, backgroundColor: "#FFFFFF", shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 7, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
    optionCard: { width: "100%", height: "100%", borderRadius: cardRadius, backgroundColor: "#FFFFFF", alignItems: "center", paddingTop: Math.round(14 * scale) },
    optionCardSelected: { borderWidth: 2, borderColor: ORANGE },
    optionImage: { width: Math.round(100 * scale), height: Math.round(105 * scale) },
    optionTitle: { color: TEXT_DARK, fontSize: Math.round(13 * scale), fontWeight: "700", marginTop: Math.round(3 * scale) },
    optionSubtitle: { color: SLATE, fontSize: Math.round(11 * scale), marginTop: Math.round(8 * scale) },
    optionDescription: { color: TEXT_MUTED, fontSize: Math.round(10 * scale), lineHeight: Math.round(13 * scale), textAlign: "center", marginTop: Math.round(5 * scale) },
    skillGrid: { flexDirection: "row", flexWrap: "wrap", gap: Math.round(12 * scale), marginTop: Math.round(12 * scale) },
    skillCard: { width: Math.round(105 * scale), height: Math.round(105 * scale), borderRadius: Math.round(14 * scale), backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", padding: Math.round(8 * scale), position: "relative", borderColor: BORDER, borderWidth: 1 },
    skillCardSelected: { borderWidth: 2, borderColor: ORANGE, backgroundColor: "#FFF7F3" },
    skillLabel: { color: TEXT_DARK, fontSize: Math.round(10 * scale), textAlign: "center", marginTop: Math.round(7 * scale) },
    selectedCheck: { position: "absolute", top: 6, right: 6, width: 18, height: 18, borderRadius: 9, backgroundColor: ORANGE, alignItems: "center", justifyContent: "center" },
    skillsLoading: { marginVertical: 44 },
    emptyText: { color: TEXT_MUTED, textAlign: "center", paddingVertical: 30 },
    fieldGroup: { marginTop: Math.round(20 * scale) },
    fieldLabel: { color: SLATE, fontSize: Math.round(11 * scale), fontWeight: "600", marginBottom: Math.round(6 * scale) },
    addressInput: { minHeight: Math.round(42 * scale), borderWidth: 1, borderColor: BORDER, borderRadius: 6, flexDirection: "row", alignItems: "center", backgroundColor: "#FFFFFF", overflow: "hidden" },
    addressTextInput: { flex: 1, minWidth: 0, paddingHorizontal: Math.round(12 * scale), color: TEXT_DARK, fontSize: Math.round(12 * scale) },
    useAddressButton: { minHeight: Math.round(40 * scale), paddingHorizontal: Math.round(10 * scale), borderLeftWidth: 1, borderLeftColor: "#EAEBEF", flexDirection: "row", alignItems: "center", gap: 4 },
    profileAddressButton: { minHeight: Math.round(38 * scale), marginTop: Math.round(8 * scale), borderWidth: 1, borderColor: BORDER, borderRadius: 6, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
    useAddressText: { color: SLATE, fontSize: Math.round(10 * scale), fontWeight: "600" },
    locationPicker: { flex: 1, backgroundColor: "#FFFFFF" },
    locationPickerHeader: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 16 },
    locationPickerTitle: { color: TEXT_DARK, fontSize: 20, fontWeight: "800" },
    locationPickerHint: { color: TEXT_MUTED, fontSize: 13, lineHeight: 19, marginTop: 6 },
    locationPickerMap: { flex: 1 },
    locationPickerActions: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 1, borderTopColor: "#EAEBEF" },
    locationPickerCancel: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER, borderRadius: 8 },
    locationPickerCancelText: { color: SLATE, fontSize: 13, fontWeight: "700" },
    locationPickerConfirm: { flex: 1.5, minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: NAVY },
    locationPickerConfirmText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
    locationPinStatus: { color: TEXT_MUTED, fontSize: 12, marginTop: 10 },
    required: { color: ORANGE },
    input: { minHeight: Math.round(42 * scale), borderWidth: 1, borderColor: BORDER, borderRadius: 6, paddingHorizontal: Math.round(12 * scale), color: TEXT_DARK, fontSize: Math.round(12 * scale), backgroundColor: "#FFFFFF" },
    inputValue: { color: TEXT_DARK, fontSize: Math.round(12 * scale) },
    inputPlaceholder: { color: "#9CA2AF", fontSize: Math.round(12 * scale) },
    textArea: { minHeight: Math.round(100 * scale), paddingTop: Math.round(12 * scale), textAlignVertical: "top" },
    dropdown: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    dropdownOptions: { borderWidth: 1, borderColor: BORDER, borderRadius: 6, backgroundColor: "#FFFFFF", marginTop: 4, overflow: "hidden", zIndex: 10 },
    dropdownOption: { paddingHorizontal: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: "#EAEBEF", flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    dropdownOptionSelected: { backgroundColor: "#FFF7F3" },
    imageSection: { marginTop: Math.round(16 * scale) },
    imageSlots: { flexDirection: "row", gap: Math.round(10 * scale) },
    imageSlot: { width: Math.round(100 * scale), height: Math.round(100 * scale), borderWidth: 1, borderColor: BORDER, borderRadius: 7, alignItems: "center", justifyContent: "center" },
    imagePreview: { width: "100%", height: "100%", borderRadius: 6 },
    flowButtons: { flexDirection: "row", gap: Math.round(12 * scale), marginTop: Math.round(50 * scale), marginBottom: Math.round(8 * scale) },
    returnButton: { flex: 1, minHeight: 42, borderWidth: 1, borderColor: SLATE, borderRadius: 7, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 },
    returnText: { color: SLATE, fontSize: Math.round(12 * scale), fontWeight: "600" },
    continueButton: { flex: 1.6, minHeight: 42, backgroundColor: ORANGE, borderRadius: 7, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 },
    continueText: { color: "#FFFFFF", fontSize: Math.round(12 * scale), fontWeight: "700" },
    buttonDisabled: { opacity: 0.6 },
    errorText: { color: "#C83E3E", fontSize: Math.round(12 * scale), marginTop: 12, textAlign: "center" },
    reviewRow: { marginTop: Math.round(17 * scale) },
    reviewLabel: { color: SLATE, fontSize: Math.round(10 * scale), marginBottom: 4 },
    reviewValue: { color: TEXT_DARK, fontSize: Math.round(13 * scale), lineHeight: Math.round(18 * scale), fontWeight: "600" },
    reviewImageSection: { marginTop: Math.round(17 * scale) },
    reviewImageSlots: { flexDirection: "row", flexWrap: "wrap", gap: Math.round(10 * scale) },
    reviewImage: { width: Math.round(100 * scale), height: Math.round(100 * scale), borderRadius: 7 },
    successContent: { flexGrow: 1, paddingHorizontal: horizontalPad, paddingTop: Math.round(94 * scale), alignItems: "center" },
    successCopy: { width: "100%" },
    successTitle: { color: TEXT_DARK, fontSize: Math.round(18 * scale), fontWeight: "700", textAlign: "center", marginBottom: 10 },
    successText: { color: TEXT_MUTED, fontSize: Math.round(11 * scale), lineHeight: Math.round(16 * scale), marginTop: 8 },
    successBullet: { color: TEXT_MUTED, fontSize: Math.round(11 * scale), lineHeight: Math.round(27 * scale), marginTop: 4 },
    exploreButton: { width: "100%", backgroundColor: ORANGE, borderRadius: 7, minHeight: 46, alignItems: "center", justifyContent: "center", marginTop: Math.round(30 * scale) },
    exploreButtonText: { color: "#FFFFFF", fontSize: Math.round(13 * scale), fontWeight: "700" },
    successIllustration: { width: "100%", height: Math.round(190 * scale), marginTop: Math.round(24 * scale) },
  });
}
