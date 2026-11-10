import { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { CalendarDays, ChevronRight, ClipboardList, Package, Wallet } from "lucide-react-native";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { getSupabaseClient } from "../../lib/supabase";

const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const ORANGE = "#E87B3E";
const SLATE = "#3F4C6B";
const BADGE_MUTED = "#C9CEDA";
const BORDER = "#E3E5EA";

type RentalRow = {
  request_id: string;
  listing_id: string;
  requested_start_date: string;
  requested_end_date: string;
  rental_period: "day" | "week" | null;
  total_price: number | string | null;
  security_deposit_paid: number | string | null;
  security_deposit_payment_method: string | null;
  out_for_delivery_at: string | null;
  owner_confirmed_handover_at: string | null;
  renter_confirmed_delivery_at: string | null;
  rental_started_at: string | null;
  rental_due_at: string | null;
  returned_at: string | null;
  created_at: string;
  request_status: string;
  requester_id: string;
};

type ListingName = { listing_id: string; equipment_name: string };
type RenterName = { id: string; first_name: string | null; last_name: string | null };
type EarningTransaction = {
  amount: number | string;
  fee: number | string | null;
  net_amount: number | string | null;
};

type OwnerRental = RentalRow & { equipment_name: string; renter_name: string };

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatCurrency(value: number | string | null): string {
  if (value == null) return "₱0.00";
  const amount = Number(value);
  return Number.isFinite(amount) ? `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "₱0.00";
}

function formatEarnings(value: number): string {
  return `₱${value.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getRentalPeriodLabel(rental: RentalRow): string {
  if (!rental.rental_period) return "Rental period";
  const start = new Date(`${rental.requested_start_date.slice(0, 10)}T00:00:00Z`).getTime();
  const end = new Date(`${rental.requested_end_date.slice(0, 10)}T00:00:00Z`).getTime();
  const dateDifference = Math.round((end - start) / (24 * 60 * 60 * 1000));
  const units = rental.rental_period === "day" ? dateDifference + 1 : dateDifference / 7;
  if (!Number.isInteger(units) || units <= 0) return `Per ${rental.rental_period}`;
  return `${units} ${rental.rental_period}${units === 1 ? "" : "s"}`;
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString("en-US", {
      timeZone: "Asia/Manila",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
}

export default function EquipmentOwnerRentalsScreen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [rentals, setRentals] = useState<OwnerRental[]>([]);
  const [selectedTab, setSelectedTab] = useState<"requests" | "rentals">(() => tab === "requests" ? "requests" : "rentals");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [activeRentals, setActiveRentals] = useState(0);
  const [monthlyEarnings, setMonthlyEarnings] = useState(0);
  const [isLoadingSummary, setIsLoadingSummary] = useState(true);
  const [summaryError, setSummaryError] = useState(false);

  const loadRentals = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        setRentals([]);
        return;
      }

      const { data, error } = await supabase
        .from("equipment_requests")
        .select("request_id, listing_id, requester_id, requested_start_date, requested_end_date, rental_period, total_price, security_deposit_paid, security_deposit_payment_method, out_for_delivery_at, owner_confirmed_handover_at, renter_confirmed_delivery_at, rental_started_at, rental_due_at, returned_at, request_status, created_at")
        .eq("owner_id", user.id)
        .order("created_at", { ascending: false });
      if (error) throw error;

      const rows = (data ?? []) as RentalRow[];
      const listingIds = [...new Set(rows.map((rental) => rental.listing_id))];
      const renterIds = [...new Set(rows.map((rental) => rental.requester_id))];
      const [
        { data: listings, error: listingsError },
        { data: renters, error: rentersError },
      ] = await Promise.all([
        listingIds.length > 0
          ? supabase.from("equipment_listings").select("listing_id, equipment_name").in("listing_id", listingIds)
          : Promise.resolve({ data: [], error: null }),
        renterIds.length > 0
          ? supabase.from("users_table").select("id, first_name, last_name").in("id", renterIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (listingsError) throw listingsError;
      if (rentersError) throw rentersError;

      const equipmentNames = new Map(((listings ?? []) as ListingName[]).map((listing) => [listing.listing_id, listing.equipment_name]));
      const renterNames = new Map(((renters ?? []) as RenterName[]).map((renter) => [
        renter.id,
        [renter.first_name, renter.last_name].filter(Boolean).join(" ") || "Renter",
      ]));
      setRentals(rows.map((rental) => ({
        ...rental,
        equipment_name: equipmentNames.get(rental.listing_id) ?? "Equipment listing unavailable",
        renter_name: renterNames.get(rental.requester_id) ?? "Renter",
      })));
    } catch (error) {
      console.error("Failed to load equipment owner rentals:", error);
      setRentals([]);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadSummary = useCallback(async () => {
    setIsLoadingSummary(true);
    setSummaryError(false);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        setPendingRequests(0);
        setActiveRentals(0);
        setMonthlyEarnings(0);
        return;
      }

      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
      const [
        { count: requestCount, error: requestsError },
        { count: rentalCount, error: rentalsError },
        { count: paidRequestCount, error: paidRequestsError },
        { data: transactions, error: transactionsError },
      ] = await Promise.all([
        supabase.from("equipment_requests").select("request_id", { count: "exact", head: true })
          .eq("owner_id", user.id).eq("request_status", "pending"),
        supabase.from("equipment_rentals").select("rental_id", { count: "exact", head: true })
          .eq("owner_id", user.id).eq("rental_status", "active"),
        supabase.from("equipment_requests").select("request_id", { count: "exact", head: true })
          .eq("owner_id", user.id).eq("request_status", "approved").not("security_deposit_paid", "is", null).is("returned_at", null),
        supabase.from("transactions").select("amount, fee, net_amount")
          .eq("user_id", user.id).eq("type", "rental_payment")
          .eq("related_type", "equipment_rental").eq("direction", "in")
          .eq("status", "completed").gte("created_at", monthStart).lt("created_at", nextMonthStart),
      ]);

      if (requestsError) throw requestsError;
      if (rentalsError) throw rentalsError;
      if (paidRequestsError) throw paidRequestsError;
      if (transactionsError) throw transactionsError;

      const earnings = ((transactions ?? []) as EarningTransaction[]).reduce((total, transaction) => {
        const amount = Number(transaction.amount);
        const netAmount = transaction.net_amount == null
          ? amount - Number(transaction.fee ?? 0)
          : Number(transaction.net_amount);
        return total + (Number.isFinite(netAmount) ? netAmount : 0);
      }, 0);
      setPendingRequests(requestCount ?? 0);
      setActiveRentals((rentalCount ?? 0) + (paidRequestCount ?? 0));
      setMonthlyEarnings(earnings);
    } catch (error) {
      console.error("Failed to load equipment owner rental summary:", error);
      setSummaryError(true);
    } finally {
      setIsLoadingSummary(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void loadRentals();
    void loadSummary();
  }, [loadRentals, loadSummary]));
  useAutoRefresh(async () => {
    await Promise.all([loadRentals(), loadSummary()]);
  });

  const requestItems = rentals.filter((rental) => rental.security_deposit_paid === null);
  const rentalItems = rentals.filter((rental) =>
    rental.request_status === "approved" && rental.security_deposit_paid !== null,
  );
  const visibleItems = selectedTab === "requests" ? requestItems : rentalItems;

  const getRentalStatus = (rental: OwnerRental): string => {
    if (rental.security_deposit_paid === null) return rental.request_status.replaceAll("_", " ");
    if (rental.returned_at) return "Returned";
    if (
      rental.renter_confirmed_delivery_at
      && rental.rental_due_at
      && new Date(rental.rental_due_at).getTime() <= Date.now()
    ) return "Return Due";
    if (rental.owner_confirmed_handover_at && rental.renter_confirmed_delivery_at) return "Delivered";
    if (rental.out_for_delivery_at) return "Delivery";
    return "Pending";
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Text style={styles.title}>{selectedTab === "requests" ? "Requests" : "Rentals"}</Text>
      <Text style={styles.subtitle}>
        {selectedTab === "requests" ? "Rental requests for your equipment." : "Paid rentals and their delivery status."}
      </Text>
      <View style={styles.summarySection}>
        <View style={styles.earningsCard}>
          <View style={styles.earningsIcon}><Wallet size={19} color={ORANGE} /></View>
          <View style={styles.earningsCopy}>
            <Text style={styles.earningsLabel}>Earnings This Month</Text>
            {isLoadingSummary ? (
              <ActivityIndicator color={ORANGE} style={styles.summaryLoading} />
            ) : summaryError ? (
              <TouchableOpacity onPress={() => { void loadSummary(); }} activeOpacity={0.8}>
                <Text style={styles.summaryRetry}>Could not load. Tap to retry.</Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.earningsAmount}>{formatEarnings(monthlyEarnings)}</Text>
            )}
            <Text style={styles.earningsHint}>Completed rental payments received</Text>
          </View>
        </View>

        <View style={styles.quickActionRow}>
          <TouchableOpacity
            style={[styles.quickActionButton, selectedTab === "requests" && styles.selectedQuickActionButton]}
            activeOpacity={0.85}
            onPress={() => setSelectedTab("requests")}
          >
            <View style={styles.quickActionLeft}>
              <ClipboardList size={19} color={selectedTab === "requests" ? "#FFFFFF" : SLATE} />
              <Text style={[styles.quickActionLabel, selectedTab === "requests" && styles.selectedQuickActionButtonLabel]}>Requests</Text>
            </View>
            <View style={[styles.quickActionBadge, !isLoadingSummary && !summaryError && pendingRequests === 0 && styles.quickActionBadgeZero]}>
              {isLoadingSummary ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : summaryError ? (
                <Text style={styles.quickActionCount}>—</Text>
              ) : (
                <Text style={[styles.quickActionCount, pendingRequests === 0 && styles.quickActionCountZero]}>
                  {pendingRequests}
                </Text>
              )}
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.quickActionButton, selectedTab === "rentals" && styles.selectedQuickActionButton]}
            activeOpacity={0.85}
            onPress={() => setSelectedTab("rentals")}
          >
            <View style={styles.quickActionLeft}>
              <Package size={19} color={selectedTab === "rentals" ? "#FFFFFF" : SLATE} />
              <Text style={[styles.quickActionLabel, selectedTab === "rentals" && styles.selectedQuickActionButtonLabel]}>Rentals</Text>
            </View>
            <View style={[styles.quickActionBadge, !isLoadingSummary && !summaryError && activeRentals === 0 && styles.quickActionBadgeZero]}>
              {isLoadingSummary ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : summaryError ? (
                <Text style={styles.quickActionCount}>—</Text>
              ) : (
                <Text style={[styles.quickActionCount, activeRentals === 0 && styles.quickActionCountZero]}>
                  {activeRentals}
                </Text>
              )}
            </View>
          </TouchableOpacity>
        </View>
      </View>
      {isLoading ? (
        <ActivityIndicator color={ORANGE} style={styles.loading} />
      ) : loadError ? (
        <View style={styles.state}><Text style={styles.stateTitle}>Could Not Load {selectedTab === "requests" ? "Requests" : "Rentals"}</Text><Text style={styles.stateText}>Check your connection and try again.</Text><TouchableOpacity onPress={() => { void loadRentals(); }}><Text style={styles.retry}>Try Again</Text></TouchableOpacity></View>
      ) : visibleItems.length > 0 ? (
        <View style={styles.list}>
          {visibleItems.map((rental) => {
            const isRequest = rental.security_deposit_paid === null;
            return (
            <TouchableOpacity
              key={rental.request_id}
              style={styles.card}
              activeOpacity={0.8}
              onPress={() => router.push({
                pathname: isRequest ? "/equipment-owner/equipment-request-details" as never : "/equipment-owner/rental-details" as never,
                params: { requestId: rental.request_id },
              })}
              accessibilityRole="button"
              accessibilityLabel={`${rental.equipment_name}, rental by ${rental.renter_name}`}
            >
              <View style={styles.cardHeading}>
                <Text style={styles.equipmentName} numberOfLines={2}>{rental.equipment_name}</Text>
                <Text style={[styles.status, isRequest ? rental.request_status === "pending" ? styles.pending : styles.active : rental.returned_at || rental.owner_confirmed_handover_at && rental.renter_confirmed_delivery_at ? styles.completed : rental.out_for_delivery_at ? styles.active : styles.pending]}>
                  {getRentalStatus(rental)}
                </Text>
              </View>
              <Text style={styles.renter}>{isRequest ? "Requested by" : "Rented by"} {rental.renter_name}</Text>
              <View style={styles.dateRow}>
                <CalendarDays size={14} color={TEXT_MUTED} />
                <Text style={styles.dateText}>{formatDate(rental.requested_start_date)} to {formatDate(rental.requested_end_date)}</Text>
                <ChevronRight size={17} color={TEXT_MUTED} />
              </View>
              {!isRequest && (
                <>
                  <View style={styles.priceRow}>
                    <Text style={styles.priceLabel}>{getRentalPeriodLabel(rental)}</Text>
                    <Text style={styles.price}>{formatCurrency(rental.total_price)}</Text>
                  </View>
                  {rental.rental_due_at && (
                    <Text style={styles.dueDate}>Return by {formatTimestamp(rental.rental_due_at)}</Text>
                  )}
                </>
              )}
            </TouchableOpacity>
            );
          })}
        </View>
      ) : (
        <View style={styles.state}>
          {selectedTab === "requests" ? <ClipboardList size={26} color={ORANGE} /> : <Package size={26} color={ORANGE} />}
          <Text style={styles.stateTitle}>{selectedTab === "requests" ? "No Requests Yet" : "No Rentals Yet"}</Text>
          <Text style={styles.stateText}>{selectedTab === "requests" ? "Rental requests for your equipment will appear here." : "Paid and approved rentals will appear here."}</Text>
        </View>
      )}
    </ScrollView>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { padding: 18 * scale, paddingTop: 25 * scale, paddingBottom: 32 * scale, marginTop: 20 * scale  },
    title: { color: TEXT_DARK, fontSize: 21 * scale, fontWeight: "700" },
    subtitle: { color: TEXT_MUTED, fontSize: 13 * scale, marginTop: 5 * scale, marginBottom: 20 * scale },
    summarySection: { marginBottom: 22 * scale },
    earningsCard: { flexDirection: "row", alignItems: "center", gap: 12 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 10, padding: 15 * scale },
    earningsIcon: { width: 42 * scale, height: 42 * scale, alignItems: "center", justifyContent: "center", borderRadius: 21 * scale, backgroundColor: "#FFF0E8" },
    earningsCopy: { flex: 1 },
    earningsLabel: { color: TEXT_MUTED, fontSize: 12 * scale, fontWeight: "600" },
    earningsAmount: { color: TEXT_DARK, fontSize: 21 * scale, fontWeight: "800", marginTop: 2 * scale },
    earningsHint: { color: TEXT_MUTED, fontSize: 10 * scale, marginTop: 2 * scale },
    summaryLoading: { alignSelf: "flex-start", marginTop: 5 * scale },
    summaryRetry: { color: ORANGE, fontSize: 12 * scale, fontWeight: "600", marginTop: 5 * scale },
    sectionTitle: { color: TEXT_DARK, fontSize: 16 * scale, fontWeight: "700", marginTop: 20 * scale, marginBottom: 12 * scale },
    quickActionRow: { flexDirection: "row", gap: 10 * scale, marginTop: 15 * scale, marginBottom: 20 * scale },
    quickActionButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 14 * scale, borderWidth: 1, borderColor: BORDER, backgroundColor: "#FFFFFF", paddingVertical: 14 * scale, paddingHorizontal: 14 * scale },
    selectedQuickActionButton: { backgroundColor: SLATE, borderColor: SLATE },
    quickActionLeft: { flexDirection: "row", alignItems: "center", gap: 10 * scale, flexShrink: 1 },
    quickActionLabel: { color: TEXT_DARK, fontSize: 13 * scale, fontWeight: "600", flexShrink: 1 },
    selectedQuickActionButtonLabel: { color: "#FFFFFF" },
    quickActionBadge: { minWidth: 20 * scale, height: 20 * scale, borderRadius: 999 * scale, backgroundColor: ORANGE, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 * scale, marginLeft: 8 * scale, overflow: "hidden" },
    quickActionBadgeZero: { backgroundColor: "transparent" },
    quickActionCount: { color: "#FFFFFF", fontSize: 11 * scale, fontWeight: "700", lineHeight: 20 * scale, textAlign: "center", includeFontPadding: false },
    quickActionCountZero: { color: BADGE_MUTED },
    loading: { marginTop: 45 * scale },
    list: { gap: 10 * scale },
    card: { borderWidth: 1, borderColor: BORDER, borderRadius: 10, padding: 14 * scale },
    cardHeading: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 * scale },
    equipmentName: { flex: 1, color: TEXT_DARK, fontSize: 14 * scale, fontWeight: "700" },
    status: { textTransform: "capitalize", borderRadius: 5, paddingHorizontal: 8 * scale, paddingVertical: 4 * scale, fontSize: 10 * scale, fontWeight: "700" },
    pending: { color: "#A65B16", backgroundColor: "#FFF3E7" },
    active: { color: "#28734A", backgroundColor: "#E8F5EE" },
    completed: { color: "#3F4C6B", backgroundColor: "#EAF0FA" },
    renter: { color: TEXT_MUTED, fontSize: 12 * scale, marginTop: 7 * scale },
    dateRow: { flexDirection: "row", alignItems: "center", gap: 7 * scale, borderTopWidth: 1, borderTopColor: "#F0F1F4", paddingTop: 10 * scale, marginTop: 10 * scale },
    dateText: { color: TEXT_MUTED, fontSize: 11 * scale },
    dueDate: { color: TEXT_MUTED, fontSize: 10 * scale, marginTop: 7 * scale },
    priceRow: { flexDirection: "row", justifyContent: "space-between", gap: 10 * scale, marginTop: 9 * scale },
    priceLabel: { color: TEXT_MUTED, fontSize: 12 * scale },
    price: { color: TEXT_DARK, fontSize: 12 * scale, fontWeight: "700" },
    state: { minHeight: 210 * scale, alignItems: "center", justifyContent: "center", padding: 20 * scale },
    stateTitle: { color: TEXT_DARK, fontSize: 16 * scale, fontWeight: "700", textAlign: "center", marginTop: 10 * scale },
    stateText: { color: TEXT_MUTED, fontSize: 13 * scale, textAlign: "center", lineHeight: 19 * scale, marginTop: 6 * scale },
    retry: { color: ORANGE, fontSize: 13 * scale, fontWeight: "700", marginTop: 10 * scale },
  });
}
