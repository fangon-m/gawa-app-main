import { useCallback, useEffect, useState } from "react";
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
import { router, useFocusEffect, usePathname } from "expo-router";
import { ClipboardList, Package, Star } from "lucide-react-native";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { getSupabaseClient } from "../../lib/supabase";

const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const BG = "#FFFFFF";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const STAR_GOLD = "#F5A623";
const VERIFY_ILLUSTRATION = require("../../assets/images/illustrations/verify.png");

// Raw shape returned by Supabase before we flatten the nested skills join
type EquipmentListingRow = {
  listing_id: string;
  equipment_name: string;
  equipment_images_url: string[] | null;
  day_pricing: number;
  stock: number;
  owner_id: string;
  equipment_listing_skills: { skill: { skill_name: string } | null }[] | null;
};

// Flattened shape used for rendering
type EquipmentListingCard = {
  listing_id: string;
  equipment_name: string;
  equipment_images_url: string[] | null;
  day_pricing: number;
  stock: number;
  owner_id: string;
  skill_names: string[];
  review_count: number;
  average_rating: number | null;
};

export default function EquipmentScreen() {
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale, width);

  const [listings, setListings] = useState<EquipmentListingCard[]>([]);
  const [newListings, setNewListings] = useState<EquipmentListingCard[]>([]);
  const [isLoadingListings, setIsLoadingListings] = useState(true);
  const [isLoadingNewListings, setIsLoadingNewListings] = useState(true);
  const [verificationStatus, setVerificationStatus] = useState<
    "accepted" | "pending" | "rejected" | "unverified" | null
  >(null);
  const [showVerificationModal, setShowVerificationModal] = useState(false);

  // Counts for the "Your Rentals" / "Your Requests" badges — pulled from
  // equipment_rentals / equipment_requests for the current signed-in user.
  const [rentalsCount, setRentalsCount] = useState(0);
  const [requestsCount, setRequestsCount] = useState(0);
  const [approvedRequestsCount, setApprovedRequestsCount] = useState(0);
  const requestsRoute = pathname.startsWith("/talent/")
    ? "/talent/equipment-requests"
    : pathname.startsWith("/contractor/")
      ? "/contractor/equipment-requests"
      : "/client/equipment-requests";
  const rentalsRoute = pathname.startsWith("/talent/")
    ? "/talent/equipment-rentals"
    : pathname.startsWith("/contractor/")
      ? "/contractor/equipment-rentals"
      : "/client/equipment-rentals";

  const loadCounts = useCallback(async () => {
    try {
      const supabase = getSupabaseClient();

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        setRentalsCount(0);
        setRequestsCount(0);
        setApprovedRequestsCount(0);
        return;
      }

      // Active rentals the current user is renting (as renter, not owner).
      const { count: activeRentals, error: rentalsError } = await supabase
        .from("equipment_rentals")
        .select("rental_id", { count: "exact", head: true })
        .eq("renter_id", user.id)
        .eq("rental_status", "active");

      if (rentalsError) throw rentalsError;
      const { count: paidRequests, error: paidRequestsError } = await supabase
        .from("equipment_requests")
        .select("request_id", { count: "exact", head: true })
        .eq("requester_id", user.id)
        .eq("request_status", "approved")
        .not("security_deposit_paid", "is", null)
        .is("returned_at", null);

      if (paidRequestsError) throw paidRequestsError;
      setRentalsCount((activeRentals ?? 0) + (paidRequests ?? 0));

      // Paid requests move into the rentals count once the security deposit is paid.
      const { count: totalRequests, error: requestsError } = await supabase
        .from("equipment_requests")
        .select("request_id", { count: "exact", head: true })
        .eq("requester_id", user.id)
        .not("request_status", "in", "(cancelled,completed)")
        .is("security_deposit_paid", null);

      if (requestsError) throw requestsError;
      setRequestsCount(totalRequests ?? 0);

      const { count: approvedRequests, error: approvedRequestsError } = await supabase
        .from("equipment_requests")
        .select("request_id", { count: "exact", head: true })
        .eq("requester_id", user.id)
        .eq("request_status", "approved")
        .is("security_deposit_paid", null);

      if (approvedRequestsError) throw approvedRequestsError;
      setApprovedRequestsCount(approvedRequests ?? 0);
    } catch (error) {
      console.error("Failed to load rental/request counts:", error);
      setRentalsCount(0);
      setRequestsCount(0);
      setApprovedRequestsCount(0);
    }
  }, []);

  const loadPopularListings = useCallback(async () => {
    setIsLoadingListings(true);
    try {
      const supabase = getSupabaseClient();

      const { data: popularityData, error: popularityError } = await supabase
        .from("equipment_listing_review_stats")
        .select("listing_id, review_count, average_rating")
        .eq("status", "available")
        .gt("stock", 1)
        .order("review_count", { ascending: false })
        .order("average_rating", { ascending: false, nullsFirst: false })
        .limit(10);

      if (popularityError) throw popularityError;
      const popularityRows = popularityData ?? [];
      const listingIds = popularityRows.map((row) => row.listing_id);
      if (listingIds.length === 0) {
        setListings([]);
        return;
      }

      const { data: listingsData, error: listingsError } = await supabase
        .from("equipment_listings")
        .select(
          "listing_id, equipment_name, equipment_images_url, day_pricing, stock, owner_id, equipment_listing_skills(skill:skills(skill_name))"
        )
        .in("listing_id", listingIds);

      if (listingsError) throw listingsError;

      const rows = (listingsData ?? []) as unknown as EquipmentListingRow[];
      const rowsById = new Map(rows.map((row) => [row.listing_id, row]));

      const merged: EquipmentListingCard[] = popularityRows.flatMap((popularity) => {
        const row = rowsById.get(popularity.listing_id);
        if (!row) return [];
        return [{
          listing_id: row.listing_id,
          equipment_name: row.equipment_name,
          equipment_images_url: row.equipment_images_url,
          day_pricing: row.day_pricing,
          stock: row.stock,
          owner_id: row.owner_id,
          skill_names: (row.equipment_listing_skills ?? [])
            .map((entry) => entry.skill?.skill_name)
            .filter((name): name is string => Boolean(name)),
          review_count: popularity.review_count,
          average_rating: popularity.average_rating,
        }];
      });

      setListings(merged);
    } catch (error) {
      console.error("Failed to load popular listings:", error);
      setListings([]);
    } finally {
      setIsLoadingListings(false);
    }
  }, []);

  const loadNewListings = useCallback(async () => {
    setIsLoadingNewListings(true);
    try {
      const supabase = getSupabaseClient();
      const { data: activeListingStats, error: statsError } = await supabase
        .from("equipment_listing_review_stats")
        .select("listing_id, created_at")
        .eq("status", "available")
        .gt("stock", 1)
        .order("created_at", { ascending: false })
        .limit(10);

      if (statsError) throw statsError;
      const listingIds = (activeListingStats ?? []).map(
        (listing) => listing.listing_id,
      );
      if (listingIds.length === 0) {
        setNewListings([]);
        return;
      }

      const { data, error } = await supabase
        .from("equipment_listings")
        .select(
          "listing_id, equipment_name, equipment_images_url, day_pricing, stock, owner_id, equipment_listing_skills(skill:skills(skill_name))"
        )
        .in("listing_id", listingIds);

      if (error) throw error;

      const rowsById = new Map(
        ((data ?? []) as unknown as EquipmentListingRow[]).map((row) => [
          row.listing_id,
          row,
        ]),
      );
      const rows = listingIds.flatMap((id) => {
        const row = rowsById.get(id);
        return row ? [row] : [];
      });
      setNewListings(
        rows.map((row) => ({
          listing_id: row.listing_id,
          equipment_name: row.equipment_name,
          equipment_images_url: row.equipment_images_url,
          day_pricing: row.day_pricing,
          stock: row.stock,
          owner_id: row.owner_id,
          skill_names: (row.equipment_listing_skills ?? [])
            .map((entry) => entry.skill?.skill_name)
            .filter((name): name is string => Boolean(name)),
          review_count: 0,
          average_rating: null,
        }))
      );
    } catch (error) {
      console.error("Failed to load new equipment listings:", error);
      setNewListings([]);
    } finally {
      setIsLoadingNewListings(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadCounts();
      void loadPopularListings();
      void loadNewListings();
    }, [loadCounts, loadPopularListings, loadNewListings])
  );
  useAutoRefresh(async () => {
    await Promise.all([loadCounts(), loadPopularListings(), loadNewListings()]);
  });

  useEffect(() => {
    let isMounted = true;

    const loadVerificationStatus = async () => {
      try {
        const supabase = getSupabaseClient();
        const { data: userData } = await supabase.auth.getUser();
        const userId = userData.user?.id;

        if (!userId) {
          if (isMounted) setVerificationStatus("unverified");
          return;
        }

        const { data, error } = (await supabase
          .from("id_verifications")
          .select("status")
          .eq("user_id", userId)) as {
          data: { status: string | null }[] | null;
          error: Error | null;
        };

        if (error) throw error;
        const statuses = (data ?? []).map((row) =>
          String(row.status ?? "").trim().toLowerCase()
        );
        if (isMounted) {
          if (statuses.some((status) => status.includes("pending"))) {
            setVerificationStatus("pending");
          } else if (statuses.includes("accepted") || statuses.includes("approved")) {
            setVerificationStatus("accepted");
          } else if (statuses.includes("rejected")) {
            setVerificationStatus("rejected");
          } else {
            setVerificationStatus("unverified");
          }
        }
      } catch (error) {
        console.error("Failed to load verification status:", error);
        if (isMounted) setVerificationStatus("unverified");
      }
    };

    loadVerificationStatus();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleVerifiedAction = useCallback((action: () => void) => {
    if (verificationStatus === null) {
      return;
    }

    if (verificationStatus !== "accepted") {
      setShowVerificationModal(true);
      return;
    }

    action();
  }, [verificationStatus]);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      showsVerticalScrollIndicator={false}
    >
      {/* Your Rentals / Your Requests — simple themed buttons with a count badge */}
      <View style={styles.quickActionsRow}>
        <TouchableOpacity
          style={styles.quickActionButton}
          activeOpacity={0.85}
          onPress={() => handleVerifiedAction(() => router.push(requestsRoute as never))}
        >
          <View style={styles.quickActionLeft}>
            <ClipboardList size={18} color="#FFFFFF" />
            <Text style={[styles.quickActionLabel, styles.rentalRequestsLabel]}>Rental Requests</Text>
          </View>
          <View style={[styles.quickActionBadge, approvedRequestsCount === 0 && styles.quickActionBadgeZero]}>
            <Text
              style={[
                styles.quickActionBadgeText,
                approvedRequestsCount === 0 && styles.quickActionBadgeTextZero,
              ]}
            >
              {requestsCount}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.quickActionButton}
          activeOpacity={0.85}
          onPress={() => handleVerifiedAction(() => router.push(rentalsRoute as never))}
        >
          <View style={styles.quickActionLeft}>
            <Package size={18} color="#FFFFFF" />
            <Text style={styles.quickActionLabel}>Your Rentals</Text>
          </View>
          <View style={[styles.quickActionBadge, rentalsCount === 0 && styles.quickActionBadgeZero]}>
            <Text
              style={[
                styles.quickActionBadgeText,
                rentalsCount === 0 && styles.quickActionBadgeTextZero,
              ]}
            >
              {rentalsCount}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Popular Listings */}
      <View style={styles.sectionHeaderRow}>
        <View>
          <Text style={styles.sectionTitle}>Popular Listings</Text>
          <Text style={styles.sectionSubtitle}>Highly rated tools and equipment</Text>
        </View>
        <TouchableOpacity onPress={() => handleVerifiedAction(() => router.push({ pathname: "/client/listings" as never, params: { rating: "4" } }))}>
          <Text style={styles.viewAll}>View All</Text>
        </TouchableOpacity>
      </View>

      {isLoadingListings ? (
        <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
      ) : listings.length === 0 ? (
        <Text style={styles.emptyText}>No listings available yet.</Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.popularListingsRow}
        >
          {listings.map((listing) => (
            <TouchableOpacity
              key={listing.listing_id}
              style={styles.popularListingCard}
              activeOpacity={0.85}
              onPress={() =>
                handleVerifiedAction(() => router.push({
                  pathname: "/listings/[equipmentId]" as never,
                  params: { equipmentId: listing.listing_id },
                }))
              }
            >
              <Image
                source={{ uri: listing.equipment_images_url?.[0] }}
                style={styles.popularListingImage}
                resizeMode="cover"
              />
              <View style={styles.popularListingOverlay}>
                <View style={styles.popularListingDetails}>
                  <View style={styles.popularListingTextBlock}>
                    <Text style={styles.popularListingName} numberOfLines={1}>
                      {listing.equipment_name}
                    </Text>
                    {listing.skill_names.length > 0 && (
                      <Text style={styles.popularListingTags} numberOfLines={1}>
                        {listing.skill_names.join(", ")}
                      </Text>
                    )}
                  </View>
                  <Text style={styles.popularListingPrice} numberOfLines={1}>
                    ₱{listing.day_pricing.toLocaleString()} / Day
                  </Text>
                </View>

                <View style={styles.popularListingRatingRow}>
                  <View style={styles.popularListingStars}>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        size={11}
                        color={STAR_GOLD}
                        fill={
                          i < Math.round(listing.average_rating ?? 0)
                            ? STAR_GOLD
                            : "transparent"
                        }
                      />
                    ))}
                  </View>
                  <Text style={styles.popularListingReviewCount}>
                    {listing.average_rating === null
                      ? "No reviews"
                      : `${listing.average_rating.toFixed(1)} · ${listing.review_count} ${listing.review_count === 1 ? "review" : "reviews"}`}
                  </Text>
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* New Listings */}
      <View style={styles.sectionHeaderRow}>
        <View>
          <Text style={styles.sectionTitle}>New Listings</Text>
          <Text style={styles.sectionSubtitle}>Recently added tools and equipment</Text>
        </View>
        <TouchableOpacity onPress={() => handleVerifiedAction(() => router.push({ pathname: "/client/listings" as never, params: { sort: "newest" } }))}>
          <Text style={styles.viewAll}>View All</Text>
        </TouchableOpacity>
      </View>

      {isLoadingNewListings ? (
        <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
      ) : newListings.length === 0 ? (
        <Text style={styles.emptyText}>No new listings available yet.</Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.listingsRow}
        >
          {newListings.map((listing) => (
            <TouchableOpacity
              key={listing.listing_id}
              style={styles.listingCard}
              activeOpacity={0.85}
              onPress={() =>
                handleVerifiedAction(() => router.push({
                  pathname: "/listings/[equipmentId]" as never,
                  params: { equipmentId: listing.listing_id },
                }))
              }
            >
              <Image
                source={{ uri: listing.equipment_images_url?.[0] }}
                style={styles.listingImage}
                resizeMode="cover"
              />
              <Text style={styles.listingName} numberOfLines={1}>
                {listing.equipment_name}
              </Text>

              {listing.skill_names.length > 0 && (
                <Text style={styles.listingTags} numberOfLines={1}>
                  {listing.skill_names.join(", ")}
                </Text>
              )}

              <View style={styles.listingFooter}>
                <Text style={styles.listingPrice}>
                  ₱{listing.day_pricing.toLocaleString()} / Day
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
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
                  ? "Your verification is being reviewed. You’ll be able to access equipment features once it’s approved."
                  : verificationStatus === "rejected"
                    ? "Your verification request was not accepted. Please review it and resubmit."
                    : "Please verify your identity to access equipment rentals, requests, and owner profiles."}
              </Text>
            </View>

            {verificationStatus !== "pending" && verificationStatus !== null && (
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

function createStyles(scale: number, screenWidth: number) {
  const horizontalPad = Math.round(20 * scale);
  const sectionTopMargin = Math.round(28 * scale);
  const sectionBottomMargin = Math.round(14 * scale);
  const popularListingWidth = Math.max(screenWidth - horizontalPad * 2, 0);
  const popularListingHeight = Math.round(300 * scale);
  const listingCardWidth = Math.round(130 * scale);
  const listingImageSize = Math.round(100 * scale);
  const ownerCardWidth = listingCardWidth;
  const ownerImageSize = listingImageSize;

  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: BG,
    },
    contentContainer: {
      paddingBottom: Math.round(40 * scale),
    },

    quickActionsRow: {
      flexDirection: "row",
      gap: Math.round(12 * scale),
      paddingHorizontal: horizontalPad,
      marginTop: Math.round(50 * scale),
    },
    quickActionButton: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: SLATE,
      borderRadius: Math.round(14 * scale),
      paddingVertical: Math.round(14 * scale),
      paddingHorizontal: Math.round(14 * scale),
    },
    quickActionLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(10 * scale),
      flexShrink: 1,
    },
    quickActionBadge: {
      width: Math.round(20 * scale),
      height: Math.round(20 * scale),
      borderRadius: Math.round(10 * scale),
      backgroundColor: ORANGE,
      alignItems: "center",
      justifyContent: "center",
      marginLeft: Math.round(8 * scale),
      overflow: "hidden",
    },
    quickActionBadgeZero: {
      backgroundColor: "transparent",
    },
    quickActionBadgeText: {
      color: "#FFFFFF",
      fontSize: Math.round(10 * scale),
      fontWeight: "700",
      lineHeight: Math.round(20 * scale),
      textAlign: "center",
      includeFontPadding: false,
    },
    quickActionBadgeTextZero: {
      color: "#C9CEDA",
    },
    quickActionLabel: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
      flexShrink: 1,
    },
    rentalRequestsLabel: {
      fontSize: Math.round(11 * scale),
    },

    sectionHeaderRow: {
      flexDirection: "row",
      alignItems: "flex-end",
      justifyContent: "space-between",
      paddingHorizontal: horizontalPad,
      marginTop: sectionTopMargin,
      marginBottom: sectionBottomMargin,
    },
    sectionHeader: {
      paddingHorizontal: horizontalPad,
      marginTop: sectionTopMargin,
      marginBottom: sectionBottomMargin,
    },
    sectionTitle: {
      fontSize: Math.round(17 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
    },
    sectionSubtitle: {
      fontSize: Math.round(12 * scale),
      color: TEXT_MUTED,
      marginTop: Math.round(2 * scale),
    },
    viewAll: {
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
      marginBottom: Math.round(12 * scale),
      color: ORANGE,
    },

    loadingSpacer: {
      marginHorizontal: horizontalPad,
      marginVertical: Math.round(8 * scale),
    },
    emptyText: {
      marginHorizontal: horizontalPad,
      fontSize: Math.round(13 * scale),
      color: TEXT_MUTED,
      textAlign: "center",
      paddingVertical: Math.round(8 * scale),
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: "rgba(16, 22, 38, 0.6)",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: horizontalPad,
    },
    modalCard: {
      width: "100%",
      maxWidth: 340,
      backgroundColor: "#FFFFFF",
      borderRadius: Math.round(16 * scale),
      padding: Math.round(22 * scale),
      alignItems: "center",
    },
    modalVerifyIllustration: {
      width: Math.round(124 * scale),
      height: Math.round(124 * scale),
    },
    modalVerifyTextBlock: {
      width: "100%",
    },
    modalTitle: {
      fontSize: Math.round(18 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
      textAlign: "center",
    },
    modalMessage: {
      marginTop: Math.round(8 * scale),
      marginBottom: Math.round(18 * scale),
      fontSize: Math.round(13 * scale),
      lineHeight: Math.round(19 * scale),
      color: TEXT_MUTED,
      textAlign: "center",
    },
    modalPrimaryButton: {
      width: "100%",
      backgroundColor: ORANGE,
      borderRadius: Math.round(10 * scale),
      paddingVertical: Math.round(12 * scale),
      alignItems: "center",
    },
    modalPrimaryButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
    },
    modalSecondaryButton: {
      marginTop: Math.round(10 * scale),
      alignItems: "center",
      paddingVertical: Math.round(8 * scale),
    },
    modalSecondaryButtonText: {
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },

    popularListingsRow: {
      paddingHorizontal: horizontalPad,
      gap: Math.round(10 * scale),
    },
    popularListingCard: {
      width: popularListingWidth,
      height: popularListingHeight,
      overflow: "hidden",
      backgroundColor: SLATE,
    },
    popularListingImage: {
      width: "100%",
      height: "100%",
      backgroundColor: "#E4E6EC",
    },
    popularListingOverlay: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: Math.round(26 * scale),
      paddingVertical: Math.round(12 * scale),
      backgroundColor: "rgba(0, 0, 0, 0.43)",
    },
    popularListingDetails: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: Math.round(12 * scale),
    },
    popularListingTextBlock: {
      flex: 1,
      minWidth: 0,
    },
    popularListingName: {
      color: "#FFFFFF",
      fontSize: Math.round(16 * scale),
      lineHeight: Math.round(19 * scale),
      fontWeight: "700",
    },
    popularListingTags: {
      color: "#E4E6EC",
      fontSize: Math.round(11 * scale),
      marginTop: Math.round(3 * scale),
    },
    popularListingPrice: {
      color: "#FFFFFF",
      fontSize: Math.round(16 * scale),
      marginTop: Math.round(-12 * scale),
      fontWeight: "700",
      flexShrink: 0,
    },
    popularListingRatingRow: {
      marginTop: Math.round(8 * scale),
    },
    popularListingStars: {
      flexDirection: "row",
      gap: Math.round(2 * scale),
    },
    popularListingReviewCount: {
      color: "#E4E6EC",
      fontSize: Math.round(10 * scale),
      marginTop: Math.round(3 * scale),
    },

    listingsRow: {
      paddingHorizontal: horizontalPad,
      gap: Math.round(-4 * scale),
    },
    listingCard: {
      width: listingCardWidth,
    },
    listingImage: {
      width: listingImageSize,
      height: listingImageSize,
      borderRadius: Math.round(12 * scale),
      backgroundColor: "#E4E6EC",
      marginBottom: Math.round(8 * scale),
    },
    listingName: {
      width: listingImageSize,
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
      color: TEXT_DARK,
    },
    listingTags: {
      fontSize: Math.round(11 * scale),
      color: TEXT_MUTED,
      marginTop: Math.round(3 * scale),
    },
    listingFooter: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: Math.round(8 * scale),
    },
    listingPrice: {
      fontSize: Math.round(12 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
    },

    ownersRow: {
      paddingHorizontal: horizontalPad,
      gap: Math.round(-4 * scale),
    },
    ownerCard: {
      width: ownerCardWidth,
    },
    ownerImage: {
      width: ownerImageSize,
      height: ownerImageSize,
      borderRadius: Math.round(12 * scale),
      backgroundColor: "#E4E6EC",
      marginBottom: Math.round(8 * scale),
    },
    ownerImageFallback: {
      alignItems: "center",
      justifyContent: "center",
    },
    ownerInitials: {
      fontSize: Math.round(22 * scale),
      fontWeight: "700",
      color: SLATE,
    },
    ownerName: {
      width: ownerImageSize,
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
      lineHeight: Math.round(17 * scale),
    },
    ownerMetaRow: {
      marginTop: Math.round(6 * scale),
      gap: Math.round(4 * scale),
    },
    starsRow: {
      flexDirection: "row",
      gap: Math.round(2 * scale),
    },
  });
}