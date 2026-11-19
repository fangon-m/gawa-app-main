import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { router, useLocalSearchParams } from "expo-router";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  ImagePlus,
  MapPin,
  Star,
  Trash2,
  UserRound,
  X,
} from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import { geocodeAddress } from "../../lib/geocoding";
import { notifyInteraction } from "../../lib/notifications";
import { getSupabaseClient } from "../../lib/supabase";
import { ReportIssueButton } from "../ReportIssue";
import AppHeader from "../client/AppHeader";
import BottomNav from "../client/BottomNav";

type Coordinates = { latitude: number; longitude: number };
type RouteResponse = {
  code: string;
  routes?: {
    geometry?: {
      coordinates?: [number, number][];
    };
  }[];
};
type Assignment = {
  assignment_id: string;
  job_post_id: string;
  client_id: string;
  job_title: string;
  job_address: string | null;
  job_latitude: number | null;
  job_longitude: number | null;
  preferred_start_time: string | null;
  status: "active" | "completed" | "cancelled";
  created_at: string;
  worker_cancelled_at: string | null;
  check_in_at: string | null;
  agreed_price: number | string;
  price_type: string;
  client_check_in_confirmed_at: string | null;
  payment_requested_at: string | null;
  payment_sent_at: string | null;
  payment_method_used: string | null;
  payment_confirmed_at: string | null;
  payment_request_images_url: string[] | null;
  proposal_id: string;
  proposal_milestones?: string[] | null;
};
type PaymentRequest = {
  request_id: string;
  period_key: string;
  milestone_index: number | null;
  amount: number | string;
  status: "requested" | "sent" | "confirmed";
  payment_sent_at: string | null;
  payment_confirmed_at: string | null;
  payment_method_used: string | null;
  payment_request_images_url: string[] | null;
};

function deduplicatePaymentRequests(
  requests: PaymentRequest[],
): PaymentRequest[] {
  return Array.from(
    new Map(requests.map((request) => [request.request_id, request])).values(),
  );
}

function upsertPaymentRequest(
  requests: PaymentRequest[],
  updatedRequest: PaymentRequest,
): PaymentRequest[] {
  return [
    updatedRequest,
    ...deduplicatePaymentRequests(requests).filter(
      (request) => request.request_id !== updatedRequest.request_id,
    ),
  ];
}

type ClientProfile = {
  first_name: string | null;
  last_name: string | null;
  profile_image_url: string | null;
  phone: string | null;
  email: string | null;
};

const CHECK_IN_RADIUS_METERS = 100;

function distanceInMeters(from: Coordinates, to: Coordinates): number {
  const radians = (degrees: number) => degrees * (Math.PI / 180);
  const latitudeDifference = radians(to.latitude - from.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  const haversine =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(longitudeDifference / 2) ** 2;
  return (
    6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
  );
}

async function locateWorkAddress(address: string): Promise<Coordinates | null> {
  const location = await geocodeAddress(address);
  if (location || Platform.OS !== "ios") return location;

  await new Promise((resolve) => setTimeout(resolve, 1000));
  return geocodeAddress(address);
}

function formatPreferredStart(value: string | null): string {
  if (!value) return "Not provided";
  const normalized = value.toLowerCase();
  if (normalized.includes("24")) return "Today";
  if (normalized.includes("3 days")) return "Within 3 days";
  return value;
}

function formatPriceType(priceType: string | null | undefined): string {
  const labels: Record<string, string> = {
    per_day: "per day",
    per_week: "per week",
    per_month: "per month",
    per_milestone: "per milestone",
    per_project: "per project",
    per_task: "per task",
  };
  return labels[priceType ?? ""] ?? "per task";
}

function getPreferredStartDeadline(
  preferredStart: string | null,
  hiredAt: string,
): number | null {
  const normalized = preferredStart?.toLowerCase() ?? "";
  const hiredTimestamp = new Date(hiredAt).getTime();
  if (!Number.isFinite(hiredTimestamp)) return null;
  if (normalized.includes("24")) return hiredTimestamp + 24 * 60 * 60 * 1000;
  if (normalized.includes("3 days"))
    return hiredTimestamp + 3 * 24 * 60 * 60 * 1000;
  if (normalized.includes("week"))
    return hiredTimestamp + 7 * 24 * 60 * 60 * 1000;
  const explicitDate = new Date(preferredStart ?? "").getTime();
  return Number.isFinite(explicitDate) ? explicitDate : null;
}

function getCurrentPaymentPeriodKey(
  priceType: string,
  milestoneIndex: number,
): string {
  const now = new Date();
  if (priceType === "per_milestone") return `milestone:${milestoneIndex}`;
  if (priceType === "per_day") return `day:${now.toISOString().slice(0, 10)}`;
  if (priceType === "per_week") {
    const monday = new Date(
      now.getTime() - ((now.getUTCDay() + 6) % 7) * 86400000,
    );
    return `week:${monday.toISOString().slice(0, 10)}`;
  }
  if (priceType === "per_month")
    return `month:${now.toISOString().slice(0, 7)}-01`;
  return "job";
}

export default function JobAssignmentDetailScreen() {
  const { assignmentId, workerRole } = useLocalSearchParams<{
    assignmentId: string;
    workerRole?: "talent" | "contractor";
  }>();
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const assignmentRef = useRef(assignment);
  assignmentRef.current = assignment;
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);
  const [previewCompletionImage, setPreviewCompletionImage] = useState<
    string | null
  >(null);
  const [workerLocation, setWorkerLocation] = useState<Coordinates | null>(
    null,
  );
  const [workerProfileLocation, setWorkerProfileLocation] =
    useState<Coordinates | null>(null);
  const [workLocation, setWorkLocation] = useState<Coordinates | null>(null);
  const [roadRoute, setRoadRoute] = useState<Coordinates[]>([]);
  const [distance, setDistance] = useState<number | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mapLocationError, setMapLocationError] = useState<string | null>(null);
  const [isCancelModalVisible, setIsCancelModalVisible] = useState(false);
  const [isArchiveModalVisible, setIsArchiveModalVisible] = useState(false);
  const [isArchivingCompletedJob, setIsArchivingCompletedJob] = useState(false);
  const [isCheckInModalVisible, setIsCheckInModalVisible] = useState(false);
  const [checkInWasOnTime, setCheckInWasOnTime] = useState(false);
  const [isPaymentModalVisible, setIsPaymentModalVisible] = useState(false);
  const [selectedMilestoneIndex, setSelectedMilestoneIndex] = useState(0);
  const [isMilestoneDropdownOpen, setIsMilestoneDropdownOpen] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState("");
  const [paymentImages, setPaymentImages] = useState<string[]>([]);
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false);
  const [isPaymentConfirmationVisible, setIsPaymentConfirmationVisible] =
    useState(false);
  const [feedbackModal, setFeedbackModal] = useState<{
    title: string;
    message: string;
    showIllustration?: boolean;
    illustration?: "all" | "worker";
    accent?: "orange";
  } | null>(null);
  const [isRatingModalVisible, setIsRatingModalVisible] = useState(false);
  const [clientRating, setClientRating] = useState(0);
  const [ratingMessage, setRatingMessage] = useState("");
  const [ratingImages, setRatingImages] = useState<string[]>([]);
  const [isRatingSubmitting, setIsRatingSubmitting] = useState(false);
  const [hasRatedClient, setHasRatedClient] = useState<boolean | null>(null);
  const [clientProfile, setClientProfile] = useState<ClientProfile | null>(
    null,
  );
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [isProgressExpanded, setIsProgressExpanded] = useState(false);
  const [isClientProfileExpanded, setIsClientProfileExpanded] = useState(false);

  const loadAssignment = useCallback(async () => {
    if (!assignmentId) return;
    setIsLoading(true);
    setHasRatedClient(null);
    setAssignment(null);
    setWorkerLocation(null);
    setErrorMessage(null);
    setRoadRoute([]);
    setRouteError(null);
    setWorkerProfileLocation(null);
    setWorkLocation(null);
    setMapLocationError(null);
    setDistance(null);
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase
        .from("job_assignments")
        .select(
          "assignment_id, job_post_id, proposal_id, client_id, job_title, job_address, job_latitude, job_longitude, preferred_start_time, status, created_at, worker_cancelled_at, check_in_at, check_in_latitude, check_in_longitude, agreed_price, price_type, client_check_in_confirmed_at, payment_requested_at, payment_method_used, payment_sent_at, payment_confirmed_at, payment_request_images_url",
        )
        .eq("assignment_id", assignmentId)
        .single();
      if (error) throw error;
      if (!data) throw new Error("Job assignment not found.");
      if (data.status === "cancelled") {
        setAssignment(data as Assignment);
        return;
      }
      setAssignment(data as Assignment);
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("You must be signed in to view this job.");
      const { data: reviewData, error: reviewError } = await supabase
        .from("reviews")
        .select("review_id")
        .eq("reviewer_id", user.id)
        .eq("reviewee_id", data.client_id)
        .eq("assignment_id", data.assignment_id)
        .limit(1)
        .maybeSingle();
      if (reviewError?.message.toLowerCase().includes("assignment_id")) {
        console.warn(
          "Job review tracking is unavailable. Apply supabase/migrations/20261110000001_track_job_assignment_reviews.sql to check ratings per job.",
        );
        setHasRatedClient(false);
      } else {
        if (reviewError) throw reviewError;
        if (reviewData) {
          setHasRatedClient(true);
        } else {
          setHasRatedClient(false);
        }
      }
      let currentLocation: Coordinates | null = null;
      try {
        if (Platform.OS === "web") {
          throw new Error("Job location maps are available in the mobile app.");
        }
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) {
          throw new Error(
            "Location permission is needed to view the check-in map.",
          );
        }
        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        currentLocation = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        setWorkerLocation(currentLocation);
      } catch (locationError) {
        setMapLocationError(
          locationError instanceof Error
            ? locationError.message
            : "Could not access your current location.",
        );
      }

      const { data: proposalData, error: proposalError } = await supabase
        .from("job_proposals")
        .select("proposal_milestones")
        .eq("proposal_id", data.proposal_id)
        .maybeSingle();
      if (proposalError) throw proposalError;
      const { data: paymentRequestData, error: paymentRequestError } =
        await supabase
          .from("job_payment_requests")
          .select(
            "request_id, period_key, milestone_index, amount, status, payment_sent_at, payment_confirmed_at, payment_method_used, payment_request_images_url",
          )
          .eq("assignment_id", assignmentId)
          .order("payment_requested_at", { ascending: false });
      if (paymentRequestError) throw paymentRequestError;
      const loadedPaymentRequests = deduplicatePaymentRequests(
        (paymentRequestData ?? []) as PaymentRequest[],
      );
      setPaymentRequests(loadedPaymentRequests);
      const loadedMilestones = Array.isArray(proposalData?.proposal_milestones)
        ? proposalData.proposal_milestones.filter(
            (milestone): milestone is string => typeof milestone === "string",
          )
        : [];
      if (data.price_type === "per_milestone") {
        const nextMilestoneIndex = loadedMilestones.findIndex(
          (_, index) =>
            !loadedPaymentRequests.some(
              (request) =>
                request.milestone_index === index &&
                request.status === "confirmed",
            ),
        );
        setSelectedMilestoneIndex(
          nextMilestoneIndex === -1 ? 0 : nextMilestoneIndex,
        );
      }
      setAssignment({
        ...(data as Assignment),
        proposal_milestones:
          loadedMilestones.length > 0 ? loadedMilestones : null,
      });
      setIsMapExpanded(!data.check_in_at);

      let storedLocation =
        Number.isFinite(data.job_latitude) &&
        Number.isFinite(data.job_longitude)
          ? { latitude: data.job_latitude, longitude: data.job_longitude }
          : null;
      let jobPostAddress: string | null = null;

      if (!storedLocation && data.job_post_id) {
        const { data: jobPostLocation, error: jobPostLocationError } =
          await supabase
            .from("job_posts")
            .select("job_address, job_latitude, job_longitude")
            .eq("job_post_id", data.job_post_id)
            .maybeSingle();
        if (jobPostLocationError) {
          console.warn(
            "Could not load saved job-post coordinates:",
            jobPostLocationError,
          );
        } else if (jobPostLocation) {
          jobPostAddress = jobPostLocation.job_address?.trim() || null;
          if (
            Number.isFinite(jobPostLocation.job_latitude) &&
            Number.isFinite(jobPostLocation.job_longitude)
          ) {
            storedLocation = {
              latitude: jobPostLocation.job_latitude!,
              longitude: jobPostLocation.job_longitude!,
            };
          }
        }
      }

      let destination = storedLocation;
      if (!destination && data.job_address?.trim()) {
        destination = await locateWorkAddress(data.job_address);
      }
      if (
        !destination &&
        jobPostAddress &&
        jobPostAddress !== data.job_address?.trim()
      ) {
        destination = await locateWorkAddress(jobPostAddress);
      }
      if (destination) {
        setWorkLocation(destination);
        if (currentLocation) {
          setDistance(distanceInMeters(currentLocation, destination));

          void (async () => {
            try {
              const routeResponse = await fetch(
                `https://router.project-osrm.org/route/v1/driving/${currentLocation.longitude},${currentLocation.latitude};${destination.longitude},${destination.latitude}?overview=full&geometries=geojson`,
              );
              if (!routeResponse.ok) {
                throw new Error(
                  `Road route request failed with status ${routeResponse.status}.`,
                );
              }
              const routeData = (await routeResponse.json()) as RouteResponse;
              const routeCoordinates =
                routeData.routes?.[0]?.geometry?.coordinates;
              if (
                routeData.code !== "Ok" ||
                !routeCoordinates ||
                routeCoordinates.length < 2
              ) {
                throw new Error(
                  "No driving route was found between these locations.",
                );
              }
              setRoadRoute(
                routeCoordinates.map(([longitude, latitude]) => ({
                  latitude,
                  longitude,
                })),
              );
              setRouteError(null);
            } catch (error) {
              console.error("Failed to load road route:", error);
              setRouteError(
                error instanceof Error
                  ? error.message
                  : "Could not load the road route.",
              );
            }
          })();
        }
      } else {
        setMapLocationError(
          data.job_address?.trim()
            ? "Could not locate the saved job address."
            : "No work address or map location is saved.",
        );
      }

      const [{ data: profileData }, { data: workerProfileData }] =
        await Promise.all([
          supabase
            .from("users_table")
            .select("first_name, last_name, profile_image_url, phone, email")
            .eq("id", data.client_id)
            .maybeSingle(),
          supabase
            .from("users_table")
            .select(
              "complete_address, barangay, municipality, province, region",
            )
            .eq("id", user.id)
            .maybeSingle(),
        ]);
      setClientProfile(profileData as ClientProfile | null);
      const workerProfileAddress =
        workerProfileData?.complete_address?.trim() ||
        [
          workerProfileData?.barangay,
          workerProfileData?.municipality,
          workerProfileData?.province,
          workerProfileData?.region,
        ]
          .filter(Boolean)
          .join(", ");
      if (workerProfileAddress) {
        void geocodeAddress(workerProfileAddress)
          .then((workerProfileGeocode) => {
            if (workerProfileGeocode) {
              setWorkerProfileLocation({
                latitude: workerProfileGeocode.latitude,
                longitude: workerProfileGeocode.longitude,
              });
            }
          })
          .catch((geocodeError) => {
            console.warn(
              "Could not locate the worker profile address:",
              geocodeError,
            );
          });
      }
    } catch (error) {
      console.error("Failed to load job assignment detail:", error);
      setErrorMessage(
        error instanceof Error ? error.message : "Could not load this job.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [assignmentId]);

  useEffect(() => {
    void loadAssignment();
  }, [loadAssignment]);

  useEffect(() => {
    if (!assignment?.assignment_id) return;
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel(`job-payment-requests-${assignment.assignment_id}-${Date.now()}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "job_assignments",
          filter: `assignment_id=eq.${assignment.assignment_id}`,
        },
        (payload) => {
          const updatedAssignment = payload.new as Partial<Assignment>;
          setAssignment((current) =>
            current
              ? {
                  ...current,
                  status: updatedAssignment.status ?? current.status,
                  worker_cancelled_at:
                    updatedAssignment.worker_cancelled_at ??
                    current.worker_cancelled_at,
                  check_in_at:
                    updatedAssignment.check_in_at ?? current.check_in_at,
                  client_check_in_confirmed_at:
                    updatedAssignment.client_check_in_confirmed_at ??
                    current.client_check_in_confirmed_at,
                  payment_requested_at:
                    updatedAssignment.payment_requested_at ??
                    current.payment_requested_at,
                  payment_sent_at:
                    updatedAssignment.payment_sent_at ??
                    current.payment_sent_at,
                  payment_method_used:
                    updatedAssignment.payment_method_used ??
                    current.payment_method_used,
                  payment_confirmed_at:
                    updatedAssignment.payment_confirmed_at ??
                    current.payment_confirmed_at,
                }
              : current,
          );
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "job_payment_requests",
          filter: `assignment_id=eq.${assignment.assignment_id}`,
        },
        (payload) => {
          if (payload.eventType === "DELETE") return;
          const updatedRequest = payload.new as PaymentRequest;
          if (!updatedRequest.request_id) return;
          setPaymentRequests((current) =>
            upsertPaymentRequest(current, updatedRequest),
          );

          if (updatedRequest.status === "confirmed") {
            const currentAssignment = assignmentRef.current;
            if (!currentAssignment) return;
            const isFinalMilestone =
              currentAssignment.price_type === "per_milestone" &&
              updatedRequest.milestone_index ===
                (currentAssignment.proposal_milestones?.length ?? 0) - 1;
            const completesAssignment =
              isFinalMilestone ||
              currentAssignment.price_type === "per_task" ||
              currentAssignment.price_type === "per_project";
            setAssignment((current) =>
              current
                ? {
                    ...current,
                    payment_confirmed_at: completesAssignment
                      ? (updatedRequest.payment_confirmed_at ??
                        new Date().toISOString())
                      : current.payment_confirmed_at,
                    status: completesAssignment ? "completed" : current.status,
                  }
                : current,
            );

            if (
              currentAssignment.price_type === "per_milestone" &&
              updatedRequest.milestone_index !== null &&
              !isFinalMilestone
            ) {
              const nextMilestoneIndex = updatedRequest.milestone_index + 1;
              setSelectedMilestoneIndex((current) =>
                Math.max(current, nextMilestoneIndex),
              );
            }
          }
        },
      )
      .subscribe((status, error) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error(
            "Job payment updates subscription failed:",
            error ?? status,
          );
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [assignment?.assignment_id]);

  const checkIn = async () => {
    if (!assignment || distance === null || distance > CHECK_IN_RADIUS_METERS)
      return;
    setIsSubmitting(true);
    try {
      const { error } = await getSupabaseClient().rpc("check_in_to_job", {
        p_assignment_id: assignment.assignment_id,
        p_latitude: workerLocation?.latitude,
        p_longitude: workerLocation?.longitude,
      });
      if (error) throw error;
      await notifyInteraction({
        entity: "job_assignment",
        entityId: assignment.assignment_id,
        event: "worker_checked_in",
      });
      const preferredDate = getPreferredStartDeadline(
        assignment.preferred_start_time,
        assignment.created_at,
      );
      setCheckInWasOnTime(
        preferredDate === null || Date.now() <= preferredDate,
      );
      setAssignment({ ...assignment, check_in_at: new Date().toISOString() });
      setIsCheckInModalVisible(true);
    } catch (error) {
      console.error("Failed to check in to job:", error);
      setFeedbackModal({
        title: "Could not check in",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const choosePaymentImages = async () => {
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ["Take Photo", "Choose from Library", "Cancel"],
          cancelButtonIndex: 2,
        },
        (buttonIndex) => {
          if (buttonIndex === 0) void takePaymentPhoto();
          if (buttonIndex === 1) void choosePaymentImageFromLibrary();
        },
      );
      return;
    }
    await choosePaymentImageFromLibrary();
  };

  const addPaymentImage = (uri: string) => {
    setPaymentImages((current) =>
      current.length < 5 ? [...current, uri] : current,
    );
  };

  const chooseRatingImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setFeedbackModal({
        title: "Photo library permission needed",
        message: "Allow photo library access to choose a supporting image.",
      });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      allowsEditing: true,
    });
    if (!result.canceled && result.assets[0]) {
      setRatingImages((current) =>
        current.length < 5 ? [...current, result.assets[0].uri] : current,
      );
    }
  };

  const submitClientRating = async () => {
    if (!assignment || clientRating <= 0) return;
    setIsRatingSubmitting(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("You must be signed in to rate this client.");
      const imageUrls: string[] = [];
      for (const [index, uri] of ratingImages.entries()) {
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1)
          bytes[byteIndex] = binary.charCodeAt(byteIndex);
        const path = `${user.id}/${assignment.assignment_id}/rating-${Date.now()}-${index}.jpg`;
        const { error: uploadError } = await supabase.storage
          .from("job-supporting-images")
          .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
        if (uploadError) throw uploadError;
        imageUrls.push(
          supabase.storage.from("job-supporting-images").getPublicUrl(path).data
            .publicUrl,
        );
      }
      const reviewPayload = {
        reviewer_id: user.id,
        reviewee_id: assignment.client_id,
        rating: clientRating,
        comment: ratingMessage.trim() || null,
      };
      let { error } = await supabase.from("reviews").insert({
        ...reviewPayload,
        assignment_id: assignment.assignment_id,
        supporting_images_url: imageUrls,
      });
      if (error?.message.toLowerCase().includes("supporting_images_url")) {
        console.warn(
          "Review image storage is unavailable; submitting the rating without images.",
        );
        ({ error } = await supabase.from("reviews").insert({
          ...reviewPayload,
          assignment_id: assignment.assignment_id,
        }));
      }
      if (error?.message.toLowerCase().includes("assignment_id")) {
        throw new Error(
          "Job review tracking is unavailable. Apply supabase/migrations/20261110000001_track_job_assignment_reviews.sql, then try again.",
        );
      }
      if (error) throw error;
      setHasRatedClient(true);
      setIsRatingModalVisible(false);
      await notifyInteraction({
        entity: "job_assignment",
        entityId: assignment.assignment_id,
        event: "job_review_received",
      });
      setFeedbackModal({
        title: "Client rated",
        message: "Thank you for sharing your feedback.",
        showIllustration: true,
        illustration: "all",
        accent: "orange",
      });
    } catch (error) {
      console.error("Failed to submit client rating:", error);
      setFeedbackModal({
        title: "Could not submit rating",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsRatingSubmitting(false);
    }
  };

  const takePaymentPhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setFeedbackModal({
        title: "Camera permission needed",
        message: "Allow camera access to take a supporting photo.",
      });
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      allowsEditing: true,
    });
    if (!result.canceled && result.assets[0])
      addPaymentImage(result.assets[0].uri);
  };

  const choosePaymentImageFromLibrary = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setFeedbackModal({
        title: "Photo library permission needed",
        message: "Allow photo library access to choose a supporting image.",
      });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      allowsEditing: true,
    });
    if (!result.canceled && result.assets[0])
      addPaymentImage(result.assets[0].uri);
  };

  const requestPayment = async () => {
    if (!assignment || paymentImages.length === 0) return;
    setIsPaymentSubmitting(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("You must be signed in to request payment.");
      const imageUrls: string[] = [];
      for (const [index, uri] of paymentImages.entries()) {
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) {
          bytes[byteIndex] = binary.charCodeAt(byteIndex);
        }
        const path = `${user.id}/${assignment.assignment_id}/${Date.now()}-${index}.jpg`;
        const { error: uploadError } = await supabase.storage
          .from("job-supporting-images")
          .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
        if (uploadError) throw uploadError;
        imageUrls.push(
          supabase.storage.from("job-supporting-images").getPublicUrl(path).data
            .publicUrl,
        );
      }
      const { data: requestId, error } = await supabase.rpc(
        "request_job_payment_for_period",
        {
          p_assignment_id: assignment.assignment_id,
          p_milestone_index:
            assignment.price_type === "per_milestone"
              ? selectedMilestoneIndex
              : null,
          p_message: paymentMessage,
          p_images_url: imageUrls,
        },
      );
      if (error) throw error;
      await notifyInteraction({
        entity: "job_assignment",
        entityId: assignment.assignment_id,
        event: "worker_requested_payment",
      });
      setPaymentRequests((current) =>
        upsertPaymentRequest(current, {
          request_id: requestId as string,
          period_key: getCurrentPaymentPeriodKey(
            assignment.price_type,
            selectedMilestoneIndex,
          ),
          milestone_index:
            assignment.price_type === "per_milestone"
              ? selectedMilestoneIndex
              : null,
          amount: assignment.agreed_price,
          status: "requested",
          payment_sent_at: null,
          payment_confirmed_at: null,
          payment_method_used: null,
          payment_request_images_url: imageUrls,
        }),
      );
      setAssignment({
        ...assignment,
        payment_requested_at: new Date().toISOString(),
      });
      setIsPaymentModalVisible(false);
      setFeedbackModal({
        title: "Payment Requested",
        message:
          "The client has been notified. You will be notified when the payment is processed.",
        showIllustration: true,
      });
    } catch (error) {
      console.error("Failed to request job payment:", error);
      setFeedbackModal({
        title: "Could not request payment",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsPaymentSubmitting(false);
    }
  };

  const cancelJob = () => {
    if (!assignment) return;
    setIsCancelModalVisible(true);
  };

  const archiveCompletedJob = async () => {
    if (
      !assignment ||
      (assignment.status !== "completed" && assignment.status !== "cancelled")
    ) return;
    setIsArchivingCompletedJob(true);
    try {
      const { error } = await getSupabaseClient().rpc(
        "hide_completed_worker_job",
        { p_assignment_id: assignment.assignment_id },
      );
      if (error) throw error;
      setIsArchiveModalVisible(false);
      router.back();
    } catch (error) {
      console.error("Failed to remove worker job:", error);
      setFeedbackModal({
        title: "Could not remove job",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsArchivingCompletedJob(false);
    }
  };

  const confirmPayment = async () => {
    if (
      !assignment ||
      !selectedPaymentRequest ||
      selectedPaymentRequest.status !== "sent"
    )
      return;
    setIsPaymentSubmitting(true);
    try {
      const { error } = await getSupabaseClient().rpc(
        "confirm_job_payment_request",
        {
          p_request_id: selectedPaymentRequest.request_id,
        },
      );
      if (error) throw error;
      await notifyInteraction({
        entity: "job_assignment",
        entityId: assignment.assignment_id,
        event: "worker_confirmed_payment",
      });
      const confirmedAt = new Date().toISOString();
      setPaymentRequests((current) =>
        deduplicatePaymentRequests(current).map((request) =>
          request.request_id === selectedPaymentRequest.request_id
            ? {
                ...request,
                status: "confirmed",
                payment_confirmed_at: confirmedAt,
              }
            : request,
        ),
      );
      const isFinalPayment =
        assignment.price_type === "per_task" ||
        assignment.price_type === "per_project" ||
        (assignment.price_type === "per_milestone" &&
          selectedPaymentRequest.milestone_index === milestones.length - 1);
      if (
        assignment.price_type === "per_milestone" &&
        selectedPaymentRequest.milestone_index !== null
      ) {
        const nextMilestoneIndex = selectedPaymentRequest.milestone_index + 1;
        if (nextMilestoneIndex < milestones.length)
          setSelectedMilestoneIndex(nextMilestoneIndex);
      }
      setAssignment({
        ...assignment,
        payment_confirmed_at: isFinalPayment
          ? confirmedAt
          : assignment.payment_confirmed_at,
        status: isFinalPayment ? "completed" : assignment.status,
      });
      setIsPaymentConfirmationVisible(false);
      setFeedbackModal({
        title: "Payment Confirmed",
        message: "You have received the agreed amount.",
        accent: "orange",
      });
    } catch (error) {
      console.error("Failed to confirm job payment:", error);
      setFeedbackModal({
        title: "Could not confirm payment",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsPaymentSubmitting(false);
    }
  };

  const setPerDayJobAsFinished = async () => {
    if (!assignment || assignment.price_type !== "per_day" || isSubmitting)
      return;
    setIsSubmitting(true);
    try {
      const { error } = await getSupabaseClient().rpc(
        "finish_per_day_job_assignment",
        {
          p_assignment_id: assignment.assignment_id,
        },
      );
      if (error) throw error;
      setAssignment((current) =>
        current ? { ...current, status: "completed" } : current,
      );
      setFeedbackModal({
        title: "Job marked as finished",
        message: "This job is now complete.",
        accent: "orange",
      });
    } catch (error) {
      console.error("Failed to finish per-day job:", error);
      setFeedbackModal({
        title: "Could not finish job",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmCancelJob = async () => {
    if (!assignment) return;
    setIsSubmitting(true);
    try {
      const { error } = await getSupabaseClient().rpc("cancel_job_assignment", {
        p_assignment_id: assignment.assignment_id,
      });
      if (error) throw error;
      await notifyInteraction({
        entity: "job_assignment",
        entityId: assignment.assignment_id,
        event: "worker_cancelled_job",
      });
      setAssignment({
        ...assignment,
        status: "cancelled",
        worker_cancelled_at: new Date().toISOString(),
      });
      setIsCancelModalVisible(false);
    } catch (error) {
      console.error("Failed to cancel job:", error);
      setFeedbackModal({
        title: "Could not cancel job",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const canCheckIn =
    assignment?.status === "active" &&
    !assignment.check_in_at &&
    distance !== null &&
    distance <= CHECK_IN_RADIUS_METERS;
  const hasCheckedIn = Boolean(assignment?.check_in_at);
  const isCancelled = assignment?.status === "cancelled";
  const isWorkerCancelled =
    isCancelled && Boolean(assignment?.worker_cancelled_at);
  const milestones =
    assignment?.price_type === "per_milestone"
      ? (assignment.proposal_milestones ?? [])
      : [];
  const currentPeriodKey = assignment
    ? getCurrentPaymentPeriodKey(assignment.price_type, selectedMilestoneIndex)
    : "job";
  const selectedPaymentRequest =
    paymentRequests.find(
      (request) => request.period_key === currentPeriodKey,
    ) ?? null;
  const latestConfirmedPayment =
    paymentRequests.find((request) => request.status === "confirmed") ?? null;
  const hasConfirmedPerDayPayment =
    assignment?.price_type === "per_day" && Boolean(latestConfirmedPayment);
  const hasPendingPaymentRequest = paymentRequests.some(
    (request) => request.status === "requested" || request.status === "sent",
  );
  const milestonePaymentStatus =
    selectedPaymentRequest?.status === "confirmed"
      ? "Paid"
      : selectedPaymentRequest?.status === "sent"
        ? "Payment Sent"
        : selectedPaymentRequest?.status === "requested"
          ? "Payment Requested"
          : "Pending";
  const canRequestPayment = Boolean(
    assignment?.status === "active" &&
    assignment?.check_in_at &&
    assignment.client_check_in_confirmed_at &&
    !selectedPaymentRequest,
  );
  const isFinished = assignment?.status === "completed";
  const completionProofs = paymentRequests
    .map((request) => ({
      request,
      images: (request.payment_request_images_url ?? []).filter(
        (url) => typeof url === "string" && url.trim().length > 0,
      ),
    }))
    .filter((proof) => proof.images.length > 0);
  const legacyCompletionImages =
    completionProofs.length === 0
      ? (assignment?.payment_request_images_url ?? []).filter(
          (url) => typeof url === "string" && url.trim().length > 0,
        )
      : [];
  const isFinalMilestone =
    milestones.length > 0 && selectedMilestoneIndex === milestones.length - 1;
  const completionMessage =
    assignment?.price_type === "per_task" || isFinalMilestone
      ? "By requesting payment, you confirm that you finished the job."
      : "By requesting payment, you confirm that you made progress on the job.";

  return (
    <View style={styles.root}>
      <AppHeader />
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
          activeOpacity={0.8}
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={18} color="#1A1A1A" />
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>
          Job Details
        </Text>
        {(isFinished || isCancelled) && (
          <TouchableOpacity
            style={styles.removeCompletedButton}
            onPress={() => setIsArchiveModalVisible(true)}
            disabled={isArchivingCompletedJob}
            accessibilityRole="button"
            accessibilityLabel={isCancelled ? "Remove cancelled job" : "Archive finished job"}
          >
            {isArchivingCompletedJob ? (
              <ActivityIndicator size="small" color="#B06D6D" />
            ) : (
              <Trash2 size={15} color="#B06D6D" />
            )}
          </TouchableOpacity>
        )}
        {(hasCheckedIn || isCancelled) && assignment && (
          <ReportIssueButton
            targetType="job_match"
            targetId={assignment.assignment_id}
            targetTitle={assignment.job_title}
            reportTitle="Report Job Match"
            compact
          />
        )}
      </View>
      {isLoading && !assignment ? (
        <View style={styles.state}>
          <ActivityIndicator color="#2D6CDF" size="large" />
          <Text style={styles.stateText}>Loading job location...</Text>
        </View>
      ) : !assignment && errorMessage ? (
        <View style={styles.state}>
          <MapPin size={28} color="#2D6CDF" />
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : assignment ? (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {!!errorMessage && (
            <Text style={styles.errorText}>{errorMessage}</Text>
          )}
          <Text style={styles.jobTitle}>{assignment.job_title}</Text>
          <Text style={styles.startDate}>
            {isCancelled
              ? "Job Status: Cancelled"
              : hasCheckedIn
                ? `Job Status: ${isFinished ? "Finished" : "Active"}`
                : `Preferred Start: ${formatPreferredStart(assignment.preferred_start_time)}`}
          </Text>
          {isCancelled && (
            <View style={styles.cancelledNotice}>
              <Text style={styles.cancelledTitle}>
                {isWorkerCancelled
                  ? "You have cancelled this job."
                  : "This job match has been cancelled."}
              </Text>
              {isWorkerCancelled && (
                <Text style={styles.cancelledMessage}>
                  This will affect your credibility. The penalty increases by 5
                  points per cancellation: 5 for the first, 10 for the second,
                  15 for the third, 20 for the fourth and the following.
                </Text>
              )}
            </View>
          )}
          {isFinished &&
            (completionProofs.length > 0 ||
              legacyCompletionImages.length > 0) && (
              <View style={styles.completionProofCard}>
                <Text style={styles.completionProofTitle}>Job Completion</Text>
                {completionProofs.map(({ request, images }) => (
                  <View
                    key={request.request_id}
                    style={styles.completionProofGroup}
                  >
                    {request.milestone_index !== null && (
                      <Text style={styles.progressItem}>
                        {`Milestone ${request.milestone_index + 1}`}
                      </Text>
                    )}
                    <View style={styles.completionProofImages}>
                      {images.map((imageUrl, index) => (
                        <TouchableOpacity
                          key={`${request.request_id}-${index}`}
                          onPress={() => setPreviewCompletionImage(imageUrl)}
                          accessibilityLabel="View completion photo"
                        >
                          <Image
                            source={{ uri: imageUrl }}
                            style={styles.completionProofImage}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                ))}
                {legacyCompletionImages.length > 0 && (
                  <View style={styles.completionProofImages}>
                    {legacyCompletionImages.map((imageUrl, index) => (
                      <TouchableOpacity
                        key={`legacy-completion-${index}`}
                        onPress={() => setPreviewCompletionImage(imageUrl)}
                        accessibilityLabel="View completion photo"
                      >
                        <Image
                          source={{ uri: imageUrl }}
                          style={styles.completionProofImage}
                          resizeMode="cover"
                        />
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            )}
          {!isCancelled && (
            <View style={styles.mapCard}>
              <TouchableOpacity
                style={styles.sectionHeader}
                onPress={() => setIsMapExpanded((expanded) => !expanded)}
              >
                <View style={styles.sectionHeaderCopy}>
                  <MapPin size={16} color="#E87B3E" />
                  <Text style={styles.sectionTitle}>Map and Location</Text>
                </View>
                {isMapExpanded ? (
                  <ChevronUp size={18} color="#3F4C6B" />
                ) : (
                  <ChevronDown size={18} color="#3F4C6B" />
                )}
              </TouchableOpacity>
              {isMapExpanded && (
                <>
                  {workLocation && workerLocation ? (
                    <MapView
                      style={styles.map}
                      initialRegion={{
                        latitude:
                          (workerLocation.latitude + workLocation.latitude) / 2,
                        longitude:
                          (workerLocation.longitude + workLocation.longitude) /
                          2,
                        latitudeDelta: Math.max(
                          Math.abs(
                            workerLocation.latitude - workLocation.latitude,
                          ) * 2.2,
                          0.01,
                        ),
                        longitudeDelta: Math.max(
                          Math.abs(
                            workerLocation.longitude - workLocation.longitude,
                          ) * 2.2,
                          0.01,
                        ),
                      }}
                      showsUserLocation
                    >
                      {workerProfileLocation && (
                        <Marker
                          coordinate={workerProfileLocation}
                          title="Worker's profile address"
                          pinColor="#2D6CDF"
                        />
                      )}
                      <Marker
                        coordinate={workLocation}
                        title="Work address"
                        pinColor="#E87B3E"
                      />
                      {roadRoute.length > 1 && (
                        <Polyline
                          coordinates={roadRoute}
                          strokeColor="#3F4C6B"
                          strokeWidth={4}
                        />
                      )}
                    </MapView>
                  ) : (
                    <View style={[styles.map, styles.mapLocationFallback]}>
                      <MapPin size={24} color="#E87B3E" />
                      <Text style={styles.routeError}>
                        {mapLocationError ??
                          "The work location could not be placed on the map."}
                      </Text>
                    </View>
                  )}
                  <View style={styles.locationRow}>
                    <MapPin size={16} color="#E87B3E" />
                    <View style={styles.locationCopy}>
                      <Text style={styles.address}>
                        {assignment.job_address || "No work address provided"}
                      </Text>
                      {!!workLocation && !!mapLocationError && (
                        <Text style={styles.routeError}>
                          {mapLocationError}
                        </Text>
                      )}
                      {!!routeError && (
                        <Text style={styles.routeError}>
                          Road route unavailable: {routeError}
                        </Text>
                      )}
                      {!routeError && roadRoute.length > 1 && (
                        <Text style={styles.routeHint}>
                          Driving route to work address
                        </Text>
                      )}
                    </View>
                  </View>
                </>
              )}
            </View>
          )}
          {!isCancelled && !hasCheckedIn && (
            <TouchableOpacity
              style={[
                styles.checkInButton,
                !canCheckIn && styles.disabledButton,
              ]}
              disabled={!canCheckIn || isSubmitting}
              onPress={() => {
                void checkIn();
              }}
            >
              <Check size={18} color="#FFFFFF" />
              <Text style={styles.primaryButtonText}>Check in</Text>
            </TouchableOpacity>
          )}
          {!isCancelled && hasCheckedIn && (
            <>
              <View style={styles.infoCard}>
                <TouchableOpacity
                  style={styles.sectionHeader}
                  onPress={() => setIsProgressExpanded((expanded) => !expanded)}
                >
                  <View style={styles.sectionHeaderCopy}>
                    <ClipboardList size={16} color="#E87B3E" />
                    <Text style={styles.sectionTitle}>Job Progress</Text>
                  </View>
                  {isProgressExpanded ? (
                    <ChevronUp size={18} color="#3F4C6B" />
                  ) : (
                    <ChevronDown size={18} color="#3F4C6B" />
                  )}
                </TouchableOpacity>
                {isProgressExpanded && (
                  <View style={styles.sectionBody}>
                    <Text style={styles.progressItem}>
                      Checked in:{" "}
                      {assignment.check_in_at
                        ? new Date(assignment.check_in_at).toLocaleString()
                        : "Not yet"}
                    </Text>
                    <Text style={styles.progressItem}>
                      Payment requested:{" "}
                      {assignment.payment_requested_at
                        ? new Date(
                            assignment.payment_requested_at,
                          ).toLocaleString()
                        : "Not yet"}
                    </Text>
                    {assignment.price_type === "per_day" &&
                    latestConfirmedPayment ? (
                      <Text style={styles.progressItem}>
                        Payment received:{" "}
                        {latestConfirmedPayment.payment_method_used ||
                          "Payment"}{" "}
                        · ₱
                        {Number(latestConfirmedPayment.amount).toLocaleString(
                          "en-PH",
                          { minimumFractionDigits: 2 },
                        )}{" "}
                        ·{" "}
                        {latestConfirmedPayment.payment_confirmed_at
                          ? new Date(
                              latestConfirmedPayment.payment_confirmed_at,
                            ).toLocaleString()
                          : "Confirmed"}
                      </Text>
                    ) : (
                      <Text style={styles.progressItem}>
                        Payment confirmed:{" "}
                        {assignment.payment_confirmed_at
                          ? new Date(
                              assignment.payment_confirmed_at,
                            ).toLocaleString()
                          : "Not yet"}
                      </Text>
                    )}
                    <Text style={styles.progressItem}>
                      Job completion:{" "}
                      {assignment.status === "completed"
                        ? "Finished"
                        : "Not yet"}
                    </Text>
                    {milestones.length > 0 && (
                      <View style={styles.milestoneProgress}>
                        <Text style={styles.progressItem}>Milestones</Text>
                        <View style={styles.milestoneDropdown}>
                          <TouchableOpacity
                            style={styles.milestoneDropdownButton}
                            activeOpacity={0.8}
                            onPress={() =>
                              setIsMilestoneDropdownOpen((open) => !open)
                            }
                          >
                            <Text
                              style={styles.milestoneProgressName}
                              numberOfLines={2}
                            >
                              {`Milestone ${selectedMilestoneIndex + 1}: ${milestones[selectedMilestoneIndex]}`}
                            </Text>
                            {isMilestoneDropdownOpen ? (
                              <ChevronUp size={16} color="#3F4C6B" />
                            ) : (
                              <ChevronDown size={16} color="#3F4C6B" />
                            )}
                          </TouchableOpacity>
                          {isMilestoneDropdownOpen && (
                            <View style={styles.milestoneDropdownOptions}>
                              {milestones.map((milestone, index) => (
                                <TouchableOpacity
                                  key={`${assignment.assignment_id}-milestone-option-${index}`}
                                  style={styles.milestoneDropdownOption}
                                  activeOpacity={0.8}
                                  onPress={() => {
                                    setSelectedMilestoneIndex(index);
                                    setIsMilestoneDropdownOpen(false);
                                  }}
                                >
                                  <Text
                                    style={styles.milestoneProgressName}
                                    numberOfLines={2}
                                  >
                                    {`Milestone ${index + 1}: ${milestone}`}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}
                        </View>
                        <View style={styles.milestoneProgressRow}>
                          <Text style={styles.milestoneProgressStatusLabel}>
                            Progress
                          </Text>
                          <Text
                            style={[
                              styles.milestoneProgressStatus,
                              milestonePaymentStatus === "Payment Requested" &&
                                styles.paymentRequestedStatus,
                              milestonePaymentStatus === "Paid" &&
                                styles.paidStatus,
                            ]}
                          >
                            {milestonePaymentStatus}
                          </Text>
                        </View>
                        <Text style={styles.milestonePaymentAmount}>
                          Payment: ₱
                          {Number(assignment.agreed_price).toLocaleString(
                            "en-PH",
                            {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            },
                          )}
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </View>
              <View style={styles.infoCard}>
                <TouchableOpacity
                  style={styles.sectionHeader}
                  onPress={() =>
                    setIsClientProfileExpanded((expanded) => !expanded)
                  }
                >
                  <View style={styles.sectionHeaderCopy}>
                    <UserRound size={16} color="#E87B3E" />
                    <Text style={styles.sectionTitle}>Client Profile</Text>
                  </View>
                  {isClientProfileExpanded ? (
                    <ChevronUp size={18} color="#3F4C6B" />
                  ) : (
                    <ChevronDown size={18} color="#3F4C6B" />
                  )}
                </TouchableOpacity>
                {isClientProfileExpanded && (
                  <View style={styles.sectionBody}>
                    <View style={styles.clientProfileRow}>
                      {clientProfile?.profile_image_url ? (
                        <Image
                          source={{ uri: clientProfile.profile_image_url }}
                          style={styles.clientAvatar}
                        />
                      ) : (
                        <View style={styles.clientAvatarPlaceholder}>
                          <Text style={styles.clientAvatarText}>C</Text>
                        </View>
                      )}
                      <View style={styles.clientDetails}>
                        <Text style={styles.clientName}>
                          {[clientProfile?.first_name, clientProfile?.last_name]
                            .filter(Boolean)
                            .join(" ") || "Client"}
                        </Text>
                        {!!clientProfile?.phone && (
                          <Text style={styles.clientContact}>
                            Phone: {clientProfile.phone}
                          </Text>
                        )}
                        {!!clientProfile?.email && (
                          <Text style={styles.clientContact}>
                            Email: {clientProfile.email}
                          </Text>
                        )}
                      </View>
                    </View>
                  </View>
                )}
              </View>
            </>
          )}
          {isFinished && hasRatedClient === false && (
            <TouchableOpacity
              style={[styles.checkInButton, styles.requestPaymentButton]}
              onPress={() => setIsRatingModalVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Rate client"
            >
              <Text style={styles.primaryButtonText}>Rate Client</Text>
            </TouchableOpacity>
          )}
          {!isCancelled &&
          !isFinished &&
          hasCheckedIn &&
          selectedPaymentRequest?.status === "sent" ? (
            <>
              {selectedPaymentRequest.payment_method_used
                ?.trim()
                .toLowerCase() === "cash" && (
                <Text style={styles.cashPaymentNote}>
                  The client is paying in cash. Please confirm once you have
                  received the payment.
                </Text>
              )}
              <TouchableOpacity
                style={[styles.checkInButton, styles.requestPaymentButton]}
                disabled={isPaymentSubmitting}
                onPress={() => setIsPaymentConfirmationVisible(true)}
              >
                <Text style={styles.primaryButtonText}>Confirm Payment</Text>
              </TouchableOpacity>
            </>
          ) : !isCancelled &&
            !isFinished &&
            hasCheckedIn &&
            !selectedPaymentRequest ? (
            <>
              {!assignment.client_check_in_confirmed_at && (
                <Text style={styles.paymentWaitingNote}>
                  Waiting for client to confirm your check-in
                </Text>
              )}
              <TouchableOpacity
                style={[
                  styles.checkInButton,
                  styles.requestPaymentButton,
                  !canRequestPayment && styles.disabledButton,
                ]}
                disabled={!canRequestPayment || isSubmitting}
                onPress={() => setIsPaymentModalVisible(true)}
              >
                <Text style={styles.primaryButtonText}>Request Payment</Text>
              </TouchableOpacity>
            </>
          ) : !isCancelled &&
            !isFinished &&
            hasCheckedIn &&
            selectedPaymentRequest?.status === "requested" ? (
            <TouchableOpacity
              style={[
                styles.checkInButton,
                styles.requestPaymentButton,
                styles.disabledButton,
              ]}
              disabled
            >
              <Text style={styles.primaryButtonText}>Awaiting payment</Text>
            </TouchableOpacity>
          ) : !isCancelled &&
            hasCheckedIn &&
            assignment.price_type === "per_day" &&
            !isFinished ? (
            <>
              {latestConfirmedPayment && (
                <Text style={styles.paymentWaitingNote}>
                  Payment received:{" "}
                  {latestConfirmedPayment.payment_method_used || "Payment"} · ₱
                  {Number(latestConfirmedPayment.amount).toLocaleString(
                    "en-PH",
                    { minimumFractionDigits: 2 },
                  )}
                </Text>
              )}
              <TouchableOpacity
                style={[
                  styles.checkInButton,
                  styles.requestPaymentButton,
                  !canRequestPayment && styles.disabledButton,
                ]}
                disabled={!canRequestPayment || isSubmitting}
                onPress={() => setIsPaymentModalVisible(true)}
              >
                <Text style={styles.primaryButtonText}>Request Payment</Text>
              </TouchableOpacity>
              {hasConfirmedPerDayPayment && !hasPendingPaymentRequest && (
                <TouchableOpacity
                  style={[styles.checkInButton, styles.finishJobButton]}
                  disabled={isSubmitting}
                  onPress={() => void setPerDayJobAsFinished()}
                >
                  {isSubmitting && (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  )}
                  <Text style={styles.primaryButtonText}>Set as Finished</Text>
                </TouchableOpacity>
              )}
            </>
          ) : null}
          {!isCancelled && !hasCheckedIn ? (
            <TouchableOpacity
              style={styles.cancelButton}
              disabled={isSubmitting || assignment.status !== "active"}
              onPress={cancelJob}
            >
              <X size={18} color="#343434" />
              <Text style={styles.cancelText}>Cancel Job</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      ) : null}
      <Modal
        visible={isPaymentConfirmationVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsPaymentConfirmationVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.paymentModal}>
            <Text style={styles.modalTitle}>Processing Payment</Text>
            <Text style={styles.modalMessage}>
              The client is sending your payment. Please confirm once you
              receive it.
            </Text>
            <Text style={styles.paymentLabel}>Job Title</Text>
            <Text style={styles.paymentDetail}>{assignment?.job_title}</Text>
            <Text style={styles.paymentLabel}>Agreed Price</Text>
            <Text style={styles.paymentDetail}>
              ₱
              {Number(assignment?.agreed_price ?? 0).toLocaleString("en-PH", {
                minimumFractionDigits: 2,
              })}{" "}
              {formatPriceType(assignment?.price_type)}
            </Text>
            <Text style={styles.paymentLabel}>Received Payment</Text>
            <Text style={styles.paymentDetail}>
              ₱
              {Number(
                selectedPaymentRequest?.amount ?? assignment?.agreed_price ?? 0,
              ).toLocaleString("en-PH", { minimumFractionDigits: 2 })}
            </Text>
            <Text style={styles.paymentLabel}>Payment Method</Text>
            <Text style={styles.paymentDetail}>
              {selectedPaymentRequest?.payment_method_used ||
                assignment?.payment_method_used ||
                "Not specified"}
            </Text>
            <View style={styles.paymentConfirmationActions}>
              <TouchableOpacity
                style={styles.paymentConfirmationPrimaryButton}
                disabled={isPaymentSubmitting}
                onPress={() => {
                  void confirmPayment();
                }}
              >
                {isPaymentSubmitting && (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                )}
                <Text style={styles.modalPrimaryText}>Confirm Payment</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.paymentConfirmationSecondaryButton}
                onPress={() => setIsPaymentConfirmationVisible(false)}
              >
                <Text style={styles.modalSecondaryText}>Not Now</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={Boolean(feedbackModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setFeedbackModal(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.feedbackModal}>
            {feedbackModal?.showIllustration && (
              <Image
                source={
                  feedbackModal.illustration === "all"
                    ? require("../../assets/images/roles/all.png")
                    : workerRole === "contractor"
                      ? require("../../assets/images/roles/contractor.png")
                      : require("../../assets/images/roles/talent.png")
                }
                style={styles.feedbackIllustration}
                resizeMode="contain"
              />
            )}
            <Text style={styles.modalTitle}>{feedbackModal?.title}</Text>
            <Text style={styles.modalMessage}>{feedbackModal?.message}</Text>
            <TouchableOpacity
              style={[
                styles.modalPrimaryButton,
                styles.feedbackPrimaryButton,
                feedbackModal?.showIllustration && styles.paymentFeedbackButton,
                feedbackModal?.accent === "orange" &&
                  styles.paymentFeedbackButton,
              ]}
              onPress={() => setFeedbackModal(null)}
            >
              <Text style={styles.modalPrimaryText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isRatingModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isRatingSubmitting) setIsRatingModalVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.paymentModal}>
            <Text style={styles.modalTitle}>Rate Client</Text>
            <Text style={styles.modalMessage}>
              Your feedback helps build trust on GAWA.
            </Text>
            <Text style={styles.paymentLabel}>
              Rating <Text style={styles.requiredAsterisk}>*</Text>
            </Text>
            <View style={styles.ratingStars}>
              {Array.from({ length: 5 }, (_, index) => (
                <TouchableOpacity
                  key={index}
                  style={styles.ratingStarButton}
                  onPress={() => setClientRating(index + 1)}
                  accessibilityLabel={`Rate ${index + 1} out of 5`}
                >
                  <Star
                    size={32 * scale}
                    color={index < clientRating ? "#E87B3E" : "#D8DBE3"}
                    fill={index < clientRating ? "#E87B3E" : "#F1F2F5"}
                  />
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.ratingHint}>Tap to rate</Text>
            <Text style={styles.ratingValue}>
              {clientRating > 0 ? `${clientRating}/5` : "0/5"}
            </Text>
            <TextInput
              style={styles.paymentInput}
              placeholder="Message (optional)"
              placeholderTextColor="#8A94A6"
              value={ratingMessage}
              onChangeText={setRatingMessage}
              multiline
            />
            <View style={styles.imageSlots}>
              {Array.from({ length: 3 }, (_, index) => (
                <TouchableOpacity
                  key={index}
                  style={styles.imageSlot}
                  onPress={() => {
                    void chooseRatingImage();
                  }}
                >
                  {ratingImages[index] ? (
                    <Image
                      source={{ uri: ratingImages[index] }}
                      style={styles.imagePreview}
                      resizeMode="cover"
                    />
                  ) : (
                    <ImagePlus size={22} color="#7A7F8C" />
                  )}
                </TouchableOpacity>
              ))}
            </View>
            {ratingImages.length < 5 && (
              <TouchableOpacity
                style={styles.addMoreImagesButton}
                onPress={() => {
                  void chooseRatingImage();
                }}
              >
                <ImagePlus size={16} color="#E87B3E" />
                <Text style={styles.addMoreImagesText}>
                  Add supporting images (optional)
                </Text>
              </TouchableOpacity>
            )}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalSecondaryButton}
                disabled={isRatingSubmitting}
                onPress={() => setIsRatingModalVisible(false)}
              >
                <Text style={styles.modalSecondaryText}>Not now</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.paymentPrimaryButton}
                disabled={isRatingSubmitting || clientRating <= 0}
                onPress={() => {
                  void submitClientRating();
                }}
              >
                {isRatingSubmitting && (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                )}
                <Text style={styles.modalPrimaryText}>
                  {isRatingSubmitting ? "Submitting..." : "Submit Rating"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isPaymentModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsPaymentModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.paymentModal}>
            <Text style={styles.modalTitle}>Job Completion</Text>
            <Text style={styles.modalMessage}>{completionMessage}</Text>
            {milestones.length > 0 && (
              <>
                <View style={styles.paymentDetailGroup}>
                  <Text style={styles.paymentLabel}>Milestone</Text>
                  <Text style={styles.paymentDetail}>
                    {`Milestone ${selectedMilestoneIndex + 1}: ${milestones[selectedMilestoneIndex]}`}
                  </Text>
                </View>
                <View style={styles.paymentDetailGroup}>
                  <Text style={styles.paymentLabel}>Milestone Payment</Text>
                  <Text style={styles.paymentAmount}>
                    ₱
                    {Number(assignment?.agreed_price ?? 0).toLocaleString(
                      "en-PH",
                      {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      },
                    )}
                  </Text>
                </View>
              </>
            )}
            <View style={styles.paymentDetailGroup}>
              <Text style={styles.paymentLabel}>Agreed Price</Text>
              <Text style={styles.paymentAmount}>
                ₱
                {Number(assignment?.agreed_price ?? 0).toLocaleString("en-PH", {
                  minimumFractionDigits: 2,
                })}{" "}
                {formatPriceType(assignment?.price_type)}
              </Text>
            </View>
            <Text style={styles.paymentLabel}>
              Supporting Images <Text style={styles.requiredAsterisk}>*</Text>
            </Text>
            <View style={styles.imageSlots}>
              {Array.from({ length: 3 }, (_, index) => (
                <TouchableOpacity
                  key={index}
                  style={styles.imageSlot}
                  activeOpacity={0.8}
                  disabled={paymentImages.length >= 5 && !paymentImages[index]}
                  onPress={() => {
                    void choosePaymentImages();
                  }}
                >
                  {paymentImages[index] ? (
                    <Image
                      source={{ uri: paymentImages[index] }}
                      style={styles.imagePreview}
                      resizeMode="cover"
                    />
                  ) : (
                    <ImagePlus size={22} color="#7A7F8C" />
                  )}
                </TouchableOpacity>
              ))}
            </View>
            {paymentImages.length < 5 && (
              <TouchableOpacity
                style={styles.addMoreImagesButton}
                onPress={() => {
                  void choosePaymentImages();
                }}
              >
                <ImagePlus size={16} color="#E87B3E" />
                <Text style={styles.addMoreImagesText}>Add more images</Text>
              </TouchableOpacity>
            )}
            <TextInput
              style={styles.paymentInput}
              placeholder="Message"
              placeholderTextColor="#8A94A6"
              value={paymentMessage}
              onChangeText={setPaymentMessage}
              multiline
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalSecondaryButton}
                disabled={isPaymentSubmitting}
                onPress={() => setIsPaymentModalVisible(false)}
              >
                <Text style={styles.modalSecondaryText}>Not Now</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.paymentPrimaryButton}
                disabled={isPaymentSubmitting || paymentImages.length === 0}
                onPress={() => {
                  void requestPayment();
                }}
              >
                {isPaymentSubmitting && (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                )}
                <Text style={styles.modalPrimaryText}>
                  {isPaymentSubmitting ? "Sending..." : "Request Payment"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isCheckInModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCheckInModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.confirmationModal}>
            <Image
              source={
                workerRole === "contractor"
                  ? require("../../assets/images/roles/contractor.png")
                  : require("../../assets/images/roles/talent.png")
              }
              style={styles.checkInIllustration}
              resizeMode="contain"
            />
            <Text style={styles.modalTitle}>
              {checkInWasOnTime
                ? "Check-in confirmed"
                : "Check-in recorded late"}
            </Text>
            <Text style={styles.modalMessage}>
              {checkInWasOnTime
                ? "You are on time. This will increase your credibility score."
                : "You checked in after the preferred start date, which may affect your credibility score."}
            </Text>
            <TouchableOpacity
              style={styles.checkInDoneButton}
              onPress={() => setIsCheckInModalVisible(false)}
            >
              <Text style={styles.modalPrimaryText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isCancelModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSubmitting) setIsCancelModalVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.cancelModal}>
            <Text style={styles.modalTitle}>Cancel this job?</Text>
            <Text style={styles.modalMessage}>
              The client will be notified that you are no longer taking this
              job.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalSecondaryButton}
                disabled={isSubmitting}
                onPress={() => setIsCancelModalVisible(false)}
              >
                <Text style={styles.modalSecondaryText}>Keep Job</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalPrimaryButton}
                disabled={isSubmitting}
                onPress={() => {
                  void confirmCancelJob();
                }}
              >
                {isSubmitting && (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                )}
                <Text style={styles.modalPrimaryText}>
                  {isSubmitting ? "Cancelling..." : "Cancel Job"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isArchiveModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isArchivingCompletedJob) setIsArchiveModalVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.cancelModal}>
            <Text style={styles.modalTitle}>Archive this job?</Text>
            <Text style={styles.modalMessage}>
              This hides the job from your Jobs list. The job and its payment
              history will remain saved.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalSecondaryButton}
                activeOpacity={0.8}
                disabled={isArchivingCompletedJob}
                onPress={() => setIsArchiveModalVisible(false)}
              >
                <Text style={styles.modalSecondaryText}>Keep Job</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.archiveModalButton}
                activeOpacity={0.8}
                disabled={isArchivingCompletedJob}
                onPress={() => {
                  void archiveCompletedJob();
                }}
              >
                {isArchivingCompletedJob && (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                )}
                <Text style={styles.modalPrimaryText}>
                  {isArchivingCompletedJob ? "Archiving..." : "Archive"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={previewCompletionImage !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewCompletionImage(null)}
      >
        <View style={styles.completionImageOverlay}>
          {previewCompletionImage && (
            <Image
              source={{ uri: previewCompletionImage }}
              style={styles.completionImagePreview}
              resizeMode="contain"
            />
          )}
          <TouchableOpacity
            style={styles.completionImageClose}
            onPress={() => setPreviewCompletionImage(null)}
            accessibilityLabel="Close completion photo"
          >
            <X size={24} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </Modal>
      <BottomNav workerRole={workerRole ?? "talent"} />
    </View>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: "#FFFFFF" },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10 * scale,
      padding: 16 * scale,
      backgroundColor: "#FFFFFF",
      borderBottomWidth: 1,
      borderBottomColor: "#E8EDF5",
    },
    backButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: "#D8E2F1",
      alignItems: "center",
      justifyContent: "center",
    },
    title: {
      flex: 1,
      color: "#344563",
      fontSize: 15 * scale,
      fontWeight: "700",
    },
    removeCompletedButton: {
      width: 28,
      height: 28,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 0,
      backgroundColor: "transparent",
    },
    content: { padding: 18 * scale, gap: 12 * scale },
    jobTitle: { color: "#3F4C6B", fontSize: 19 * scale, fontWeight: "700" },
    startDate: { color: "#56638A", fontSize: 12 * scale, fontWeight: "600" },
    cancelledNotice: {
      gap: 7 * scale,
      padding: 14 * scale,
      borderWidth: 1,
      borderColor: "#F1C9B2",
      borderRadius: 10,
      backgroundColor: "#FFF7F1",
    },
    cancelledTitle: {
      color: "#9B4420",
      fontSize: 14 * scale,
      fontWeight: "800",
    },
    cancelledMessage: {
      color: "#7A4B36",
      fontSize: 12 * scale,
      lineHeight: 18 * scale,
    },
    mapCard: {
      overflow: "hidden",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 10,
      backgroundColor: "#FFFFFF",
    },
    sectionHeader: {
      minHeight: 48 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 12 * scale,
    },
    sectionHeaderCopy: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8 * scale,
    },
    sectionTitle: { color: "#3F4C6B", fontSize: 13 * scale, fontWeight: "800" },
    sectionBody: {
      gap: 8 * scale,
      paddingHorizontal: 12 * scale,
      paddingBottom: 12 * scale,
    },
    map: { height: 300 * scale, width: "100%" },
    mapLocationFallback: {
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      padding: 20,
      backgroundColor: "#F4F5F8",
    },
    locationRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      padding: 11 * scale,
    },
    address: {
      flex: 1,
      color: "#71809A",
      fontSize: 12 * scale,
      lineHeight: 17 * scale,
    },
    locationCopy: { flex: 1, gap: 3 * scale },
    routeHint: { color: "#8A94A6", fontSize: 10 * scale },
    routeError: {
      color: "#B42318",
      fontSize: 10 * scale,
      lineHeight: 14 * scale,
    },
    distance: {
      color: "#7A7F8C",
      fontSize: 12 * scale,
      fontWeight: "600",
      textAlign: "center",
    },
    checkInButton: {
      minHeight: 46 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderRadius: 7,
      backgroundColor: "#3F4C6B",
    },
    requestPaymentButton: { backgroundColor: "#E87B3E" },
    finishJobButton: { backgroundColor: "#3F4C6B" },
    paymentWaitingNote: {
      color: "#8A94A6",
      fontSize: 11 * scale,
      lineHeight: 16 * scale,
      textAlign: "center",
      marginBottom: 6 * scale,
    },
    cashPaymentNote: {
      color: "#8A6A53",
      backgroundColor: "#FFF7F1",
      borderRadius: 7,
      paddingHorizontal: 10 * scale,
      paddingVertical: 8 * scale,
      fontSize: 11 * scale,
      lineHeight: 16 * scale,
      textAlign: "center",
    },
    disabledButton: { backgroundColor: "#B8C5D8" },
    primaryButtonText: {
      color: "#FFFFFF",
      fontSize: 13 * scale,
      fontWeight: "700",
    },
    cancelButton: {
      minHeight: 44 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
      backgroundColor: "#FFFFFF",
    },
    reportButton: {
      minHeight: 44 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
      backgroundColor: "#FFFFFF",
    },
    cancelText: { color: "#343434", fontSize: 13 * scale, fontWeight: "700" },
    modalOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 20 * scale,
      backgroundColor: "rgba(20, 24, 36, 0.45)",
    },
    cancelModal: {
      width: "100%",
      maxWidth: 380 * scale,
      gap: 12 * scale,
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    confirmationModal: {
      width: "100%",
      maxWidth: 380 * scale,
      alignItems: "center",
      gap: 12 * scale,
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
      overflow: "hidden",
    },
    feedbackModal: {
      width: "100%",
      maxWidth: 380 * scale,
      maxHeight: "90%",
      alignItems: "stretch",
      gap: 12 * scale,
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    feedbackIllustration: {
      width: "100%",
      height: 130 * scale,
      marginBottom: 2 * scale,
    },
    checkInIllustration: {
      width: "100%",
      height: 170 * scale,
      marginBottom: 2 * scale,
    },
    checkInDoneButton: {
      width: "100%",
      minHeight: 48 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 7,
      backgroundColor: "#E87B3E",
    },
    paymentModal: {
      width: "100%",
      maxWidth: 380 * scale,
      gap: 14 * scale,
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    paymentDetailGroup: { gap: 2 * scale },
    paymentLabel: { color: "#7A7F8C", fontSize: 11 * scale, fontWeight: "700" },
    requiredAsterisk: { color: "#E87B3E" },
    paymentAmount: {
      color: "#344563",
      fontSize: 14 * scale,
      fontWeight: "600",
    },
    paymentDetail: {
      color: "#344563",
      fontSize: 14 * scale,
      fontWeight: "600",
    },
    infoCard: {
      overflow: "hidden",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 10,
      backgroundColor: "#FFFFFF",
    },
    progressItem: {
      color: "#606675",
      fontSize: 12 * scale,
      lineHeight: 18 * scale,
    },
    completionProofCard: {
      gap: 10 * scale,
      padding: 14 * scale,
      borderWidth: 1,
      borderColor: "#E3E5EA",
      borderRadius: 10,
      backgroundColor: "#FFFFFF",
    },
    completionProofTitle: {
      color: "#3F4C6B",
      fontSize: 14 * scale,
      fontWeight: "700",
    },
    completionProofGroup: { gap: 7 * scale },
    completionProofImages: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8 * scale,
    },
    completionProofImage: {
      width: 92 * scale,
      height: 92 * scale,
      borderRadius: 7,
    },
    completionImageOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 20 * scale,
      backgroundColor: "rgba(20, 24, 36, 0.9)",
    },
    completionImagePreview: { width: "100%", height: "100%" },
    completionImageClose: {
      position: "absolute",
      top: 44 * scale,
      right: 20 * scale,
      padding: 8 * scale,
    },
    milestoneProgress: {
      gap: 8 * scale,
      marginTop: 8 * scale,
      paddingTop: 8 * scale,
      borderTopWidth: 1,
      borderTopColor: "#E8EDF5",
    },
    milestoneDropdown: { position: "relative", zIndex: 2 },
    milestoneDropdownButton: {
      minHeight: 40 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8 * scale,
      paddingHorizontal: 10 * scale,
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
      backgroundColor: "#FFFFFF",
    },
    milestoneDropdownOptions: {
      marginTop: 4 * scale,
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
      backgroundColor: "#FFFFFF",
      overflow: "hidden",
    },
    milestoneDropdownOption: {
      paddingHorizontal: 10 * scale,
      paddingVertical: 9 * scale,
      borderBottomWidth: 1,
      borderBottomColor: "#F0F1F4",
    },
    milestoneProgressName: {
      flex: 1,
      color: "#344563",
      fontSize: 12 * scale,
      lineHeight: 17 * scale,
    },
    milestoneProgressRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8 * scale,
    },
    milestoneProgressStatusLabel: { color: "#7A7F8C", fontSize: 12 * scale },
    milestoneProgressStatus: {
      color: "#3F4C6B",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    paymentRequestedStatus: {
      color: "#B75D27",
      backgroundColor: "#FFF2E8",
      borderRadius: 5,
      paddingHorizontal: 7 * scale,
      paddingVertical: 3 * scale,
    },
    paidStatus: {
      color: "#28734A",
      backgroundColor: "#E8F5EE",
      borderRadius: 5,
      paddingHorizontal: 7 * scale,
      paddingVertical: 3 * scale,
    },
    milestonePaymentAmount: {
      color: "#3F4C6B",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    clientProfileRow: {
      flexDirection: "row",
      alignItems: "stretch",
      gap: 13 * scale,
    },
    clientDetails: { flex: 1, justifyContent: "center", gap: 5 * scale },
    clientAvatar: {
      width: 58 * scale,
      height: 58 * scale,
      borderRadius: 29 * scale,
    },
    clientAvatarPlaceholder: {
      width: 58 * scale,
      height: 58 * scale,
      borderRadius: 29 * scale,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#E0E5EE",
    },
    clientAvatarText: {
      color: "#3F4C6B",
      fontSize: 20 * scale,
      fontWeight: "800",
    },
    clientName: { color: "#344563", fontSize: 16 * scale, fontWeight: "700" },
    clientContact: {
      color: "#7A7F8C",
      fontSize: 13 * scale,
      lineHeight: 19 * scale,
    },
    imageSlots: { flexDirection: "row", gap: 8 * scale },
    imageSlot: {
      flex: 1,
      height: 92 * scale,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
      backgroundColor: "#F7F8FA",
    },
    imagePreview: { width: "100%", height: "100%" },
    addMoreImagesButton: {
      minHeight: 36 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6 * scale,
      borderWidth: 1,
      borderColor: "#E87B3E",
      borderRadius: 7,
    },
    addMoreImagesText: {
      color: "#E87B3E",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    imagePickerText: {
      color: "#7A7F8C",
      fontSize: 11 * scale,
      fontWeight: "600",
      textAlign: "center",
    },
    paymentInput: {
      minHeight: 76 * scale,
      padding: 10 * scale,
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
      color: "#1A1A1A",
      textAlignVertical: "top",
    },
    ratingStars: {
      width: 220 * scale,
      minHeight: 52 * scale,
      alignSelf: "center",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 8 * scale,
    },
    ratingStarButton: {
      width: 38 * scale,
      height: 42 * scale,
      alignItems: "center",
      justifyContent: "center",
    },
    ratingHint: {
      color: "#7A7F8C",
      fontSize: 11 * scale,
      fontWeight: "600",
      textAlign: "center",
    },
    ratingValue: {
      color: "#E87B3E",
      fontSize: 14 * scale,
      fontWeight: "800",
      textAlign: "center",
    },
    modalTitle: {
      color: "#1A1A1A",
      fontSize: 18 * scale,
      fontWeight: "800",
      textAlign: "center",
    },
    modalMessage: {
      color: "#606675",
      fontSize: 13 * scale,
      lineHeight: 20 * scale,
      textAlign: "center",
    },
    modalActions: {
      flexDirection: "row",
      gap: 8 * scale,
      marginTop: 4 * scale,
    },
    paymentConfirmationActions: {
      flexDirection: "column",
      gap: 8 * scale,
      marginTop: 4 * scale,
    },
    modalSecondaryButton: {
      flex: 1,
      minHeight: 42 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
    },
    paymentConfirmationSecondaryButton: {
      width: "100%",
      minHeight: 42 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
    },
    modalSecondaryText: {
      color: "#343434",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    modalPrimaryButton: {
      flex: 1,
      minHeight: 42 * scale,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      gap: 7 * scale,
      borderRadius: 7,
      backgroundColor: "#C83E3E",
    },
    feedbackPrimaryButton: { flex: 0, width: "100%" },
    paymentFeedbackButton: { backgroundColor: "#E87B3E" },
    paymentPrimaryButton: {
      flex: 1,
      minHeight: 42 * scale,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      gap: 7 * scale,
      borderRadius: 7,
      backgroundColor: "#E87B3E",
    },
    paymentConfirmationPrimaryButton: {
      width: "100%",
      minHeight: 42 * scale,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      gap: 7 * scale,
      borderRadius: 7,
      backgroundColor: "#E87B3E",
    },
    archiveModalButton: {
      flex: 1,
      minHeight: 42 * scale,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      gap: 7 * scale,
      borderRadius: 7,
      backgroundColor: "#B06D6D",
    },
    modalPrimaryText: {
      color: "#FFFFFF",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    state: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 12,
      padding: 24,
    },
    stateText: { color: "#606675", fontSize: 14 * scale },
    errorText: { color: "#B42318", fontSize: 14 * scale, textAlign: "center" },
  });
}
