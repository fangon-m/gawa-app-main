import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Image, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Package, Plus } from "lucide-react-native";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { getSupabaseClient } from "../../lib/supabase";
import { getIdentityVerificationStatus, type IdentityVerificationStatus } from "../../lib/verification";

const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const ORANGE = "#E87B3E";
const BORDER = "#E3E5EA";
const VERIFY_ILLUSTRATION = require("../../assets/images/illustrations/verify.png");

type Listing = {
  listing_id: string;
  equipment_name: string;
  equipment_images_url: string[] | null;
  day_pricing: number | string;
  stock: number;
  status: string;
};

export default function EquipmentOwnerListingsScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [listings, setListings] = useState<Listing[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [isCheckingVerification, setIsCheckingVerification] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<IdentityVerificationStatus>("unverified");
  const [showVerificationModal, setShowVerificationModal] = useState(false);

  const loadListings = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        setListings([]);
        return;
      }

      const { data, error } = await supabase
        .from("equipment_listings")
        .select("listing_id, equipment_name, equipment_images_url, day_pricing, stock, status")
        .eq("owner_id", user.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      setListings((data ?? []) as Listing[]);
    } catch (error) {
      console.error("Failed to load equipment owner listings:", error);
      setListings([]);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void loadListings(); }, [loadListings]));
  useAutoRefresh(loadListings);

  const startListingEquipment = async () => {
    if (isCheckingVerification) return;
    setIsCheckingVerification(true);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        router.push("/login" as never);
        return;
      }

      const status = await getIdentityVerificationStatus(user.id);
      if (status !== "accepted") {
        setVerificationStatus(status);
        setShowVerificationModal(true);
        return;
      }

      router.push("/equipment-owner/list-equipment" as never);
    } catch (error) {
      console.error("Failed to check equipment owner verification:", error);
      Alert.alert("Unable to list equipment", "Please try again.");
    } finally {
      setIsCheckingVerification(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.headingRow}>
        <View style={styles.headingCopy}>
          <Text style={styles.title}>Listings</Text>
          <Text style={styles.subtitle}>Equipment listed on your account.</Text>
        </View>
        <TouchableOpacity
          style={[styles.listEquipmentButton, isCheckingVerification && styles.disabledButton]}
          onPress={() => { void startListingEquipment(); }}
          disabled={isCheckingVerification}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="List equipment"
        >
          {isCheckingVerification
            ? <ActivityIndicator color="#FFFFFF" />
            : <Plus size={23 * scale} color="#FFFFFF" />}
        </TouchableOpacity>
      </View>
      {isLoading ? (
        <ActivityIndicator color={ORANGE} style={styles.loading} />
      ) : loadError ? (
        <StateMessage title="Could Not Load Listings" message="Check your connection and try again." action="Try Again" onPress={() => { void loadListings(); }} styles={styles} />
      ) : listings.length === 0 ? (
        <StateMessage title="No Listings Yet" message="Equipment you list will appear here." styles={styles} />
      ) : (
        <View style={styles.list}>
          {listings.map((listing) => (
            <TouchableOpacity
              key={listing.listing_id}
              style={styles.card}
              activeOpacity={0.8}
              onPress={() => router.push({
                pathname: "/listings/[equipmentId]" as never,
                params: { equipmentId: listing.listing_id, ownerView: "true" },
              })}
            >
              {listing.equipment_images_url?.[0] ? (
                <Image source={{ uri: listing.equipment_images_url[0] }} style={styles.image} resizeMode="cover" />
              ) : (
                <View style={[styles.image, styles.imageFallback]}><Package size={25} color={TEXT_MUTED} /></View>
              )}
              <View style={styles.copy}>
                <Text style={styles.name} numberOfLines={2}>{listing.equipment_name}</Text>
                <Text style={styles.meta}>₱{Number(listing.day_pricing).toLocaleString("en-PH")} / day</Text>
                <Text style={styles.meta}>Stock: {listing.stock}</Text>
              </View>
              <Text style={[styles.status, listing.status.toLowerCase() === "available" ? styles.available : styles.otherStatus]}>
                {listing.status.replaceAll("_", " ")}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <Modal
        visible={showVerificationModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowVerificationModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Image
              source={VERIFY_ILLUSTRATION}
              style={styles.modalVerifyIllustration}
              resizeMode="contain"
            />
            <View style={styles.modalVerifyTextBlock}>
              <Text style={styles.modalTitle}>
                {verificationStatus === "pending"
                  ? "Verification Pending"
                  : verificationStatus === "rejected"
                    ? "Verification Rejected"
                    : "Verify Your Identity"}
              </Text>
              <Text style={styles.modalMessage}>
                {verificationStatus === "pending"
                  ? "Your verification is being reviewed. You’ll be able to list equipment once it’s approved."
                  : verificationStatus === "rejected"
                    ? "Your verification request was not accepted. Please review it and resubmit before listing equipment."
                    : "Please verify your identity before listing equipment."}
              </Text>
            </View>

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

function StateMessage({
  title,
  message,
  action,
  onPress,
  styles,
}: {
  title: string;
  message: string;
  action?: string;
  onPress?: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.state}>
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateText}>{message}</Text>
      {!!action && !!onPress && <TouchableOpacity style={styles.retryButton} onPress={onPress}><Text style={styles.retryText}>{action}</Text></TouchableOpacity>}
    </View>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { padding: 18 * scale, paddingTop: 25 * scale, paddingBottom: 32 * scale, marginTop: 20 * scale },
    title: { color: TEXT_DARK, fontSize: 21 * scale, fontWeight: "700" },
    headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 * scale, marginBottom: 20 * scale },
    headingCopy: { flex: 1 },
    subtitle: { color: TEXT_MUTED, fontSize: 13 * scale, marginTop: 5 * scale },
    listEquipmentButton: { width: 50 * scale, height: 40 * scale, backgroundColor: ORANGE, borderRadius: 9, alignItems: "center", justifyContent: "center" },
    disabledButton: { opacity: 0.7 },
    modalOverlay: { flex: 1, backgroundColor: "rgba(16, 22, 38, 0.6)", alignItems: "center", justifyContent: "center", paddingHorizontal: 18 * scale },
    modalCard: { width: "100%", maxWidth: 340, backgroundColor: "#FFFFFF", borderRadius: 16 * scale, padding: 22 * scale, alignItems: "center" },
    modalVerifyIllustration: { width: 124 * scale, height: 124 * scale },
    modalVerifyTextBlock: { width: "100%" },
    modalTitle: { fontSize: 18 * scale, fontWeight: "700", color: TEXT_DARK, textAlign: "center" },
    modalMessage: { marginTop: 8 * scale, marginBottom: 18 * scale, fontSize: 13 * scale, lineHeight: 19 * scale, color: TEXT_MUTED, textAlign: "center" },
    modalPrimaryButton: { width: "100%", backgroundColor: ORANGE, borderRadius: 10 * scale, paddingVertical: 12 * scale, alignItems: "center" },
    modalPrimaryButtonText: { color: "#FFFFFF", fontSize: 14 * scale, fontWeight: "700" },
    modalSecondaryButton: { marginTop: 10 * scale, alignItems: "center", paddingVertical: 8 * scale },
    modalSecondaryButtonText: { color: TEXT_MUTED, fontSize: 13 * scale, fontWeight: "600" },
    loading: { marginTop: 45 * scale },
    list: { gap: 10 * scale },
    card: { flexDirection: "row", alignItems: "center", gap: 11 * scale, borderWidth: 1, borderColor: BORDER, borderRadius: 10, padding: 11 * scale },
    image: { width: 40 * scale, height: 40 * scale, borderRadius: 8, backgroundColor: "#F0F1F4" },
    imageFallback: { alignItems: "center", justifyContent: "center" },
    copy: { flex: 1, gap: 4 * scale },
    name: { color: TEXT_DARK, fontSize: 13 * scale, fontWeight: "700" },
    meta: { color: TEXT_MUTED, fontSize: 11 * scale },
    status: { overflow: "hidden", borderRadius: 5, paddingHorizontal: 7 * scale, paddingVertical: 4 * scale, fontSize: 10 * scale, fontWeight: "700", textTransform: "capitalize" },
    available: { color: "#28734A", backgroundColor: "#E8F5EE" },
    otherStatus: { color: "#626A79", backgroundColor: "#EEF0F4" },
    state: { minHeight: 210 * scale, alignItems: "center", justifyContent: "center", padding: 20 * scale },
    stateTitle: { color: TEXT_DARK, fontSize: 16 * scale, fontWeight: "700", textAlign: "center" },
    stateText: { color: TEXT_MUTED, fontSize: 13 * scale, textAlign: "center", lineHeight: 19 * scale, marginTop: 6 * scale },
    retryButton: { marginTop: 12 * scale },
    retryText: { color: ORANGE, fontSize: 13 * scale, fontWeight: "700" },
  });
}
