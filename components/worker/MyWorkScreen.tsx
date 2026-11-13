import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router, useFocusEffect, usePathname } from "expo-router";
import { ArrowLeft, Briefcase, Check, ClipboardList, Trash2 } from "lucide-react-native";
import { notifyInteraction } from "../../lib/notifications";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { getSupabaseClient } from "../../lib/supabase";

type WorkMode = "proposals" | "jobs";
type ProposalStatus = "pending" | "countered" | "accepted" | "declined";

type WorkerProposal = {
  proposal_id: string;
  job_title: string | null;
  proposal_title: string;
  proposed_price: number | string;
  counter_offer_price: number | string | null;
  counter_offer_price_type: string | null;
  price_type: string;
  proposal_milestones: string[] | null;
  status: ProposalStatus;
  created_at: string;
};

type WorkerAssignment = {
  assignment_id: string;
  job_post_id: string;
  job_title: string;
  job_trades: string[] | null;
  service_type: string;
  job_address: string | null;
  preferred_start_time: string | null;
  agreed_price: number | string;
  price_type: string;
  status: "active" | "completed" | "cancelled";
  created_at: string;
  check_in_at: string | null;
};

function formatPrice(value: number | string, priceType: string): string {
  const amount = Number(value);
  const formatted = Number.isFinite(amount)
    ? `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "Price unavailable";
  const unit = ({
    per_day: "per day",
    per_week: "per week",
    per_month: "per month",
    per_milestone: "per milestone",
    per_project: "per project",
    per_task: "per task",
  } as Record<string, string>)[priceType] ?? priceType;
  return `${formatted} ${unit}`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatPreferredStart(value: string): string {
  const normalized = value.toLowerCase();
  if (normalized.includes("24")) return "Today";
  if (normalized.includes("3 days")) return "Within 3 days";
  return value;
}

export default function MyWorkScreen({ mode }: { mode: WorkMode }) {
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const workerRole = pathname.startsWith("/contractor/") ? "contractor" : "talent";
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [proposals, setProposals] = useState<WorkerProposal[]>([]);
  const [assignments, setAssignments] = useState<WorkerAssignment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isResponding, setIsResponding] = useState(false);
  const [proposalToAccept, setProposalToAccept] = useState<WorkerProposal | null>(null);
  const [isCounterSuccessVisible, setIsCounterSuccessVisible] = useState(false);
  const [counterResponseError, setCounterResponseError] = useState<string | null>(null);
  const [proposalToArchive, setProposalToArchive] = useState<WorkerProposal | null>(null);
  const [isArchivingProposal, setIsArchivingProposal] = useState(false);

  const loadRecords = useCallback(async () => {
    setIsLoading(true);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        setProposals([]);
        setAssignments([]);
        return;
      }

      if (mode === "proposals") {
        const { data, error } = await supabase
          .from("job_proposals")
          .select("proposal_id, job_title, proposal_title, proposed_price, counter_offer_price, counter_offer_price_type, price_type, proposal_milestones, status, created_at, proposer_archived_at")
          .eq("proposer_id", user.id)
          .neq("status", "accepted")
          .is("proposer_archived_at", null)
          .order("created_at", { ascending: false });
        if (error) throw error;
        setProposals(
          ((data ?? []) as WorkerProposal[]).sort((first, second) => {
            const statusRank = (value: ProposalStatus) =>
              value === "pending" ? 0 : value === "countered" ? 1 : value === "accepted" ? 2 : 3;
            return statusRank(first.status) - statusRank(second.status);
          }),
        );
      } else {
        const { data, error } = await supabase
          .from("job_assignments")
          .select("assignment_id, job_post_id, job_title, job_trades, service_type, job_address, preferred_start_time, agreed_price, price_type, status, created_at, check_in_at")
          .eq("worker_id", user.id)
          .is("worker_hidden_at", null)
          .order("created_at", { ascending: false });
        if (error) throw error;
        setAssignments(
          ((data ?? []) as WorkerAssignment[]).sort((first, second) => {
            const statusRank = (value: WorkerAssignment["status"]) =>
              value === "active" ? 0 : value === "completed" ? 2 : 1;
            return statusRank(first.status) - statusRank(second.status);
          }),
        );
      }
    } catch (error) {
      console.error(`Failed to load worker ${mode}:`, error);
      setProposals([]);
      setAssignments([]);
    } finally {
      setIsLoading(false);
    }
  }, [mode]);

  useFocusEffect(useCallback(() => {
    void loadRecords();
  }, [loadRecords]));
  useAutoRefresh(loadRecords);

  const respondToCounter = async (proposalId: string) => {
    setIsResponding(true);
    try {
      const supabase = getSupabaseClient();
      const { error } = await supabase.rpc("accept_worker_counter_offer", {
        p_proposal_id: proposalId,
      });
      if (error) throw error;
      await notifyInteraction({
        entity: "job_proposal",
        entityId: proposalId,
        event: "counter_accepted",
      });
      await loadRecords();
      setProposalToAccept(null);
      setIsCounterSuccessVisible(true);
    } catch (error) {
      console.error("Failed to respond to counter-offer:", error);
      setCounterResponseError(error instanceof Error ? error.message : "Could not accept the counter-offer. Please try again.");
    } finally {
      setIsResponding(false);
    }
  };

  const declineCounter = async (proposalId: string) => {
    setIsResponding(true);
    try {
      const { error } = await getSupabaseClient().rpc("respond_to_job_proposal", {
        p_proposal_id: proposalId,
        p_action: "decline_counter",
        p_counter_price: null,
      });
      if (error) throw error;
      await notifyInteraction({
        entity: "job_proposal",
        entityId: proposalId,
        event: "counter_declined",
      });
      await loadRecords();
    } catch (error) {
      console.error("Failed to decline counter-offer:", error);
      Alert.alert("Could not decline counter-offer", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setIsResponding(false);
    }
  };

  const archiveDeclinedProposal = async () => {
    if (!proposalToArchive) return;
    setIsArchivingProposal(true);
    try {
      const { error } = await getSupabaseClient().rpc("archive_declined_job_proposal", {
        p_proposal_id: proposalToArchive.proposal_id,
      });
      if (error) throw error;
      setProposals((current) =>
        current.filter((proposal) => proposal.proposal_id !== proposalToArchive.proposal_id),
      );
      setProposalToArchive(null);
    } catch (error) {
      console.error("Failed to archive declined proposal:", error);
      Alert.alert(
        "Could not archive proposal",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsArchivingProposal(false);
    }
  };

  const isProposals = mode === "proposals";
  const title = isProposals ? "Your Proposals" : "Your Jobs";
  const Icon = isProposals ? ClipboardList : Briefcase;
  const proposalStatusStyles = {
    pending: styles.status_pending,
    countered: styles.status_countered,
    accepted: styles.status_accepted,
    declined: styles.status_declined,
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} activeOpacity={0.8} onPress={() => router.back()} accessibilityLabel="Go back">
          <ArrowLeft size={18} color="#1A1A1A" />
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
      </View>

      {isLoading ? (
        <ActivityIndicator color="#E87B3E" style={styles.loading} />
      ) : isProposals ? proposals.length === 0 ? (
        <View style={styles.emptyState}>
          <Icon size={28} color="#E87B3E" />
          <Text style={styles.emptyTitle}>No proposals yet</Text>
          <Text style={styles.emptyCopy}>Proposals you send for jobs will appear here.</Text>
        </View>
      ) : (
        <View style={styles.list}>
          {proposals.map((proposal) => (
            <View key={proposal.proposal_id} style={styles.item}>
              <View style={styles.itemHeading}>
                <Text style={styles.itemTitle}>{proposal.job_title || proposal.proposal_title}</Text>
                <View style={styles.statusActions}>
                  <Text style={[
                    styles.status,
                    proposalStatusStyles[
                      proposal.status === "declined" && proposal.counter_offer_price !== null
                        ? "pending"
                        : proposal.status
                    ],
                  ]}>
                    {proposal.status === "countered"
                      ? "Counter-offer"
                      : proposal.status === "declined" && proposal.counter_offer_price !== null
                        ? "Pending"
                        : proposal.status[0].toUpperCase() + proposal.status.slice(1)}
                  </Text>
                  {proposal.status === "declined" && proposal.counter_offer_price === null && (
                    <TouchableOpacity
                      style={styles.archiveIconButton}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={`Archive proposal for ${proposal.job_title || proposal.proposal_title}`}
                      onPress={() => setProposalToArchive(proposal)}
                    >
                      <Trash2 size={15} color="#B06D6D" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              {proposal.job_title && <Text style={styles.proposalTitle}>{proposal.proposal_title}</Text>}
              <Text style={styles.price}>
                {proposal.status === "countered"
                  ? `Your offer: ${formatPrice(proposal.proposed_price, proposal.price_type)}`
                  : formatPrice(proposal.proposed_price, proposal.price_type)}
              </Text>
              {proposal.status === "countered" && proposal.counter_offer_price !== null && (
                <Text style={styles.counterPrice}>
                  Client counter-offer: {formatPrice(
                    proposal.counter_offer_price,
                    proposal.counter_offer_price_type ?? proposal.price_type
                  )}
                </Text>
              )}
              {proposal.price_type === "per_milestone" && proposal.proposal_milestones?.length ? (
                <View style={styles.proposalMilestones}>
                  {proposal.proposal_milestones.map((milestone, index) => (
                    <Text key={`${proposal.proposal_id}-milestone-${index}`} style={styles.date}>
                      {`Milestone ${index + 1}: ${milestone}`}
                    </Text>
                  ))}
                </View>
              ) : null}
              <Text style={styles.date}>Sent {formatDate(proposal.created_at)}</Text>
              {proposal.status === "countered" && (
                <View style={styles.responseActions}>
                  <TouchableOpacity
                    style={styles.declineButton}
                    activeOpacity={0.8}
                    disabled={isResponding}
                    onPress={() => { void declineCounter(proposal.proposal_id); }}
                  >
                    <Text style={styles.declineText}>Decline</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.acceptButton}
                    activeOpacity={0.8}
                    disabled={isResponding}
                    onPress={() => {
                      setCounterResponseError(null);
                      setProposalToAccept(proposal);
                    }}
                  >
                    {isResponding ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.acceptText}>Accept Offer</Text>}
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))}
        </View>
      ) : assignments.length === 0 ? (
        <View style={styles.emptyState}>
          <Icon size={28} color="#E87B3E" />
          <Text style={styles.emptyTitle}>No active jobs</Text>
          <Text style={styles.emptyCopy}>Jobs you’re hired for will appear here.</Text>
        </View>
      ) : (
        <View style={styles.list}>
          {assignments.map((assignment) => (
            <TouchableOpacity
              key={assignment.assignment_id}
              style={styles.jobItem}
              activeOpacity={0.85}
              onPress={() => router.push({
                pathname: `/job-details/${assignment.assignment_id}` as never,
                params: { workerRole },
              })}
            >
              <View style={styles.itemHeading}>
                <Text style={[styles.itemTitle, styles.jobItemTitle]}>{assignment.job_title}</Text>
                <Text style={[styles.status, assignment.status === "active" ? styles.status_accepted : styles.status_declined]}>
                  {assignment.status === "active" ? "Active" : assignment.status === "cancelled" ? "Cancelled" : "Completed"}
                </Text>
              </View>
              {!!assignment.job_trades?.length && <Text style={[styles.trade, styles.jobItemText]}>{assignment.job_trades.join(", ")}</Text>}
              <Text style={[styles.price, styles.jobItemPrice]}>{formatPrice(assignment.agreed_price, assignment.price_type)}</Text>
              {!!assignment.preferred_start_time && !assignment.check_in_at && (
                <Text style={[styles.startDate, styles.jobItemStart]}>
                  Preferred start: {formatPreferredStart(assignment.preferred_start_time)}
                </Text>
              )}
              <Text style={[styles.date, styles.jobItemText]}>Hired {formatDate(assignment.created_at)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <Modal
        visible={proposalToArchive !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isArchivingProposal) setProposalToArchive(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.responseModal}>
            <Text style={styles.modalTitle}>Archive this proposal?</Text>
            <Text style={styles.modalMessage}>
              This hides the declined proposal from your list. Its information will remain saved in Archives.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalCancelButton]}
                activeOpacity={0.8}
                disabled={isArchivingProposal}
                onPress={() => setProposalToArchive(null)}
              >
                <Text style={styles.modalCancelText}>Keep Proposal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.archiveModalButton]}
                activeOpacity={0.8}
                disabled={isArchivingProposal || proposalToArchive === null}
                onPress={() => void archiveDeclinedProposal()}
              >
                {isArchivingProposal ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.archiveModalText}>Archive</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={proposalToAccept !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isResponding) setProposalToAccept(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.responseModal}>
            <Text style={styles.modalTitle}>Accept Offer?</Text>
            <Text style={styles.modalMessage}>
              Accepting this offer updates your proposal to the client&apos;s counter-offer price. You will not be hired yet.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalCancelButton]}
                activeOpacity={0.8}
                disabled={isResponding}
                onPress={() => setProposalToAccept(null)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalPrimaryButton]}
                activeOpacity={0.8}
                disabled={isResponding}
                onPress={() => {
                  if (proposalToAccept) void respondToCounter(proposalToAccept.proposal_id);
                }}
              >
                {isResponding && <ActivityIndicator size="small" color="#FFFFFF" />}
                <Text style={styles.modalPrimaryText}>{isResponding ? "Accepting..." : "Accept Offer"}</Text>
              </TouchableOpacity>
            </View>
            {counterResponseError && <Text style={styles.modalError}>{counterResponseError}</Text>}
          </View>
        </View>
      </Modal>
      <Modal
        visible={isCounterSuccessVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCounterSuccessVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.responseModal, styles.successModal]}>
            <View style={styles.successIcon}>
              <Check size={24} color="#FFFFFF" />
            </View>
            <Text style={[styles.modalTitle, styles.successTitle]}>Offer updated</Text>
            <Text style={[styles.modalMessage, styles.successMessage]}>
              Your proposal was updated to the counter-offer price and is still pending the client&apos;s acceptance.
            </Text>
            <TouchableOpacity
              style={[styles.modalButton, styles.modalPrimaryButton, styles.successButton]}
              activeOpacity={0.8}
              onPress={() => setIsCounterSuccessVisible(false)}
            >
              <Text style={styles.modalPrimaryText}>Continue</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: "#FFFFFF" },
    content: { flexGrow: 1, paddingHorizontal: 20 * scale, paddingTop: 24 * scale, paddingBottom: 32 * scale },
    header: { flexDirection: "row", alignItems: "center", gap: 12 * scale, marginBottom: 22 * scale },
    backButton: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: "#D8DBE3", alignItems: "center", justifyContent: "center" },
    title: { flexShrink: 1, color: "#1A1A1A", fontSize: 15 * scale, fontWeight: "800" },
    loading: { paddingVertical: 50 * scale },
    list: { gap: 12 * scale },
    item: { gap: 8 * scale, borderWidth: 1, borderColor: "#E3E5EA", borderRadius: 8, padding: 15 * scale },
    jobItem: { gap: 7 * scale, borderWidth: 1, borderColor: "#3F4C6B", borderRadius: 10, padding: 15 * scale, backgroundColor: "#3F4C6B" },
    jobItemTitle: { color: "#FFFFFF", fontSize: 15 * scale },
    jobItemText: { color: "#E0E5EE" },
    jobItemPrice: { color: "#FFFFFF", fontSize: 13 * scale },
    jobItemStart: { color: "#E0E5EE", fontSize: 11 * scale, fontWeight: "600" },
    itemHeading: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 * scale },
    statusActions: { flexDirection: "row", alignItems: "center", gap: 6 * scale },
    itemTitle: { flex: 1, color: "#1A1A1A", fontSize: 15 * scale, fontWeight: "700" },
    proposalTitle: { color: "#606675", fontSize: 13 * scale },
    proposalMilestones: { gap: 5 * scale, padding: 9 * scale, borderRadius: 7, backgroundColor: "#F7F8FA" },
    status: { overflow: "hidden", borderRadius: 5, paddingHorizontal: 8 * scale, paddingVertical: 4 * scale, fontSize: 11 * scale, fontWeight: "700" },
    status_pending: { color: "#805B18", backgroundColor: "#FFF3D6" },
    status_countered: { color: "#9A4E19", backgroundColor: "#FFF0E5" },
    status_accepted: { color: "#28734A", backgroundColor: "#E8F5EE" },
    status_declined: { color: "#626A79", backgroundColor: "#EEF0F4" },
    price: { color: "#28734A", fontSize: 14 * scale, fontWeight: "700" },
    counterPrice: { color: "#B75D27", fontSize: 13 * scale, fontWeight: "700" },
    trade: { color: "#606675", fontSize: 12 * scale },
    date: { color: "#8A94A6", fontSize: 11 * scale },
    archiveIconButton: { width: 28 * scale, height: 28 * scale, alignItems: "center", justifyContent: "center", borderRadius: 6, backgroundColor: "#F8F5F5" },
    startDate: { color: "#5079BC", fontSize: 12 * scale, fontWeight: "600" },
    responseActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 * scale, marginTop: 4 * scale },
    declineButton: { minHeight: 38 * scale, justifyContent: "center", paddingHorizontal: 14 * scale, borderWidth: 1, borderColor: "#D8DBE3", borderRadius: 7 },
    declineText: { color: "#4F5664", fontSize: 12 * scale, fontWeight: "700" },
    acceptButton: { minWidth: 104 * scale, minHeight: 38 * scale, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 * scale, borderRadius: 7, backgroundColor: "#E87B3E" },
    acceptText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700" },
    modalOverlay: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20 * scale, backgroundColor: "rgba(20, 24, 36, 0.45)" },
    responseModal: { width: "100%", maxWidth: 380 * scale, gap: 12 * scale, padding: 22 * scale, borderRadius: 12, backgroundColor: "#FFFFFF" },
    successModal: { alignItems: "center", paddingHorizontal: 24 * scale, paddingVertical: 26 * scale },
    modalTitle: { color: "#1A1A1A", fontSize: 18 * scale, fontWeight: "800" },
    modalMessage: { color: "#606675", fontSize: 13 * scale, lineHeight: 20 * scale },
    successTitle: { textAlign: "center" },
    successMessage: { width: "100%", textAlign: "center" },
    modalActions: { flexDirection: "row", gap: 8 * scale, marginTop: 4 * scale },
    modalButton: { flex: 1, minHeight: 42 * scale, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 * scale, borderRadius: 7 },
    modalCancelButton: { borderWidth: 1, borderColor: "#D8DBE3" },
    modalCancelText: { color: "#4F5664", fontSize: 12 * scale, fontWeight: "700" },
    modalPrimaryButton: { backgroundColor: "#E87B3E" },
    archiveModalButton: { backgroundColor: "#B06D6D" },
    archiveModalText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700" },
    modalPrimaryText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700" },
    successButton: { alignSelf: "stretch", flex: 0, width: "100%", marginTop: 4 * scale },
    modalError: { color: "#B42318", fontSize: 12 * scale, lineHeight: 18 * scale },
    successIcon: { width: 48 * scale, height: 48 * scale, alignItems: "center", justifyContent: "center", borderRadius: 24 * scale, backgroundColor: "#28734A" },
    emptyState: { flex: 1, minHeight: 260 * scale, alignItems: "center", justifyContent: "center", gap: 9 * scale, paddingHorizontal: 22 * scale },
    emptyTitle: { color: "#1A1A1A", fontSize: 16 * scale, fontWeight: "700" },
    emptyCopy: { color: "#7A7F8C", fontSize: 13 * scale, lineHeight: 19 * scale, textAlign: "center" },
  });
}