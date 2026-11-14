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
import { router } from "expo-router";
import { Briefcase, Handshake, Star, Wrench, type LucideIcon } from "lucide-react-native";
import * as LucideIcons from "lucide-react-native";
import { getSupabaseClient } from "../../lib/supabase";

const NAVY = "#282C3E";
const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const BG = "#FFFFFF";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const STAR_GOLD = "#F5A623";
const BADGE_MUTED = "#C9CEDA";
const VERIFY_ILLUSTRATION = require("../../assets/images/illustrations/verify.png");

const FALLBACK_ICON: LucideIcon = Wrench;

function resolveIcon(iconName: string | null): LucideIcon {
  if (!iconName) return FALLBACK_ICON;
  const resolvedIconName = iconName === "Mop" ? "BrushCleaning" : iconName;
  const Icon = (LucideIcons as unknown as Record<string, LucideIcon>)[resolvedIconName];
  return Icon ?? FALLBACK_ICON;
}

function initials(firstName: string | null, lastName: string | null): string {
  const a = firstName?.[0] ?? "";
  const b = lastName?.[0] ?? "";
  return (a + b).toUpperCase() || "?";
}

type Skill = {
  skill_id: string;
  skill_name: string;
  icon: string | null;
};

type LeaderboardEntry = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  role: string;
  profile_image_url: string | null;
  is_verified: boolean;
  completed_projects: number;
  average_rating: number | null;
  review_count: number;
  skill_names: string[] | null;
};

export default function HireScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const cardRadius = Math.round(16 * scale);

  const [skills, setSkills] = useState<Skill[]>([]);
  const [topTalents, setTopTalents] = useState<LeaderboardEntry[]>([]);
  const [topContractors, setTopContractors] = useState<LeaderboardEntry[]>([]);

  const [isLoadingSkills, setIsLoadingSkills] = useState(true);
  const [isLoadingTalents, setIsLoadingTalents] = useState(true);
  const [isLoadingContractors, setIsLoadingContractors] = useState(true);
  const [verificationStatus, setVerificationStatus] = useState<
    "accepted" | "pending" | "rejected" | "unverified" | null
  >(null);
  const [showVerificationModal, setShowVerificationModal] = useState(false);

  // Counts for the "Job Posts" / "Job Matches" quick-action badges — scoped
  // to the current signed-in client, same pattern as EquipmentScreen's
  // rentals/requests counts.
  const [jobPostsCount, setJobPostsCount] = useState(0);
  const [jobPostsWithProposalsCount, setJobPostsWithProposalsCount] = useState(0);
  const [jobMatchesCount, setJobMatchesCount] = useState(0);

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
        return;
      }

      // Only active job posts are shown in the Job Posts quick-action count.
      const { data: activePosts, error: postsError } = await supabase
        .from("job_posts")
        .select("job_post_id")
        .eq("client_id", user.id)
        .eq("job_status", "open");

      if (postsError) throw postsError;
      const activePostIds = (activePosts ?? []).map((post) => post.job_post_id);
      setJobPostsCount(activePostIds.length);
      if (activePostIds.length === 0) {
        setJobPostsWithProposalsCount(0);
      } else {
        const { count: proposalsCount, error: proposalsError } = await supabase
          .from("job_proposals")
          .select("proposal_id", { count: "exact", head: true })
          .in("job_post_id", activePostIds);
        if (proposalsError) throw proposalsError;
        setJobPostsWithProposalsCount(proposalsCount ?? 0);
      }

      // Pending proposals/matches on this client's job posts.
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
    } catch (error) {
      console.error("Failed to load job post/match counts:", error);
      setJobPostsCount(0);
      setJobPostsWithProposalsCount(0);
      setJobMatchesCount(0);
    }
  }, []);

  const loadSkills = useCallback(async () => {
    setIsLoadingSkills(true);
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase
        .from("skills")
        .select("skill_id, skill_name, icon")
        .order("created_at", { ascending: true });

      if (error) throw error;
      setSkills(data ?? []);
    } catch (error) {
      console.error("Failed to load skills:", error);
      setSkills([]);
    } finally {
      setIsLoadingSkills(false);
    }
  }, []);

  const loadTopTalents = useCallback(async () => {
    setIsLoadingTalents(true);
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase
        .from("worker_leaderboard")
        .select("*")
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

  const loadTopContractors = useCallback(async () => {
    setIsLoadingContractors(true);
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase
        .from("worker_leaderboard")
        .select("*")
        .eq("role", "contractor")
        .order("completed_projects", { ascending: false })
        .order("review_count", { ascending: false })
        .order("average_rating", { ascending: false, nullsFirst: false });

      if (error) throw error;
      setTopContractors(data ?? []);
    } catch (error) {
      console.error("Failed to load top contractors:", error);
      setTopContractors([]);
    } finally {
      setIsLoadingContractors(false);
    }
  }, []);

  const handleTradePress = useCallback((serviceName: string) => {
    if (verificationStatus === null) {
      return;
    }

    if (verificationStatus !== "accepted") {
      setShowVerificationModal(true);
      return;
    }

    router.push({
      pathname: "/client/browse-hire" as never,
      params: { service: serviceName },
    });
  }, [verificationStatus]);

  const loadVerificationStatus = useCallback(async () => {
    try {
      const supabase = getSupabaseClient();
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;

      if (!userId) {
        setVerificationStatus("unverified");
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

      if (statuses.some((status) => status.includes("pending"))) {
        setVerificationStatus("pending");
      } else if (statuses.includes("accepted") || statuses.includes("approved")) {
        setVerificationStatus("accepted");
      } else if (statuses.includes("rejected")) {
        setVerificationStatus("rejected");
      } else {
        setVerificationStatus("unverified");
      }
    } catch (error) {
      console.error("Failed to load verification status:", error);
      setVerificationStatus("unverified");
    }
  }, []);

  const handleProfilePress = useCallback((userId: string) => {
    if (verificationStatus === null) {
      return;
    }

    if (verificationStatus !== "accepted") {
      setShowVerificationModal(true);
      return;
    }

    router.push({ pathname: "/talents/[userId]" as never, params: { userId } });
  }, [verificationStatus]);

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

  const handleLeaderboardViewAll = useCallback((role: "talent" | "contractor") => {
    if (verificationStatus === null) {
      return;
    }

    if (verificationStatus !== "accepted") {
      setShowVerificationModal(true);
      return;
    }

    router.push({
      pathname: "/client/browse-hire" as never,
      params: { role, rating: "4" },
    });
  }, [verificationStatus]);

  useEffect(() => {
    loadCounts();
    loadSkills();
    loadTopTalents();
    loadTopContractors();
    loadVerificationStatus();
  }, [loadCounts, loadSkills, loadTopTalents, loadTopContractors, loadVerificationStatus]);

  const renderLeaderboardCard = (entry: LeaderboardEntry) => {
    const fullName = `${entry.first_name ?? ""} ${entry.last_name ?? ""}`.trim();
    const rating = entry.average_rating ?? 0;
    const filledStars = Math.round(rating);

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
            {Array.from({ length: 5 }).map((_, i) => (
              <Star
                key={i}
                size={11}
                color={STAR_GOLD}
                fill={i < filledStars ? STAR_GOLD : "transparent"}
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

      {/* Job Posts / Job Matches — quick-action buttons with a count badge */}
      <View style={styles.quickActionsRow}>
        <TouchableOpacity
          style={styles.quickActionButton}
          activeOpacity={0.85}
          onPress={() => handleVerifiedAction(() => router.push("/client/job-posts" as never))}
        >
          <View style={styles.quickActionLeft}>
            <Briefcase size={18} color="#FFFFFF" />
            <Text style={styles.quickActionLabel}>Job Posts</Text>
          </View>
          <View
            style={[styles.quickActionBadge, jobPostsWithProposalsCount === 0 && styles.quickActionBadgeZero]}
          >
            <Text
              style={[
                styles.quickActionBadgeText,
                jobPostsWithProposalsCount === 0 && styles.quickActionBadgeTextZero,
              ]}
            >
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
          <View
            style={[styles.quickActionBadge, jobMatchesCount === 0 && styles.quickActionBadgeZero]}
          >
            <Text
              style={[
                styles.quickActionBadgeText,
                jobMatchesCount === 0 && styles.quickActionBadgeTextZero,
              ]}
            >
              {jobMatchesCount}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Browse by Trades */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Browse by Trades</Text>
        <Text style={styles.sectionSubtitle}>Find skilled professionals by their trade and expertise.</Text>
      </View>

      {isLoadingSkills ? (
        <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
      ) : skills.length === 0 ? (
        <Text style={styles.emptyText}>No trades available yet.</Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tradesRow}
        >
          {skills.map((skill) => {
            const Icon = resolveIcon(skill.icon);
            return (
              <TouchableOpacity
                key={skill.skill_id}
                style={styles.tradeCard}
                activeOpacity={0.8}
                onPress={() => void handleTradePress(skill.skill_name)}
              >
                <Icon size={26} color="#FFFFFF" />
                <Text style={styles.tradeLabel}>{skill.skill_name}</Text>
              </TouchableOpacity>
            );
          })}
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
                  ? "Your verification is being reviewed. You’ll be able to view profiles once it’s approved."
                  : verificationStatus === "rejected"
                    ? "Your verification request was not accepted. Please review it and resubmit."
                    : "We only allow verified users to view other users&apos; profiles. Please verify your identity to continue."}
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

      {/* Top talents */}
      <View style={styles.sectionHeaderRow}>
        <View>
          <Text style={styles.sectionTitle}>Hire Top Talents</Text>
          <Text style={styles.sectionSubtitle}>For your quick tasks</Text>
        </View>
        <TouchableOpacity onPress={() => handleLeaderboardViewAll("talent")}>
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
          {topTalents.map(renderLeaderboardCard)}
        </ScrollView>
      )}

      {/* Top contractors */}
      <View style={styles.sectionHeaderRow}>
        <View>
          <Text style={styles.sectionTitle}>Hire Top Contractors</Text>
          <Text style={styles.sectionSubtitle}>For your big projects</Text>
        </View>
        <TouchableOpacity onPress={() => handleLeaderboardViewAll("contractor")}>
          <Text style={styles.viewAll}>View All</Text>
        </TouchableOpacity>
      </View>

      {isLoadingContractors ? (
        <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
      ) : topContractors.length === 0 ? (
        <Text style={styles.emptyText}>No contractors to show yet.</Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.talentsRow}
        >
          {topContractors.map(renderLeaderboardCard)}
        </ScrollView>
      )}
    </ScrollView>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(20 * scale);
  const sectionTopMargin = Math.round(28 * scale);
  const sectionBottomMargin = Math.round(14 * scale);
  const tradeGap = Math.round(12 * scale);
  const tradeSize = Math.round(96 * scale);
  const talentCardWidth = Math.round(130 * scale);
  const talentImageSize = Math.round(100 * scale);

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
      minWidth: Math.round(20 * scale),
      height: Math.round(20 * scale),
      borderRadius: Math.round(999 * scale),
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
      color: BADGE_MUTED,
    },
    quickActionLabel: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
      flexShrink: 1,
    },

    sectionHeaderRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: horizontalPad,
      marginTop: Math.round(32 * scale),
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

    tradesRow: {
      paddingHorizontal: horizontalPad,
      gap: tradeGap,
    },
    tradeCard: {
      width: tradeSize,
      height: tradeSize,
      borderRadius: Math.round(14 * scale),
      backgroundColor: SLATE,
      alignItems: "center",
      justifyContent: "center",
      gap: Math.round(8 * scale),
    },
    tradeLabel: {
      color: "#FFFFFF",
      fontSize: Math.round(11 * scale),
      fontWeight: "600",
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
  });
}