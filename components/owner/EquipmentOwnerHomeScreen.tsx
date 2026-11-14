import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { ClipboardList, Package, Wallet } from "lucide-react-native";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { getSupabaseClient } from "../../lib/supabase";

const ORANGE = "#E87B3E";
const SLATE = "#3F4C6B";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BADGE_MUTED = "#C9CEDA";
const BORDER = "#E3E5EA";
const VERIFY_ILLUSTRATION = require("../../assets/images/illustrations/verify.png");

type OwnerDashboardData = {
  listed: number;
  rented: number;
  available: number;
  earnings: number;
  requests: number;
  rentals: number;
};

type ListingStatus = {
  listing_id: string;
  status: string;
};

type EarningTransaction = {
  amount: number | string;
  fee: number | string | null;
  net_amount: number | string | null;
};

const EMPTY_DATA: OwnerDashboardData = {
  listed: 0,
  rented: 0,
  available: 0,
  earnings: 0,
  requests: 0,
  rentals: 0,
};

function formatCurrency(amount: number): string {
  return `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function EquipmentOwnerHomeScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [data, setData] = useState(EMPTY_DATA);
  const [verificationStatus, setVerificationStatus] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [showVerificationModal, setShowVerificationModal] = useState(false);

  const loadDashboard = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        setData(EMPTY_DATA);
        setVerificationStatus(null);
        return;
      }

      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
      const [
        { data: listings, error: listingsError },
        { count: activeRentals, error: rentalsError },
        { count: paidRequests, error: paidRequestsError },
        { count: pendingRequests, error: requestsError },
        { data: transactions, error: transactionsError },
        { data: verifications, error: verificationError },
      ] = await Promise.all([
        supabase.from("equipment_listings").select("listing_id, status").eq("owner_id", user.id),
        supabase.from("equipment_rentals").select("rental_id", { count: "exact", head: true }).eq("owner_id", user.id).eq("rental_status", "active"),
        supabase.from("equipment_requests").select("request_id", { count: "exact", head: true })
          .eq("owner_id", user.id).eq("request_status", "approved").not("security_deposit_paid", "is", null).is("returned_at", null),
        supabase.from("equipment_requests").select("request_id", { count: "exact", head: true }).eq("owner_id", user.id).eq("request_status", "pending"),
        supabase
          .from("transactions")
          .select("amount, fee, net_amount")
          .eq("user_id", user.id)
          .eq("type", "rental_payment")
          .eq("related_type", "equipment_rental")
          .eq("direction", "in")
          .eq("status", "completed")
          .gte("created_at", monthStart)
          .lt("created_at", nextMonthStart),
        supabase.from("id_verifications").select("status").eq("user_id", user.id),
      ]);

      if (listingsError) throw listingsError;
      if (rentalsError) throw rentalsError;
      if (paidRequestsError) throw paidRequestsError;
      if (requestsError) throw requestsError;
      if (transactionsError) throw transactionsError;
      if (verificationError) throw verificationError;

      const listingRows = (listings ?? []) as ListingStatus[];
      const earnings = ((transactions ?? []) as EarningTransaction[]).reduce((total, transaction) => {
        const amount = Number(transaction.amount);
        const netAmount = transaction.net_amount == null
          ? amount - Number(transaction.fee ?? 0)
          : Number(transaction.net_amount);
        return total + (Number.isFinite(netAmount) ? netAmount : 0);
      }, 0);
      const statuses = (verifications ?? []).map((record) => String(record.status ?? "").trim().toLowerCase());
      const rentedCount = (activeRentals ?? 0) + (paidRequests ?? 0);

      setData({
        listed: listingRows.length,
        rented: rentedCount,
        available: Math.max(listingRows.length - rentedCount, 0),
        earnings,
        requests: pendingRequests ?? 0,
        rentals: rentedCount,
      });
      setVerificationStatus(
        statuses.some((status) => status === "accepted" || status === "approved")
          ? "verified"
          : statuses.some((status) => status.includes("pending"))
            ? "pending"
            : statuses.includes("rejected")
              ? "rejected"
              : "unverified",
      );
    } catch (error) {
      console.error("Failed to load equipment owner dashboard:", error);
      setData(EMPTY_DATA);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void loadDashboard(); }, [loadDashboard]));
  useAutoRefresh(loadDashboard);

  const handleVerifiedAction = useCallback((action: () => void) => {
    if (verificationStatus !== "verified") {
      setShowVerificationModal(true);
      return;
    }

    action();
  }, [verificationStatus]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Text style={styles.heading}>Equipment Owner Dashboard</Text>
      <Text style={styles.subtitle}>Manage your equipment and rental activity.</Text>

      {isLoading ? (
        <ActivityIndicator color={ORANGE} style={styles.loading} />
      ) : loadError ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorText}>Could not load dashboard information.</Text>
          <TouchableOpacity onPress={() => { void loadDashboard(); }} activeOpacity={0.8}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <View style={styles.kpiSection}>
            <Text style={styles.sectionTitle}>Equipment Listings</Text>
            <View style={styles.kpiRow}>
              <KpiCard label="Listed" value={data.listed} styles={styles} />
              <KpiCard label="Rented" value={data.rented} styles={styles} />
              <KpiCard label="Available" value={data.available} styles={styles} />
            </View>
            <View style={styles.earningsCard}>
              <View style={styles.earningsIcon}><Wallet size={19} color={ORANGE} /></View>
              <View style={styles.earningsCopy}>
                <Text style={styles.earningsLabel}>Earnings This Month</Text>
                <Text style={styles.earningsAmount}>{formatCurrency(data.earnings)}</Text>
                <Text style={styles.earningsHint}>Completed rental payments received</Text>
              </View>
            </View>
          </View>

          {verificationStatus !== null && (
            <View style={styles.quickActions}>
              <Text style={styles.sectionTitle}>Quick Actions</Text>
              <View style={styles.quickActionRow}>
                <TouchableOpacity
                  style={styles.quickActionButton}
                  activeOpacity={0.85}
                  onPress={() => handleVerifiedAction(() => router.push({
                    pathname: "/equipment-owner/rentals" as never,
                    params: { tab: "requests" },
                  }))}
                >
                  <View style={styles.quickActionLeft}>
                    <ClipboardList size={19} color="#FFFFFF" />
                    <Text style={styles.quickActionLabel}>Requests</Text>
                  </View>
                  <View style={[styles.quickActionBadge, data.requests === 0 && styles.quickActionBadgeZero]}>
                    <Text style={[styles.quickActionCount, data.requests === 0 && styles.quickActionCountZero]}>
                      {data.requests}
                    </Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.quickActionButton}
                  activeOpacity={0.85}
                  onPress={() => handleVerifiedAction(() => router.push("/equipment-owner/rentals" as never))}
                >
                  <View style={styles.quickActionLeft}>
                    <Package size={19} color="#FFFFFF" />
                    <Text style={styles.quickActionLabel}>Rentals</Text>
                  </View>
                  <View style={[styles.quickActionBadge, data.rentals === 0 && styles.quickActionBadgeZero]}>
                    <Text style={[styles.quickActionCount, data.rentals === 0 && styles.quickActionCountZero]}>
                      {data.rentals}
                    </Text>
                  </View>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {verificationStatus !== null && verificationStatus !== "verified" && (
            <View style={styles.verificationCard}>
              <Image source={VERIFY_ILLUSTRATION} style={styles.verifyIllustration} resizeMode="contain" />
              <View style={styles.verifyTextBlock}>
                <Text style={styles.verificationTitle}>
                  {verificationStatus === "pending"
                    ? "Verification Pending"
                    : verificationStatus === "rejected"
                      ? "Verification Rejected"
                      : "Verify Your Identity"}
                </Text>
                <Text style={styles.verificationText}>
                  {verificationStatus === "pending"
                    ? "Your verification is being reviewed. We’ll update you once it’s approved."
                    : verificationStatus === "rejected"
                      ? "Your verification request was not accepted. Please review the reason and resubmit."
                      : "Unlock all features by providing your personal information and be verified."}
                </Text>
                {verificationStatus !== "pending" && (
                  <TouchableOpacity style={styles.verifyButton} onPress={() => router.push("/verify" as never)} activeOpacity={0.85}>
                    <Text style={styles.verifyButtonText}>{verificationStatus === "rejected" ? "Review Verification" : "Verify Now"}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}
        </>
      )}
      <Modal
        visible={showVerificationModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowVerificationModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {verificationStatus === "pending"
                ? "Verification Pending"
                : verificationStatus === "rejected"
                  ? "Verification Rejected"
                  : "Verify Your Identity"}
            </Text>
            <Text style={styles.modalMessage}>
              {verificationStatus === "pending"
                ? "Your verification is being reviewed. You’ll be able to access rentals once it’s approved."
                : verificationStatus === "rejected"
                  ? "Your verification request was not accepted. Please review it and resubmit."
                  : "Please verify your identity before accessing rentals."}
            </Text>
            {verificationStatus !== "pending" && (
              <TouchableOpacity
                style={styles.modalPrimaryButton}
                activeOpacity={0.85}
                onPress={() => {
                  setShowVerificationModal(false);
                  router.push("/verify" as never);
                }}
              >
                <Text style={styles.modalPrimaryButtonText}>
                  {verificationStatus === "rejected" ? "Review Verification" : "Verify Now"}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.modalSecondaryButton}
              activeOpacity={0.85}
              onPress={() => setShowVerificationModal(false)}
            >
              <Text style={styles.modalSecondaryButtonText}>
                {verificationStatus === "pending" ? "Close" : "Not Now"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function KpiCard({
  label,
  value,
  styles,
}: {
  label: string;
  value: number;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.kpiCard}>
      <Text style={styles.kpiValue}>{value}</Text>
      <Text style={styles.kpiLabel}>{label}</Text>
    </View>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { paddingHorizontal: 18 * scale, paddingTop: 25 * scale, paddingBottom: 32 * scale, marginTop: 20 * scale  },
    heading: { color: TEXT_DARK, fontSize: 21 * scale, fontWeight: "700" },
    subtitle: { color: TEXT_MUTED, fontSize: 13 * scale, lineHeight: 19 * scale, marginTop: 5 * scale },
    loading: { marginTop: 55 * scale },
    kpiSection: { marginTop: 26 * scale },
    sectionTitle: { color: TEXT_DARK, fontSize: 16 * scale, fontWeight: "700", marginBottom: 12 * scale },
    kpiRow: { flexDirection: "row", gap: 9 * scale },
    kpiCard: { flex: 1, minHeight: 83 * scale, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER, borderRadius: 10, backgroundColor: "#FFFFFF", padding: 10 * scale },
    kpiValue: { color: SLATE, fontSize: 23 * scale, fontWeight: "800" },
    kpiLabel: { color: TEXT_MUTED, fontSize: 11 * scale, fontWeight: "600", marginTop: 3 * scale },
    earningsCard: { flexDirection: "row", alignItems: "center", gap: 12 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 10, padding: 15 * scale, marginTop: 10 * scale },
    earningsIcon: { width: 42 * scale, height: 42 * scale, alignItems: "center", justifyContent: "center", borderRadius: 21 * scale, backgroundColor: "#FFF0E8" },
    earningsCopy: { flex: 1 },
    earningsLabel: { color: TEXT_MUTED, fontSize: 12 * scale, fontWeight: "600" },
    earningsAmount: { color: TEXT_DARK, fontSize: 21 * scale, fontWeight: "800", marginTop: 2 * scale },
    earningsHint: { color: TEXT_MUTED, fontSize: 10 * scale, marginTop: 2 * scale },
    quickActions: { marginTop: 26 * scale },
    quickActionRow: { flexDirection: "row", gap: 10 * scale },
    quickActionButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 14 * scale, backgroundColor: SLATE, paddingVertical: 14 * scale, paddingHorizontal: 14 * scale },
    quickActionLeft: { flexDirection: "row", alignItems: "center", gap: 10 * scale, flexShrink: 1 },
    quickActionLabel: { color: "#FFFFFF", fontSize: 13 * scale, fontWeight: "600", flexShrink: 1 },
    quickActionBadge: { minWidth: 20 * scale, height: 20 * scale, borderRadius: 999 * scale, backgroundColor: ORANGE, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 * scale, marginLeft: 8 * scale, overflow: "hidden" },
    quickActionBadgeZero: { backgroundColor: "transparent" },
    quickActionCount: { color: "#FFFFFF", fontSize: 11 * scale, fontWeight: "700", lineHeight: 20 * scale, textAlign: "center", includeFontPadding: false },
    quickActionCountZero: { color: BADGE_MUTED },
    verificationCard: { flexDirection: "row", alignItems: "center", backgroundColor: "#FFFFFF", borderRadius: 16 * scale, padding: 16 * scale, gap: 14 * scale, marginTop: 25 * scale, shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 8 * scale, shadowOffset: { width: 0, height: 4 * scale }, elevation: 2 },
    verifyIllustration: { width: 110 * scale, height: 110 * scale },
    verifyTextBlock: { flex: 1, justifyContent: "center" },
    verificationTitle: { color: TEXT_DARK, fontSize: 15 * scale, fontWeight: "700", marginBottom: 4 * scale },
    verificationText: { color: TEXT_MUTED, fontSize: 12 * scale, lineHeight: 17 * scale, marginBottom: 12 * scale },
    verifyButton: { borderRadius: 8 * scale, backgroundColor: ORANGE, paddingVertical: 10 * scale, alignItems: "center" },
    verifyButtonText: { color: "#FFFFFF", fontSize: 13 * scale, fontWeight: "700" },
    modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", alignItems: "center", padding: 24 * scale },
    modalCard: { width: "100%", maxWidth: 360 * scale, borderRadius: 18 * scale, backgroundColor: "#FFFFFF", padding: 24 * scale, alignItems: "center" },
    modalTitle: { color: TEXT_DARK, fontSize: 20 * scale, fontWeight: "800", textAlign: "center" },
    modalMessage: { color: TEXT_MUTED, fontSize: 14 * scale, lineHeight: 21 * scale, textAlign: "center", marginTop: 10 * scale },
    modalPrimaryButton: { width: "100%", borderRadius: 12 * scale, backgroundColor: ORANGE, paddingVertical: 13 * scale, alignItems: "center", marginTop: 20 * scale },
    modalPrimaryButtonText: { color: "#FFFFFF", fontSize: 14 * scale, fontWeight: "700" },
    modalSecondaryButton: { width: "100%", paddingVertical: 12 * scale, alignItems: "center", marginTop: 4 * scale },
    modalSecondaryButtonText: { color: TEXT_MUTED, fontSize: 14 * scale, fontWeight: "600" },
    errorCard: { alignItems: "center", paddingVertical: 50 * scale },
    errorText: { color: TEXT_MUTED, fontSize: 13 * scale, textAlign: "center" },
    retryText: { color: ORANGE, fontSize: 13 * scale, fontWeight: "700", marginTop: 10 * scale },
  });
}
