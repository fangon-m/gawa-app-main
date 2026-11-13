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
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Location from "expo-location";
import MapView, { Marker, Polyline } from "react-native-maps";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { ArrowLeft, CalendarDays, Check, ChevronDown, ChevronUp, ImagePlus, MapPin, Star, UserRound, X } from "lucide-react-native";
import { ReportIssueButton } from "../ReportIssue";
import { notifyInteraction } from "../../lib/notifications";
import { getSupabaseClient } from "../../lib/supabase";

const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const ORANGE = "#E87B3E";
const SLATE = "#3F4C6B";
const BORDER = "#E3E5EA";
const ROUTE_PROXIMITY_METERS = 100;

type RentalRequest = {
  request_id: string;
  listing_id: string;
  requester_id: string;
  requested_start_date: string;
  requested_end_date: string;
  delivery_address: string | null;
  rental_period: "day" | "week" | null;
  total_price: number | string | null;
  security_deposit_paid: number | string | null;
  security_deposit_payment_method: string | null;
  security_deposit_paid_at: string | null;
  security_deposit_escrow: {
    status: string;
    amount: number | string;
    held_at: string;
  } | null;
  out_for_delivery_at: string | null;
  owner_confirmed_handover_at: string | null;
  renter_confirmed_delivery_at: string | null;
  rental_started_at: string | null;
  rental_due_at: string | null;
  returned_at: string | null;
  return_condition: "no_damage" | "damaged" | null;
  return_damage_images_url: string[];
  has_rated_renter: boolean;
  created_at: string;
};

type EquipmentDetails = {
  equipment_name: string;
  equipment_images_url: string[] | null;
};

type RenterDetails = {
  first_name: string | null;
  last_name: string | null;
  profile_image_url: string | null;
  phone: string | null;
  email: string | null;
};

type Coordinates = { latitude: number; longitude: number };
type RouteResponse = {
  code: string;
  routes?: {
    geometry?: {
      coordinates?: [number, number][];
    };
  }[];
};

function distanceInMeters(from: Coordinates, to: Coordinates): number {
  const radians = (degrees: number) => degrees * (Math.PI / 180);
  const latitudeDifference = radians(to.latitude - from.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  const haversine =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(longitudeDifference / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString("en-US", {
      timeZone: "Asia/Manila",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
}

function formatCurrency(value: number | string | null): string {
  if (value == null) return "Not recorded";
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "Not recorded";
}

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function EquipmentOwnerRentalDetailScreen() {
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [rental, setRental] = useState<RentalRequest | null>(null);
  const [equipment, setEquipment] = useState<EquipmentDetails | null>(null);
  const [renter, setRenter] = useState<RenterDetails | null>(null);
  const [deliveryLocation, setDeliveryLocation] = useState<Coordinates | null>(null);
  const [ownerLocation, setOwnerLocation] = useState<Coordinates | null>(null);
  const [roadRoute, setRoadRoute] = useState<Coordinates[]>([]);
  const [mapError, setMapError] = useState<string | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isMarkingDelivery, setIsMarkingDelivery] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [isRentalInfoExpanded, setIsRentalInfoExpanded] = useState(false);
  const [isRenterInfoExpanded, setIsRenterInfoExpanded] = useState(false);
  const [locationSharingError, setLocationSharingError] = useState<string | null>(null);
  const [hasReachedReturnDue, setHasReachedReturnDue] = useState(false);
  const [isReturnConfirmationVisible, setIsReturnConfirmationVisible] = useState(false);
  const [isDamageConfirmationVisible, setIsDamageConfirmationVisible] = useState(false);
  const [hasNoReturnDamage, setHasNoReturnDamage] = useState(false);
  const [damageImageUris, setDamageImageUris] = useState<string[]>([]);
  const [damageImageError, setDamageImageError] = useState<string | null>(null);
  const [isRatingModalVisible, setIsRatingModalVisible] = useState(false);
  const [clientRating, setClientRating] = useState(0);
  const [clientRatingComment, setClientRatingComment] = useState("");
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [isRatingSubmitting, setIsRatingSubmitting] = useState(false);
  const liveMapRef = useRef<MapView | null>(null);

  const loadRental = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    setMapError(null);
    setRouteError(null);
    setDeliveryLocation(null);
    setOwnerLocation(null);
    setRoadRoute([]);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Sign in to view this rental.");

      const { data, error } = await supabase
        .from("equipment_requests")
        .select("request_id, listing_id, requester_id, requested_start_date, requested_end_date, delivery_address, rental_period, total_price, security_deposit_paid, security_deposit_payment_method, security_deposit_paid_at, out_for_delivery_at, owner_confirmed_handover_at, renter_confirmed_delivery_at, rental_started_at, rental_due_at, returned_at, created_at")
        .eq("request_id", requestId)
        .eq("owner_id", user.id)
        .eq("request_status", "approved")
        .not("security_deposit_paid", "is", null)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("This rental could not be found.");

      const row = data as Omit<RentalRequest, "security_deposit_escrow" | "has_rated_renter" | "return_condition" | "return_damage_images_url">;
      const { data: existingReview, error: reviewError } = await supabase
        .from("reviews")
        .select("review_id")
        .eq("reviewer_id", user.id)
        .eq("equipment_rental_request_id", row.request_id)
        .maybeSingle();
      if (reviewError) throw reviewError;
      const [
        { data: equipmentData, error: equipmentError },
        { data: renterData, error: renterError },
        { data: escrowData, error: escrowError },
        { data: equipmentRentalData, error: equipmentRentalError },
      ] = await Promise.all([
        supabase.from("equipment_listings").select("equipment_name, equipment_images_url").eq("listing_id", row.listing_id).maybeSingle(),
        supabase.from("users_table").select("first_name, last_name, profile_image_url, phone, email").eq("id", row.requester_id).maybeSingle(),
        supabase.from("equipment_security_deposit_escrow").select("status, amount, held_at").eq("request_id", row.request_id).maybeSingle(),
        supabase.from("equipment_rentals").select("return_condition, return_damage_images_url").eq("request_id", row.request_id).maybeSingle(),
      ]);
      if (equipmentError) throw equipmentError;
      if (renterError) throw renterError;
      if (escrowError) throw escrowError;
      if (equipmentRentalError) throw equipmentRentalError;
      setRental({
        ...row,
        has_rated_renter: Boolean(existingReview),
        return_condition: equipmentRentalData?.return_condition ?? null,
        return_damage_images_url: equipmentRentalData?.return_damage_images_url ?? [],
        security_deposit_escrow: escrowData,
      });
      setEquipment(equipmentData as EquipmentDetails | null);
      setRenter(renterData as RenterDetails | null);

      if (row.returned_at) {
        setMapError(null);
      } else if (!row.delivery_address?.trim()) {
        setMapError("No delivery address was provided for this rental.");
      } else {
        try {
          const [location] = await Location.geocodeAsync(row.delivery_address);
          if (location) {
            const destination = { latitude: location.latitude, longitude: location.longitude };
            try {
              const permission = await Location.requestForegroundPermissionsAsync();
              if (!permission.granted) {
                throw new Error("Location permission is needed to show the route from your location.");
              }
              const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
              const currentLocation = { latitude: position.coords.latitude, longitude: position.coords.longitude };
              setOwnerLocation(currentLocation);

              if (distanceInMeters(currentLocation, destination) <= ROUTE_PROXIMITY_METERS) {
                setRoadRoute([]);
              } else {
                void (async () => {
                  try {
                    const routeResponse = await fetch(
                      `https://router.project-osrm.org/route/v1/driving/${currentLocation.longitude},${currentLocation.latitude};${destination.longitude},${destination.latitude}?overview=full&geometries=geojson`,
                    );
                    if (!routeResponse.ok) {
                      throw new Error(`Road route request failed with status ${routeResponse.status}.`);
                    }
                    const routeData = (await routeResponse.json()) as RouteResponse;
                    const routeCoordinates = routeData.routes?.[0]?.geometry?.coordinates;
                    if (routeData.code !== "Ok" || !routeCoordinates || routeCoordinates.length < 2) {
                      throw new Error("No driving route was found between these locations.");
                    }
                    setRoadRoute(routeCoordinates.map(([longitude, latitude]) => ({ latitude, longitude })));
                    setRouteError(null);
                  } catch (error) {
                    console.error("Failed to load equipment rental road route:", error);
                    setRouteError(error instanceof Error ? error.message : "Could not load the road route.");
                  }
                })();
              }
            } catch (error) {
              console.error("Failed to get equipment owner location for rental route:", error);
              setRouteError(error instanceof Error ? error.message : "Could not get your current location.");
            }
            setDeliveryLocation(destination);
          } else {
            setMapError("The delivery address could not be located on the map.");
          }
        } catch (error) {
          console.error("Failed to locate equipment rental delivery address:", error);
          setMapError("Could not locate the delivery address on the map.");
        }
      }
    } catch (error) {
      console.error("Failed to load equipment owner rental details:", error);
      setLoadError(error instanceof Error ? error.message : "Could not load this rental.");
    } finally {
      setIsLoading(false);
    }
  }, [requestId]);

  useFocusEffect(useCallback(() => {
    void loadRental();
  }, [loadRental]));

  useEffect(() => {
    if (!rental?.request_id) return;
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel(`equipment-rental-status-${rental.request_id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "equipment_requests",
          filter: `request_id=eq.${rental.request_id}`,
        },
        (payload) => {
          const updatedRequest = payload.new as Partial<RentalRequest>;
          setRental((current) => current
            ? {
                ...current,
                out_for_delivery_at: updatedRequest.out_for_delivery_at ?? current.out_for_delivery_at,
                owner_confirmed_handover_at:
                  updatedRequest.owner_confirmed_handover_at ?? current.owner_confirmed_handover_at,
                renter_confirmed_delivery_at:
                  updatedRequest.renter_confirmed_delivery_at ?? current.renter_confirmed_delivery_at,
                rental_started_at: updatedRequest.rental_started_at ?? current.rental_started_at,
                rental_due_at: updatedRequest.rental_due_at ?? current.rental_due_at,
                returned_at: updatedRequest.returned_at ?? current.returned_at,
              }
            : current);
        },
      )
      .subscribe((status, error) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Equipment rental status subscription failed:", error ?? status);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [rental?.request_id]);

  const isSharingDeliveryLocation = Boolean(
    rental?.out_for_delivery_at && !rental.owner_confirmed_handover_at && !rental.returned_at,
  );
  const rentalRequestId = rental?.request_id;

  useEffect(() => {
    if (!isSharingDeliveryLocation || !rentalRequestId) return;

    let isActive = true;
    let locationSubscription: Location.LocationSubscription | null = null;
    const publishLocation = async (coordinates: Coordinates) => {
      const { error } = await getSupabaseClient().rpc("update_equipment_rental_owner_location", {
        p_request_id: rentalRequestId,
        p_latitude: coordinates.latitude,
        p_longitude: coordinates.longitude,
      });
      if (error) throw error;
      if (isActive) {
        setOwnerLocation(coordinates);
        setLocationSharingError(null);
      }
    };

    const startLocationSharing = async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) {
          throw new Error("Allow location access to share your live location during delivery.");
        }

        const currentPosition = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (!isActive) return;
        await publishLocation({
          latitude: currentPosition.coords.latitude,
          longitude: currentPosition.coords.longitude,
        });
        if (!isActive) return;

        locationSubscription = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 5000, distanceInterval: 10 },
          (position) => {
            void publishLocation({
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
            }).catch((error: unknown) => {
              console.error("Failed to share equipment rental delivery location:", error);
              if (isActive) {
                setLocationSharingError(error instanceof Error ? error.message : "Could not update your shared location.");
              }
            });
          },
        );
      } catch (error) {
        console.error("Failed to start equipment rental location sharing:", error);
        if (isActive) {
          setLocationSharingError(error instanceof Error ? error.message : "Could not start location sharing.");
        }
      }
    };

    setLocationSharingError(null);
    void startLocationSharing();
    return () => {
      isActive = false;
      locationSubscription?.remove();
    };
  }, [isSharingDeliveryLocation, rentalRequestId]);

  useEffect(() => {
    if (!isSharingDeliveryLocation || !isMapExpanded) return;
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
  }, [deliveryLocation, isMapExpanded, isSharingDeliveryLocation, ownerLocation]);

  const isStartDateToday = Boolean(
    rental && rental.requested_start_date.slice(0, 10) === localDateKey(new Date()),
  );
  useEffect(() => {
    const dueTimestamp = rental?.rental_due_at ? new Date(rental.rental_due_at).getTime() : Number.NaN;
    if (!Number.isFinite(dueTimestamp)) {
      setHasReachedReturnDue(false);
      return;
    }
    const remainingMs = dueTimestamp - Date.now();
    if (remainingMs <= 0) {
      setHasReachedReturnDue(true);
      return;
    }
    setHasReachedReturnDue(false);
    const timeout = setTimeout(() => setHasReachedReturnDue(Date.now() >= dueTimestamp), remainingMs);
    return () => clearTimeout(timeout);
  }, [rental?.rental_due_at]);
  const rentalStatus = rental?.returned_at
    ? "Returned"
    : rental?.renter_confirmed_delivery_at && hasReachedReturnDue
      ? "Return Due"
    : rental?.owner_confirmed_handover_at && rental.renter_confirmed_delivery_at
      ? "Delivered"
      : rental?.out_for_delivery_at
        ? "Delivery"
        : "Pending";

  const markOutForDelivery = async () => {
    if (!rental || !isStartDateToday || rental.out_for_delivery_at || isMarkingDelivery || rental.returned_at) return;
    setIsMarkingDelivery(true);
    setActionError(null);
    try {
      const { data, error } = await getSupabaseClient().rpc("mark_equipment_rental_out_for_delivery", {
        p_request_id: rental.request_id,
      });
      if (error) throw error;
      await notifyInteraction({
        entity: "equipment_request",
        entityId: rental.request_id,
        event: "delivery_started",
      });
      setRental({ ...rental, out_for_delivery_at: typeof data === "string" ? data : new Date().toISOString() });
    } catch (error) {
      console.error("Failed to mark equipment rental out for delivery:", error);
      setActionError(error instanceof Error ? error.message : "Could not update the delivery status. Please try again.");
    } finally {
      setIsMarkingDelivery(false);
    }
  };

  const markReturned = async (hasDamage: boolean) => {
    if (!rental || !rental.owner_confirmed_handover_at || !rental.renter_confirmed_delivery_at || !hasReachedReturnDue || rental.returned_at || isMarkingDelivery) return;
    if (hasDamage && damageImageUris.length === 0) {
      setDamageImageError("Add at least one supporting image of the damage.");
      return;
    }

    setIsMarkingDelivery(true);
    setActionError(null);
    setDamageImageError(null);
    const supabase = getSupabaseClient();
    const uploadedImagePaths: string[] = [];
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Sign in to update this rental.");

      const damageImageUrls: string[] = [];
      for (const [index, uri] of (hasDamage ? damageImageUris : []).entries()) {
        const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) {
          bytes[byteIndex] = binary.charCodeAt(byteIndex);
        }
        const path = `${user.id}/${rental.request_id}/return-damage-${Date.now()}-${index}.jpg`;
        const { error: uploadError } = await supabase.storage
          .from("equipment-return-damage-images")
          .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
        if (uploadError) throw uploadError;
        uploadedImagePaths.push(path);
        damageImageUrls.push(
          supabase.storage.from("equipment-return-damage-images").getPublicUrl(path).data.publicUrl,
        );
      }

      let { data, error } = await supabase.rpc("mark_equipment_rental_returned", {
        p_request_id: rental.request_id,
        p_has_damage: hasDamage,
        p_damage_images_url: damageImageUrls,
      });
      if (
        error
        && !hasDamage
        && (error.code === "42883" || /schema cache|function .*mark_equipment_rental_returned/i.test(error.message))
      ) {
        ({ data, error } = await supabase.rpc("mark_equipment_rental_returned", {
          p_request_id: rental.request_id,
          p_has_damage: hasDamage,
        }));
      }
      if (error) throw error;
      await notifyInteraction({
        entity: "equipment_request",
        entityId: rental.request_id,
        event: "rental_returned",
      });
      setRental({
        ...rental,
        returned_at: typeof data === "string" ? data : new Date().toISOString(),
        return_condition: hasDamage ? "damaged" : "no_damage",
        return_damage_images_url: damageImageUrls,
        security_deposit_escrow: rental.security_deposit_escrow
          ? { ...rental.security_deposit_escrow, status: hasDamage ? "released" : "refunded" }
          : rental.security_deposit_escrow,
      });
      setDamageImageUris([]);
      setIsReturnConfirmationVisible(false);
      setIsDamageConfirmationVisible(false);
    } catch (error) {
      if (uploadedImagePaths.length > 0) {
        const { error: cleanupError } = await supabase.storage
          .from("equipment-return-damage-images")
          .remove(uploadedImagePaths);
        if (cleanupError) console.error("Failed to remove uncommitted return damage images:", cleanupError);
      }
      console.error("Failed to mark equipment rental returned:", error);
      setActionError(error instanceof Error ? error.message : "Could not update the rental status. Please try again.");
    } finally {
      setIsMarkingDelivery(false);
    }
  };

  const chooseDamageImage = async () => {
    if (damageImageUris.length >= 5) return;
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setDamageImageError("Photo library permission is required to add damage images.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.8,
        allowsEditing: true,
      });
      if (!result.canceled && result.assets[0]) {
        setDamageImageUris((current) => current.length < 5 ? [...current, result.assets[0].uri] : current);
        setDamageImageError(null);
      }
    } catch (error) {
      console.error("Failed to select equipment return damage image:", error);
      setDamageImageError("Could not open your photo library. Please try again.");
    }
  };

  const submitClientRating = async () => {
    if (!rental || clientRating <= 0 || isRatingSubmitting) return;
    setIsRatingSubmitting(true);
    setRatingError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Sign in to rate this client.");
      const { error } = await supabase.from("reviews").insert({
        reviewer_id: user.id,
        reviewee_id: rental.requester_id,
        equipment_rental_request_id: rental.request_id,
        rating: clientRating,
        comment: clientRatingComment.trim() || null,
      });
      if (error) throw error;
      await notifyInteraction({
        entity: "equipment_request",
        entityId: rental.request_id,
        event: "rental_review_received",
      });
      setRental((current) => current ? { ...current, has_rated_renter: true } : current);
      setIsRatingModalVisible(false);
      setClientRating(0);
      setClientRatingComment("");
    } catch (error) {
      console.error("Failed to submit renter rating:", error);
      setRatingError(error instanceof Error ? error.message : "Could not submit your rating. Please try again.");
    } finally {
      setIsRatingSubmitting(false);
    }
  };

  const confirmHandover = async () => {
    if (!rental || !rental.out_for_delivery_at || rental.owner_confirmed_handover_at || isMarkingDelivery) return;
    setIsMarkingDelivery(true);
    setActionError(null);
    try {
      const { data, error } = await getSupabaseClient().rpc("owner_confirm_equipment_rental_handover", {
        p_request_id: rental.request_id,
      });
      if (error) throw error;
      await notifyInteraction({
        entity: "equipment_request",
        entityId: rental.request_id,
        event: "handover_confirmed",
      });
      setRental({ ...rental, owner_confirmed_handover_at: typeof data === "string" ? data : new Date().toISOString() });
      setOwnerLocation(null);
    } catch (error) {
      console.error("Failed to confirm equipment rental handover:", error);
      setActionError(error instanceof Error ? error.message : "Could not confirm the handover. Please try again.");
    } finally {
      setIsMarkingDelivery(false);
    }
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.8} accessibilityLabel="Go back">
          <ArrowLeft size={18} color={TEXT_DARK} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Rental Details</Text>
      </View>
      {isLoading ? (
        <View style={styles.state}><ActivityIndicator color={ORANGE} /><Text style={styles.stateText}>Loading rental details...</Text></View>
      ) : loadError ? (
        <View style={styles.state}>
          <Text style={styles.stateTitle}>Could Not Load Rental</Text>
          <Text style={styles.stateText}>{loadError}</Text>
          <TouchableOpacity onPress={() => { void loadRental(); }}><Text style={styles.retry}>Try again</Text></TouchableOpacity>
        </View>
      ) : rental ? (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.rentalHeading}>
            <View style={styles.rentalHeadingCopy}>
              <Text style={styles.equipmentName}>{equipment?.equipment_name ?? "Equipment rental"}</Text>
              <Text style={styles.statusLine}>Rental status: {rentalStatus}</Text>
            </View>
            <ReportIssueButton
              targetType="equipment_rental"
              targetId={rental.request_id}
              targetTitle={equipment?.equipment_name ?? "this equipment"}
              reportTitle="Report Equipment Rental"
              compact
            />
          </View>

          <View style={styles.infoCard}>
            <TouchableOpacity style={styles.sectionHeader} onPress={() => setIsMapExpanded((expanded) => !expanded)} activeOpacity={0.8}>
              <View style={styles.sectionHeading}>
                <MapPin size={16} color={ORANGE} />
                <Text style={styles.sectionTitle}>Map and Location</Text>
              </View>
              {isMapExpanded ? <ChevronUp size={18} color={SLATE} /> : <ChevronDown size={18} color={SLATE} />}
            </TouchableOpacity>
            {isMapExpanded && (
              <View style={styles.sectionBody}>
                {deliveryLocation ? (
                  <MapView
                    ref={liveMapRef}
                    style={styles.map}
                    initialRegion={{
                      latitude: ownerLocation
                        ? (ownerLocation.latitude + deliveryLocation.latitude) / 2
                        : deliveryLocation.latitude,
                      longitude: ownerLocation
                        ? (ownerLocation.longitude + deliveryLocation.longitude) / 2
                        : deliveryLocation.longitude,
                      latitudeDelta: ownerLocation
                        ? Math.max(Math.abs(ownerLocation.latitude - deliveryLocation.latitude) * 2.2, 0.01)
                        : 0.025,
                      longitudeDelta: ownerLocation
                        ? Math.max(Math.abs(ownerLocation.longitude - deliveryLocation.longitude) * 2.2, 0.01)
                        : 0.025,
                    }}
                  >
                    {ownerLocation && <Marker coordinate={ownerLocation} title="Owner's current location" pinColor="#2D6CDF" />}
                    <Marker coordinate={deliveryLocation} title="Delivery address" pinColor={ORANGE} />
                    {roadRoute.length > 1 && <Polyline coordinates={roadRoute} strokeColor={SLATE} strokeWidth={4} />}
                  </MapView>
                ) : (
                  <Text style={styles.detailValue}>{mapError ?? "Map location unavailable."}</Text>
                )}
                {!!rental.delivery_address && <Text style={styles.detailValue}>{rental.delivery_address}</Text>}
                {!!routeError && <Text style={styles.routeError}>Road route unavailable: {routeError}</Text>}
                {!routeError && roadRoute.length > 1 && ownerLocation && deliveryLocation
                  && distanceInMeters(ownerLocation, deliveryLocation) > ROUTE_PROXIMITY_METERS
                  && <Text style={styles.routeHint}>Driving route from your current location</Text>}
              </View>
            )}
          </View>

          <View style={styles.infoCard}>
            <TouchableOpacity style={styles.sectionHeader} onPress={() => setIsRentalInfoExpanded((expanded) => !expanded)} activeOpacity={0.8}>
              <View style={styles.sectionHeading}>
                <CalendarDays size={16} color={ORANGE} />
                <Text style={styles.sectionTitle}>Rental Information</Text>
              </View>
              {isRentalInfoExpanded ? <ChevronUp size={18} color={SLATE} /> : <ChevronDown size={18} color={SLATE} />}
            </TouchableOpacity>
            {isRentalInfoExpanded && (
              <View style={styles.sectionBody}>
                <DetailRow label="Rental dates" value={`${formatDate(rental.requested_start_date)} to ${formatDate(rental.requested_end_date)}`} styles={styles} />
                {rental.rental_started_at && (
                  <DetailRow label="Rental period started" value={formatTimestamp(rental.rental_started_at)} styles={styles} />
                )}
                {rental.rental_due_at && (
                  <DetailRow label="Return due" value={formatTimestamp(rental.rental_due_at)} styles={styles} />
                )}
                <DetailRow label="Rental pricing" value={rental.rental_period ? `Per ${rental.rental_period}` : "Not recorded"} styles={styles} />
                <DetailRow label="Total rental payment" value={formatCurrency(rental.total_price)} styles={styles} />
                <DetailRow label="Security deposit paid" value={formatCurrency(rental.security_deposit_paid)} styles={styles} />
                <DetailRow label="Deposit payment method" value={rental.security_deposit_payment_method ?? "Not recorded"} styles={styles} />
                <DetailRow label="Mock trust account" value={rental.security_deposit_escrow?.status.replaceAll("_", " ") ?? "Not recorded"} styles={styles} />
                {!!rental.security_deposit_paid_at && (
                  <DetailRow label="Deposit paid on" value={new Date(rental.security_deposit_paid_at).toLocaleString()} styles={styles} />
                )}
              </View>
            )}
          </View>

          <View style={styles.infoCard}>
            <TouchableOpacity style={styles.sectionHeader} onPress={() => setIsRenterInfoExpanded((expanded) => !expanded)} activeOpacity={0.8}>
              <View style={styles.sectionHeading}>
                <UserRound size={16} color={ORANGE} />
                <Text style={styles.sectionTitle}>Renter Information</Text>
              </View>
              {isRenterInfoExpanded ? <ChevronUp size={18} color={SLATE} /> : <ChevronDown size={18} color={SLATE} />}
            </TouchableOpacity>
            {isRenterInfoExpanded && (
              <View style={styles.renterRow}>
                {renter?.profile_image_url
                  ? <Image source={{ uri: renter.profile_image_url }} style={styles.avatar} />
                  : <View style={styles.avatarPlaceholder}><Text style={styles.avatarInitial}>{renter?.first_name?.[0]?.toUpperCase() ?? "R"}</Text></View>}
                <View style={styles.renterDetails}>
                  <Text style={styles.renterName}>{[renter?.first_name, renter?.last_name].filter(Boolean).join(" ") || "Renter"}</Text>
                  {!!renter?.phone && <Text style={styles.detailValue}>Phone: {renter.phone}</Text>}
                  {!!renter?.email && <Text style={styles.detailValue}>Email: {renter.email}</Text>}
                </View>
              </View>
            )}
          </View>

          {isStartDateToday && !rental.out_for_delivery_at && !rental.returned_at && (
            <View style={styles.deliveryAction}>
              <Text style={styles.subtleNote}>Is the equipment ready to deliver?</Text>
              {actionError && <Text style={styles.errorText}>{actionError}</Text>}
              <TouchableOpacity
                style={[styles.deliveryButton, isMarkingDelivery && styles.disabledButton]}
                onPress={() => { void markOutForDelivery(); }}
                disabled={isMarkingDelivery}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                {isMarkingDelivery ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Check size={17} color="#FFFFFF" />}
                <Text style={styles.deliveryButtonText}>Out for delivery</Text>
              </TouchableOpacity>
            </View>
          )}
          {rental.out_for_delivery_at && !rental.owner_confirmed_handover_at && !rental.returned_at && (
            <View style={styles.deliveryAction}>
              <Text style={styles.subtleNote}>Confirm the handover after you have given the equipment to the renter.</Text>
              {!!locationSharingError && <Text style={styles.errorText}>{locationSharingError}</Text>}
              {actionError && <Text style={styles.errorText}>{actionError}</Text>}
              <TouchableOpacity
                style={[styles.deliveryButton, isMarkingDelivery && styles.disabledButton]}
                onPress={() => { void confirmHandover(); }}
                disabled={isMarkingDelivery}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                {isMarkingDelivery ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Check size={17} color="#FFFFFF" />}
                <Text style={styles.deliveryButtonText}>Confirm Handover</Text>
              </TouchableOpacity>
            </View>
          )}
          {rental.owner_confirmed_handover_at && !rental.renter_confirmed_delivery_at && !rental.returned_at && (
            <Text style={styles.subtleNote}>Waiting for the renter to confirm the handover.</Text>
          )}
          {rental.owner_confirmed_handover_at && rental.renter_confirmed_delivery_at && !rental.returned_at && (
            <View style={styles.deliveryAction}>
              {hasReachedReturnDue && (
                <Text style={styles.subtleNote}>Has the equipment been returned to you?</Text>
              )}
              {actionError && <Text style={styles.errorText}>{actionError}</Text>}
              {!hasReachedReturnDue && (
                <Text style={styles.subtleNote}>
                  The return can be recorded once the rental is due{rental.rental_due_at ? ` (${formatTimestamp(rental.rental_due_at)})` : ""}.
                </Text>
              )}
              <TouchableOpacity
                style={[styles.deliveryButton, (!hasReachedReturnDue || isMarkingDelivery) && styles.disabledButton]}
                onPress={() => {
                  setHasNoReturnDamage(false);
                  setDamageImageUris([]);
                  setDamageImageError(null);
                  setIsReturnConfirmationVisible(true);
                }}
                disabled={!hasReachedReturnDue || isMarkingDelivery}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                {isMarkingDelivery ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Check size={17} color="#FFFFFF" />}
                <Text style={styles.deliveryButtonText}>Mark as Returned</Text>
              </TouchableOpacity>
            </View>
          )}
          {rental.returned_at && (
            <>
              <Text style={styles.subtleNote}>
                {rental.return_condition === "damaged"
                  ? "The equipment was marked as damaged, and the security deposit was released to you."
                  : "The equipment has been marked as returned, and the security deposit was refunded to the renter."}
              </Text>
              {rental.return_damage_images_url.length > 0 && (
                <View style={styles.savedDamageImages}>
                  <Text style={styles.damageImageLabel}>Damage supporting images</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.savedDamageImageList}>
                    {rental.return_damage_images_url.map((uri) => (
                      <Image key={uri} source={{ uri }} style={styles.savedDamageImage} resizeMode="cover" />
                    ))}
                  </ScrollView>
                </View>
              )}
              {!rental.has_rated_renter && (
                <TouchableOpacity
                  style={styles.deliveryButton}
                  onPress={() => {
                    setRatingError(null);
                    setIsRatingModalVisible(true);
                  }}
                  accessibilityRole="button"
                >
                  <Star size={17} color="#FFFFFF" />
                  <Text style={styles.deliveryButtonText}>Rate Client</Text>
                </TouchableOpacity>
              )}
              {rental.has_rated_renter && <Text style={styles.subtleNote}>You rated this client.</Text>}
            </>
          )}

          {!rental.renter_confirmed_delivery_at && (
            <Text style={styles.prepareNote}>Prepare the equipment for the scheduled rental and deliver it to the renter’s address.</Text>
          )}
        </ScrollView>
      ) : null}
      <Modal
        visible={isReturnConfirmationVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isMarkingDelivery) setIsReturnConfirmationVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.confirmationModal}>
            <Text style={styles.modalTitle}>Confirm Equipment Return</Text>
            <Text style={styles.modalMessage}>
              Confirm that the equipment has been returned. Check the box if there are no damages.
            </Text>
            {!!actionError && <Text style={styles.errorText}>{actionError}</Text>}
            <TouchableOpacity
              style={styles.damageCheckbox}
              activeOpacity={0.8}
              onPress={() => setHasNoReturnDamage((checked) => !checked)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: hasNoReturnDamage }}
            >
              <View style={[styles.checkboxBox, hasNoReturnDamage && styles.checkboxBoxChecked]}>
                {hasNoReturnDamage && <Check size={14} color="#FFFFFF" />}
              </View>
              <Text style={styles.checkboxText}>The equipment has no damages</Text>
            </TouchableOpacity>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalSecondaryButton}
                disabled={isMarkingDelivery}
                onPress={() => setIsReturnConfirmationVisible(false)}
              >
                <Text style={styles.modalSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalPrimaryButton}
                disabled={isMarkingDelivery}
                onPress={() => {
                  if (hasNoReturnDamage) {
                    void markReturned(false);
                  } else {
                    setIsReturnConfirmationVisible(false);
                    setIsDamageConfirmationVisible(true);
                  }
                }}
              >
                {isMarkingDelivery && <ActivityIndicator size="small" color="#FFFFFF" />}
                <Text style={styles.modalPrimaryText}>
                  {hasNoReturnDamage ? "Confirm Return" : "Continue"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isDamageConfirmationVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isMarkingDelivery) setIsDamageConfirmationVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.confirmationModal}>
            <Text style={styles.modalTitle}>Confirm reported damage</Text>
            <Text style={styles.modalMessage}>
              You are marking the equipment as damaged. The security deposit of {formatCurrency(rental?.security_deposit_paid ?? null)} will be released to you instead of refunded to the renter.
            </Text>
            {!!actionError && <Text style={styles.errorText}>{actionError}</Text>}
            <Text style={styles.damageImageLabel}>
              Supporting Images <Text style={styles.requiredAsterisk}>*</Text>
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.damageImageList}>
              {damageImageUris.map((uri, index) => (
                <View key={`${uri}-${index}`} style={styles.damageImagePreview}>
                  <Image source={{ uri }} style={styles.damageImage} resizeMode="cover" />
                  <TouchableOpacity
                    style={styles.removeDamageImage}
                    onPress={() => setDamageImageUris((current) => current.filter((_, imageIndex) => imageIndex !== index))}
                    disabled={isMarkingDelivery}
                    accessibilityLabel={`Remove damage image ${index + 1}`}
                  >
                    <X size={14} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ))}
              {damageImageUris.length < 5 && (
                <TouchableOpacity
                  style={styles.addDamageImage}
                  onPress={() => { void chooseDamageImage(); }}
                  disabled={isMarkingDelivery}
                  accessibilityRole="button"
                >
                  <ImagePlus size={22} color={ORANGE} />
                  <Text style={styles.addDamageImageText}>Add Image</Text>
                </TouchableOpacity>
              )}
            </ScrollView>
            <Text style={styles.damageImageHint}>Add at least one image showing the damage.</Text>
            {!!damageImageError && <Text style={styles.errorText}>{damageImageError}</Text>}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalSecondaryButton}
                disabled={isMarkingDelivery}
                onPress={() => {
                  setIsDamageConfirmationVisible(false);
                  setIsReturnConfirmationVisible(true);
                }}
              >
                <Text style={styles.modalSecondaryText}>Go Back</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalPrimaryButton, damageImageUris.length === 0 && styles.disabledButton]}
                disabled={isMarkingDelivery || damageImageUris.length === 0}
                onPress={() => { void markReturned(true); }}
              >
                {isMarkingDelivery && <ActivityIndicator size="small" color="#FFFFFF" />}
                <Text style={styles.modalPrimaryText}>Confirm Damage & Return</Text>
              </TouchableOpacity>
            </View>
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
          <View style={styles.confirmationModal}>
            <Text style={styles.modalTitle}>Rate Client</Text>
            <Text style={styles.modalMessage}>Share your experience with this client.</Text>
            <View style={styles.ratingStars}>
              {Array.from({ length: 5 }, (_, index) => (
                <TouchableOpacity
                  key={index}
                  style={styles.ratingStarButton}
                  onPress={() => setClientRating(index + 1)}
                  accessibilityLabel={`Rate ${index + 1} out of 5`}
                >
                  <Star
                    size={30 * scale}
                    color={index < clientRating ? ORANGE : "#D8DBE3"}
                    fill={index < clientRating ? ORANGE : "#F1F2F5"}
                  />
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.ratingValue}>{clientRating > 0 ? `${clientRating}/5` : "Select a rating"}</Text>
            <TextInput
              style={styles.ratingInput}
              placeholder="Comment (optional)"
              placeholderTextColor="#8A94A6"
              value={clientRatingComment}
              onChangeText={setClientRatingComment}
              multiline
            />
            {!!ratingError && <Text style={styles.errorText}>{ratingError}</Text>}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalSecondaryButton}
                disabled={isRatingSubmitting}
                onPress={() => setIsRatingModalVisible(false)}
              >
                <Text style={styles.modalSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalPrimaryButton, clientRating <= 0 && styles.disabledButton]}
                disabled={isRatingSubmitting || clientRating <= 0}
                onPress={() => { void submitClientRating(); }}
              >
                {isRatingSubmitting && <ActivityIndicator size="small" color="#FFFFFF" />}
                <Text style={styles.modalPrimaryText}>Submit Rating</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function DetailRow({ label, value, styles }: { label: string; value: string; styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    header: { minHeight: 60 * scale, flexDirection: "row", alignItems: "center", gap: 12 * scale, paddingHorizontal: 18 * scale, borderBottomWidth: 1, borderBottomColor: BORDER },
    backButton: { width: 38 * scale, height: 38 * scale, borderRadius: 19 * scale, borderWidth: 1, borderColor: BORDER, alignItems: "center", justifyContent: "center" },
    headerTitle: { color: TEXT_DARK, fontSize: 16 * scale, fontWeight: "700" },
    content: { padding: 18 * scale, gap: 12 * scale, paddingBottom: 36 * scale },
    rentalHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 * scale },
    rentalHeadingCopy: { flex: 1, gap: 3 * scale },
    equipmentImage: { width: "100%", height: 190 * scale, borderRadius: 10, backgroundColor: "#F0F1F4" },
    equipmentName: { color: SLATE, fontSize: 19 * scale, fontWeight: "700" },
    statusLine: { color: TEXT_MUTED, fontSize: 12 * scale, fontWeight: "600" },
    deliveryAction: { gap: 8 * scale, marginVertical: 3 * scale },
    subtleNote: { color: TEXT_MUTED, fontSize: 11 * scale, lineHeight: 16 * scale, textAlign: "center" },
    deliveryButton: { minHeight: 45 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 * scale, borderRadius: 8, backgroundColor: ORANGE },
    deliveryButtonText: { color: "#FFFFFF", fontSize: 13 * scale, fontWeight: "700" },
    disabledButton: { opacity: 0.65 },
    modalOverlay: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20 * scale, backgroundColor: "rgba(20, 24, 36, 0.45)" },
    confirmationModal: { width: "100%", maxWidth: 380 * scale, gap: 12 * scale, padding: 22 * scale, borderRadius: 12, backgroundColor: "#FFFFFF" },
    modalTitle: { color: TEXT_DARK, fontSize: 17 * scale, fontWeight: "800", textAlign: "center" },
    modalMessage: { color: TEXT_MUTED, fontSize: 12 * scale, lineHeight: 18 * scale, textAlign: "center" },
    damageCheckbox: { minHeight: 42 * scale, flexDirection: "row", alignItems: "center", gap: 9 * scale, paddingHorizontal: 4 * scale },
    checkboxBox: { width: 21 * scale, height: 21 * scale, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#B8C0CD", borderRadius: 4, backgroundColor: "#FFFFFF" },
    checkboxBoxChecked: { borderColor: ORANGE, backgroundColor: ORANGE },
    checkboxText: { flex: 1, color: TEXT_DARK, fontSize: 12 * scale, lineHeight: 17 * scale },
    modalActions: { flexDirection: "row", gap: 8 * scale, marginTop: 3 * scale },
    modalSecondaryButton: { flex: 1, minHeight: 43 * scale, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER, borderRadius: 7 },
    modalPrimaryButton: { flex: 1, minHeight: 43 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 * scale, paddingHorizontal: 8 * scale, borderRadius: 7, backgroundColor: ORANGE },
    modalSecondaryText: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "700" },
    modalPrimaryText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700", textAlign: "center" },
    ratingStars: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 * scale },
    ratingStarButton: { width: 38 * scale, height: 42 * scale, alignItems: "center", justifyContent: "center" },
    ratingValue: { color: ORANGE, fontSize: 13 * scale, fontWeight: "700", textAlign: "center" },
    ratingInput: { minHeight: 75 * scale, padding: 10 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 7, color: TEXT_DARK, textAlignVertical: "top" },
    damageImageLabel: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "700" },
    requiredAsterisk: { color: ORANGE },
    damageImageList: { flexDirection: "row", alignItems: "center", gap: 8 * scale, paddingVertical: 2 * scale },
    damageImagePreview: { width: 62 * scale, height: 62 * scale, overflow: "hidden", borderRadius: 7, backgroundColor: "#F0F1F4" },
    damageImage: { width: "100%", height: "100%" },
    removeDamageImage: { position: "absolute", top: 3 * scale, right: 3 * scale, width: 22 * scale, height: 22 * scale, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "rgba(26, 26, 26, 0.72)" },
    addDamageImage: { width: 76 * scale, height: 62 * scale, alignItems: "center", justifyContent: "center", gap: 3 * scale, borderWidth: 1, borderStyle: "dashed", borderColor: ORANGE, borderRadius: 7, backgroundColor: "#FFF9F5" },
    addDamageImageText: { color: ORANGE, fontSize: 9 * scale, fontWeight: "700" },
    damageImageHint: { color: TEXT_MUTED, fontSize: 10 * scale, lineHeight: 14 * scale },
    savedDamageImages: { gap: 6 * scale },
    savedDamageImageList: { flexDirection: "row", gap: 8 * scale },
    savedDamageImage: { width: 68 * scale, height: 68 * scale, borderRadius: 7, backgroundColor: "#F0F1F4" },
    infoCard: { overflow: "hidden", borderWidth: 1, borderColor: BORDER, borderRadius: 10, backgroundColor: "#FFFFFF" },
    sectionHeader: { minHeight: 49 * scale, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 13 * scale },
    sectionHeading: { flexDirection: "row", alignItems: "center", gap: 8 * scale },
    sectionTitle: { color: SLATE, fontSize: 13 * scale, fontWeight: "800" },
    sectionBody: { gap: 11 * scale, paddingHorizontal: 13 * scale, paddingBottom: 14 * scale },
    map: { height: 240 * scale, width: "100%", borderRadius: 8 },
    routeHint: { color: "#8A94A6", fontSize: 10 * scale },
    routeError: { color: "#B42318", fontSize: 10 * scale, lineHeight: 14 * scale },
    detailRow: { gap: 3 * scale },
    detailLabel: { color: TEXT_MUTED, fontSize: 10 * scale, fontWeight: "700" },
    detailValue: { color: TEXT_DARK, fontSize: 12 * scale, lineHeight: 17 * scale },
    renterRow: { flexDirection: "row", gap: 12 * scale, paddingHorizontal: 13 * scale, paddingBottom: 14 * scale },
    avatar: { width: 54 * scale, height: 54 * scale, borderRadius: 27 * scale },
    avatarPlaceholder: { width: 54 * scale, height: 54 * scale, borderRadius: 27 * scale, alignItems: "center", justifyContent: "center", backgroundColor: "#E0E5EE" },
    avatarInitial: { color: SLATE, fontSize: 19 * scale, fontWeight: "800" },
    renterDetails: { flex: 1, gap: 5 * scale },
    renterName: { color: TEXT_DARK, fontSize: 14 * scale, fontWeight: "700" },
    prepareNote: { color: TEXT_MUTED, fontSize: 11 * scale, lineHeight: 16 * scale, marginTop: 3 * scale },
    state: { flex: 1, alignItems: "center", justifyContent: "center", gap: 11 * scale, padding: 24 * scale },
    stateTitle: { color: TEXT_DARK, fontSize: 16 * scale, fontWeight: "700", textAlign: "center" },
    stateText: { color: TEXT_MUTED, fontSize: 13 * scale, lineHeight: 19 * scale, textAlign: "center" },
    errorText: { color: "#B42318", fontSize: 11 * scale, lineHeight: 16 * scale },
    retry: { color: ORANGE, fontSize: 13 * scale, fontWeight: "700" },
  });
}
