import { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { CalendarDays, ChevronRight, ClipboardList } from "lucide-react-native";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { getSupabaseClient } from "../../lib/supabase";

const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const ORANGE = "#E87B3E";
const BORDER = "#E3E5EA";

type OwnerRequest = {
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
  created_at: string;
  equipment_name: string;
};

type RequestRow = Omit<OwnerRequest, "equipment_name">;
type ListingName = { listing_id: string; equipment_name: string };

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function EquipmentOwnerRequestsScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [requests, setRequests] = useState<OwnerRequest[]>([]);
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
        .select("request_id, listing_id, requested_start_date, requested_end_date, request_status, security_deposit_paid, out_for_delivery_at, owner_confirmed_handover_at, renter_confirmed_delivery_at, rental_due_at, returned_at, created_at")
        .eq("owner_id", user.id)
        .order("created_at", { ascending: false });
      if (error) throw error;

      const rows = (data ?? []) as RequestRow[];
      const listingIds = [...new Set(rows.map((row) => row.listing_id))];
      const { data: listings, error: listingsError } = listingIds.length > 0
        ? await supabase.from("equipment_listings").select("listing_id, equipment_name").in("listing_id", listingIds)
        : { data: [], error: null };
      if (listingsError) throw listingsError;
      const names = new Map(((listings ?? []) as ListingName[]).map((listing) => [listing.listing_id, listing.equipment_name]));
      setRequests(rows.map((request) => ({
        ...request,
        equipment_name: names.get(request.listing_id) ?? "Equipment listing unavailable",
      })).sort((a, b) => Number(a.security_deposit_paid !== null) - Number(b.security_deposit_paid !== null)));
    } catch (error) {
      console.error("Failed to load equipment owner requests:", error);
      setRequests([]);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void loadRequests(); }, [loadRequests]));
  useAutoRefresh(loadRequests);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Text style={styles.title}>Requests</Text>
      <Text style={styles.subtitle}>Rental requests for your equipment.</Text>
      {isLoading ? (
        <ActivityIndicator color={ORANGE} style={styles.loading} />
      ) : loadError ? (
        <View style={styles.state}><Text style={styles.stateTitle}>Could Not Load Requests</Text><Text style={styles.stateText}>Check your connection and try again.</Text><TouchableOpacity onPress={() => { void loadRequests(); }}><Text style={styles.retry}>Try Again</Text></TouchableOpacity></View>
      ) : requests.length === 0 ? (
        <View style={styles.state}><ClipboardList size={26} color={ORANGE} /><Text style={styles.stateTitle}>No Requests Yet</Text><Text style={styles.stateText}>Requests from renters will appear here.</Text></View>
      ) : (
        <View style={styles.list}>
          {requests.map((request) => {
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
                  ? "Delivery"
                  : "Pending";
            return (
              <TouchableOpacity
                key={request.request_id}
                style={styles.card}
                activeOpacity={0.8}
                onPress={() => router.push({ pathname: "/equipment-owner/equipment-request-details" as never, params: { requestId: request.request_id } })}
              >
                <View style={styles.cardHeading}>
                  <Text style={styles.equipmentName} numberOfLines={2}>{request.equipment_name}</Text>
                  <Text style={[styles.status, isPending ? styles.pending : isPaidApproval ? styles.other : isApproved ? styles.approved : styles.other]}>
                    {isPaidApproval ? rentalStatus : request.request_status.replaceAll("_", " ")}
                  </Text>
                </View>
                <View style={styles.dateRow}>
                  <CalendarDays size={14} color={TEXT_MUTED} />
                  <Text style={styles.dateText}>{formatDate(request.requested_start_date)} to {formatDate(request.requested_end_date)}</Text>
                  <ChevronRight size={17} color={TEXT_MUTED} />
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
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { padding: 18 * scale, paddingTop: 25 * scale, paddingBottom: 32 * scale, marginTop: 20 * scale  },
    title: { color: TEXT_DARK, fontSize: 21 * scale, fontWeight: "700" },
    subtitle: { color: TEXT_MUTED, fontSize: 13 * scale, marginTop: 5 * scale, marginBottom: 20 * scale },
    loading: { marginTop: 45 * scale },
    list: { gap: 10 * scale },
    card: { borderWidth: 1, borderColor: BORDER, borderRadius: 10, padding: 14 * scale },
    cardHeading: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 * scale },
    equipmentName: { flex: 1, color: TEXT_DARK, fontSize: 14 * scale, fontWeight: "700" },
    status: { textTransform: "capitalize", borderRadius: 5, paddingHorizontal: 8 * scale, paddingVertical: 4 * scale, fontSize: 10 * scale, fontWeight: "700" },
    pending: { color: "#A65B16", backgroundColor: "#FFF3E7" },
    approved: { color: "#28734A", backgroundColor: "#E8F5EE" },
    other: { color: "#626A79", backgroundColor: "#EEF0F4" },
    dateRow: { flexDirection: "row", alignItems: "center", gap: 7 * scale, borderTopWidth: 1, borderTopColor: "#F0F1F4", paddingTop: 10 * scale, marginTop: 11 * scale },
    dateText: { flex: 1, color: TEXT_MUTED, fontSize: 11 * scale },
    dueDate: { color: TEXT_MUTED, fontSize: 10 * scale, marginTop: 7 * scale },
    state: { minHeight: 210 * scale, alignItems: "center", justifyContent: "center", padding: 20 * scale },
    stateTitle: { color: TEXT_DARK, fontSize: 16 * scale, fontWeight: "700", textAlign: "center", marginTop: 10 * scale },
    stateText: { color: TEXT_MUTED, fontSize: 13 * scale, textAlign: "center", lineHeight: 19 * scale, marginTop: 6 * scale },
    retry: { color: ORANGE, fontSize: 13 * scale, fontWeight: "700", marginTop: 10 * scale },
  });
}
