import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Location from "expo-location";
import { ArrowLeft, ChevronLeft, ChevronRight, House, MapPin } from "lucide-react-native";
import { notifyInteraction } from "../../lib/notifications";
import { getSupabaseClient } from "../../lib/supabase";

const ORANGE = "#E87B3E";
const SLATE = "#3F4C6B";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#E3E5EA";
const DAY_MS = 24 * 60 * 60 * 1000;
const SUCCESS_ILLUSTRATION = require("../../assets/images/roles/all.png");

type RentalPeriod = "day" | "week";

type Listing = {
  listing_id: string;
  owner_id: string;
  equipment_name: string;
  day_pricing: number | string;
  week_pricing: number | string | null;
  status: string;
  stock: number;
};

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateFromKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function daysBetween(start: string, end: string): number {
  const startDate = dateFromKey(start);
  const endDate = dateFromKey(end);
  const startUtc = Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const endUtc = Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  return Math.round((endUtc - startUtc) / DAY_MS);
}

function formatDate(key: string | null): string {
  if (!key) return "Choose a date";
  return dateFromKey(key).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatCurrency(value: number): string {
  return `₱${value.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function EquipmentRentalRequestScreen() {
  const { listingId, period } = useLocalSearchParams<{ listingId: string; period: RentalPeriod }>();
  const rentalPeriod: RentalPeriod = period === "week" ? "week" : "day";
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const earliestRentalDate = new Date();
  earliestRentalDate.setDate(earliestRentalDate.getDate() + 2);
  const firstAllowedRentalDateKey = dateKey(earliestRentalDate);
  const [listing, setListing] = useState<Listing | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLocatingAddress, setIsLocatingAddress] = useState(false);
  const [isLoadingProfileAddress, setIsLoadingProfileAddress] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [startDate, setStartDate] = useState<string | null>(null);
  const [endDate, setEndDate] = useState<string | null>(null);
  const [selectionStep, setSelectionStep] = useState<"start" | "end">("start");
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });

  useEffect(() => {
    let isMounted = true;
    const loadListing = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const supabase = getSupabaseClient();
        const { data, error: listingError } = await supabase
          .from("equipment_listings")
          .select("listing_id, owner_id, equipment_name, day_pricing, week_pricing, status, stock")
          .eq("listing_id", listingId)
          .maybeSingle();
        if (listingError) throw listingError;
        if (!data) throw new Error("This equipment listing could not be found.");
        if (data.stock <= 1) throw new Error("This equipment is currently unavailable for rental.");
        const { data: ownerStatus, error: ownerStatusError } = await supabase
          .from("users_table")
          .select("account_status, is_archived")
          .eq("id", data.owner_id)
          .maybeSingle();
        if (ownerStatusError) throw ownerStatusError;
        if (
          !ownerStatus ||
          ownerStatus.account_status !== "active" ||
          ownerStatus.is_archived === true
        ) {
          throw new Error("This equipment listing is no longer available.");
        }
        if (isMounted) setListing(data as Listing);
      } catch (loadError) {
        console.error("Failed to load equipment rental listing:", loadError);
        if (isMounted) setError(loadError instanceof Error ? loadError.message : "Unable to load this listing.");
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    loadListing();
    return () => {
      isMounted = false;
    };
  }, [listingId]);

  const firstWeekday = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1).getDay();
  const daysInMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
  const calendarCells = Array.from({ length: 42 }, (_, index) => index - firstWeekday + 1);
  const duration = startDate && endDate ? daysBetween(startDate, endDate) : 0;
  const units = rentalPeriod === "week" ? duration / 7 : duration + 1;
  const rate = listing
    ? Number(rentalPeriod === "day" ? listing.day_pricing : listing.week_pricing)
    : 0;
  const total = units > 0 && Number.isFinite(rate) ? units * rate : 0;
  const canSubmit = Boolean(startDate && endDate && units > 0 && total > 0 && deliveryAddress.trim() && listing && !isSubmitting);

  const displayedPrice = useMemo(() => {
    if (!listing) return "";
    return formatCurrency(Number(rentalPeriod === "day" ? listing.day_pricing : listing.week_pricing));
  }, [listing, rentalPeriod]);

  const loadCurrentAddress = async () => {
    setIsLocatingAddress(true);
    setError(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setError("Location permission is needed to use your address.");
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
        setError("We could not find an address for your current location.");
        return;
      }
      setDeliveryAddress(address);
    } catch (locationError) {
      console.error("Failed to get current address:", locationError);
      setError("Unable to get your address right now. Please enter it manually.");
    } finally {
      setIsLocatingAddress(false);
    }
  };

  const loadProfileAddress = async () => {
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
      setDeliveryAddress(data.complete_address);
    } catch (profileAddressError) {
      console.error("Failed to get profile address:", profileAddressError);
      setError("Unable to get your profile address right now. Please enter it manually.");
    } finally {
      setIsLoadingProfileAddress(false);
    }
  };

  const canSelectDate = (key: string): boolean => {
    if (key < firstAllowedRentalDateKey) return false;
    if (selectionStep === "start" || !startDate) return true;
    const difference = daysBetween(startDate, key);
    if (difference <= 0) return false;
    return rentalPeriod === "day" || difference % 7 === 0;
  };

  const selectDate = (key: string) => {
    if (!canSelectDate(key)) return;
    if (selectionStep === "start") {
      setStartDate(key);
      setEndDate(null);
      setSelectionStep("end");
      return;
    }
    setEndDate(key);
  };

  const changeMonth = (offset: number) => {
    setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() + offset, 1));
  };

  const submitRequest = async () => {
    if (!listing || !startDate || !endDate || !deliveryAddress.trim() || !canSubmit) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sign in before requesting equipment.");
      if (user.id === listing.owner_id) throw new Error("You cannot request your own equipment.");
      if (listing.status !== "available" || listing.stock <= 0) {
        throw new Error("This equipment is no longer available.");
      }

      const { data: existingRequest, error: existingRequestError } = await supabase
        .from("equipment_requests")
        .select("request_id")
        .eq("listing_id", listing.listing_id)
        .eq("requester_id", user.id)
        .in("request_status", ["pending", "approved"])
        .is("returned_at", null)
        .limit(1)
        .maybeSingle();
      if (existingRequestError) throw existingRequestError;
      if (existingRequest) {
        throw new Error("You already have an active rental request for this item.");
      }

      const { data: request, error: requestError } = await supabase
        .from("equipment_requests")
        .insert({
          listing_id: listing.listing_id,
          requester_id: user.id,
          owner_id: listing.owner_id,
          requested_start_date: startDate,
          requested_end_date: endDate,
          delivery_address: deliveryAddress.trim(),
          rental_period: rentalPeriod,
          total_price: total,
          request_status: "pending",
        })
        .select("request_id")
        .single();
      if (requestError) throw requestError;
      await notifyInteraction({
        entity: "equipment_request",
        entityId: request.request_id,
        event: "request_created",
      });
      setIsSubmitted(true);
    } catch (submitError) {
      console.error("Failed to submit equipment request:", submitError);
      setError(submitError instanceof Error ? submitError.message : "Unable to send your request. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const monthLabel = visibleMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const monthIsCurrent = visibleMonth.getFullYear() === new Date().getFullYear()
    && visibleMonth.getMonth() === new Date().getMonth();

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={isSubmitted ? styles.successContent : styles.content} showsVerticalScrollIndicator={false}>
        {!isSubmitted && (
          <View style={styles.header}>
            <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.8} accessibilityLabel="Go back">
              <ArrowLeft size={18} color={TEXT_DARK} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Rental Duration</Text>
          </View>
        )}

        {isLoading ? (
          <ActivityIndicator color={ORANGE} style={styles.loading} />
        ) : error && !listing ? (
          <View style={styles.stateBlock}><Text style={styles.errorText}>{error}</Text></View>
        ) : isSubmitted ? (
          <>
            <View style={styles.successCopy}>
              <Text style={styles.successTitle}>Request Sent!</Text>
              <Text style={styles.successText}>Your rental request for {listing?.equipment_name} has been sent to the owner.</Text>
              <Text style={styles.successText}>Requested dates: {formatDate(startDate)} to {formatDate(endDate)}</Text>
              <Text style={styles.successText}>Delivery address: {deliveryAddress}</Text>
              <Text style={styles.successText}>Estimated total: {formatCurrency(total)}</Text>
              <Text style={styles.successText}>The owner will review your request and respond soon.</Text>
            </View>
            <TouchableOpacity style={styles.exploreButton} onPress={() => router.back()} activeOpacity={0.85}>
              <Text style={styles.exploreButtonText}>Back to Equipment</Text>
            </TouchableOpacity>
            <Image source={SUCCESS_ILLUSTRATION} style={styles.successIllustration} resizeMode="contain" />
          </>
        ) : listing ? (
          <>
            <Text style={styles.equipmentName}>{listing.equipment_name}</Text>
            <View style={styles.rateRow}>
              <Text style={styles.rateLabel}>{rentalPeriod === "day" ? "Daily rate" : "Weekly rate"}</Text>
              <Text style={styles.rateValue}>{displayedPrice}{rentalPeriod === "day" ? " / day" : " / week"}</Text>
            </View>

            <Text style={styles.stepTitle}>{selectionStep === "start" ? "Choose a start date" : "Choose an end date"}</Text>
            {selectionStep === "end" && startDate && (
              <View style={styles.selectedStartRow}>
                <Text style={styles.selectedStartText}>Start date · {formatDate(startDate)}</Text>
                <TouchableOpacity
                  onPress={() => {
                    setSelectionStep("start");
                    setEndDate(null);
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={styles.changeDateText}>Change</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.calendar}>
              <View style={styles.calendarHeader}>
                <TouchableOpacity
                  style={[styles.monthButton, monthIsCurrent && styles.disabledMonthButton]}
                  onPress={() => changeMonth(-1)}
                  disabled={monthIsCurrent}
                  accessibilityLabel="Previous month"
                >
                  <ChevronLeft size={19} color={monthIsCurrent ? "#B8BDC7" : TEXT_DARK} />
                </TouchableOpacity>
                <Text style={styles.monthTitle}>{monthLabel}</Text>
                <TouchableOpacity style={styles.monthButton} onPress={() => changeMonth(1)} accessibilityLabel="Next month">
                  <ChevronRight size={19} color={TEXT_DARK} />
                </TouchableOpacity>
              </View>

              <View style={styles.calendarGrid}>
                {["S", "M", "T", "W", "T", "F", "S"].map((day, index) => (
                  <View key={`${day}-${index}`} style={styles.calendarCell}>
                    <Text style={styles.weekdayLabel}>{day}</Text>
                  </View>
                ))}
                {calendarCells.map((day, index) => {
                  if (day < 1 || day > daysInMonth) return <View key={`empty-${index}`} style={styles.calendarCell} />;
                  const cellDate = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day);
                  const key = dateKey(cellDate);
                  const disabled = !canSelectDate(key);
                  const selected = key === startDate || key === endDate;
                  const inSelectedRange = Boolean(startDate && endDate && key > startDate && key < endDate);
                  return (
                    <View key={key} style={styles.calendarCell}>
                      <TouchableOpacity
                        style={[
                          styles.dayButton,
                          inSelectedRange && styles.rangeDay,
                          disabled && !selected && styles.disabledDay,
                          selected && styles.selectedDay,
                        ]}
                        onPress={() => selectDate(key)}
                        disabled={disabled}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityState={{ disabled, selected }}
                        accessibilityLabel={formatDate(key)}
                      >
                        <Text style={[styles.dayText, disabled && !selected && styles.disabledDayText, selected && styles.selectedDayText]}>{day}</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            </View>

            <View style={styles.dateSummary}>
              <View style={styles.dateSummaryItem}>
                <Text style={styles.summaryLabel}>Start</Text>
                <Text style={styles.summaryValue}>{formatDate(startDate)}</Text>
              </View>
              <View style={styles.dateSummaryItem}>
                <Text style={styles.summaryLabel}>End / Return</Text>
                <Text style={styles.summaryValue}>{formatDate(endDate)}</Text>
              </View>
            </View>

            {endDate && (
              <View style={styles.totalPanel}>
                <View>
                  <Text style={styles.totalLabel}>Duration</Text>
                  <Text style={styles.durationValue}>{rentalPeriod === "day" ? `${duration} ${duration === 1 ? "day" : "days"}` : `${units} ${units === 1 ? "week" : "weeks"}`}</Text>
                </View>
                <View style={styles.totalAmountBlock}>
                  <Text style={styles.totalLabel}>Estimated total</Text>
                  <Text style={styles.totalAmount}>{formatCurrency(total)}</Text>
                </View>
              </View>
            )}

            <View style={styles.addressGroup}>
              <Text style={styles.addressLabel}>Delivery Address<Text style={styles.required}> *</Text></Text>
              <View style={styles.addressInput}>
                <TextInput
                  style={styles.addressTextInput}
                  value={deliveryAddress}
                  onChangeText={setDeliveryAddress}
                  placeholder="Street, barangay, municipality"
                  placeholderTextColor="#9CA2AF"
                  multiline
                />
                <TouchableOpacity
                  style={styles.useAddressButton}
                  onPress={() => { void loadCurrentAddress(); }}
                  disabled={isLocatingAddress || isLoadingProfileAddress}
                  activeOpacity={0.75}
                  accessibilityLabel="Use current location"
                >
                  {isLocatingAddress ? <ActivityIndicator size="small" color={SLATE} /> : <MapPin size={15} color={SLATE} />}
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                style={styles.profileAddressButton}
                onPress={() => { void loadProfileAddress(); }}
                disabled={isLoadingProfileAddress || isLocatingAddress}
                activeOpacity={0.75}
                accessibilityLabel="Use my profile address"
              >
                {isLoadingProfileAddress ? <ActivityIndicator size="small" color={SLATE} /> : <House size={15} color={SLATE} />}
                <Text style={styles.useAddressText}>Use my profile address</Text>
              </TouchableOpacity>
            </View>

            {error && <Text style={styles.errorText}>{error}</Text>}
            <Text style={styles.helperText}>
              {rentalPeriod === "day"
                ? "Daily pricing counts both the start and end dates. The rental clock begins after both parties confirm handover."
                : "Weekly pricing is based on whole weeks. The rental clock begins after both parties confirm handover."}
            </Text>
            <TouchableOpacity style={[styles.primaryButton, !canSubmit && styles.disabledPrimaryButton]} onPress={submitRequest} disabled={!canSubmit} activeOpacity={0.85}>
              {isSubmitting ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
              <Text style={styles.primaryButtonText}>{isSubmitting ? "Sending request..." : "Send rental request"}</Text>
            </TouchableOpacity>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { paddingHorizontal: 20 * scale, paddingTop: 18 * scale, paddingBottom: 32 * scale },
    header: { flexDirection: "row", alignItems: "center", gap: 12 * scale, marginBottom: 22 * scale, marginTop: 10 * scale },
    backButton: { width: 40 * scale, height: 40 * scale, borderRadius: 20 * scale, borderWidth: 1, borderColor: BORDER, alignItems: "center", justifyContent: "center" },
    headerTitle: { color: TEXT_DARK, fontSize: 18 * scale, fontWeight: "500" },
    equipmentName: { color: TEXT_DARK, fontSize: 16 * scale, fontWeight: "500" },
    rateRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14 * scale, borderBottomWidth: 1, borderBottomColor: BORDER, marginBottom: 18 * scale },
    rateLabel: { color: TEXT_MUTED, fontSize: 13 * scale },
    rateValue: { color: TEXT_DARK, fontSize: 15 * scale, fontWeight: "500" },
    stepTitle: { color: TEXT_DARK, fontSize: 16 * scale, fontWeight: "500", marginBottom: 10 * scale },
    selectedStartRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 * scale },
    selectedStartText: { color: TEXT_MUTED, fontSize: 12 * scale },
    changeDateText: { color: ORANGE, fontSize: 12 * scale, fontWeight: "500" },
    calendar: { borderWidth: 1, borderColor: BORDER, borderRadius: 10, padding: 10 * scale },
    calendarHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 * scale },
    monthButton: { width: 34 * scale, height: 34 * scale, borderRadius: 17 * scale, alignItems: "center", justifyContent: "center" },
    disabledMonthButton: { opacity: 0.45 },
    monthTitle: { color: TEXT_DARK, fontSize: 14 * scale, fontWeight: "500" },
    calendarGrid: { flexDirection: "row", flexWrap: "wrap" },
    calendarCell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: "center", justifyContent: "center" },
    weekdayLabel: { color: TEXT_MUTED, fontSize: 11 * scale, fontWeight: "500" },
    dayButton: { width: "82%", height: "82%", borderRadius: 999, alignItems: "center", justifyContent: "center" },
    rangeDay: { backgroundColor: "#FFF0E8" },
    selectedDay: { backgroundColor: ORANGE },
    disabledDay: { backgroundColor: "#F5F6F8" },
    dayText: { color: TEXT_DARK, fontSize: 12 * scale },
    selectedDayText: { color: "#FFFFFF", fontWeight: "700" },
    disabledDayText: { color: "#B8BDC7" },
    dateSummary: { flexDirection: "row", gap: 10 * scale, marginTop: 14 * scale },
    dateSummaryItem: { flex: 1, borderWidth: 1, borderColor: BORDER, borderRadius: 8, padding: 10 * scale, gap: 4 * scale },
    summaryLabel: { color: TEXT_MUTED, fontSize: 10 * scale },
    summaryValue: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "600" },
    totalPanel: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 14 * scale, padding: 14 * scale, backgroundColor: "#F7F8FA", borderRadius: 8 },
    totalLabel: { color: TEXT_MUTED, fontSize: 11 * scale },
    durationValue: { color: TEXT_DARK, fontSize: 14 * scale, fontWeight: "500", marginTop: 3 * scale },
    totalAmountBlock: { alignItems: "flex-end" },
    totalAmount: { color: TEXT_DARK, fontSize: 19 * scale, fontWeight: "500", marginTop: 3 * scale },
    addressGroup: { marginTop: 18 * scale },
    addressLabel: { color: SLATE, fontSize: 12 * scale, fontWeight: "600", marginBottom: 7 * scale },
    required: { color: ORANGE },
    addressInput: { minHeight: 48 * scale, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: BORDER, borderRadius: 7, backgroundColor: "#FFFFFF", overflow: "hidden" },
    addressTextInput: { flex: 1, minWidth: 0, minHeight: 46 * scale, paddingHorizontal: 11 * scale, paddingVertical: 8 * scale, color: TEXT_DARK, fontSize: 12 * scale },
    useAddressButton: { minHeight: 46 * scale, minWidth: 44 * scale, alignItems: "center", justifyContent: "center", borderLeftWidth: 1, borderLeftColor: BORDER },
    profileAddressButton: { minHeight: 40 * scale, marginTop: 8 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 7 },
    useAddressText: { color: SLATE, fontSize: 11 * scale, fontWeight: "600" },
    helperText: { color: TEXT_MUTED, fontSize: 11 * scale, lineHeight: 16 * scale, marginTop: 12 * scale },
    errorText: { color: "#C83E3E", fontSize: 12 * scale, lineHeight: 18 * scale, marginTop: 12 * scale },
    primaryButton: { minHeight: 48 * scale, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 * scale, marginTop: 16 * scale, borderRadius: 8, backgroundColor: ORANGE },
    disabledPrimaryButton: { opacity: 0.45 },
    primaryButtonText: { color: "#FFFFFF", fontSize: 14 * scale, fontWeight: "700" },
    loading: { marginTop: 48 * scale },
    stateBlock: { minHeight: 240 * scale, alignItems: "center", justifyContent: "center", padding: 18 * scale },
    successContent: { flexGrow: 1, paddingHorizontal: 22 * scale, paddingTop: 94 * scale, paddingBottom: 30 * scale, alignItems: "center" },
    successCopy: { width: "100%" },
    successTitle: { color: TEXT_DARK, fontSize: 18 * scale, fontWeight: "700", textAlign: "center", marginBottom: 10 * scale },
    successText: { color: TEXT_MUTED, fontSize: 11 * scale, lineHeight: 16 * scale, marginTop: 8 * scale },
    exploreButton: { width: "100%", minHeight: 46 * scale, backgroundColor: ORANGE, borderRadius: 7, alignItems: "center", justifyContent: "center", marginTop: 30 * scale },
    exploreButtonText: { color: "#FFFFFF", fontSize: 13 * scale, fontWeight: "700" },
    successIllustration: { width: "100%", height: 190 * scale, marginTop: 24 * scale },
  });
}