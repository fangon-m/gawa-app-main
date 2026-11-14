import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  ImageBackground,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { Briefcase, ClipboardList, Map, MapPin, Plus, Wrench, type LucideIcon } from "lucide-react-native";
import * as LucideIcons from "lucide-react-native";
import GawaPointsTopUpModal from "../GawaPointsTopUpModal";
import { getSupabaseClient } from "../../lib/supabase";
import { filterJobsByAssessedTrades, getAssessedSkillNames } from "./contractorJobMatching";

const ORANGE = "#E87B3E";
const NAVY = "#282C3E";
const SLATE = "#3F4C6B";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const VERIFY_ILLUSTRATION = require("../../assets/images/illustrations/verify.png");
const MAP_BACKGROUND = require("../../assets/images/pictures/map-bg.jpg");
const FALLBACK_ICON: LucideIcon = Wrench;

type WorkerRole = "talent" | "contractor";

type JobPost = {
  job_post_id: string;
  job_title: string | null;
  job_trades: string[] | null;
  service_type: string | null;
  job_address: string | null;
  budget: number | string | null;
  created_at: string | null;
};

type EquipmentListingRow = {
  listing_id: string;
  equipment_name: string;
  equipment_images_url: string[] | null;
  day_pricing: number;
  equipment_listing_skills: { skill: { skill_name: string } | null }[] | null;
};

type EquipmentListing = {
  listing_id: string;
  equipment_name: string;
  equipment_images_url: string[] | null;
  day_pricing: number;
  skill_names: string[];
};

type Skill = {
  skill_id: string;
  skill_name: string;
  icon: string | null;
};

function resolveIcon(iconName: string | null): LucideIcon {
  if (!iconName) return FALLBACK_ICON;
  const resolvedIconName = iconName === "Mop" ? "BrushCleaning" : iconName;
  const Icon = (LucideIcons as unknown as Record<string, LucideIcon>)[resolvedIconName];
  return Icon ?? FALLBACK_ICON;
}

function formatBudget(value: number | string | null): string {
  if (value === null) return "Budget not specified";
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₱${amount.toLocaleString("en-PH", { maximumFractionDigits: 2 })}`
    : "Budget not specified";
}

export default function WorkerHomeScreen({
  role,
  showAllJobs = false,
}: {
  role: WorkerRole;
  showAllJobs?: boolean;
}) {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [newListings, setNewListings] = useState<EquipmentListing[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [isLoadingSkills, setIsLoadingSkills] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingNewListings, setIsLoadingNewListings] = useState(true);
  const [hasLoadError, setHasLoadError] = useState(false);
  const [proposalsCount, setProposalsCount] = useState(0);
  const [activeJobsCount, setActiveJobsCount] = useState(0);
  const [gawaPointsBalance, setGawaPointsBalance] = useState(0);
  const [isGawaPointsTopUpVisible, setIsGawaPointsTopUpVisible] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<
    "accepted" | "pending" | "rejected" | "unverified" | null
  >(null);
  const [isVerificationLoaded, setIsVerificationLoaded] = useState(false);
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const [showAssessmentPrompt, setShowAssessmentPrompt] = useState(false);
  const [assessmentCheckFailed, setAssessmentCheckFailed] = useState(false);

  const loadVerificationStatus = useCallback(async () => {
    setIsVerificationLoaded(false);
    try {
      const supabase = getSupabaseClient();
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;

      if (!userId) {
        setVerificationStatus("unverified");
        return;
      }

      const { data, error } = await supabase
        .from("id_verifications")
        .select("status")
        .eq("user_id", userId);

      if (error) throw error;

      const statuses = ((data ?? []) as { status?: string | null }[])
        .map((row) => String(row.status ?? "").trim().toLowerCase());
      if (statuses.includes("pending")) {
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
    } finally {
      setIsVerificationLoaded(true);
    }
  }, []);

  const loadWorkerCounts = useCallback(async () => {
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        setProposalsCount(0);
        setActiveJobsCount(0);
        return;
      }

      const { count: proposals, error: proposalsError } = await supabase
        .from("job_proposals")
        .select("proposal_id", { count: "exact", head: true })
        .eq("proposer_id", user.id)
        .neq("status", "accepted");
      if (proposalsError) throw proposalsError;
      setProposalsCount(proposals ?? 0);

      const { count: jobs, error: jobsError } = await supabase
        .from("job_assignments")
        .select("assignment_id", { count: "exact", head: true })
        .eq("worker_id", user.id)
        .eq("status", "active");
      if (jobsError) {
        console.error("Failed to load active worker job count:", jobsError);
        setActiveJobsCount(0);
      } else {
        setActiveJobsCount(jobs ?? 0);
      }
    } catch (error) {
      console.error("Failed to load worker proposal count:", error);
      setProposalsCount(0);
      setActiveJobsCount(0);
    }
  }, []);

  const loadJobs = useCallback(async () => {
    setIsLoading(true);
    setHasLoadError(false);

    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) throw userError;
      if (!user) {
        setJobs([]);
        return;
      }

      if (!showAllJobs) {
        setJobs([]);
        return;
      }

      if (role === "contractor") {
        const assessedSkillNames = await getAssessedSkillNames(user.id);
        const { data, error } = await supabase
          .from("job_posts")
          .select("job_post_id, job_title, job_trades, service_type, job_address, budget, created_at")
          .eq("job_status", "open")
          .eq("hiring_option", role)
          .order("budget", { ascending: false, nullsFirst: false });

        if (error) throw error;
        setJobs(filterJobsByAssessedTrades((data ?? []) as JobPost[], assessedSkillNames).slice(0, 3));
        return;
      }

      const { data, error } = await supabase
        .from("job_posts")
        .select("job_post_id, job_title, job_trades, service_type, job_address, budget, created_at")
        .eq("job_status", "open")
        .eq("hiring_option", role)
        .order("budget", { ascending: false, nullsFirst: false })
        .limit(3);

      if (error) throw error;
      setJobs((data ?? []) as JobPost[]);
    } catch (error) {
      console.error("Failed to load open jobs:", error);
      setJobs([]);
      setHasLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [role, showAllJobs]);

  const loadSkills = useCallback(async () => {
    setIsLoadingSkills(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;

      const { data: userSkillRows, error: userSkillsError } = user
        ? await supabase
            .from("user_skills")
            .select("skill_id")
            .eq("user_id", user.id)
        : { data: [], error: null };
      if (userSkillsError) throw userSkillsError;
      const assessedSkillIds = new Set((userSkillRows ?? []).map((row) => row.skill_id));

      const { data, error } = await supabase
        .from("skills")
        .select("skill_id, skill_name, icon")
        .order("created_at", { ascending: true });

      if (error) throw error;
      setSkills((data ?? []).filter((skill) => !assessedSkillIds.has(skill.skill_id)));
    } catch (error) {
      console.error("Failed to load skills:", error);
      setSkills([]);
    } finally {
      setIsLoadingSkills(false);
    }
  }, []);

  const loadGawaPointsBalance = useCallback(async () => {
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        setGawaPointsBalance(0);
        return;
      }

      const { data, error } = await supabase
        .from("gawa_points_wallets")
        .select("balance")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw error;
      setGawaPointsBalance(data?.balance ?? 0);
    } catch (error) {
      console.error("Failed to load GAWA Points balance:", error);
      setGawaPointsBalance(0);
    }
  }, []);

  const loadNewListings = useCallback(async () => {
    if (showAllJobs) return;

    setIsLoadingNewListings(true);
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase
        .from("equipment_listings")
        .select("listing_id, equipment_name, equipment_images_url, day_pricing, equipment_listing_skills(skill:skills(skill_name))")
        .eq("status", "available")
        .order("created_at", { ascending: false })
        .limit(10);

      if (error) throw error;

      const rows = (data ?? []) as unknown as EquipmentListingRow[];
      setNewListings(rows.map((row) => ({
        listing_id: row.listing_id,
        equipment_name: row.equipment_name,
        equipment_images_url: row.equipment_images_url,
        day_pricing: row.day_pricing,
        skill_names: (row.equipment_listing_skills ?? [])
          .map((entry) => entry.skill?.skill_name)
          .filter((name): name is string => Boolean(name)),
      })));
    } catch (error) {
      console.error("Failed to load new equipment listings:", error);
      setNewListings([]);
    } finally {
      setIsLoadingNewListings(false);
    }
  }, [showAllJobs]);

  useFocusEffect(useCallback(() => {
    loadJobs();
    loadSkills();
    loadVerificationStatus();
    loadWorkerCounts();
    loadNewListings();
    loadGawaPointsBalance();
  }, [loadJobs, loadSkills, loadVerificationStatus, loadWorkerCounts, loadNewListings, loadGawaPointsBalance]));
  useAutoRefresh(async () => {
    await Promise.all([
      loadJobs(),
      loadSkills(),
      loadVerificationStatus(),
      loadWorkerCounts(),
      loadNewListings(),
      loadGawaPointsBalance(),
    ]);
  });

  const heading = "Jobs near you";
  const isMapLoading = isLoading || isLoadingSkills;
  const openJobPost = (jobPostId: string) => {
    if (!isVerificationLoaded) return;
    if (verificationStatus !== "accepted") {
      setShowVerificationModal(true);
      return;
    }

    router.push({
      pathname: `/${role}/job-posts/[jobPostId]` as never,
      params: { jobPostId, workerRole: role },
    } as never);
  };

  const openEquipmentListing = (listingId: string) => {
    if (!isVerificationLoaded) return;
    if (verificationStatus !== "accepted") {
      setShowVerificationModal(true);
      return;
    }

    router.push({
      pathname: "/listings/[equipmentId]" as never,
      params: { equipmentId: listingId },
    } as never);
  };

  const openNearbyJobs = async () => {
    if (isMapLoading) return;
    if (hasLoadError) {
      loadJobs();
      return;
    }

    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();
      if (error) throw error;
      if (!user) {
        router.push("/login" as never);
        return;
      }

      const assessedSkillNames = await getAssessedSkillNames(user.id);
      if (assessedSkillNames.size === 0) {
        setAssessmentCheckFailed(false);
        setShowAssessmentPrompt(true);
        return;
      }
    } catch (error) {
      console.error("Failed to check worker skill assessments:", error);
      setAssessmentCheckFailed(true);
      setShowAssessmentPrompt(true);
      return;
    }

    router.push(`/${role}/nearby-jobs` as never);
  };

  const handleSkillAssessmentPress = (skill: Skill) => {
    setShowAssessmentPrompt(false);
    if (!isVerificationLoaded) return;
    if (verificationStatus !== "accepted") {
      setShowVerificationModal(true);
      return;
    }

    router.push({
      pathname: `/${role}/assessment/[skillId]` as never,
      params: { skillId: skill.skill_id, skillName: skill.skill_name },
    } as never);
  };

  const renderJobCard = (job: JobPost) => {
    const serviceText = job.service_type === "Home service"
      ? (job.job_address?.trim() || "Home service")
      : job.service_type === "Pickup"
        ? "Pickup"
        : job.service_type;

    return (
      <TouchableOpacity
        key={job.job_post_id}
        style={styles.jobCard}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`View ${job.job_title || "job"} details`}
        onPress={() => openJobPost(job.job_post_id)}
      >
        <View style={styles.jobTitleRow}>
          <Text style={styles.jobTitle} numberOfLines={2}>{job.job_title || "Untitled job"}</Text>
          <Text style={styles.budget}>{formatBudget(job.budget)}</Text>
        </View>
        {!!job.job_trades?.length && <Text style={styles.trade}>{job.job_trades.join(", ")}</Text>}
        {!!serviceText && (
          <View style={styles.jobMeta}>
            <View style={styles.metaItem}>
              {job.service_type === "Home service" ? (
                <MapPin size={14} color={TEXT_MUTED} />
              ) : (
                <Briefcase size={14} color={TEXT_MUTED} />
              )}
              <Text style={styles.metaText} numberOfLines={1}>{serviceText}</Text>
            </View>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const handleViewAllHighBudgetJobs = useCallback(() => {
    if (!isVerificationLoaded) {
      return;
    }

    if (verificationStatus !== "accepted") {
      setShowVerificationModal(true);
      return;
    }

    router.push(`/${role}/all-jobs` as never);
  }, [isVerificationLoaded, role, verificationStatus]);

  const handleViewAllEquipment = useCallback(() => {
    if (!isVerificationLoaded) {
      return;
    }

    if (verificationStatus !== "accepted") {
      setShowVerificationModal(true);
      return;
    }

    router.push("/listings" as never);
  }, [isVerificationLoaded, verificationStatus]);

  const handleVerifiedAction = useCallback((action: () => void) => {
    if (!isVerificationLoaded) {
      return;
    }

    if (verificationStatus !== "accepted") {
      setShowVerificationModal(true);
      return;
    }

    action();
  }, [isVerificationLoaded, verificationStatus]);

  return (
    <>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
      {verificationStatus === "accepted" && (
        <View style={styles.quickActionsRow}>
          <TouchableOpacity
            style={styles.quickActionButton}
            activeOpacity={0.85}
            onPress={() => handleVerifiedAction(() => router.push(`/${role}/proposals` as never))}
          >
            <View style={styles.quickActionLeft}>
              <ClipboardList size={18} color="#FFFFFF" />
              <Text style={styles.quickActionLabel} numberOfLines={1}>Your Proposals</Text>
            </View>
            <View style={[styles.quickActionBadge, proposalsCount === 0 && styles.quickActionBadgeZero]}>
              <Text style={[styles.quickActionBadgeText, proposalsCount === 0 && styles.quickActionBadgeTextZero]}>
                {proposalsCount}
              </Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickActionButton}
            activeOpacity={0.85}
            onPress={() => handleVerifiedAction(() => router.push(`/${role}/my-jobs` as never))}
          >
            <View style={styles.quickActionLeft}>
              <Briefcase size={18} color="#FFFFFF" />
              <Text style={styles.quickActionLabel} numberOfLines={1}>Your Jobs</Text>
            </View>
            <View style={[styles.quickActionBadge, activeJobsCount === 0 && styles.quickActionBadgeZero]}>
              <Text style={[styles.quickActionBadgeText, activeJobsCount === 0 && styles.quickActionBadgeTextZero]}>
                {activeJobsCount}
              </Text>
            </View>
          </TouchableOpacity>
        </View>
      )}

      {verificationStatus === "accepted" && (
        <View style={styles.pointsCard}>
          <View style={styles.pointsCardCopy}>
            <Text style={styles.pointsCardTitle}>GAWA Points</Text>
            <Text style={styles.pointsCardBalance}>{gawaPointsBalance} points</Text>
            <Text style={styles.pointsCardHint}>Used to send job proposals</Text>
          </View>
          <TouchableOpacity
            style={styles.pointsTopUpButton}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Top up GAWA Points"
            onPress={() => setIsGawaPointsTopUpVisible(true)}
          >
            <Plus size={18} color="#FFFFFF" />
            <Text style={styles.pointsTopUpText}>Top up</Text>
          </TouchableOpacity>
        </View>
      )}

      {verificationStatus === "unverified" || verificationStatus === "pending" ? (
        <View style={styles.verifyCard}>
          <Image
            source={VERIFY_ILLUSTRATION}
            style={styles.verifyIllustration}
            resizeMode="contain"
          />
          <View style={styles.verifyTextBlock}>
            <Text style={styles.verifyTitle}>
              {verificationStatus === "pending" ? "Verification Pending" : "Verify Your Identity"}
            </Text>
            <Text style={styles.verifySubtitle}>
              {verificationStatus === "pending"
                ? "Your verification is being reviewed. We’ll update you once it’s approved."
                : "Unlock all features by providing your personal information and be verified."}
            </Text>
            {verificationStatus === "unverified" && (
              <TouchableOpacity
                style={styles.verifyButton}
                onPress={() => router.push("/verify" as never)}
                activeOpacity={0.85}
              >
                <Text style={styles.verifyButtonText}>Verify Now</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ) : (
        <View style={styles.welcomeBlock}>
          <Text style={styles.sectionTitle}>{heading}</Text>
          <Text style={styles.sectionSubtitle}>Explore open opportunities that match your work.</Text>
          <TouchableOpacity
            style={[styles.nearbyMapButton, isMapLoading && styles.nearbyMapButtonDisabled]}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Open jobs near you map"
            accessibilityState={{ disabled: isMapLoading }}
            disabled={isMapLoading}
            onPress={openNearbyJobs}
          >
            <ImageBackground
              source={MAP_BACKGROUND}
              resizeMode="cover"
              style={StyleSheet.absoluteFill}
            />
            <View pointerEvents="none" style={styles.nearbyMapButtonScrim} />
            <View style={styles.nearbyMapButtonContent}>
              <Map size={28} color="#FFFFFF" />
              <Text style={styles.nearbyMapButtonText}>{isMapLoading ? "Loading Map..." : "Open Map"}</Text>
            </View>
          </TouchableOpacity>
        </View>
      )}

      {!showAllJobs && (
        <View
          style={styles.skillSection}
        >
          <View style={styles.sectionHeading}>
            <View>
              <Text style={styles.sectionTitle}>Skill Assessment</Text>
              <Text style={styles.sectionSubtitle}>Trades available for assessment</Text>
            </View>
          </View>

          {isLoadingSkills ? (
            <ActivityIndicator color={ORANGE} style={styles.state} />
          ) : skills.length === 0 ? (
            <Text style={styles.stateCopy}>No trades available yet.</Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.skillsRow}
            >
              {skills.map((skill) => {
                const Icon = resolveIcon(skill.icon);
                return (
                  <TouchableOpacity
                    key={skill.skill_id}
                    style={styles.skillCard}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={`Start ${skill.skill_name} skill assessment`}
                    onPress={() => handleSkillAssessmentPress(skill)}
                  >
                    <Icon size={26} color="#FFFFFF" />
                    <Text style={styles.skillName} numberOfLines={2}>{skill.skill_name}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>
      )}

      <View style={styles.sectionHeading}>
        <View>
          <Text style={styles.sectionTitle}>{showAllJobs ? "High Budget Jobs" : "New Listings"}</Text>
        </View>
        {showAllJobs ? (
          <TouchableOpacity onPress={handleViewAllHighBudgetJobs}>
            <Text style={styles.viewAll}>View All</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={handleViewAllEquipment}>
            <Text style={styles.viewAll}>View All</Text>
          </TouchableOpacity>
        )}
      </View>

      {(showAllJobs ? isLoading : isLoadingNewListings) ? (
        <ActivityIndicator color={ORANGE} style={styles.state} />
      ) : showAllJobs && hasLoadError ? (
        <View style={styles.emptyState}>
          <Text style={styles.stateTitle}>Could not load jobs</Text>
          <Text style={styles.stateCopy}>Check your connection and try again.</Text>
          <TouchableOpacity onPress={loadJobs} style={styles.retryButton}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : showAllJobs ? jobs.length === 0 ? (
        <View style={styles.emptyState}>
          <View style={styles.emptyIcon}><Briefcase size={24} color={ORANGE} /></View>
          <Text style={styles.stateTitle}>Pass skill assessments first</Text>
          <Text style={styles.stateCopy}>Pass assessments for the trades required by a job to see matching opportunities.</Text>
        </View>
      ) : (
        <View style={styles.jobList}>
          {jobs.map(renderJobCard)}
        </View>
      ) : newListings.length === 0 ? (
        <Text style={styles.stateCopy}>No new listings available yet.</Text>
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
              onPress={() => openEquipmentListing(listing.listing_id)}
            >
              <Image
                source={{ uri: listing.equipment_images_url?.[0] }}
                style={styles.listingImage}
                resizeMode="cover"
              />
              <Text style={styles.listingName} numberOfLines={1}>{listing.equipment_name}</Text>
              {listing.skill_names.length > 0 && (
                <Text style={styles.listingTags} numberOfLines={1}>
                  {listing.skill_names.join(", ")}
                </Text>
              )}
              <View style={styles.listingFooter}>
                <Text style={styles.listingPrice}>₱{listing.day_pricing.toLocaleString()} / Day</Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
      </ScrollView>

      <Modal
        visible={showAssessmentPrompt}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAssessmentPrompt(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {assessmentCheckFailed ? "Assessments unavailable" : "Assess your skills first"}
            </Text>
            <Text style={styles.modalMessage}>
              {assessmentCheckFailed
                ? "We couldn’t check your assessments. Please try again."
                : role === "contractor"
                  ? "Pass a skill assessment to start. Contractor jobs appear only when you’ve passed an assessment for every trade the job requires. Choose a skill to get started."
                  : "Pass a skill assessment to help find jobs that match your skills. Choose a skill to get started."}
            </Text>
            {assessmentCheckFailed ? (
              <TouchableOpacity
                style={styles.modalPrimaryButton}
                activeOpacity={0.85}
                onPress={() => {
                  setShowAssessmentPrompt(false);
                  void openNearbyJobs();
                }}
              >
                <Text style={styles.modalPrimaryButtonText}>Try Again</Text>
              </TouchableOpacity>
            ) : skills.length > 0 ? (
              <ScrollView style={styles.assessmentModalSkills} showsVerticalScrollIndicator={false}>
                {skills.map((skill) => {
                  const Icon = resolveIcon(skill.icon);
                  return (
                    <TouchableOpacity
                      key={skill.skill_id}
                      style={styles.assessmentModalSkill}
                      activeOpacity={0.85}
                      onPress={() => handleSkillAssessmentPress(skill)}
                    >
                      <Icon size={20} color={ORANGE} />
                      <Text style={styles.assessmentModalSkillText}>{skill.skill_name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : (
              <Text style={styles.modalMessage}>No assessments are available right now.</Text>
            )}
            <TouchableOpacity
              style={styles.modalSecondaryButton}
              activeOpacity={0.85}
              onPress={() => setShowAssessmentPrompt(false)}
            >
              <Text style={styles.modalSecondaryButtonText}>
                {assessmentCheckFailed ? "Close" : "Not Now"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
                ? "Your verification is being reviewed. We’ll update you once it’s approved."
                : verificationStatus === "rejected"
                  ? "Your verification request was not accepted. Please review the reason and resubmit."
                  : "Verify your identity to access jobs and skill assessments."}
            </Text>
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
      <GawaPointsTopUpModal
        visible={isGawaPointsTopUpVisible}
        balance={gawaPointsBalance}
        onBalanceChange={setGawaPointsBalance}
        onClose={() => setIsGawaPointsTopUpVisible(false)}
      />
    </>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(20 * scale);
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { paddingHorizontal: horizontalPad, paddingTop: Math.round(36 * scale), paddingBottom: Math.round(36 * scale) },
    welcomeBlock: { marginBottom: Math.round(22 * scale) },
    eyebrow: { color: ORANGE, fontSize: Math.round(11 * scale), fontWeight: "800", letterSpacing: 0.8, marginBottom: Math.round(8 * scale) },
    heading: { color: TEXT_DARK, fontSize: Math.round(25 * scale), lineHeight: Math.round(31 * scale), fontWeight: "800" },
    subtitle: { color: TEXT_MUTED, fontSize: Math.round(14 * scale), lineHeight: Math.round(20 * scale), marginTop: Math.round(6 * scale) },
    nearbyMapButton: { width: "100%", height: Math.round(168 * scale), alignSelf: "center", alignItems: "center", justifyContent: "center", marginTop: Math.round(18 * scale), borderRadius: 8, overflow: "hidden", backgroundColor: NAVY },
    nearbyMapButtonDisabled: { opacity: 0.55 },
    nearbyMapButtonScrim: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: "rgba(24, 30, 44, 0.42)",
    },
    nearbyMapButtonContent: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 16 },
    nearbyMapButtonText: { color: "#FFFFFF", fontSize: 19, fontWeight: "800" },
    verifyCard: { flexDirection: "row", backgroundColor: "#FFFFFF", marginBottom: Math.round(22 * scale), borderRadius: Math.round(16 * scale), padding: Math.round(16 * scale), gap: Math.round(14 * scale), shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: Math.round(8 * scale), shadowOffset: { width: 0, height: Math.round(4 * scale) }, elevation: 2 },
    verifyIllustration: { width: Math.round(124 * scale), height: Math.round(124 * scale) },
    verifyTextBlock: { flex: 1, justifyContent: "center" },
    verifyTitle: { fontSize: Math.round(15 * scale), fontWeight: "700", color: TEXT_DARK, marginBottom: Math.round(4 * scale) },
    verifySubtitle: { fontSize: Math.round(12 * scale), color: TEXT_MUTED, lineHeight: Math.round(17 * scale), marginBottom: Math.round(12 * scale) },
    verifyButton: { backgroundColor: ORANGE, borderRadius: Math.round(8 * scale), paddingVertical: Math.round(10 * scale), alignItems: "center" },
    verifyButtonText: { color: "#FFFFFF", fontSize: Math.round(13 * scale), fontWeight: "700" },
    sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Math.round(14 * scale) },
    quickActionsRow: { flexDirection: "row", gap: Math.round(12 * scale), marginBottom: Math.round(22 * scale) },
    quickActionButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: SLATE, borderRadius: Math.round(14 * scale), paddingVertical: Math.round(14 * scale), paddingHorizontal: Math.round(14 * scale) },
    quickActionLeft: { flexDirection: "row", alignItems: "center", gap: Math.round(10 * scale), flexShrink: 1 },
    quickActionLabel: { color: "#FFFFFF", fontSize: Math.round(10 * scale), fontWeight: "600", flexShrink: 1 },
    quickActionBadge: { width: Math.round(20 * scale), height: Math.round(20 * scale), borderRadius: Math.round(10 * scale), backgroundColor: ORANGE, alignItems: "center", justifyContent: "center", marginLeft: Math.round(8 * scale), overflow: "hidden" },
    quickActionBadgeZero: { backgroundColor: "transparent" },
    quickActionBadgeText: { color: "#FFFFFF", fontSize: Math.round(10 * scale), fontWeight: "700", lineHeight: Math.round(20 * scale), textAlign: "center", includeFontPadding: false },
    quickActionBadgeTextZero: { color: "#C9CEDA" },
    pointsCard: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Math.round(12 * scale), marginTop: Math.round(-8 * scale), marginBottom: Math.round(22 * scale), padding: Math.round(16 * scale), borderWidth: 1, borderColor: SLATE, borderRadius: Math.round(12 * scale), backgroundColor: SLATE },
    pointsCardCopy: { flex: 1, gap: Math.round(3 * scale) },
    pointsCardTitle: { color: "#FFFFFF", fontSize: Math.round(13 * scale), fontWeight: "700" },
    pointsCardBalance: { color: "#FFFFFF", fontSize: Math.round(20 * scale), fontWeight: "800" },
    pointsCardHint: { color: "#E0E5EE", fontSize: Math.round(11 * scale) },
    pointsTopUpButton: { minHeight: Math.round(40 * scale), flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Math.round(5 * scale), paddingHorizontal: Math.round(12 * scale), borderRadius: Math.round(8 * scale), backgroundColor: ORANGE },
    pointsTopUpText: { color: "#FFFFFF", fontSize: Math.round(12 * scale), fontWeight: "700" },
    sectionTitle: { color: TEXT_DARK, fontSize: Math.round(18 * scale), fontWeight: "800" },
    sectionSubtitle: { color: TEXT_MUTED, fontSize: Math.round(12 * scale), marginTop: 3 },
    skillSection: { marginBottom: Math.round(24 * scale) },
    assessmentNote: { color: TEXT_MUTED, fontSize: Math.round(13 * scale), lineHeight: Math.round(19 * scale), marginBottom: Math.round(14 * scale) },
    skillsRow: { gap: Math.round(12 * scale) },
    skillCard: { width: Math.round(96 * scale), height: Math.round(96 * scale), borderRadius: Math.round(14 * scale), backgroundColor: SLATE, alignItems: "center", justifyContent: "center", gap: Math.round(8 * scale), paddingHorizontal: Math.round(6 * scale) },
    skillName: { color: "#FFFFFF", fontSize: Math.round(11 * scale), fontWeight: "600", textAlign: "center" },
    viewAll: { color: ORANGE, fontSize: Math.round(13 * scale), fontWeight: "700" },
    state: { paddingVertical: Math.round(40 * scale) },
    emptyState: { alignItems: "center", paddingHorizontal: horizontalPad, paddingVertical: Math.round(34 * scale) },
    emptyIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: "#FFF2EA", alignItems: "center", justifyContent: "center", marginBottom: 12 },
    stateTitle: { color: TEXT_DARK, fontSize: Math.round(16 * scale), fontWeight: "700", textAlign: "center" },
    stateCopy: { color: TEXT_MUTED, fontSize: Math.round(13 * scale), lineHeight: Math.round(19 * scale), textAlign: "center", marginTop: 6 },
    retryButton: { paddingHorizontal: 18, paddingVertical: 10, marginTop: 14, backgroundColor: NAVY, borderRadius: 8 },
    retryText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
    modalOverlay: { flex: 1, backgroundColor: "rgba(16, 22, 38, 0.6)", alignItems: "center", justifyContent: "center", paddingHorizontal: horizontalPad },
    modalCard: { width: "100%", maxWidth: 340, backgroundColor: "#FFFFFF", borderRadius: Math.round(16 * scale), padding: Math.round(22 * scale) },
    modalTitle: { fontSize: Math.round(18 * scale), fontWeight: "700", color: TEXT_DARK, textAlign: "center" },
    modalMessage: { marginTop: Math.round(8 * scale), marginBottom: Math.round(18 * scale), fontSize: Math.round(13 * scale), lineHeight: Math.round(19 * scale), color: TEXT_MUTED, textAlign: "center" },
    modalPrimaryButton: { backgroundColor: ORANGE, borderRadius: Math.round(10 * scale), paddingVertical: Math.round(16 * scale), alignItems: "center" },
    modalPrimaryButtonText: { color: "#FFFFFF", fontSize: Math.round(14 * scale), fontWeight: "700" },
    modalSecondaryButton: { marginTop: Math.round(15 * scale), alignItems: "center", paddingVertical: Math.round(8 * scale) },
    modalSecondaryButtonText: { color: TEXT_MUTED, fontSize: Math.round(13 * scale), fontWeight: "600" },
    assessmentModalSkills: { maxHeight: Math.round(220 * scale) },
    assessmentModalSkill: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 8, borderWidth: 1, borderColor: "#F1D0BC", borderRadius: 10 },
    assessmentModalSkillText: { color: TEXT_DARK, fontSize: 14, fontWeight: "700" },
    jobList: { gap: Math.round(12 * scale) },
    listingsRow: { gap: Math.round(14 * scale), paddingRight: 4 },
    listingCard: { width: Math.round(130 * scale) },
    listingImage: { width: Math.round(100 * scale), height: Math.round(100 * scale), borderRadius: Math.round(12 * scale), backgroundColor: "#E4E6EC", marginBottom: Math.round(8 * scale) },
    listingName: { width: Math.round(100 * scale), fontSize: Math.round(12 * scale), fontWeight: "600", color: TEXT_DARK },
    listingTags: { fontSize: Math.round(11 * scale), color: TEXT_MUTED, marginTop: Math.round(3 * scale) },
    listingFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: Math.round(8 * scale) },
    listingPrice: { fontSize: Math.round(12 * scale), fontWeight: "700", color: TEXT_DARK },
    jobCard: { padding: Math.round(16 * scale), borderWidth: 1, borderColor: "rgba(255,255,255,0.08)", borderRadius: Math.round(12 * scale), backgroundColor: SLATE },
    jobTitleRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
    jobTitle: { flex: 1, color: "#FFFFFF", fontSize: Math.round(15 * scale), lineHeight: Math.round(20 * scale), fontWeight: "600" },
    budget: { color: "#fca76f", fontSize: Math.round(12 * scale), fontWeight: "800", textAlign: "right" },
    trade: { color: "#D7DBE6", fontSize: Math.round(12 * scale), fontWeight: "500", marginTop: 8 },
    jobMeta: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 12 },
    metaItem: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
    metaText: { color: "#E0E5EE", fontSize: Math.round(11 * scale), flexShrink: 1 },
  });
}