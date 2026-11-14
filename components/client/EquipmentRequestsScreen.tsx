import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router, useFocusEffect, usePathname } from "expo-router";
import { ArrowLeft, CalendarDays, ClipboardList, ChevronRight, Package } from "lucide-react-native";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { getSupabaseClient } from "../../lib/supabase";

const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#E3E5EA";

type EquipmentRequest = {
  request_id: string;
  listing_id: string;
  requested_start_date: string;
  requested_end_date: string;
  request_status: string;
  security_deposit_paid: number | string | null;
  out_for_delivery_at: string | null;
  owner_confirmed_handover_at: string | null;
  renter_confirmed_delivery_at: string | null;
  rental_due_at: string | null;
  returned_at: string | null;
  requester_archived_at: string | null;
  created_at: string;
  equipment_name: string;
};

type EquipmentRequestRow = Omit<EquipmentRequest, "equipment_name">;

type EquipmentListingSummary = {
  listing_id: string;
  equipment_name: string;
};

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatStatus(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function EquipmentRequestsScreen({ mode = "requests" }: { mode?: "requests" | "rentals" }) {
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [requests, setRequests] = useState<EquipmentRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadRequests = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        setRequests([]);
        return;
      }

      const { data, error } = await supabase
        .from("equipment_requests")
        .select("request_id, listing_id, requested_start_date, requested_end_date, request_status, security_deposit_paid, out_for_delivery_at, owner_confirmed_handover_at, renter_confirmed_delivery_at, rental_due_at, returned_at, created_at, requester_archived_at")
        .eq("requester_id", user.id)
        .is("requester_archived_at", null)
        .order("created_at", { ascending: false });
      if (error) throw error;

      const rows = (data ?? []) as EquipmentRequestRow[];
      const listingIds = [...new Set(rows.map((request) => request.listing_id))];
      const listingNames: Record<string, string> = {};
      if (listingIds.length > 0) {
        const { data: listings, error: listingsError } = await supabase
          .from("equipment_listings")
          .select("listing_id, equipment_name")
          .in("listing_id", listingIds);
        if (listingsError) throw listingsError;
        for (const listing of (listings ?? []) as EquipmentListingSummary[]) {
          listingNames[listing.listing_id] = listing.equipment_name;
        }
      }

      setRequests(rows.map((request) => ({
        ...request,
        equipment_name: listingNames[request.listing_id] ?? "Equipment listing unavailable",
      })).sort((a, b) => Number(a.security_deposit_paid !== null) - Number(b.security_deposit_paid !== null)));
    } catch (error) {
      console.error("Failed to load equipment requests:", error);
      setRequests([]);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void loadRequests(); }, [loadRequests]));
  useAutoRefresh(loadRequests);

  const detailsRoute = pathname.startsWith("/talent/")
    ? mode === "rentals" ? "/talent/equipment-rental-details" : "/talent/equipment-request-details"
    : pathname.startsWith("/contractor/")
      ? mode === "rentals" ? "/contractor/equipment-rental-details" : "/contractor/equipment-request-details"
      : mode === "rentals" ? "/client/equipment-rental-details" : "/client/equipment-request-details";
  const visibleRequests = requests.filter((request) => mode === "rentals"
    ? request.request_status === "approved" && request.security_deposit_paid !== null
    : request.security_deposit_paid === null
      && request.request_status !== "cancelled"
      && request.request_status !== "completed");

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.8} accessibilityLabel="Go back">
            <ArrowLeft size={18} color={TEXT_DARK} />
          </TouchableOpacity>
          <Text style={styles.title}>{mode === "rentals" ? "Your Rentals" : "Your Requests"}</Text>
        </View>

        {!isLoading && !loadError && visibleRequests.length > 0 && (
          <Text style={styles.countLabel}>{visibleRequests.length} {visibleRequests.length === 1 ? (mode === "rentals" ? "rental" : "request") : (mode === "rentals" ? "rentals" : "requests")}</Text>
        )}

        {isLoading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator color={ORANGE} />
            <Text style={styles.stateText}>Loading your {mode}...</Text>
          </View>
        ) : loadError ? (
          <View style={styles.stateContainer}>
            <Text style={styles.stateTitle}>Could Not Load {mode === "rentals" ? "Rentals" : "Requests"}</Text>
            <Text style={styles.stateText}>Check your connection and try again.</Text>
            <TouchableOpacity style={styles.retryButton} onPress={() => { void loadRequests(); }} activeOpacity={0.8}>
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : visibleRequests.length === 0 ? (
          <View style={styles.stateContainer}>
            <View style={styles.emptyIcon}>{mode === "rentals" ? <Package size={24} color={ORANGE} /> : <ClipboardList size={24} color={ORANGE} />}</View>
            <Text style={styles.stateTitle}>{mode === "rentals" ? "No Rentals Yet" : "No Rental Requests Yet"}</Text>
            <Text style={styles.stateText}>{mode === "rentals" ? "Approved rentals with a paid security deposit will appear here." : "Requests you send to equipment owners will appear here."}</Text>
          </View>
        ) : (
          <View style={styles.list}>
            {visibleRequests.map((request) => {
              const isPending = request.request_status === "pending";
              const isApproved = request.request_status === "approved";
              const isPaidApproval = isApproved && request.security_deposit_paid !== null;
              const rentalStatus = request.returned_at
                ? "Returned"
                : request.renter_confirmed_delivery_at
                  && request.rental_due_at
                  && new Date(request.rental_due_at).getTime() <= Date.now()
                  ? "Return Due"
                : request.owner_confirmed_handover_at && request.renter_confirmed_delivery_at
                  ? "Delivered"
                  : request.out_for_delivery_at
                    ? "Out for Delivery"
                    : "Preparing";
              const isOutForDelivery = mode === "rentals"
                && Boolean(request.out_for_delivery_at)
                && !request.returned_at
                && !(request.owner_confirmed_handover_at && request.renter_confirmed_delivery_at);
              return (
                <TouchableOpacity
                  key={request.request_id}
                  style={styles.card}
                  activeOpacity={0.8}
                  onPress={() => router.push({
                    pathname: detailsRoute as never,
                    params: { requestId: request.request_id },
                  })}
                  accessibilityRole="button"
                  accessibilityLabel={`${request.equipment_name}, ${mode === "rentals" ? rentalStatus : formatStatus(request.request_status)}`}
                >
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardTitle} numberOfLines={2}>{request.equipment_name}</Text>
                    <View style={[styles.statusBadge, isOutForDelivery || !isPaidApproval && isApproved ? styles.approvedBadge : isPending ? styles.pendingBadge : styles.otherBadge]}>
                      <Text style={[styles.statusText, isOutForDelivery || !isPaidApproval && isApproved ? styles.approvedText : isPending ? styles.pendingText : styles.otherText]}>
                        {mode === "rentals" ? rentalStatus : formatStatus(request.request_status)}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.cardFooter}>
                    <View style={styles.dateRow}>
                      <CalendarDays size={15} color={TEXT_MUTED} />
                      <Text style={styles.dateText}>
                        Requested date: {formatDate(request.requested_start_date)} to {formatDate(request.requested_end_date)}
                      </Text>
                    </View>
                    <ChevronRight size={18} color={TEXT_MUTED} />
                  </View>
                  {request.rental_due_at && (
                    <Text style={styles.dueDate}>
                      Return by {new Date(request.rental_due_at).toLocaleString("en-US", {
                        timeZone: "Asia/Manila",
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </Text>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { paddingHorizontal: 18 * scale, paddingTop: 22 * scale, paddingBottom: 30 * scale },
    header: { flexDirection: "row", alignItems: "center", gap: 12 * scale, marginBottom: 26 * scale, marginTop: 10 * scale },
    backButton: { width: 40 * scale, height: 40 * scale, borderRadius: 20 * scale, borderWidth: 1, borderColor: BORDER, alignItems: "center", justifyContent: "center" },
    title: { color: TEXT_DARK, fontSize: 20 * scale, fontWeight: "500" },
    countLabel: { color: TEXT_MUTED, fontSize: 12 * scale, fontWeight: "600", marginBottom: 10 * scale },
    list: { gap: 10 * scale },
    card: { backgroundColor: "#FFFFFF", borderRadius: 10, borderWidth: 1, borderColor: BORDER, padding: 15 * scale },
    cardHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 * scale },
    cardTitle: { flex: 1, color: TEXT_DARK, fontSize: 16 * scale, fontWeight: "600", lineHeight: 21 * scale },
    statusBadge: { borderRadius: 6, paddingHorizontal: 9 * scale, paddingVertical: 4 * scale },
    pendingBadge: { backgroundColor: "#FFF3E7" },
    approvedBadge: { backgroundColor: "#E8F5EE" },
    otherBadge: { backgroundColor: "#EEF0F4" },
    statusText: { fontSize: 11 * scale, fontWeight: "700" },
    pendingText: { color: "#A65B16" },
    approvedText: { color: "#28734A" },
    otherText: { color: "#626A79" },
    cardFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 * scale, borderTopWidth: 1, borderTopColor: "#F0F1F4", marginTop: 13 * scale, paddingTop: 10 * scale },
    dateRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 7 * scale },
    dateText: { flex: 1, color: TEXT_MUTED, fontSize: 11 * scale },
    dueDate: { color: TEXT_MUTED, fontSize: 10 * scale, marginTop: 7 * scale },
    stateContainer: { minHeight: 220 * scale, alignItems: "center", justifyContent: "center", padding: 22 * scale },
    stateTitle: { color: TEXT_DARK, fontSize: 17 * scale, fontWeight: "700", textAlign: "center", marginTop: 12 * scale },
    stateText: { color: TEXT_MUTED, fontSize: 13 * scale, lineHeight: 19 * scale, textAlign: "center", marginTop: 6 * scale },
    emptyIcon: { width: 52 * scale, height: 52 * scale, borderRadius: 26 * scale, backgroundColor: "#FFF0E8", alignItems: "center", justifyContent: "center" },
    retryButton: { borderWidth: 1, borderColor: ORANGE, borderRadius: 8, paddingHorizontal: 15 * scale, paddingVertical: 9 * scale, marginTop: 15 * scale },
    retryText: { color: ORANGE, fontSize: 13 * scale, fontWeight: "700" },
  });
}
