import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { useFocusEffect, router } from "expo-router";
import { ArrowLeft, Briefcase, CalendarDays, Plus, Users } from "lucide-react-native";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { getSupabaseClient } from "../../lib/supabase";

const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#E3E5EA";

type JobPost = {
  job_post_id: string;
  job_title: string | null;
  job_trades: string[] | null;
  service_type: string | null;
  job_address: string | null;
  hiring_option: string | null;
  job_status: string | null;
  created_at: string | null;
  proposal_count: number;
  is_finished_and_paid: boolean;
};

type JobPostRow = Omit<JobPost, "proposal_count" | "is_finished_and_paid">;

function formatDate(value: string | null): string {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export default function JobPostsScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [jobPosts, setJobPosts] = useState<JobPost[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [jobPostToArchive, setJobPostToArchive] = useState<JobPost | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);

  const loadJobPosts = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const supabase = getSupabaseClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setJobPosts([]);
        return;
      }

      const { data, error } = await supabase
        .from("job_posts")
        .select("job_post_id, job_title, job_trades, service_type, job_address, hiring_option, job_status, created_at")
        .eq("client_id", user.id)
        .is("client_archived_at", null)
        .order("created_at", { ascending: false });
      if (error) throw error;

      const posts = (data ?? []) as JobPostRow[];
      const proposalCounts: Record<string, number> = {};
      const finishedAndPaidJobPostIds = new Set<string>();
      if (posts.length > 0) {
        const jobPostIds = posts.map((post) => post.job_post_id);
        const [
          { data: proposals, error: proposalsError },
          { data: assignments, error: assignmentsError },
        ] = await Promise.all([
          supabase
            .from("job_proposals")
            .select("job_post_id, status")
            .in("job_post_id", jobPostIds),
          supabase
            .from("job_assignments")
            .select("job_post_id, status, payment_confirmed_at")
            .in("job_post_id", jobPostIds),
        ]);
        if (proposalsError) throw proposalsError;
        if (assignmentsError) throw assignmentsError;
        for (const proposal of proposals ?? []) {
          if (proposal.status === "declined") continue;
          proposalCounts[proposal.job_post_id] = (proposalCounts[proposal.job_post_id] ?? 0) + 1;
        }
        for (const assignment of assignments ?? []) {
          if (assignment.status === "completed" && assignment.payment_confirmed_at !== null) {
            finishedAndPaidJobPostIds.add(assignment.job_post_id);
          }
        }
      }

      setJobPosts(
        posts
          .map((post) => ({
            ...post,
            proposal_count: proposalCounts[post.job_post_id] ?? 0,
            is_finished_and_paid: finishedAndPaidJobPostIds.has(post.job_post_id),
          }))
          .sort((first, second) => {
            const firstIsClosed = first.job_status?.trim().toLowerCase() === "closed";
            const secondIsClosed = second.job_status?.trim().toLowerCase() === "closed";
            return Number(firstIsClosed) - Number(secondIsClosed);
          })
      );
    } catch (error) {
      console.error("Failed to load job posts:", error);
      setJobPosts([]);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadJobPosts(); }, [loadJobPosts]));
  useAutoRefresh(loadJobPosts);

  const openJobPostFlow = () => router.push("/jobs" as never);
  const openJobPostDetails = (jobPostId: string) => router.push({
    pathname: "/client/job-posts/[jobPostId]" as never,
    params: { jobPostId },
  });

  const archiveJobPost = async () => {
    if (!jobPostToArchive) return;
    setIsArchiving(true);
    try {
      const { error } = await getSupabaseClient().rpc("archive_job_post", {
        p_job_post_id: jobPostToArchive.job_post_id,
      });
      if (error) throw error;
      setJobPosts((current) =>
        current.filter((post) => post.job_post_id !== jobPostToArchive.job_post_id),
      );
      setJobPostToArchive(null);
    } catch (error) {
      console.error("Failed to archive job post:", error);
      Alert.alert(
        "Could not archive job post",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsArchiving(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.headingRow}>
          <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Go back">
            <ArrowLeft size={18} color={TEXT_DARK} />
          </TouchableOpacity>
          <View style={styles.headingCopy}><Text style={styles.title}>Job Posts</Text></View>
          <TouchableOpacity style={styles.postButton} activeOpacity={0.85} onPress={openJobPostFlow} accessibilityRole="button" accessibilityLabel="Post a job">
            <Plus size={18} color="#FFFFFF" />
            <Text style={styles.postButtonText}>Post a Job</Text>
          </TouchableOpacity>
        </View>

        {!isLoading && !loadError && jobPosts.filter((post) => post.job_status?.trim().toLowerCase() === "open").length > 0 && (
          <Text style={styles.countLabel}>
            {jobPosts.filter((post) => post.job_status?.trim().toLowerCase() === "open").length}{" "}
            {jobPosts.filter((post) => post.job_status?.trim().toLowerCase() === "open").length === 1 ? "post" : "posts"}
          </Text>
        )}

        {isLoading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator size="small" color={ORANGE} />
            <Text style={styles.stateText}>Loading your job posts...</Text>
          </View>
        ) : loadError ? (
          <View style={styles.stateContainer}>
            <Text style={styles.stateTitle}>Could not load job posts</Text>
            <Text style={styles.stateText}>Check your connection and try again.</Text>
            <TouchableOpacity style={styles.retryButton} onPress={loadJobPosts} activeOpacity={0.8}><Text style={styles.retryText}>Try again</Text></TouchableOpacity>
          </View>
        ) : jobPosts.length === 0 ? (
          <View style={styles.stateContainer}>
            <View style={styles.emptyIcon}><Briefcase size={24} color={ORANGE} /></View>
            <Text style={styles.stateTitle}>No job posts yet</Text>
            <Text style={styles.stateText}>Your job posts will appear here once you create one.</Text>
            <TouchableOpacity style={styles.emptyButton} onPress={openJobPostFlow} activeOpacity={0.85}>
              <Plus size={18} color="#FFFFFF" /><Text style={styles.postButtonText}>Post a Job</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.list}>
            {jobPosts.map((jobPost) => {
              const status = jobPost.job_status?.trim() || "open";
              const isOpen = status.toLowerCase() === "open";
              const isMatched = status.toLowerCase() === "closed" && !jobPost.is_finished_and_paid;
              const isArchivable =
                ["declined", "closed", "completed"].includes(status.toLowerCase()) ||
                jobPost.is_finished_and_paid;
              const statusLabel = isMatched
                ? "Matched"
                : status.toLowerCase() === "closed"
                  ? "Closed"
                  : status.charAt(0).toUpperCase() + status.slice(1);
              const statusBadgeStyle = isOpen
                ? styles.openBadge
                : isMatched
                  ? styles.matchedBadge
                  : styles.closedBadge;
              const statusTextStyle = isOpen
                ? styles.openStatusText
                : isMatched
                  ? styles.matchedStatusText
                  : styles.closedStatusText;
              const hiringLabel = jobPost.hiring_option === "talent"
                ? "Talent"
                : jobPost.hiring_option === "contractor"
                  ? "Contractor"
                  : jobPost.hiring_option;
              return (
                <View key={jobPost.job_post_id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <Pressable style={styles.cardTitlePressable} onPress={() => openJobPostDetails(jobPost.job_post_id)} accessibilityRole="button" accessibilityLabel={`View ${jobPost.job_title ?? "job post"} details`}>
                      <Text style={styles.cardTitle} numberOfLines={2}>{jobPost.job_title || "Untitled job"}</Text>
                    </Pressable>
                    <View style={[styles.statusBadge, statusBadgeStyle]}>
                      <Text style={[styles.statusText, statusTextStyle]}>{statusLabel}</Text>
                    </View>
                  </View>
                  <View style={styles.cardBodyRow}>
                    <Pressable style={styles.cardInfoPressable} onPress={() => openJobPostDetails(jobPost.job_post_id)} accessibilityRole="button" accessibilityLabel={`View ${jobPost.job_title ?? "job post"} details`}>
                      {!!hiringLabel && (
                        <View style={styles.hiringRow}>
                          <Users size={14} color="#E0E5EE" />
                          <Text style={styles.hiringText}>Hiring {hiringLabel}</Text>
                        </View>
                      )}
                      <View style={styles.cardFooter}>
                        <View style={styles.footerItem}><CalendarDays size={14} color="#E0E5EE" /><Text style={styles.dateText}>Posted {formatDate(jobPost.created_at)}</Text></View>
                        {jobPost.proposal_count > 0 && (
                          <View style={styles.footerItem}>
                            <Text style={styles.proposalCountText}>
                              {jobPost.proposal_count} {jobPost.proposal_count === 1 ? "proposal" : "proposals"}
                            </Text>
                          </View>
                        )}
                      </View>
                    </Pressable>
                  </View>
                  {isArchivable && (
                    <TouchableOpacity
                      style={styles.archiveButton}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={`Archive ${jobPost.job_title ?? "job post"}`}
                      onPress={() => setJobPostToArchive(jobPost)}
                    >
                      <Text style={styles.archiveButtonText}>Archive</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <Modal
        visible={jobPostToArchive !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isArchiving) setJobPostToArchive(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.confirmationModal}>
            <Text style={styles.modalTitle}>Archive this job post?</Text>
            <Text style={styles.modalMessage}>
              This hides the post from your Job Posts list. The post and its proposals will remain saved.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalSecondaryButton}
                activeOpacity={0.8}
                disabled={isArchiving}
                onPress={() => setJobPostToArchive(null)}
              >
                <Text style={styles.modalSecondaryText}>Keep Post</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.archiveModalButton}
                activeOpacity={0.8}
                disabled={isArchiving || jobPostToArchive === null}
                onPress={() => void archiveJobPost()}
              >
                {isArchiving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.archiveModalText}>Archive</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { paddingHorizontal: 18 * scale, paddingTop: 22 * scale, paddingBottom: 30 * scale },
    headingRow: { flexDirection: "row", alignItems: "center", gap: 8 * scale, marginBottom: 40 * scale, marginTop: 18 * scale },
    backButton: { width: Math.round(40 * scale), height: Math.round(40 * scale), alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER, borderRadius: Math.round(20 * scale), backgroundColor: "#FFFFFF", marginRight: Math.round(2 * scale) },
    headingCopy: { flex: 1 },
    title: { color: TEXT_DARK, fontSize: 19 * scale, fontWeight: "500", marginLeft: 2 * scale },
    postButton: { minHeight: 42 * scale, paddingHorizontal: 12 * scale, borderRadius: 8, backgroundColor: ORANGE, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 * scale },
    postButtonText: { color: "#FFFFFF", fontSize: 13 * scale, fontWeight: "700" },
    countLabel: { color: TEXT_MUTED, fontSize: 12 * scale, fontWeight: "600", marginBottom: 10 * scale },
    list: { gap: 10 * scale },
    card: { backgroundColor: "#3F4C6B", borderRadius: 12 * scale, borderWidth: 1, borderColor: "rgba(255,255,255,0.08)", padding: 16 * scale },
    cardTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 * scale },
    cardTitlePressable: { flex: 1 },
    cardBodyRow: { flexDirection: "row", alignItems: "center", gap: 8 * scale },
    cardInfoPressable: { flex: 1, minWidth: 0 },
    editButton: { width: 22 * scale, height: Math.round(22 * scale), borderRadius: 6, borderWidth: 1, borderColor: BORDER, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
    cardTitle: { flex: 1, color: "#FFFFFF", fontSize: 15 * scale, fontWeight: "600", lineHeight: 20 * scale },
    hiringRow: { flexDirection: "row", alignItems: "center", gap: 6 * scale, marginTop: 10 * scale },
    hiringText: { color: "#D7DBE6", fontSize: 12 * scale, fontWeight: "400" },
    statusBadge: { borderRadius: 6, paddingHorizontal: 9 * scale, paddingVertical: 4 * scale },
    openBadge: { backgroundColor: "#E8F5EE" },
    matchedBadge: { backgroundColor: "#EAF2FB" },
    closedBadge: { backgroundColor: "#EEF0F4" },
    statusText: { fontSize: 11 * scale, fontWeight: "700" },
    openStatusText: { color: "#28734A" },
    matchedStatusText: { color: "#527AA8" },
    closedStatusText: { color: "#626A79" },
    cardFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 * scale, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.12)", marginTop: 13 * scale, paddingTop: 10 * scale },
    footerItem: { flexDirection: "row", alignItems: "center", gap: 6 * scale },
    dateText: { color: "#E0E5EE", fontSize: 11 * scale },
    proposalCountText: { color: "#FFFFFF", fontSize: 11 * scale, fontWeight: "700" },
    archiveButton: { alignSelf: "flex-end", marginTop: 10 * scale, paddingHorizontal: 10 * scale, paddingVertical: 5 * scale, borderRadius: 6, backgroundColor: "rgba(255,255,255,0.12)" },
    archiveButtonText: { color: "#E0E5EE", fontSize: 11 * scale, fontWeight: "600" },
    modalOverlay: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20 * scale, backgroundColor: "rgba(20, 24, 36, 0.45)" },
    confirmationModal: { width: "90%", maxWidth: 380 * scale, gap: 14 * scale, padding: 22 * scale, borderRadius: 12, backgroundColor: "#FFFFFF" },
    modalTitle: { color: "#1A1A1A", fontSize: 18 * scale, fontWeight: "800", textAlign: "center" },
    modalMessage: { color: "#606675", fontSize: 13 * scale, lineHeight: 20 * scale, textAlign: "center" },
    modalActions: { flexDirection: "row", gap: 8 * scale, marginTop: 4 * scale },
    modalSecondaryButton: { flex: 1, minHeight: 50 * scale, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#D8DBE3", borderRadius: 7 },
    modalSecondaryText: { color: "#4F5664", fontSize: 12 * scale, fontWeight: "700" },
    archiveModalButton: { flex: 1, minHeight: 50 * scale, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: "#B06D6D" },
    archiveModalText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700" },
    stateContainer: { minHeight: 220 * scale, alignItems: "center", justifyContent: "center", padding: 22 * scale },
    stateTitle: { color: TEXT_DARK, fontSize: 17 * scale, fontWeight: "700", textAlign: "center", marginTop: 12 * scale },
    stateText: { color: TEXT_MUTED, fontSize: 13 * scale, lineHeight: 19 * scale, textAlign: "center", marginTop: 6 * scale },
    emptyIcon: { width: 52 * scale, height: 52 * scale, borderRadius: 26 * scale, backgroundColor: "#FFF0E8", alignItems: "center", justifyContent: "center" },
    emptyButton: { minHeight: 42 * scale, paddingHorizontal: 16 * scale, borderRadius: 8, backgroundColor: ORANGE, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 * scale, marginTop: 17 * scale },
    retryButton: { borderWidth: 1, borderColor: ORANGE, borderRadius: 8, paddingHorizontal: 15 * scale, paddingVertical: 9 * scale, marginTop: 15 * scale },
    retryText: { color: ORANGE, fontSize: 13 * scale, fontWeight: "700" },
  });
}