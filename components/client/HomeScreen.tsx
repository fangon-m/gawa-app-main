import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  TouchableOpacity,
  View,
} from "react-native";
import { router } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import {
  Briefcase,
  ClipboardList,
  Handshake,
  Package,
  Star,
} from "lucide-react-native";
import { getSupabaseClient } from "../../lib/supabase";
import {
  getVerificationSummary,
  isVerificationRetryAvailable,
  type VerificationSummary,
} from "../../lib/verification";

const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const BG = "#FFFFFF";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const STAR_GOLD = "#F5A623";

const VERIFY_ILLUSTRATION = require("../../assets/images/illustrations/verify.png");
const JOB_POST_ILLUSTRATION = require("../../assets/images/illustrations/job-post.png");

type EquipmentListing = {
  listing_id: string;
  equipment_name: string;
  equipment_images_url: string[] | null;
  day_pricing: number;
  stock: number;
};

type LeaderboardEntry = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  profile_image_url: string | null;
  completed_projects: number;
  review_count: number;
  average_rating: number | null;
  skill_names: string[] | null;
};

function initials(firstName: string | null, lastName: string | null): string {
  const firstInitial = firstName?.[0] ?? "";
  const lastInitial = lastName?.[0] ?? "";
  return (firstInitial + lastInitial).toUpperCase() || "?";
}

export default function ClientHomeScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);

  const [listings, setListings] = useState<EquipmentListing[]>([]);
  const [topTalents, setTopTalents] = useState<LeaderboardEntry[]>([]);
  const [isLoadingListings, setIsLoadingListings] = useState(true);
  const [isLoadingTalents, setIsLoadingTalents] = useState(true);
  const [jobPostsCount, setJobPostsCount] = useState(0);
  const [jobPostsWithProposalsCount, setJobPostsWithProposalsCount] = useState(0);
  const [jobMatchesCount, setJobMatchesCount] = useState(0);
  const [rentalsCount, setRentalsCount] = useState(0);
  const [requestsCount, setRequestsCount] = useState(0);
  const [approvedRequestsCount, setApprovedRequestsCount] = useState(0);
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const [showRejectionReason, setShowRejectionReason] = useState(false);
  const [verificationSummary, setVerificationSummary] = useState<VerificationSummary | null>(null);
  const [verificationNow, setVerificationNow] = useState(() => Date.now());
  const [verificationStatus, setVerificationStatus] = useState<
    "verified" | "pending" | "rejected" | "unverified" | null
  >(null);

  const loadCounts = useCallback(async () => {
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        setJobPostsCount(0);
        setJobPostsWithProposalsCount(0);
        setJobMatchesCount(0);
        setRentalsCount(0);
        setRequestsCount(0);
        setApprovedRequestsCount(0);
        return;
      }

      const { data: jobPosts, error: postsError } = await supabase
        .from("job_posts")
        .select("job_post_id")
        .eq("client_id", user.id)
        .eq("job_status", "open");

      if (postsError) throw postsError;
      const jobPostIds = (jobPosts ?? []).map((post) => post.job_post_id);
      setJobPostsCount(jobPostIds.length);
      if (jobPostIds.length === 0) {
        setJobPostsWithProposalsCount(0);
      } else {
        const { count: proposalsCount, error: proposalsError } = await supabase
          .from("job_proposals")
          .select("proposal_id", { count: "exact", head: true })
          .in("job_post_id", jobPostIds);

        if (proposalsError) throw proposalsError;
        setJobPostsWithProposalsCount(proposalsCount ?? 0);
      }

      const { data: pendingMatches, error: matchesError } = await supabase
        .from("job_matches")
        .select("job_match_id, proposal_id")
        .eq("client_id", user.id)
        .eq("status", "pending");

      if (matchesError) throw matchesError;
      const proposalIds = (pendingMatches ?? []).map((match) => match.proposal_id);
      const { data: completedAssignments, error: completedAssignmentsError } = proposalIds.length > 0
        ? await supabase
          .from("job_assignments")
          .select("proposal_id")
          .eq("client_id", user.id)
          .eq("status", "completed")
          .in("proposal_id", proposalIds)
        : { data: [], error: null };
      if (completedAssignmentsError) throw completedAssignmentsError;
      const completedProposalIds = new Set((completedAssignments ?? []).map((assignment) => assignment.proposal_id));
      setJobMatchesCount((pendingMatches ?? []).filter((match) => !completedProposalIds.has(match.proposal_id)).length);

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
      console.error("Failed to load quick-action counts:", error);
      setJobPostsCount(0);
      setJobPostsWithProposalsCount(0);
      setJobMatchesCount(0);
      setRentalsCount(0);
      setRequestsCount(0);
      setApprovedRequestsCount(0);
    }
  }, []);

  const loadListings = useCallback(async () => {
    setIsLoadingListings(true);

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
        setListings([]);
        return;
      }

      const { data, error } = await supabase
        .from("equipment_listings")
        .select("listing_id, equipment_name, equipment_images_url, day_pricing, stock")
        .in("listing_id", listingIds);

      if (error) throw error;

      const listingsById = new Map(
        (data ?? []).map((listing) => [listing.listing_id, listing]),
      );
      setListings(
        listingIds.flatMap((id) => {
          const listing = listingsById.get(id);
          return listing ? [listing] : [];
        }),
      );
    } catch (error) {
      console.error("Failed to load equipment listings:", error);
      setListings([]);
    } finally {
      setIsLoadingListings(false);
    }
  }, []);

  const loadTopTalents = useCallback(async () => {
    setIsLoadingTalents(true);

    try {
      const supabase = getSupabaseClient();

      const { data, error } = await supabase
        .from("worker_leaderboard")
        .select("id, first_name, last_name, profile_image_url, completed_projects, review_count, average_rating, skill_names")
        .eq("role", "talent")
        .order("completed_projects", { ascending: false })
        .order("review_count", { ascending: false })
        .order("average_rating", { ascending: false, nullsFirst: false });

      if (error) throw error;

      setTopTalents(data ?? []);
    } catch (error) {
      console.error("Failed to load top talents:", error);
      setTopTalents([]);
    } finally {
      setIsLoadingTalents(false);
    }
  }, []);

  const loadVerificationStatus = useCallback(async () => {
    try {
      const supabase = getSupabaseClient();
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;

      if (!userId) {
        setVerificationSummary(null);
        setVerificationStatus("unverified");
        return;
      }

      const verification = await getVerificationSummary(userId);
      setVerificationSummary(verification);
      setVerificationStatus(verification.status === "accepted" ? "verified" : verification.status);
    } catch (error) {
      console.error("Failed to load verification status:", error);
      setVerificationSummary(null);
      setVerificationStatus("unverified");
    }
  }, []);

  useEffect(() => {
    if (verificationSummary?.status !== "rejected") return;
    const timer = setInterval(() => setVerificationNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [verificationSummary?.status]);

  const canRetryVerification = verificationSummary
    ? isVerificationRetryAvailable(verificationSummary, verificationNow)
    : false;


  const handleProfilePress = useCallback((userId: string) => {
    if (verificationStatus === "verified") {
      router.push({ pathname: "/talents/[userId]" as never, params: { userId } });
      return;
    }

    setShowVerificationModal(true);
  }, [verificationStatus]);

  const handleLeaderboardViewAll = useCallback(() => {
    if (verificationStatus === null) {
      return;
    }

    if (verificationStatus !== "verified") {
      setShowVerificationModal(true);
      return;
    }

    router.push({
      pathname: "/client/browse-hire" as never,
      params: { role: "talent", rating: "4" },
    });
  }, [verificationStatus]);

  const handleNewListingsViewAll = useCallback(() => {
    if (verificationStatus === null) {
      return;
    }

    if (verificationStatus !== "verified") {
      setShowVerificationModal(true);
      return;
    }

    router.push("/client/listings" as never);
  }, [verificationStatus]);

  const handleVerifiedAction = useCallback((action: () => void) => {
    if (verificationStatus === null) {
      return;
    }

    if (verificationStatus !== "verified") {
      setShowVerificationModal(true);
      return;
    }

    action();
  }, [verificationStatus]);

  useFocusEffect(
    useCallback(() => {
      loadVerificationStatus();
      loadCounts();
      loadListings();
    }, [loadCounts, loadListings, loadVerificationStatus])
  );
  useAutoRefresh(async () => {
    await Promise.all([loadCounts(), loadListings(), loadTopTalents()]);
  });

  useEffect(() => {
    loadTopTalents();
  }, [loadTopTalents]);

  const renderTalentCard = (entry: LeaderboardEntry) => {
    const fullName = `${entry.first_name ?? ""} ${entry.last_name ?? ""}`.trim();
    const filledStars = Math.round(entry.average_rating ?? 0);

    return (
      <TouchableOpacity
        key={entry.id}
        style={styles.talentCard}
        activeOpacity={0.85}
        onPress={() => handleProfilePress(entry.id)}
      >
        {entry.profile_image_url ? (
          <Image
            source={{ uri: entry.profile_image_url }}
            style={styles.talentImage}
            resizeMode="cover"
          />
        ) : (
          <View style={[styles.talentImage, styles.talentImageFallback]}>
            <Text style={styles.talentInitials}>
              {initials(entry.first_name, entry.last_name)}
            </Text>
          </View>
        )}

        <Text style={styles.talentName} numberOfLines={1}>
          {fullName || "Unnamed"}
        </Text>
        <Text style={styles.talentSkills} numberOfLines={1}>
          {entry.skill_names?.length ? entry.skill_names.join(", ") : "No skills listed"}
        </Text>

        <View style={styles.talentMetaRow}>
          <View style={styles.starsRow}>
            {Array.from({ length: 5 }).map((_, index) => (
              <Star
                key={index}
                size={11}
                color={STAR_GOLD}
                fill={index < filledStars ? STAR_GOLD : "transparent"}
              />
            ))}
          </View>
          <Text style={styles.completedProjects}>
            {entry.completed_projects} completed
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      showsVerticalScrollIndicator={false}
    >

      {/* Verification or job-post prompt */}
      {verificationStatus !== null && (
        <View
          style={[
            styles.verifyCard,
            verificationStatus === "verified" && styles.jobPromptCard,
          ]}
        >
          <Image
            source={verificationStatus === "verified" ? JOB_POST_ILLUSTRATION : VERIFY_ILLUSTRATION}
            style={[
              styles.verifyIllustration,
              verificationStatus === "verified" && styles.jobPromptIllustration,
            ]}
            resizeMode="contain"
          />
          <View style={styles.verifyTextBlock}>
            <Text
              style={[
                styles.verifyTitle,
                verificationStatus === "verified" && styles.jobPromptTitle,
              ]}
            >
              {verificationStatus === "verified"
                ? "Need Something Done?"
                : verificationStatus === "pending"
                  ? "Verification Pending"
                  : verificationStatus === "rejected"
                    ? "Verification Rejected"
                    : "Verify Your Identity"}
            </Text>
            <Text
              style={[
                styles.verifySubtitle,
                verificationStatus === "verified" && styles.jobPromptSubtitle,
              ]}
            >
              {verificationStatus === "verified"
                ? "Connect with our skilled workers by posting your job requirements."
                : verificationStatus === "pending"
                  ? "Your verification is being reviewed. We’ll update you once it’s approved."
                  : verificationStatus === "rejected"
                      ? "Your last verification attempt was rejected."
                    : "Unlock all features by providing your personal information and be verified."}
            </Text>
            {verificationStatus === "verified" && (
              <TouchableOpacity
                style={styles.verifyButton}
                onPress={() => router.push("/jobs" as never)}
                activeOpacity={0.85}
              >
                <Text style={styles.verifyButtonText}>Post a Job</Text>
              </TouchableOpacity>
            )}
            {verificationStatus === "unverified" && (
              <TouchableOpacity
                style={styles.verifyButton}
                onPress={() => router.push("/verify" as never)}
                activeOpacity={0.85}
              >
                <Text style={styles.verifyButtonText}>Verify Now</Text>
              </TouchableOpacity>
            )}
            {verificationStatus === "rejected" && (
              <View style={styles.rejectedActions}>
                <TouchableOpacity
                  style={[styles.verifyButton, !canRetryVerification && styles.verifyButtonDisabled]}
                  onPress={() => canRetryVerification && router.push("/verify" as never)}
                  activeOpacity={0.85}
                  disabled={!canRetryVerification}
                >
                  <Text style={styles.verifyButtonText}>
                    {canRetryVerification ? "Get Verified" : "Available after 24 hours"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.reasonButton}
                  onPress={() => setShowRejectionReason(true)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.reasonButtonText}>View Reason</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      )}

      {/* Quick actions */}
      <View style={[styles.quickActionsRow, styles.quickActionsFirstRow]}>
        <TouchableOpacity
          style={styles.quickActionButton}
          activeOpacity={0.85}
          onPress={() => handleVerifiedAction(() => router.push("/client/job-posts" as never))}
        >
          <View style={styles.quickActionLeft}>
            <Briefcase size={18} color="#FFFFFF" />
            <Text style={styles.quickActionLabel}>Job Posts</Text>
          </View>
          <View style={[styles.quickActionBadge, jobPostsWithProposalsCount === 0 && styles.quickActionBadgeZero]}>
            <Text style={[styles.quickActionBadgeText, jobPostsWithProposalsCount === 0 && styles.quickActionBadgeTextZero]}>
              {jobPostsCount}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.quickActionButton}
          activeOpacity={0.85}
          onPress={() => handleVerifiedAction(() => router.push("/client/matches" as never))}
        >
          <View style={styles.quickActionLeft}>
            <Handshake size={18} color="#FFFFFF" />
            <Text style={styles.quickActionLabel}>Job Matches</Text>
          </View>
          <View style={[styles.quickActionBadge, jobMatchesCount === 0 && styles.quickActionBadgeZero]}>
            <Text style={[styles.quickActionBadgeText, jobMatchesCount === 0 && styles.quickActionBadgeTextZero]}>
              {jobMatchesCount}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      <View style={styles.quickActionsRow}>
        <TouchableOpacity
          style={styles.quickActionButton}
          activeOpacity={0.85}
          onPress={() => handleVerifiedAction(() => router.push("/client/equipment-requests" as never))}
        >
          <View style={styles.quickActionLeft}>
            <ClipboardList size={18} color="#FFFFFF" />
            <Text style={[styles.quickActionLabel, styles.rentalRequestsLabel]}>Rental Requests</Text>
          </View>
          <View style={[styles.quickActionBadge, approvedRequestsCount === 0 && styles.quickActionBadgeZero]}>
            <Text style={[styles.quickActionBadgeText, approvedRequestsCount === 0 && styles.quickActionBadgeTextZero]}>
              {requestsCount}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.quickActionButton}
          activeOpacity={0.85}
          onPress={() => handleVerifiedAction(() => router.push("/client/equipment-rentals" as never))}
        >
          <View style={styles.quickActionLeft}>
            <Package size={18} color="#FFFFFF" />
            <Text style={styles.quickActionLabel}>Your Rentals</Text>
          </View>
          <View style={[styles.quickActionBadge, rentalsCount === 0 && styles.quickActionBadgeZero]}>
            <Text style={[styles.quickActionBadgeText, rentalsCount === 0 && styles.quickActionBadgeTextZero]}>
              {rentalsCount}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Top talents */}
      <View style={styles.sectionHeaderRow}>
        <View>
          <Text style={styles.sectionTitle}>Hire Top Talents</Text>
          <Text style={styles.sectionSubtitle}>For your quick tasks</Text>
        </View>
        <TouchableOpacity onPress={handleLeaderboardViewAll}>
          <Text style={styles.viewAll}>View All</Text>
        </TouchableOpacity>
      </View>

      {isLoadingTalents ? (
        <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
      ) : topTalents.length === 0 ? (
        <Text style={styles.emptyText}>No talents to show yet.</Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.talentsRow}
        >
          {topTalents.map(renderTalentCard)}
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
            <Text style={styles.modalTitle}>One More Step!</Text>
            <Text style={styles.modalMessage}>
              Verify your account to access all features and enjoy the full experience.
            </Text>

            <TouchableOpacity
              style={styles.modalPrimaryButton}
              activeOpacity={0.85}
              onPress={() => {
                setShowVerificationModal(false);
                router.push("/verify" as never);
              }}
            >
              <Text style={styles.modalPrimaryButtonText}>Verify Now</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalSecondaryButton}
              activeOpacity={0.85}
              onPress={() => setShowVerificationModal(false)}
            >
              <Text style={styles.modalSecondaryButtonText}>Not Now</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showRejectionReason}
        transparent
        animationType="fade"
        onRequestClose={() => setShowRejectionReason(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Verification Rejection Reason</Text>
            <Text style={styles.modalMessage}>
              {verificationSummary?.rejectionMessage ?? "Your verification request was rejected."}
            </Text>
            <TouchableOpacity
              style={styles.modalPrimaryButton}
              activeOpacity={0.85}
              onPress={() => setShowRejectionReason(false)}
            >
              <Text style={styles.modalPrimaryButtonText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* New listings */}
      <View style={styles.sectionHeaderRow}>
        <View>
          <Text style={styles.sectionTitle}>New Listings</Text>
          <Text style={styles.sectionSubtitle}>Tools and equipment for your setup</Text>
        </View>
        <TouchableOpacity onPress={handleNewListingsViewAll}>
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
          contentContainerStyle={styles.listingsRow}
        >
          {listings.map((listing) => (
            <TouchableOpacity
              key={listing.listing_id}
              style={styles.listingCard}
              activeOpacity={0.85}
              onPress={() => handleVerifiedAction(() => router.push({
                pathname: "/listings/[equipmentId]" as never,
                params: { equipmentId: listing.listing_id },
              }))}
            >
              <Image
                source={{ uri: listing.equipment_images_url?.[0] }}
                style={styles.listingImage}
                resizeMode="cover"
              />
              <Text style={styles.listingName} numberOfLines={1}>
                {listing.equipment_name}
              </Text>
              <Text style={styles.listingPrice}>
                ₱{listing.day_pricing.toLocaleString()}/day
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
    </ScrollView>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(20 * scale);
  const sectionTopMargin = Math.round(28 * scale);
  const sectionBottomMargin = Math.round(14 * scale);
  const cardGap = Math.round(14 * scale);
  const cardRadius = Math.round(16 * scale);
  const talentCardWidth = Math.round(130 * scale);
  const talentImageSize = Math.round(100 * scale);
  const listingWidth = talentCardWidth;
  const listingImageHeight = talentImageSize;
  const verifyImageSize = Math.round(124 * scale);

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
      marginTop: Math.round(12 * scale),
    },
    quickActionsFirstRow: {
      marginTop: Math.round(32 * scale),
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
      minWidth: Math.round(20 * scale),
      height: Math.round(20 * scale),
      borderRadius: 999,
      backgroundColor: ORANGE,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: Math.round(5 * scale),
      marginLeft: Math.round(8 * scale),
      overflow: "hidden",
    },
    quickActionBadgeZero: {
      backgroundColor: "transparent",
    },
    quickActionBadgeText: {
      color: "#FFFFFF",
      fontSize: Math.round(11 * scale),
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

    verifyCard: {
      flexDirection: "row",
      backgroundColor: "#ffffff",
      marginHorizontal: horizontalPad,
      marginTop: Math.round(32 * scale),
      borderRadius: cardRadius,
      padding: Math.round(16 * scale),
      gap: cardGap,
      shadowColor: "#000",
      shadowOpacity: 0.06,
      shadowRadius: Math.round(8 * scale),
      shadowOffset: { width: 0, height: Math.round(4 * scale) },
      elevation: 2,
    },
    jobPromptCard: {
      backgroundColor: SLATE,
    },
    verifyIllustration: {
      width: verifyImageSize,
      height: verifyImageSize,
    },
    jobPromptIllustration: {
      width: Math.round(120 * scale),
      height: Math.round(120 * scale),
    },
    verifyTextBlock: {
      flex: 1,
      justifyContent: "center",
    },
    verifyTitle: {
      fontSize: Math.round(15 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
      marginBottom: Math.round(4 * scale),
    },
    jobPromptTitle: {
      color: "#FFFFFF",
    },
    verifySubtitle: {
      fontSize: Math.round(12 * scale),
      color: TEXT_MUTED,
      lineHeight: Math.round(17 * scale),
      marginBottom: Math.round(12 * scale),
    },
    jobPromptSubtitle: {
      color: "#E4E6EC",
    },
    verifyButton: {
      backgroundColor: ORANGE,
      borderRadius: Math.round(8 * scale),
      paddingVertical: Math.round(10 * scale),
      alignItems: "center",
    },
    verifyButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },
    rejectedActions: {
      gap: Math.round(8 * scale),
    },
    reasonButton: {
      alignItems: "center",
      paddingVertical: Math.round(6 * scale),
    },
    reasonButtonText: {
      color: SLATE,
      fontSize: Math.round(12 * scale),
      fontWeight: "700",
    },

    sectionHeaderRow: {
      flexDirection: "row",
      alignItems: "center",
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
      color: ORANGE,
    },

    talentsRow: {
      paddingHorizontal: horizontalPad,
      gap: Math.round(-4 * scale),
    },
    talentCard: {
      width: talentCardWidth,
    },
    talentImage: {
      width: talentImageSize,
      height: talentImageSize,
      borderRadius: Math.round(12 * scale),
      backgroundColor: "#E4E6EC",
      marginBottom: Math.round(8 * scale),
    },
    talentImageFallback: {
      alignItems: "center",
      justifyContent: "center",
    },
    talentInitials: {
      fontSize: Math.round(22 * scale),
      fontWeight: "700",
      color: SLATE,
    },
    talentName: {
      width: talentImageSize,
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
      lineHeight: Math.round(17 * scale),
    },
    talentSkills: {
      fontSize: Math.round(9 * scale),
      color: TEXT_MUTED,
      marginTop: Math.round(3 * scale),
    },
    talentMetaRow: {
      marginTop: Math.round(6 * scale),
      gap: Math.round(4 * scale),
    },
    completedProjects: {
      color: TEXT_MUTED,
      fontSize: Math.round(9 * scale),
    },
    starsRow: {
      flexDirection: "row",
      gap: Math.round(2 * scale),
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
      borderRadius: cardRadius,
      padding: Math.round(22 * scale),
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
      backgroundColor: ORANGE,
      borderRadius: Math.round(10 * scale),
      paddingVertical: Math.round(16 * scale),
      alignItems: "center",
    },
    modalPrimaryButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
    },
    modalSecondaryButton: {
      marginTop: Math.round(15 * scale),
      alignItems: "center",
      paddingVertical: Math.round(8 * scale),
    },
    modalSecondaryButtonText: {
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },

    listingsRow: {
      paddingHorizontal: horizontalPad,
      gap: Math.round(-4 * scale),
    },
    listingCard: {
      width: listingWidth,
    },
    listingImage: {
      width: talentImageSize,
      height: listingImageHeight,
      borderRadius: Math.round(12 * scale),
      backgroundColor: "#E4E6EC",
      marginBottom: Math.round(8 * scale),
    },
    listingName: {
      width: talentImageSize,
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
      color: TEXT_DARK,
    },
    listingPrice: {
      fontSize: Math.round(11 * scale),
      color: TEXT_MUTED,
      marginTop: Math.round(1 * scale),
    },
  });
}