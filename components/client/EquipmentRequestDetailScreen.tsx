import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams, usePathname } from "expo-router";
import * as Location from "expo-location";
import MapView, { Marker } from "react-native-maps";
import { ArrowLeft, CalendarDays, Check, ChevronDown, ChevronRight, ChevronUp, ClipboardList, House, Info, MapPin, Pencil, Star, Trash2, Wallet, X } from "lucide-react-native";
import QRCode from "react-native-qrcode-svg";
import { ReportIssueButton } from "../ReportIssue";
import { notifyInteraction } from "../../lib/notifications";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { getSupabaseClient } from "../../lib/supabase";

const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#E3E5EA";

type EquipmentDetails = {
  listing_id: string;
  equipment_name: string;
  day_pricing: number | string;
  week_pricing: number | string | null;
  security_deposit: number | string | null;
  average_rating: number | null;
  review_count: number;
};

type EquipmentOwner = {
  first_name: string | null;
  last_name: string | null;
  profile_image_url: string | null;
  phone: string | null;
  email: string | null;
  complete_address: string | null;
  barangay: string | null;
  municipality: string | null;
  province: string | null;
  region: string | null;
  is_verified: boolean | null;
  average_rating: number | null;
};

type EquipmentRenter = {
  first_name: string | null;
  last_name: string | null;
  profile_image_url: string | null;
  phone: string | null;
  email: string | null;
};

type EquipmentReview = {
  rating: number;
};

type SecurityDepositEscrow = {
  status: string;
  amount: number | string;
  held_at: string;
};

type Coordinates = { latitude: number; longitude: number };

type EquipmentRequest = {
  request_id: string;
  listing_id: string;
  requester_id: string;
  owner_id: string;
  requested_start_date: string;
  requested_end_date: string;
  delivery_address: string | null;
  rental_period: "day" | "week" | null;
  total_price: number | string | null;
  approved_at: string | null;
  security_deposit_paid: number | string | null;
  security_deposit_payment_method: string | null;
  security_deposit_paid_at: string | null;
  security_deposit_escrow: SecurityDepositEscrow | null;
  out_for_delivery_at: string | null;
  owner_confirmed_handover_at: string | null;
  renter_confirmed_delivery_at: string | null;
  rental_started_at: string | null;
  rental_due_at: string | null;
  returned_at: string | null;
  requester_archived_at: string | null;
  has_rated_equipment?: boolean;
  has_rated_equipment_owner?: boolean;
  owner_location_latitude: number | null;
  owner_location_longitude: number | null;
  owner_location_updated_at: string | null;
  request_status: string;
  created_at: string;
  equipment: EquipmentDetails | null;
  owner: EquipmentOwner | null;
  renter: EquipmentRenter | null;
};

const LISTING_DETAILS = "listing_id, equipment_name, day_pricing, week_pricing, security_deposit";
const OWNER_DETAILS = "first_name, last_name, profile_image_url, phone, email, complete_address, barangay, municipality, province, region, is_verified";
const SECURITY_DEPOSIT_PAYMENT_METHODS = ["GCash", "Maya", "Bank Transfer"] as const;

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleString("en-US", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatCurrency(value: number | string | null, missingLabel = "Not recorded"): string {
  if (value === null) return missingLabel;
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : missingLabel;
}

function getTotalRentalPayment(request: EquipmentRequest): number | string | null {
  if (request.total_price !== null) return request.total_price;
  if (!request.rental_period) return null;

  const days = new Date(`${request.requested_end_date.slice(0, 10)}T00:00:00`).getTime()
    - new Date(`${request.requested_start_date.slice(0, 10)}T00:00:00`).getTime();
  const rentalDays = Math.round(days / (24 * 60 * 60 * 1000));
  if (rentalDays < 0 || (request.rental_period === "week" && rentalDays <= 0)) return null;
  const rate = Number(request.rental_period === "day"
    ? request.equipment?.day_pricing
    : request.equipment?.week_pricing);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return rate * (request.rental_period === "week" ? rentalDays / 7 : rentalDays + 1);
}

function formatStatus(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function initials(firstName: string | null, lastName: string | null): string {
  return `${firstName?.[0] ?? ""}${lastName?.[0] ?? ""}`.toUpperCase() || "?";
}

function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export default function EquipmentRequestDetailScreen() {
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  const pathname = usePathname();
  const isOwnerView = pathname.startsWith("/equipment-owner/");
  const isRentalView = pathname.includes("equipment-rental-details");
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [request, setRequest] = useState<EquipmentRequest | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expandedSection, setExpandedSection] = useState<"equipment" | "owner" | "rental" | "map" | null>(null);
  const [deliveryLocation, setDeliveryLocation] = useState<Coordinates | null>(null);
  const [ownerLocation, setOwnerLocation] = useState<Coordinates | null>(null);
  const [ownerLocationUpdatedAt, setOwnerLocationUpdatedAt] = useState<string | null>(null);
  const [ownerLocationLoadError, setOwnerLocationLoadError] = useState<string | null>(null);
  const liveMapRef = useRef<MapView | null>(null);
  const [mapLocationError, setMapLocationError] = useState<string | null>(null);
  const [isEditVisible, setIsEditVisible] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLocatingEditAddress, setIsLocatingEditAddress] = useState(false);
  const [isLoadingEditProfileAddress, setIsLoadingEditProfileAddress] = useState(false);
  const [isCancelVisible, setIsCancelVisible] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isResponding, setIsResponding] = useState(false);
  const [responseError, setResponseError] = useState<string | null>(null);
  const [isAcceptedVisible, setIsAcceptedVisible] = useState(false);
  const [isDeclineVisible, setIsDeclineVisible] = useState(false);
  const [isCancelRentalVisible, setIsCancelRentalVisible] = useState(false);
  const [isCancellingRental, setIsCancellingRental] = useState(false);
  const [cancelRentalError, setCancelRentalError] = useState<string | null>(null);
  const [isArchiveVisible, setIsArchiveVisible] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [isDepositPaymentVisible, setIsDepositPaymentVisible] = useState(false);
  const [selectedDepositPaymentMethod, setSelectedDepositPaymentMethod] = useState<typeof SECURITY_DEPOSIT_PAYMENT_METHODS[number]>("GCash");
  const [isPayingDeposit, setIsPayingDeposit] = useState(false);
  const [isConfirmingDelivery, setIsConfirmingDelivery] = useState(false);
  const [depositPaymentError, setDepositPaymentError] = useState<string | null>(null);
  const [ratingTarget, setRatingTarget] = useState<"equipment" | "owner" | null>(null);
  const [ratingValue, setRatingValue] = useState(0);
  const [ratingText, setRatingText] = useState("");
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);

  const loadRequest = useCallback(async () => {
    if (!requestId) {
      setLoadError("This request could not be found.");
      setRequest(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    setCurrentUserId(null);
    setDeliveryLocation(null);
    setMapLocationError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Sign in to view this request.");
      setCurrentUserId(user.id);

      const { error: expiryError } = await supabase.rpc("expire_unpaid_equipment_requests", {
        p_request_id: requestId,
      });
      if (expiryError) throw expiryError;

      const { data, error } = await supabase
        .from("equipment_requests")
        .select("request_id, listing_id, requester_id, owner_id, requested_start_date, requested_end_date, delivery_address, rental_period, total_price, approved_at, security_deposit_paid, security_deposit_payment_method, security_deposit_paid_at, out_for_delivery_at, owner_confirmed_handover_at, renter_confirmed_delivery_at, rental_started_at, rental_due_at, returned_at, owner_location_latitude, owner_location_longitude, owner_location_updated_at, request_status, created_at, requester_archived_at")
        .eq("request_id", requestId)
        .or(`requester_id.eq.${user.id},owner_id.eq.${user.id}`)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("This request could not be found.");

      const row = data as Omit<EquipmentRequest, "equipment" | "owner" | "security_deposit_escrow">;
      const [
        { data: equipmentData, error: equipmentError },
        { data: ownerData, error: ownerError },
        { data: renterData, error: renterError },
        { data: reviewData, error: reviewError },
        { data: ownerRatingData, error: ownerRatingError },
        { data: escrowData, error: escrowError },
        { data: equipmentReviewData, error: equipmentReviewError },
        { data: ownerReviewData, error: ownerReviewError },
      ] = await Promise.all([
        supabase.from("equipment_listings").select(LISTING_DETAILS).eq("listing_id", row.listing_id).maybeSingle(),
        supabase.from("users_table").select(OWNER_DETAILS).eq("id", row.owner_id).maybeSingle(),
        supabase.from("users_table").select("first_name, last_name, profile_image_url, phone, email").eq("id", row.requester_id).maybeSingle(),
        supabase.from("equipment_reviews").select("rating").eq("listing_id", row.listing_id),
        supabase.from("user_review_stats").select("average_rating").eq("user_id", row.owner_id).maybeSingle(),
        supabase.from("equipment_security_deposit_escrow").select("status, amount, held_at").eq("request_id", row.request_id).maybeSingle(),
        supabase.from("equipment_reviews").select("review_id").eq("rental_request_id", row.request_id).eq("reviewer_id", user.id).maybeSingle(),
        supabase.from("reviews").select("review_id").eq("equipment_rental_request_id", row.request_id).eq("reviewer_id", user.id).maybeSingle(),
      ]);
      if (equipmentError) throw equipmentError;
      if (ownerError) throw ownerError;
      if (renterError) throw renterError;
      if (reviewError) throw reviewError;
      if (ownerRatingError) throw ownerRatingError;
      if (escrowError) throw escrowError;
      if (equipmentReviewError) throw equipmentReviewError;
      if (ownerReviewError) throw ownerReviewError;
      const reviews = (reviewData ?? []) as EquipmentReview[];
      const equipmentAverageRating = reviews.length > 0
        ? reviews.reduce((total, review) => total + review.rating, 0) / reviews.length
        : null;

      setRequest({
        ...row,
        has_rated_equipment: Boolean(equipmentReviewData),
        has_rated_equipment_owner: Boolean(ownerReviewData),
        security_deposit_escrow: escrowData as SecurityDepositEscrow | null,
        equipment: equipmentData
          ? { ...equipmentData, average_rating: equipmentAverageRating, review_count: reviews.length } as EquipmentDetails
          : null,
        owner: ownerData
          ? { ...ownerData, average_rating: ownerRatingData?.average_rating ?? null } as EquipmentOwner
          : null,
        renter: renterData as EquipmentRenter | null,
      });
      setOwnerLocation(
        row.owner_location_latitude === null || row.owner_location_longitude === null
          ? null
          : { latitude: row.owner_location_latitude, longitude: row.owner_location_longitude },
      );
      setOwnerLocationUpdatedAt(row.owner_location_updated_at);
      const isClosedRecord = row.request_status !== "pending"
        && row.request_status !== "approved" || Boolean(row.returned_at);
      if (isClosedRecord) {
        setMapLocationError(null);
      } else if (!row.delivery_address?.trim()) {
        setMapLocationError("No delivery address was provided for this rental.");
      } else {
        try {
          const [location] = await Location.geocodeAsync(row.delivery_address);
          if (location) {
            setDeliveryLocation({ latitude: location.latitude, longitude: location.longitude });
          } else {
            setMapLocationError("The delivery address could not be located on the map.");
          }
        } catch (error) {
          console.error("Failed to locate equipment rental delivery address:", error);
          setMapLocationError("Could not locate the delivery address on the map.");
        }
      }
    } catch (error) {
      console.error("Failed to load equipment request details:", error);
      setLoadError(error instanceof Error ? error.message : "Unable to load this request.");
      setRequest(null);
    } finally {
      setIsLoading(false);
    }
  }, [requestId]);

  useFocusEffect(useCallback(() => { void loadRequest(); }, [loadRequest]));
  useAutoRefresh(loadRequest);

  const isOutForDelivery = Boolean(
    isRentalView && request?.out_for_delivery_at && !request.owner_confirmed_handover_at && !request.returned_at,
  );
  const rentalRequestId = request?.request_id;

  useEffect(() => {
    if (!isRentalView || !rentalRequestId) return;

    let isActive = true;
    const refreshOwnerLocation = async () => {
      const { data, error } = await getSupabaseClient()
        .from("equipment_requests")
        .select("out_for_delivery_at, owner_confirmed_handover_at, returned_at, owner_location_latitude, owner_location_longitude, owner_location_updated_at")
        .eq("request_id", rentalRequestId)
        .maybeSingle();
      if (error) throw error;
      if (isActive && data) {
        setRequest((current) => current && current.request_id === rentalRequestId
          ? {
            ...current,
            out_for_delivery_at: data.out_for_delivery_at,
            owner_confirmed_handover_at: data.owner_confirmed_handover_at,
            returned_at: data.returned_at,
          }
          : current);
        setOwnerLocation(
          data.owner_location_latitude === null || data.owner_location_longitude === null
            ? null
            : { latitude: data.owner_location_latitude, longitude: data.owner_location_longitude },
        );
        setOwnerLocationUpdatedAt(data.owner_location_updated_at);
        setOwnerLocationLoadError(null);
      }
    };

    const interval = setInterval(() => {
      void refreshOwnerLocation().catch((error: unknown) => {
        console.error("Failed to refresh equipment owner delivery location:", error);
        if (isActive && isOutForDelivery) {
          setOwnerLocationLoadError("Could not refresh the owner's live location. Retrying...");
        }
      });
    }, isOutForDelivery ? 5000 : 15000);

    return () => {
      isActive = false;
      clearInterval(interval);
    };
  }, [isOutForDelivery, isRentalView, rentalRequestId]);

  useEffect(() => {
    if (!isOutForDelivery || expandedSection !== "map") return;
    const coordinates = [deliveryLocation, ownerLocation].filter(
      (location): location is Coordinates => location !== null,
    );
    if (coordinates.length > 1) {
      liveMapRef.current?.fitToCoordinates(coordinates, {
        edgePadding: { top: 30, right: 30, bottom: 30, left: 30 },
        animated: true,
      });
    } else if (coordinates[0]) {
      liveMapRef.current?.animateToRegion({
        ...coordinates[0],
        latitudeDelta: 0.025,
        longitudeDelta: 0.025,
      }, 300);
    }
  }, [deliveryLocation, expandedSection, isOutForDelivery, ownerLocation]);

  const openEdit = () => {
    if (!request) return;
    setStartDate(request.requested_start_date.slice(0, 10));
    setEndDate(request.requested_end_date.slice(0, 10));
    setDeliveryAddress(request.delivery_address ?? "");
    setEditError(null);
    setIsEditVisible(true);
  };

  const loadCurrentEditAddress = async () => {
    setIsLocatingEditAddress(true);
    setEditError(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setEditError("Location permission is needed to use your address.");
        return;
      }

      const currentLocation =
        (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000, requiredAccuracy: 1000 })) ??
        (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      const [place] = await Location.reverseGeocodeAsync(currentLocation.coords);
      const address = [place?.name, place?.street, place?.city, place?.region, place?.postalCode]
        .filter(Boolean)
        .join(", ");
      if (!address) {
        setEditError("We could not find an address for your current location.");
        return;
      }
      setDeliveryAddress(address);
    } catch (locationError) {
      console.error("Failed to get current delivery address while editing equipment request:", locationError);
      setEditError("Unable to get your address right now. Please enter it manually.");
    } finally {
      setIsLocatingEditAddress(false);
    }
  };

  const loadEditProfileAddress = async () => {
    setIsLoadingEditProfileAddress(true);
    setEditError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        setEditError("You must be signed in to use your profile address.");
        return;
      }

      const { data, error: profileError } = await supabase
        .from("users_table")
        .select("complete_address")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!data?.complete_address) {
        setEditError("No complete address is saved in your profile.");
        return;
      }
      setDeliveryAddress(data.complete_address);
    } catch (profileAddressError) {
      console.error("Failed to get profile address while editing equipment request:", profileAddressError);
      setEditError("Unable to get your profile address right now. Please enter it manually.");
    } finally {
      setIsLoadingEditProfileAddress(false);
    }
  };

  const saveEdits = async () => {
    if (!request) return;
    setEditError(null);
    if (!isValidDateKey(startDate) || !isValidDateKey(endDate) || endDate < startDate) {
      setEditError("Enter valid dates using YYYY-MM-DD. The return date must be on or after the start Date.");
      return;
    }
    if (request.rental_period === "week") {
      const start = new Date(`${startDate}T00:00:00Z`).getTime();
      const end = new Date(`${endDate}T00:00:00Z`).getTime();
      const days = Math.round((end - start) / (24 * 60 * 60 * 1000));
      if (days <= 0 || days % 7 !== 0) {
        setEditError("Weekly rentals must use a whole number of weeks.");
        return;
      }
    }
    if (!deliveryAddress.trim()) {
      setEditError("Enter a delivery address.");
      return;
    }

    setIsSaving(true);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Sign in to edit this request.");

      const { data, error } = await supabase
        .from("equipment_requests")
        .update({
          requested_start_date: startDate,
          requested_end_date: endDate,
          delivery_address: deliveryAddress.trim(),
          ...(request.rental_period ? { rental_period: request.rental_period } : {}),
        })
        .eq("request_id", request.request_id)
        .eq("requester_id", user.id)
        .eq("request_status", "pending")
        .select("request_id, total_price")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Only pending requests can be edited.");
      await notifyInteraction({
        entity: "equipment_request",
        entityId: request.request_id,
        event: "request_updated",
      });

      setRequest({
        ...request,
        requested_start_date: startDate,
        requested_end_date: endDate,
        delivery_address: deliveryAddress.trim(),
        total_price: data.total_price as number | string | null,
      });
      setIsEditVisible(false);
    } catch (error) {
      console.error("Failed to update equipment request:", error);
      setEditError(error instanceof Error ? error.message : "Unable to update this request. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const cancelRequest = async () => {
    if (!request) return;
    setIsCancelling(true);
    setCancelError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Sign in to cancel this request.");

      const { data, error } = await supabase
        .from("equipment_requests")
        .update({ request_status: "cancelled" })
        .eq("request_id", request.request_id)
        .eq("requester_id", user.id)
        .eq("request_status", "pending")
        .select("request_id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Only pending requests can be cancelled.");
      await notifyInteraction({
        entity: "equipment_request",
        entityId: request.request_id,
        event: "request_cancelled_by_requester",
      });
      router.back();
    } catch (error) {
      console.error("Failed to cancel equipment request:", error);
      setCancelError(error instanceof Error ? error.message : "Unable to cancel this request. Please try again.");
    } finally {
      setIsCancelling(false);
    }
  };

  const respondToRequest = async (status: "approved" | "rejected") => {
    if (!request || !isOwnerView || request.request_status !== "pending" || isResponding) return;
    setIsResponding(true);
    setResponseError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user || user.id !== request.owner_id) throw new Error("You do not have permission to respond to this request.");

      const { data, error } = await supabase
        .from("equipment_requests")
        .update({ request_status: status })
        .eq("request_id", request.request_id)
        .eq("owner_id", user.id)
        .eq("request_status", "pending")
        .select("request_id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("This request is no longer pending.");
      await notifyInteraction({
        entity: "equipment_request",
        entityId: request.request_id,
        event: status === "approved" ? "request_approved" : "request_rejected",
      });

      setRequest({ ...request, request_status: status });
      if (status === "approved") setIsAcceptedVisible(true);
      if (status === "rejected") setIsDeclineVisible(false);
    } catch (error) {
      console.error(`Failed to ${status === "approved" ? "accept" : "decline"} equipment request:`, error);
      setResponseError(error instanceof Error ? error.message : "Unable to update this request. Please try again.");
    } finally {
      setIsResponding(false);
    }
  };

  const confirmDeclineRequest = () => {
    setResponseError(null);
    setIsDeclineVisible(true);
  };

  const cancelRental = async () => {
    if (!request || !isOwnerView || request.request_status !== "approved" || isCancellingRental) return;
    setIsCancellingRental(true);
    setCancelRentalError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user || user.id !== request.owner_id) throw new Error("You do not have permission to cancel this rental.");

      const { data, error } = await supabase
        .from("equipment_requests")
        .update({ request_status: "cancelled" })
        .eq("request_id", request.request_id)
        .eq("owner_id", user.id)
        .eq("request_status", "approved")
        .select("request_id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("This rental is no longer active.");
      await notifyInteraction({
        entity: "equipment_request",
        entityId: request.request_id,
        event: "request_cancelled_by_owner",
      });

      setRequest({ ...request, request_status: "cancelled" });
      setIsCancelRentalVisible(false);
    } catch (error) {
      console.error("Failed to cancel accepted equipment rental:", error);
      setCancelRentalError(error instanceof Error ? error.message : "Unable to cancel this rental. Please try again.");
    } finally {
      setIsCancellingRental(false);
    }
  };

  const paySecurityDeposit = async () => {
    if (
      !request ||
      isOwnerView ||
      request.request_status !== "approved" ||
      request.security_deposit_paid !== null ||
      isPayingDeposit
    ) return;
    setIsPayingDeposit(true);
    setDepositPaymentError(null);
    try {
      const { data, error } = await getSupabaseClient().rpc("pay_equipment_security_deposit", {
        p_request_id: request.request_id,
        p_payment_method: selectedDepositPaymentMethod,
      });
      if (error) throw error;
      const payment = Array.isArray(data) ? data[0] : null;
      if (!payment) {
        await loadRequest();
        throw new Error("The 24-hour payment window may have expired. Refresh the request status and try again.");
      }
      await notifyInteraction({
        entity: "equipment_request",
        entityId: request.request_id,
        event: "deposit_paid",
      });

      setRequest({
        ...request,
        security_deposit_paid: payment.security_deposit_paid,
        security_deposit_payment_method: payment.security_deposit_payment_method,
        security_deposit_paid_at: payment.security_deposit_paid_at,
        security_deposit_escrow: {
          status: "held",
          amount: payment.security_deposit_paid,
          held_at: payment.security_deposit_paid_at,
        },
      });
      setIsDepositPaymentVisible(false);
    } catch (error) {
      console.error("Failed to pay equipment security deposit:", error);
      setDepositPaymentError(error instanceof Error ? error.message : "Could not complete the payment. Please try again.");
    } finally {
      setIsPayingDeposit(false);
    }
  };

  const confirmRentalDelivery = async () => {
    if (!request || isOwnerView || !request.owner_confirmed_handover_at || request.renter_confirmed_delivery_at || isConfirmingDelivery) return;
    setIsConfirmingDelivery(true);
    setDepositPaymentError(null);
    try {
      const { data, error } = await getSupabaseClient().rpc("confirm_equipment_rental_delivery", {
        p_request_id: request.request_id,
      });
      if (error) throw error;
      await notifyInteraction({
        entity: "equipment_request",
        entityId: request.request_id,
        event: "delivery_confirmed",
      });
      setRequest({
        ...request,
        renter_confirmed_delivery_at: typeof data === "string" ? data : new Date().toISOString(),
      });
      await loadRequest();
    } catch (error) {
      console.error("Failed to confirm equipment rental delivery:", error);
      setDepositPaymentError(error instanceof Error ? error.message : "Could not confirm the handover. Please try again.");
    } finally {
      setIsConfirmingDelivery(false);
    }
  };

  const submitRentalRating = async () => {
    if (!request || !ratingTarget || ratingValue <= 0 || isSubmittingRating) return;
    if (ratingTarget === "equipment" && !ratingText.trim()) {
      setRatingError("Please add a review for the equipment.");
      return;
    }
    setIsSubmittingRating(true);
    setRatingError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Sign in to submit a rating.");

      if (ratingTarget === "equipment") {
        const { error } = await supabase.from("equipment_reviews").insert({
          listing_id: request.listing_id,
          reviewer_id: user.id,
          rental_request_id: request.request_id,
          rating: ratingValue,
          review_text: ratingText.trim(),
        });
        if (error) throw error;
        await notifyInteraction({
          entity: "equipment_request",
          entityId: request.request_id,
          event: "equipment_review_received",
        });
        setRequest((current) => current ? { ...current, has_rated_equipment: true } : current);
      } else {
        const { error } = await supabase.from("reviews").insert({
          reviewer_id: user.id,
          reviewee_id: request.owner_id,
          equipment_rental_request_id: request.request_id,
          rating: ratingValue,
          comment: ratingText.trim() || null,
        });
        if (error) throw error;
        await notifyInteraction({
          entity: "equipment_request",
          entityId: request.request_id,
          event: "rental_review_received",
        });
        setRequest((current) => current ? { ...current, has_rated_equipment_owner: true } : current);
      }

      setRatingTarget(null);
      setRatingValue(0);
      setRatingText("");
    } catch (error) {
      console.error(`Failed to submit ${ratingTarget} rating:`, error);
      setRatingError(error instanceof Error ? error.message : "Could not submit your rating. Please try again.");
    } finally {
      setIsSubmittingRating(false);
    }
  };

  const toggleSection = (section: "equipment" | "owner" | "rental" | "map") => {
    setExpandedSection((current) => current === section ? null : section);
  };
  const isPending = request?.request_status === "pending";
  const isApproved = request?.request_status === "approved";
  const isPaidApproval = isApproved && request?.security_deposit_paid !== null;
  const isOutForDeliveryStatus = Boolean(
    isPaidApproval
      && request?.out_for_delivery_at
      && !request.returned_at
      && !(request.owner_confirmed_handover_at && request.renter_confirmed_delivery_at),
  );
  const rentalStatus = request?.returned_at
    ? "Returned"
    : request?.renter_confirmed_delivery_at
      && request.rental_due_at
      && new Date(request.rental_due_at).getTime() <= Date.now()
      ? "Return Due"
    : request?.owner_confirmed_handover_at && request.renter_confirmed_delivery_at
      ? "Delivered"
      : request?.out_for_delivery_at
        ? "Out for Delivery"
        : "Preparing";
  const isArchivable = Boolean(
    request
      && !isOwnerView
      && (request.request_status !== "pending"
        && request.request_status !== "approved" || request.returned_at),
  );
  const archiveRequest = async () => {
    if (!request) return;
    setIsArchiving(true);
    setArchiveError(null);
    try {
      const { error } = await getSupabaseClient().rpc("archive_equipment_request", {
        p_request_id: request.request_id,
      });
      if (error) throw error;
      setIsArchiveVisible(false);
      router.back();
    } catch (error) {
      console.error("Failed to archive equipment request:", error);
      setArchiveError(error instanceof Error ? error.message : "Could not archive this request. Please try again.");
    } finally {
      setIsArchiving(false);
    }
  };
  const ownerAddress = [
    request?.owner?.complete_address,
    request?.owner?.barangay,
    request?.owner?.municipality,
    request?.owner?.province,
    request?.owner?.region,
  ].filter(Boolean).join(", ");

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.8} accessibilityLabel="Go back">
            <ArrowLeft size={18} color={TEXT_DARK} />
          </TouchableOpacity>
          <Text style={styles.title}>{isRentalView ? "Rental Details" : "Request Details"}</Text>
          {isArchivable && (
            <TouchableOpacity
              style={styles.archiveIconButton}
              onPress={() => {
                setArchiveError(null);
                setIsArchiveVisible(true);
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Archive ${isRentalView ? "rental" : "request"}`}
            >
              <Trash2 size={15} color="#B06D6D" />
            </TouchableOpacity>
          )}
        </View>

        {isLoading ? (
          <View style={styles.stateContainer}><ActivityIndicator color={ORANGE} /><Text style={styles.stateText}>Loading request details...</Text></View>
        ) : loadError || !request ? (
          <View style={styles.stateContainer}>
            <Text style={styles.stateTitle}>Could Not Load Request</Text>
            <Text style={styles.stateText}>{loadError ?? "This request could not be found."}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={() => { void loadRequest(); }} activeOpacity={0.8}>
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>{request.equipment?.equipment_name ?? "Equipment listing unavailable"}</Text>
              <View style={styles.requestHeaderActions}>
                <View style={[styles.statusBadge, isOutForDeliveryStatus || isApproved && !isPaidApproval ? styles.approvedBadge : isPending ? styles.pendingBadge : styles.otherBadge]}>
                  <Text style={[styles.statusText, isOutForDeliveryStatus || isApproved && !isPaidApproval ? styles.approvedText : isPending ? styles.pendingText : styles.otherText]}>
                    {isPaidApproval ? rentalStatus : formatStatus(request.request_status)}
                  </Text>
                </View>
                {request.requester_id !== currentUserId && (
                  <ReportIssueButton
                    targetType={isRentalView || isPaidApproval ? "equipment_rental" : "equipment_request"}
                    targetId={request.request_id}
                    targetTitle={request.equipment?.equipment_name ?? "this equipment"}
                    reportTitle={isRentalView || isPaidApproval ? "Report Equipment Rental" : "Report Equipment Request"}
                    compact
                  />
                )}
              </View>
            </View>

            <View style={styles.details}>
              <View style={styles.detailRow}>
                <CalendarDays size={16} color={TEXT_MUTED} />
                <Text style={styles.detailText}>
                  Requested date: {formatDate(request.requested_start_date)} to {formatDate(request.requested_end_date)}
                </Text>
              </View>
              {!!request.delivery_address && (
                <View style={styles.detailRow}>
                  <MapPin size={16} color={TEXT_MUTED} />
                  <Text style={styles.detailText}>Delivery address: {request.delivery_address}</Text>
                </View>
              )}
              <View style={styles.detailRow}>
                <ClipboardList size={16} color={TEXT_MUTED} />
                <Text style={styles.detailText}>Submitted: {formatTimestamp(request.created_at)}</Text>
              </View>
              {isOwnerView && (
                <>
                  <View style={styles.detailRow}>
                    <Wallet size={16} color={TEXT_MUTED} />
                    <Text style={styles.detailText}>
                      Selected rental pricing: {request.rental_period
                        ? `${formatCurrency(request.rental_period === "day"
                          ? request.equipment?.day_pricing ?? null
                          : request.equipment?.week_pricing ?? null, "Unavailable")} / ${request.rental_period}`
                        : "Unavailable for this request"}
                    </Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Wallet size={16} color={TEXT_MUTED} />
                    <Text style={styles.detailText}>
                      Total rental payment: {formatCurrency(getTotalRentalPayment(request), "Unavailable for this request")}
                    </Text>
                  </View>
                </>
              )}
            </View>

            <View style={styles.accordions}>
              <View style={styles.accordionCard}>
                <TouchableOpacity
                  style={styles.accordionSummary}
                  onPress={() => toggleSection("rental")}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: expandedSection === "rental" }}
                >
                  <Text style={styles.accordionTitle}>Rental Information</Text>
                  {expandedSection === "rental"
                    ? <ChevronUp size={19} color={TEXT_MUTED} />
                    : <ChevronDown size={19} color={TEXT_MUTED} />}
                </TouchableOpacity>
                {expandedSection === "rental" && (
                  <View style={styles.accordionExpanded}>
                    <View style={styles.detailRow}><Text style={styles.detailLabel}>Status</Text><Text style={styles.detailValue}>{isPaidApproval ? rentalStatus : formatStatus(request.request_status)}</Text></View>
                    <View style={styles.detailRow}><Text style={styles.detailLabel}>Rental dates</Text><Text style={styles.detailValue}>{formatDate(request.requested_start_date)} to {formatDate(request.requested_end_date)}</Text></View>
                    {request.rental_started_at && <View style={styles.detailRow}><Text style={styles.detailLabel}>Rental started</Text><Text style={styles.detailValue}>{formatTimestamp(request.rental_started_at)}</Text></View>}
                    {request.rental_due_at && <View style={styles.detailRow}><Text style={styles.detailLabel}>Return due</Text><Text style={styles.detailValue}>{formatTimestamp(request.rental_due_at)}</Text></View>}
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Rental pricing</Text>
                      <Text style={styles.detailValue}>
                        {request.rental_period
                          ? `${formatCurrency(request.rental_period === "day"
                            ? request.equipment?.day_pricing ?? null
                            : request.equipment?.week_pricing ?? null, "Unavailable")} / ${request.rental_period}`
                          : "Not recorded"}
                      </Text>
                    </View>
                    <View style={styles.detailRow}><Text style={styles.detailLabel}>Total rental payment</Text><Text style={styles.detailValue}>{formatCurrency(getTotalRentalPayment(request))}</Text></View>
                    <View style={styles.detailRow}><Text style={styles.detailLabel}>Security deposit paid</Text><Text style={styles.detailValue}>{formatCurrency(request.security_deposit_paid)}</Text></View>
                    <View style={styles.detailRow}><Text style={styles.detailLabel}>Deposit payment method</Text><Text style={styles.detailValue}>{request.security_deposit_payment_method ?? "Not recorded"}</Text></View>
                    <View style={styles.detailRow}><Text style={styles.detailLabel}>Mock trust account</Text><Text style={styles.detailValue}>{request.security_deposit_escrow ? formatStatus(request.security_deposit_escrow.status) : "Not recorded"}</Text></View>
                    {!!request.delivery_address && <View style={styles.detailRow}><Text style={styles.detailLabel}>Delivery address</Text><Text style={styles.detailValue}>{request.delivery_address}</Text></View>}
                  </View>
                )}
              </View>

              {isOutForDelivery && (
                <View style={styles.accordionCard}>
                  <TouchableOpacity
                    style={styles.accordionSummary}
                    onPress={() => toggleSection("map")}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: expandedSection === "map" }}
                  >
                    <Text style={styles.accordionTitle}>Map and Location</Text>
                    {expandedSection === "map"
                      ? <ChevronUp size={19} color={TEXT_MUTED} />
                      : <ChevronDown size={19} color={TEXT_MUTED} />}
                  </TouchableOpacity>
                  {expandedSection === "map" && (
                    <View style={styles.accordionExpanded}>
                      {deliveryLocation || ownerLocation ? (
                        <MapView
                          ref={liveMapRef}
                          style={styles.deliveryMap}
                          initialRegion={{
                            latitude: deliveryLocation && ownerLocation
                              ? (deliveryLocation.latitude + ownerLocation.latitude) / 2
                              : (deliveryLocation ?? ownerLocation)!.latitude,
                            longitude: deliveryLocation && ownerLocation
                              ? (deliveryLocation.longitude + ownerLocation.longitude) / 2
                              : (deliveryLocation ?? ownerLocation)!.longitude,
                            latitudeDelta: deliveryLocation && ownerLocation
                              ? Math.max(Math.abs(deliveryLocation.latitude - ownerLocation.latitude) * 2.2, 0.01)
                              : 0.025,
                            longitudeDelta: deliveryLocation && ownerLocation
                              ? Math.max(Math.abs(deliveryLocation.longitude - ownerLocation.longitude) * 2.2, 0.01)
                              : 0.025,
                          }}
                        >
                          {ownerLocation && <Marker coordinate={ownerLocation} title="Owner's live location" pinColor="#2D6CDF" />}
                          {deliveryLocation && <Marker coordinate={deliveryLocation} title="Delivery address" pinColor={ORANGE} />}
                        </MapView>
                      ) : (
                        <Text style={styles.mapError}>{mapLocationError ?? "Waiting for the owner to share their live location."}</Text>
                      )}
                      {ownerLocation && (
                        <Text style={styles.mapAddress}>
                          Owner&apos;s live location{ownerLocationUpdatedAt ? ` · Updated ${formatTimestamp(ownerLocationUpdatedAt)}` : ""}
                        </Text>
                      )}
                      {!!ownerLocationLoadError && <Text style={styles.mapError}>{ownerLocationLoadError}</Text>}
                      {!ownerLocation && <Text style={styles.mapError}>Waiting for the owner to share their live location.</Text>}
                      {!!request.delivery_address && <Text style={styles.mapAddress}>Delivery address: {request.delivery_address}</Text>}
                    </View>
                  )}
                </View>
              )}

              <View style={styles.accordionCard}>
                <TouchableOpacity
                  style={styles.accordionSummary}
                  onPress={() => toggleSection("equipment")}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: expandedSection === "equipment" }}
                >
                  <Text style={styles.accordionTitle}>Equipment Details</Text>
                  {expandedSection === "equipment"
                    ? <ChevronUp size={19} color={TEXT_MUTED} />
                    : <ChevronDown size={19} color={TEXT_MUTED} />}
                </TouchableOpacity>
                {expandedSection === "equipment" && (
                  <View style={styles.accordionExpanded}>
                    <Text style={styles.equipmentName}>{request.equipment?.equipment_name ?? "Equipment listing unavailable"}</Text>
                    <View style={styles.equipmentRating}>
                      {Array.from({ length: 5 }).map((_, index) => (
                        <Star
                          key={index}
                          size={15}
                          color="#F5A623"
                          fill={index < Math.round(request.equipment?.average_rating ?? 0) ? "#F5A623" : "transparent"}
                        />
                      ))}
                      <Text style={styles.ratingText}>
                        {request.equipment?.average_rating === null || request.equipment?.average_rating === undefined
                          ? "No ratings yet"
                          : `${request.equipment.average_rating.toFixed(1)} (${request.equipment.review_count} ${request.equipment.review_count === 1 ? "review" : "reviews"})`}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.viewListingButton}
                      activeOpacity={0.8}
                      onPress={() => router.push({
                        pathname: "/listings/[equipmentId]",
                        params: { equipmentId: request.listing_id },
                      })}
                      accessibilityRole="button"
                    >
                      <Text style={styles.viewListingButtonText}>View Listing</Text>
                      <ChevronRight size={17} color={ORANGE} />
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              <View style={styles.accordionCard}>
                <TouchableOpacity
                  style={styles.accordionSummary}
                  onPress={() => toggleSection("owner")}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: expandedSection === "owner" }}
                >
                  <Text style={styles.accordionTitle}>{isOwnerView ? "Renter Information" : "Owner Information"}</Text>
                  {expandedSection === "owner"
                    ? <ChevronUp size={19} color={TEXT_MUTED} />
                    : <ChevronDown size={19} color={TEXT_MUTED} />}
                </TouchableOpacity>
                {expandedSection === "owner" && (
                  <View style={styles.accordionExpanded}>
                    {isOwnerView ? (
                      <>
                        <View style={styles.ownerProfile}>
                          {request.renter?.profile_image_url ? (
                            <Image source={{ uri: request.renter.profile_image_url }} style={styles.ownerImage} resizeMode="cover" />
                          ) : (
                            <View style={[styles.ownerImage, styles.ownerImageFallback]}>
                              <Text style={styles.ownerInitials}>{initials(request.renter?.first_name ?? null, request.renter?.last_name ?? null)}</Text>
                            </View>
                          )}
                          <View style={styles.ownerProfileCopy}>
                            <Text style={styles.ownerName}>
                              {[request.renter?.first_name, request.renter?.last_name].filter(Boolean).join(" ") || "Renter"}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.ownerContactList}>
                          <View style={styles.detailRow}><Text style={styles.detailLabel}>Phone</Text><Text style={styles.detailValue}>{request.renter?.phone || "Not provided"}</Text></View>
                          <View style={styles.detailRow}><Text style={styles.detailLabel}>Email</Text><Text style={styles.detailValue}>{request.renter?.email || "Not provided"}</Text></View>
                        </View>
                      </>
                    ) : (
                      <>
                        <View style={styles.ownerProfile}>
                          {request.owner?.profile_image_url ? (
                            <Image source={{ uri: request.owner.profile_image_url }} style={styles.ownerImage} resizeMode="cover" />
                          ) : (
                            <View style={[styles.ownerImage, styles.ownerImageFallback]}>
                              <Text style={styles.ownerInitials}>{initials(request.owner?.first_name ?? null, request.owner?.last_name ?? null)}</Text>
                            </View>
                          )}
                          <View style={styles.ownerProfileCopy}>
                            <Text style={styles.ownerName}>
                              {[request.owner?.first_name, request.owner?.last_name].filter(Boolean).join(" ") || "Equipment Owner"}
                            </Text>
                            <View style={styles.ownerRating}>
                              <Star
                                size={14}
                                color="#F5A623"
                                fill={request.owner?.average_rating ? "#F5A623" : "transparent"}
                              />
                              <Text style={styles.ratingText}>
                                {request.owner?.average_rating == null
                                  ? "Not rated"
                                  : request.owner.average_rating.toFixed(1)}
                              </Text>
                            </View>
                          </View>
                        </View>
                        <View style={styles.ownerContactList}>
                          <View style={styles.detailRow}><Text style={styles.detailLabel}>Phone</Text><Text style={styles.detailValue}>{request.owner?.phone || "Not provided"}</Text></View>
                          <View style={styles.detailRow}><Text style={styles.detailLabel}>Email</Text><Text style={styles.detailValue}>{request.owner?.email || "Not provided"}</Text></View>
                          <View style={styles.detailRow}><Text style={styles.detailLabel}>Address</Text><Text style={styles.detailValue}>{ownerAddress || "Not provided"}</Text></View>
                        </View>
                      </>
                    )}
                  </View>
                )}
              </View>
            </View>

            {isPending && !isOwnerView && (
              <View style={styles.requestActions}>
                <TouchableOpacity style={styles.cancelButton} onPress={() => { setCancelError(null); setIsCancelVisible(true); }} activeOpacity={0.8} accessibilityRole="button">
                  <Trash2 size={15} color="#C83E3E" />
                  <Text style={styles.cancelButtonText}>Cancel Request</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.editButton} onPress={openEdit} activeOpacity={0.8} accessibilityRole="button">
                  <Pencil size={15} color={TEXT_DARK} />
                  <Text style={styles.editButtonText}>Edit Request</Text>
                </TouchableOpacity>
              </View>
            )}
            {isPending && isOwnerView && (
              <>
                {responseError && <Text style={styles.responseError}>{responseError}</Text>}
                <View style={styles.requestActions}>
                  <TouchableOpacity
                    style={[styles.ownerResponseButton, styles.declineRequestButton, isResponding && styles.disabledButton]}
                    onPress={confirmDeclineRequest}
                    disabled={isResponding}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                  >
                    {isResponding
                      ? <ActivityIndicator size="small" color="#C83E3E" />
                      : <X size={15} color="#C83E3E" />}
                    <Text style={styles.declineRequestButtonText}>Decline Request</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.ownerResponseButton, styles.acceptRequestButton, isResponding && styles.disabledButton]}
                    onPress={() => { void respondToRequest("approved"); }}
                    disabled={isResponding}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                  >
                    {isResponding
                      ? <ActivityIndicator size="small" color="#FFFFFF" />
                      : <Check size={15} color="#FFFFFF" />}
                    <Text style={styles.ownerResponseButtonText}>Accept Request</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
          {isApproved && isOwnerView && (
            <View style={styles.cancelRentalSection}>
              <Text style={styles.cancelRentalNote}>
                {request.security_deposit_paid !== null
                  ? "Security deposit paid. You may now check the rental status in 'Rentals'."
                  : "The client has 24 hours to pay the security deposit. Prepare delivery only after it’s paid."}
              </Text>
              {request.security_deposit_paid === null && (
                <TouchableOpacity
                  style={styles.cancelRentalButton}
                  onPress={() => {
                    setCancelRentalError(null);
                    setIsCancelRentalVisible(true);
                  }}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                >
                  <X size={15} color={TEXT_DARK} />
                  <Text style={styles.cancelRentalButtonText}>Cancel Rental</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
          {isApproved && !isOwnerView && (
            <View style={styles.renterDepositSection}>
              {request.security_deposit_paid !== null ? (
                <>
                  <Text style={styles.renterDepositNote}>
                    {request.returned_at
                      ? request.security_deposit_escrow?.status === "released"
                        ? "This rental was returned with damage reported, so the security deposit was released to the owner."
                        : request.security_deposit_escrow?.status === "refunded"
                          ? "This rental has been returned and the security deposit was refunded."
                          : "This rental has been marked as returned."
                      : request.owner_confirmed_handover_at && request.renter_confirmed_delivery_at
                        ? "Handover confirmed. This rental is now delivered."
                        : request.owner_confirmed_handover_at
                          ? "The owner confirmed the handover. Confirm once you have received the equipment."
                        : request.out_for_delivery_at
                          ? "The equipment is out for delivery. The owner will confirm the handover."
                          : "Security deposit paid. The owner will prepare the equipment for the rental."}
                  </Text>
                  {request.returned_at && (
                    <View style={styles.rentalRatingActions}>
                      {!request.has_rated_equipment && (
                        <TouchableOpacity
                          style={styles.payDepositButton}
                          onPress={() => {
                            setRatingTarget("equipment");
                            setRatingValue(0);
                            setRatingText("");
                            setRatingError(null);
                          }}
                          accessibilityRole="button"
                        >
                          <Star size={16} color="#FFFFFF" />
                          <Text style={styles.payDepositButtonText}>Rate Equipment</Text>
                        </TouchableOpacity>
                      )}
                      {!request.has_rated_equipment_owner && (
                        <TouchableOpacity
                          style={styles.rateOwnerButton}
                          onPress={() => {
                            setRatingTarget("owner");
                            setRatingValue(0);
                            setRatingText("");
                            setRatingError(null);
                          }}
                          accessibilityRole="button"
                        >
                          <Star size={16} color={ORANGE} />
                          <Text style={styles.rateOwnerButtonText}>Rate Equipment Owner</Text>
                        </TouchableOpacity>
                      )}
                      {request.has_rated_equipment && request.has_rated_equipment_owner && (
                        <Text style={styles.renterDepositNote}>Thank you for rating the equipment and its owner.</Text>
                      )}
                    </View>
                  )}
                  {request.owner_confirmed_handover_at && !request.renter_confirmed_delivery_at && !request.returned_at && (
                    <>
                      {depositPaymentError && <Text style={styles.inlineError}>{depositPaymentError}</Text>}
                      <TouchableOpacity
                        style={[styles.payDepositButton, isConfirmingDelivery && styles.disabledButton]}
                        onPress={() => { void confirmRentalDelivery(); }}
                        disabled={isConfirmingDelivery}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                      >
                        {isConfirmingDelivery
                          ? <ActivityIndicator size="small" color="#FFFFFF" />
                          : <Check size={16} color="#FFFFFF" />}
                        <Text style={styles.payDepositButtonText}>
                          {isConfirmingDelivery ? "Confirming..." : "Confirm Handover"}
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                  {request.rental_started_at && request.rental_due_at && (
                    <View style={styles.renterRentalTiming}>
                      <Text style={styles.renterDepositNote}>Rental started: {formatTimestamp(request.rental_started_at)}</Text>
                      <Text style={styles.renterDepositNote}>Return due: {formatTimestamp(request.rental_due_at)}</Text>
                    </View>
                  )}
                </>
              ) : (
                <>
                  <Text style={styles.renterDepositNote}>
                    You have 24 hours to pay or this rental request will be canceled.
                  </Text>
                  <View style={styles.depositRefundNote}>
                    <Info size={14} color={TEXT_MUTED} />
                    <Text style={styles.renterDepositNote}>
                      This will be returned if the equipment is returned without damages.
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.payDepositButton}
                    onPress={() => {
                      setDepositPaymentError(null);
                      setSelectedDepositPaymentMethod("GCash");
                      setIsDepositPaymentVisible(true);
                    }}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Pay security deposit"
                  >
                    <Wallet size={16} color="#FFFFFF" />
                    <Text style={styles.payDepositButtonText}>
                      Pay Security Deposit
                    </Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}
          </>
        )}
      </ScrollView>

      <Modal
        visible={isArchiveVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isArchiving) setIsArchiveVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.archiveModal}>
            <Text style={styles.modalTitle}>{archiveError ? "Unable To Archive" : `Archive this ${isRentalView ? "rental" : "request"}?`}</Text>
            <Text style={styles.modalMessage}>
              {archiveError ?? `This ${isRentalView ? "rental" : "request"} will be hidden from your list. Its information will remain saved.`}
            </Text>
            {archiveError ? (
              <TouchableOpacity
                style={[styles.modalButton, styles.modalCancelButton]}
                onPress={() => {
                  setIsArchiveVisible(false);
                  setArchiveError(null);
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.modalCancelText}>Close</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.archiveModalActions}>
                <TouchableOpacity
                  style={styles.modalSecondaryButton}
                  onPress={() => setIsArchiveVisible(false)}
                  disabled={isArchiving}
                  activeOpacity={0.8}
                >
                  <Text style={styles.modalSecondaryText}>Keep {isRentalView ? "Rental" : "Request"}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.archiveModalButton}
                  onPress={() => { void archiveRequest(); }}
                  disabled={isArchiving}
                  activeOpacity={0.8}
                >
                  {isArchiving && <ActivityIndicator size="small" color="#FFFFFF" />}
                  <Text style={styles.modalPrimaryText}>{isArchiving ? "Archiving..." : "Archive"}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={isEditVisible} transparent animationType="fade" onRequestClose={() => { if (!isSaving) setIsEditVisible(false); }}>
        <View style={styles.modalOverlay}>
          <View style={styles.editModal}>
            <Text style={styles.modalTitle}>Edit Rental Request</Text>
            <Text style={styles.editHint}>Dates must use YYYY-MM-DD.</Text>
            <Text style={styles.inputLabel}>Start Date</Text>
            <TextInput style={styles.input} value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" autoCapitalize="none" accessibilityLabel="Requested start date" />
            <Text style={styles.inputLabel}>End Date</Text>
            <TextInput style={styles.input} value={endDate} onChangeText={setEndDate} placeholder="YYYY-MM-DD" autoCapitalize="none" accessibilityLabel="Requested end date" />
            <Text style={styles.inputLabel}>Delivery Address</Text>
            <View style={styles.editAddressInputContainer}>
              <TextInput
                style={styles.editAddressTextInput}
                value={deliveryAddress}
                onChangeText={setDeliveryAddress}
                placeholder="Enter delivery address"
                multiline
                accessibilityLabel="Delivery address"
              />
              <TouchableOpacity
                style={styles.editLocationButton}
                onPress={() => { void loadCurrentEditAddress(); }}
                disabled={isLocatingEditAddress || isLoadingEditProfileAddress || isSaving}
                activeOpacity={0.75}
                accessibilityLabel="Use current location"
              >
                {isLocatingEditAddress
                  ? <ActivityIndicator size="small" color="#3F4C6B" />
                  : <MapPin size={15} color="#3F4C6B" />}
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={styles.editProfileAddressButton}
              onPress={() => { void loadEditProfileAddress(); }}
              disabled={isLoadingEditProfileAddress || isLocatingEditAddress || isSaving}
              activeOpacity={0.75}
              accessibilityLabel="Use my profile address"
            >
              {isLoadingEditProfileAddress
                ? <ActivityIndicator size="small" color="#3F4C6B" />
                : <House size={15} color="#3F4C6B" />}
              <Text style={styles.editUseAddressText}>Use my profile address</Text>
            </TouchableOpacity>
            {editError && <Text style={styles.modalError}>{editError}</Text>}
            <View style={styles.modalActions}>
              <TouchableOpacity style={[styles.modalButton, styles.modalCancelButton]} onPress={() => setIsEditVisible(false)} disabled={isSaving || isLocatingEditAddress || isLoadingEditProfileAddress} activeOpacity={0.8}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalButton, styles.saveButton]} onPress={() => { void saveEdits(); }} disabled={isSaving} activeOpacity={0.8}>
                {isSaving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Pencil size={15} color="#FFFFFF" />}
                <Text style={styles.modalPrimaryText}>{isSaving ? "Saving..." : "Save Changes"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={isCancelVisible} transparent animationType="fade" onRequestClose={() => { if (!isCancelling) setIsCancelVisible(false); }}>
        <View style={styles.modalOverlay}>
          <View style={styles.cancelModal}>
            <View style={styles.modalIcon}><Trash2 size={21} color="#C83E3E" /></View>
            <Text style={styles.modalTitle}>{cancelError ? "Unable To Cancel Request" : "Cancel Rental Request?"}</Text>
            <Text style={styles.modalMessage}>
              {cancelError ?? `Your pending request for “${request?.equipment?.equipment_name ?? "this equipment"}” will be deleted.`}
            </Text>
            {cancelError ? (
              <TouchableOpacity style={[styles.modalButton, styles.modalCancelButton]} onPress={() => { setIsCancelVisible(false); setCancelError(null); }} activeOpacity={0.8}>
                <Text style={styles.modalCancelText}>Close</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.modalActions}>
                <TouchableOpacity style={[styles.modalButton, styles.modalCancelButton]} onPress={() => setIsCancelVisible(false)} disabled={isCancelling} activeOpacity={0.8}>
                  <Text style={styles.modalCancelText}>Keep Request</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.modalButton, styles.confirmButton]} onPress={() => { void cancelRequest(); }} disabled={isCancelling} activeOpacity={0.8}>
                  {isCancelling ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Trash2 size={15} color="#FFFFFF" />}
                  <Text style={styles.modalPrimaryText}>{isCancelling ? "Cancelling..." : "Cancel Request"}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={isDeclineVisible} transparent animationType="fade" onRequestClose={() => { if (!isResponding) setIsDeclineVisible(false); }}>
        <View style={styles.modalOverlay}>
          <View style={styles.cancelModal}>
            <View style={styles.modalIcon}><X size={21} color="#C83E3E" /></View>
            <Text style={styles.modalTitle}>{responseError ? "Unable to Decline Request" : "Decline Rental Request?"}</Text>
            <Text style={styles.modalMessage}>
              {responseError ?? "The client will no longer be able to proceed with this request."}
            </Text>
            {responseError ? (
              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.modalCancelButton]}
                  onPress={() => { setResponseError(null); setIsDeclineVisible(false); }}
                  activeOpacity={0.8}
                >
                  <Text style={styles.modalCancelText}>Close</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalButton, styles.confirmButton]}
                  onPress={() => { setResponseError(null); void respondToRequest("rejected"); }}
                  disabled={isResponding}
                  activeOpacity={0.8}
                >
                  {isResponding && <ActivityIndicator size="small" color="#FFFFFF" />}
                  <Text style={styles.modalPrimaryText}>{isResponding ? "Declining..." : "Try Again"}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.modalCancelButton]}
                  onPress={() => setIsDeclineVisible(false)}
                  disabled={isResponding}
                  activeOpacity={0.8}
                >
                  <Text style={styles.modalCancelText}>Keep Request</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalButton, styles.confirmButton]}
                  onPress={() => { void respondToRequest("rejected"); }}
                  disabled={isResponding}
                  activeOpacity={0.8}
                >
                  {isResponding && <ActivityIndicator size="small" color="#FFFFFF" />}
                  <Text style={styles.modalPrimaryText}>{isResponding ? "Declining..." : "Decline Request"}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={isCancelRentalVisible} transparent animationType="fade" onRequestClose={() => { if (!isCancellingRental) setIsCancelRentalVisible(false); }}>
        <View style={styles.modalOverlay}>
          <View style={styles.cancelModal}>
            <View style={styles.modalIcon}><X size={21} color="#C83E3E" /></View>
            <Text style={styles.modalTitle}>{cancelRentalError ? "Unable to Cancel Rental" : "Cancel This Rental?"}</Text>
            <Text style={styles.modalMessage}>
              {cancelRentalError ?? "The client will be notified that this accepted rental is cancelled."}
            </Text>
            {cancelRentalError ? (
              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.modalCancelButton]}
                  onPress={() => { setCancelRentalError(null); setIsCancelRentalVisible(false); }}
                  activeOpacity={0.8}
                >
                  <Text style={styles.modalCancelText}>Close</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalButton, styles.cancelRentalConfirmButton]}
                  onPress={() => { setCancelRentalError(null); void cancelRental(); }}
                  disabled={isCancellingRental}
                  activeOpacity={0.8}
                >
                  {isCancellingRental && <ActivityIndicator size="small" color="#C83E3E" />}
                  <Text style={styles.cancelRentalConfirmText}>{isCancellingRental ? "Cancelling..." : "Try Again"}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.modalCancelButton]}
                  onPress={() => setIsCancelRentalVisible(false)}
                  disabled={isCancellingRental}
                  activeOpacity={0.8}
                >
                  <Text style={styles.modalCancelText}>Keep Rental</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalButton, styles.cancelRentalConfirmButton]}
                  onPress={() => { void cancelRental(); }}
                  disabled={isCancellingRental}
                  activeOpacity={0.8}
                >
                  {isCancellingRental && <ActivityIndicator size="small" color="#C83E3E" />}
                  <Text style={styles.cancelRentalConfirmText}>{isCancellingRental ? "Cancelling..." : "Cancel Rental"}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      <Modal
        visible={isDepositPaymentVisible}
        transparent
        animationType="fade"
        onRequestClose={() => { if (!isPayingDeposit) setIsDepositPaymentVisible(false); }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.depositPaymentModal}>
            <ScrollView contentContainerStyle={styles.depositPaymentContent} showsVerticalScrollIndicator={false}>
              <Text style={styles.modalTitle}>Pay Security Deposit</Text>
              <Text style={styles.depositAmount}>
                {formatCurrency(request?.equipment?.security_deposit ?? null)}
              </Text>
              <Text style={styles.modalMessage}>
                The security deposit will be returned if the equipment is returned without damages.
              </Text>
              <Text style={styles.depositPaymentLabel}>Choose a payment method</Text>
              <View style={styles.depositPaymentMethods}>
                {SECURITY_DEPOSIT_PAYMENT_METHODS.map((method) => (
                  <TouchableOpacity
                    key={method}
                    style={[
                      styles.depositPaymentMethod,
                      selectedDepositPaymentMethod === method && styles.depositPaymentMethodSelected,
                    ]}
                    onPress={() => setSelectedDepositPaymentMethod(method)}
                    disabled={isPayingDeposit}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: selectedDepositPaymentMethod === method }}
                  >
                    <Text style={styles.depositPaymentMethodText}>{method}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.depositQrHint}>
                Scan this QR code to pay {formatCurrency(request?.equipment?.security_deposit ?? null)}.
              </Text>
              {request && (
                <View style={styles.depositQrCode}>
                  <QRCode
                    value={`gawa://equipment-security-deposit?request=${request.request_id}&method=${selectedDepositPaymentMethod}&amount=${request.equipment?.security_deposit ?? ""}`}
                    size={Math.round(164 * scale)}
                    color={TEXT_DARK}
                    backgroundColor="#FFFFFF"
                  />
                </View>
              )}
              {depositPaymentError && <Text style={styles.modalError}>{depositPaymentError}</Text>}
              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.modalCancelButton]}
                  onPress={() => setIsDepositPaymentVisible(false)}
                  disabled={isPayingDeposit}
                  activeOpacity={0.8}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalButton, styles.saveButton]}
                  onPress={() => { void paySecurityDeposit(); }}
                  disabled={isPayingDeposit || request?.equipment?.security_deposit == null}
                  activeOpacity={0.8}
                >
                  {isPayingDeposit && <ActivityIndicator size="small" color="#FFFFFF" />}
                  <Text style={styles.modalPrimaryText}>
                    {isPayingDeposit ? "Processing..." : `Pay with ${selectedDepositPaymentMethod}`}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={ratingTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSubmittingRating) setRatingTarget(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.ratingModal}>
            <Text style={styles.modalTitle}>
              {ratingTarget === "equipment" ? "Rate Equipment" : "Rate Equipment Owner"}
            </Text>
            <Text style={styles.modalMessage}>Share your experience with this rental.</Text>
            <View style={styles.ratingStars}>
              {Array.from({ length: 5 }, (_, index) => (
                <TouchableOpacity
                  key={index}
                  style={styles.ratingStarButton}
                  onPress={() => setRatingValue(index + 1)}
                  accessibilityLabel={`Rate ${index + 1} out of 5`}
                >
                  <Star
                    size={30 * scale}
                    color={index < ratingValue ? ORANGE : "#D8DBE3"}
                    fill={index < ratingValue ? ORANGE : "#F1F2F5"}
                  />
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.ratingValue}>{ratingValue > 0 ? `${ratingValue}/5` : "Select a rating"}</Text>
            <TextInput
              style={styles.ratingInput}
              placeholder={ratingTarget === "equipment" ? "Write your equipment review (required)" : "Comment (optional)"}
              placeholderTextColor="#8A94A6"
              value={ratingText}
              onChangeText={setRatingText}
              multiline
            />
            {!!ratingError && <Text style={styles.modalError}>{ratingError}</Text>}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalCancelButton]}
                onPress={() => setRatingTarget(null)}
                disabled={isSubmittingRating}
                activeOpacity={0.8}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.saveButton, (ratingValue <= 0 || isSubmittingRating) && styles.disabledButton]}
                onPress={() => { void submitRentalRating(); }}
                disabled={ratingValue <= 0 || isSubmittingRating}
                activeOpacity={0.8}
              >
                {isSubmittingRating && <ActivityIndicator size="small" color="#FFFFFF" />}
                <Text style={styles.modalPrimaryText}>{isSubmittingRating ? "Submitting..." : "Submit Rating"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={isAcceptedVisible} transparent animationType="fade" onRequestClose={() => setIsAcceptedVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.acceptedModal}>
            <View style={styles.acceptedIcon}><Check size={22} color="#28734A" /></View>
            <Text style={styles.modalTitle}>Request Accepted</Text>
            <Text style={styles.modalMessage}>
              Wait for the renter to pay the security deposit before preparing the delivery.
            </Text>
            <TouchableOpacity
              style={[styles.modalButton, styles.acceptedButton]}
              onPress={() => setIsAcceptedVisible(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.modalPrimaryText}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { paddingHorizontal: 18 * scale, paddingTop: 22 * scale, paddingBottom: 30 * scale },
    header: { flexDirection: "row", alignItems: "center", gap: 12 * scale, marginBottom: 22 * scale, marginTop: 10 * scale },
    backButton: { width: 40 * scale, height: 40 * scale, borderRadius: 20 * scale, borderWidth: 1, borderColor: BORDER, alignItems: "center", justifyContent: "center" },
    title: { flex: 1, color: TEXT_DARK, fontSize: 20 * scale, fontWeight: "600" },
    card: { borderWidth: 1, borderColor: BORDER, borderRadius: 10, padding: 15 * scale },
    cardHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 * scale },
    requestHeaderActions: { flexDirection: "row", alignItems: "center", gap: 6 * scale },
    archiveIconButton: { width: 28, minHeight: 28, alignItems: "center", justifyContent: "center", paddingHorizontal: 0, backgroundColor: "transparent" },
    cardTitle: { flex: 1, color: TEXT_DARK, fontSize: 17 * scale, lineHeight: 22 * scale, fontWeight: "700" },
    statusBadge: { borderRadius: 6, paddingHorizontal: 9 * scale, paddingVertical: 4 * scale },
    pendingBadge: { backgroundColor: "#FFF3E7" },
    approvedBadge: { backgroundColor: "#E8F5EE" },
    otherBadge: { backgroundColor: "#EEF0F4" },
    statusText: { fontSize: 11 * scale, fontWeight: "700" },
    pendingText: { color: "#A65B16" },
    approvedText: { color: "#28734A" },
    otherText: { color: "#626A79" },
    details: { gap: 10 * scale, marginTop: 16 * scale, paddingBottom: 15 * scale, borderBottomWidth: 1, borderBottomColor: "#F0F1F4" },
    detailRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 * scale },
    detailText: { flex: 1, color: "#454B57", fontSize: 13 * scale, lineHeight: 18 * scale },
    accordions: { marginTop: 14 * scale, gap: 10 * scale },
    accordionCard: { borderWidth: 1, borderColor: BORDER, borderRadius: 10, padding: 14 * scale },
    accordionSummary: { minHeight: 26 * scale, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 * scale },
    accordionTitle: { flex: 1, color: "#2B2E36", fontSize: 13 * scale, fontWeight: "600" },
    accordionExpanded: { gap: 9 * scale, marginTop: 14 * scale, paddingTop: 14 * scale, borderTopWidth: 1, borderTopColor: "#F0F1F4" },
    deliveryMap: { width: "100%", height: 220 * scale, borderRadius: 8 },
    mapError: { color: TEXT_MUTED, fontSize: 12 * scale, lineHeight: 18 * scale },
    mapAddress: { color: TEXT_DARK, fontSize: 12 * scale, lineHeight: 18 * scale },
    equipmentName: { color: TEXT_DARK, fontSize: 15 * scale, fontWeight: "600" },
    equipmentRating: { flexDirection: "row", alignItems: "center", gap: 4 * scale },
    ratingText: { color: TEXT_MUTED, fontSize: 11 * scale, marginLeft: 3 * scale },
    viewListingButton: { minHeight: 40 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 * scale, borderWidth: 1, borderColor: ORANGE, borderRadius: 8, marginTop: 4 * scale },
    viewListingButtonText: { color: ORANGE, fontSize: 12 * scale, fontWeight: "700" },
    detailLabel: { color: TEXT_MUTED, fontSize: 12 * scale, flex: 0.8 },
    detailValue: { color: TEXT_DARK, fontSize: 13 * scale, lineHeight: 19 * scale, textAlign: "right", flex: 1.4 },
    ownerProfile: { flexDirection: "row", alignItems: "center", gap: 10 * scale, paddingBottom: 4 * scale },
    ownerImage: { width: 48 * scale, height: 48 * scale, borderRadius: 24 * scale, backgroundColor: "#E4E6EC" },
    ownerImageFallback: { alignItems: "center", justifyContent: "center", backgroundColor: "#3F4C6B" },
    ownerInitials: { color: "#FFFFFF", fontSize: 15 * scale, fontWeight: "700" },
    ownerProfileCopy: { flex: 1, gap: 5 * scale },
    ownerName: { color: TEXT_DARK, fontSize: 14 * scale, fontWeight: "500" },
    ownerRating: { flexDirection: "row", alignItems: "center", gap: 5 * scale },
    ownerContactList: { gap: 9 * scale, paddingTop: 12 * scale, borderTopWidth: 1, borderTopColor: "#EEF0F3" },
    requestActions: { flexDirection: "row", gap: 10 * scale, marginTop: 16 * scale },
    ownerResponseButton: { flex: 1, minHeight: 42 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 * scale, borderRadius: 8 },
    acceptRequestButton: { backgroundColor: "#28734A" },
    ownerResponseButtonText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700" },
    declineRequestButton: { borderWidth: 1, borderColor: "#F0D5D5", backgroundColor: "#FFF8F8" },
    declineRequestButtonText: { color: "#C83E3E", fontSize: 12 * scale, fontWeight: "700" },
    disabledButton: { opacity: 0.65 },
    responseError: { color: "#C83E3E", fontSize: 12 * scale, lineHeight: 17 * scale, marginTop: 14 * scale },
    cancelRentalSection: { gap: 9 * scale, marginTop: 16 * scale },
    cancelRentalNote: { color: TEXT_MUTED, fontSize: 11 * scale, lineHeight: 16 * scale },
    cancelRentalButton: { minHeight: 42 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 * scale, borderWidth: 1, borderColor: "#D7D9DE", borderRadius: 8, backgroundColor: "#FFFFFF" },
    cancelRentalButtonText: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "700" },
    cancelRentalConfirmButton: { backgroundColor: "#FFF8F8", borderWidth: 1, borderColor: "#F0D5D5" },
    cancelRentalConfirmText: { color: "#C83E3E", fontSize: 12 * scale, fontWeight: "700" },
    renterDepositSection: { gap: 9 * scale, marginTop: 16 * scale },
    rentalRatingActions: { gap: 8 * scale, marginTop: 4 * scale },
    rateOwnerButton: { minHeight: 44 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 * scale, borderWidth: 1, borderColor: ORANGE, borderRadius: 8, backgroundColor: "#FFFFFF" },
    rateOwnerButtonText: { color: ORANGE, fontSize: 12 * scale, fontWeight: "700" },
    renterRentalTiming: { gap: 3 * scale },
    depositRefundNote: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 * scale },
    renterDepositNote: { color: TEXT_MUTED, fontSize: 11 * scale, lineHeight: 16 * scale, textAlign: "center" },
    inlineError: { color: "#C83E3E", fontSize: 11 * scale, lineHeight: 16 * scale, textAlign: "center" },
    payDepositButton: { minHeight: 46 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 * scale, paddingHorizontal: 12 * scale, borderRadius: 8, backgroundColor: ORANGE },
    payDepositButtonText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700", textAlign: "center" },
    editButton: { flex: 1, minHeight: 42 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 8 },
    editButtonText: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "700" },
    cancelButton: { flex: 1, minHeight: 42 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 * scale, borderWidth: 1, borderColor: "#F0D5D5", borderRadius: 8, backgroundColor: "#FFF8F8" },
    cancelButtonText: { color: "#C83E3E", fontSize: 12 * scale, fontWeight: "700" },
    stateContainer: { minHeight: 220 * scale, alignItems: "center", justifyContent: "center", padding: 22 * scale },
    stateTitle: { color: TEXT_DARK, fontSize: 17 * scale, fontWeight: "700", textAlign: "center", marginTop: 12 * scale },
    stateText: { color: TEXT_MUTED, fontSize: 13 * scale, lineHeight: 19 * scale, textAlign: "center", marginTop: 6 * scale },
    retryButton: { borderWidth: 1, borderColor: ORANGE, borderRadius: 8, paddingHorizontal: 15 * scale, paddingVertical: 9 * scale, marginTop: 15 * scale },
    retryText: { color: ORANGE, fontSize: 13 * scale, fontWeight: "700" },
    modalOverlay: { flex: 1, backgroundColor: "rgba(20, 24, 32, 0.48)", alignItems: "center", justifyContent: "center", padding: 22 * scale },
    ratingModal: { width: "100%", maxWidth: 400 * scale, gap: 12 * scale, padding: 20 * scale, borderRadius: 12, backgroundColor: "#FFFFFF" },
    ratingStars: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 * scale },
    ratingStarButton: { width: 38 * scale, height: 42 * scale, alignItems: "center", justifyContent: "center" },
    ratingValue: { color: ORANGE, fontSize: 13 * scale, fontWeight: "700", textAlign: "center" },
    ratingInput: { minHeight: 76 * scale, padding: 10 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 7, color: TEXT_DARK, textAlignVertical: "top" },
    editModal: { width: "100%", maxWidth: 420, maxHeight: "90%", backgroundColor: "#FFFFFF", borderRadius: 12, padding: 22 * scale },
    cancelModal: { width: "100%", maxWidth: 380, backgroundColor: "#FFFFFF", borderRadius: 12, padding: 22 * scale, alignItems: "center" },
    acceptedModal: { width: "100%", maxWidth: 380, backgroundColor: "#FFFFFF", borderRadius: 12, padding: 22 * scale, alignItems: "center" },
    depositPaymentModal: { width: "100%", maxWidth: 420, maxHeight: "90%", backgroundColor: "#FFFFFF", borderRadius: 12, padding: 22 * scale },
    depositPaymentContent: { gap: 12 * scale, paddingBottom: 2 * scale },
    depositAmount: { color: TEXT_DARK, fontSize: 22 * scale, fontWeight: "800", textAlign: "center" },
    depositPaymentLabel: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "700" },
    depositPaymentMethods: { flexDirection: "row", gap: 8 * scale },
    depositPaymentMethod: { flex: 1, minHeight: 42 * scale, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 8 },
    depositPaymentMethodSelected: { borderColor: ORANGE, backgroundColor: "#FFF7F2" },
    depositPaymentMethodText: { color: TEXT_DARK, fontSize: 11 * scale, fontWeight: "700" },
    depositQrHint: { color: TEXT_MUTED, fontSize: 11 * scale, lineHeight: 16 * scale, textAlign: "center" },
    depositQrCode: { alignSelf: "center", padding: 10 * scale, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: BORDER, borderRadius: 8 },
    acceptedIcon: { width: 46 * scale, height: 46 * scale, borderRadius: 23 * scale, backgroundColor: "#E8F5EE", alignItems: "center", justifyContent: "center", marginBottom: 14 * scale },
    modalIcon: { width: 46 * scale, height: 46 * scale, borderRadius: 23 * scale, backgroundColor: "#FFF0F0", alignItems: "center", justifyContent: "center", marginBottom: 14 * scale },
    modalTitle: { color: TEXT_DARK, fontSize: 18 * scale, fontWeight: "700", textAlign: "center" },
    modalMessage: { color: TEXT_MUTED, fontSize: 13 * scale, lineHeight: 19 * scale, textAlign: "center", marginTop: 8 * scale },
    editHint: { color: TEXT_MUTED, fontSize: 12 * scale, marginTop: 5 * scale, marginBottom: 12 * scale },
    inputLabel: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "700", marginTop: 10 * scale, marginBottom: 6 * scale },
    input: { minHeight: 42 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 8, paddingHorizontal: 11 * scale, color: TEXT_DARK, fontSize: 13 * scale, backgroundColor: "#FFFFFF" },
    editAddressInputContainer: { minHeight: 70 * scale, flexDirection: "row", alignItems: "stretch", borderWidth: 1, borderColor: BORDER, borderRadius: 8, backgroundColor: "#FFFFFF", overflow: "hidden" },
    editAddressTextInput: { flex: 1, minWidth: 0, minHeight: 70 * scale, paddingHorizontal: 11 * scale, paddingVertical: 10 * scale, color: TEXT_DARK, fontSize: 13 * scale, textAlignVertical: "top" },
    editLocationButton: { minHeight: 70 * scale, minWidth: 44 * scale, alignItems: "center", justifyContent: "center", borderLeftWidth: 1, borderLeftColor: BORDER },
    editProfileAddressButton: { minHeight: 40 * scale, marginTop: 8 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 8 },
    editUseAddressText: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "600" },
    modalError: { color: "#C83E3E", fontSize: 12 * scale, lineHeight: 17 * scale, marginTop: 12 * scale },
    modalActions: { flexDirection: "row", justifyContent: "center", gap: 10 * scale, marginTop: 20 * scale },
    archiveModal: { width: "90%", maxWidth: 380 * scale, alignItems: "stretch", gap: 14 * scale, marginHorizontal: 20 * scale, padding: 22 * scale, borderRadius: 12, backgroundColor: "#FFFFFF" },
    archiveModalActions: { flexDirection: "row", gap: 8 * scale, width: "100%", marginTop: 4 * scale },
    modalSecondaryButton: { flex: 1, minHeight: 42 * scale, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#D8DBE3", borderRadius: 7 },
    modalSecondaryText: { color: "#344563", fontSize: 12 * scale, fontWeight: "700" },
    archiveModalButton: { flex: 1, minHeight: 50 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 * scale, borderRadius: 7, backgroundColor: "#B06D6D" },
    modalButton: { minHeight: 42 * scale, minWidth: 145 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 * scale, borderRadius: 8, paddingHorizontal: 14 * scale },
    modalCancelButton: { borderWidth: 1, borderColor: BORDER, backgroundColor: "#FFFFFF" },
    modalCancelText: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "600" },
    saveButton: { backgroundColor: ORANGE },
    confirmButton: { backgroundColor: "#C83E3E" },
    acceptedButton: { alignSelf: "stretch", marginTop: 20 * scale, backgroundColor: "#28734A" },
    modalPrimaryText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700" },
  });
}
