import { router } from "expo-router";
import { ArrowLeft, Trash2 } from "lucide-react-native";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { requestAccountPrompt } from "../lib/accountPrompt";
import { getSupabaseClient } from "../lib/supabase";
import AppHeader from "./client/AppHeader";
import BottomNav from "./client/BottomNav";

const SLATE = "#4F5E79";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const ORANGE = "#E87B3E";

const SETTINGS_OPTIONS = [
  "Personal Information",
  "Linked Bank Accounts",
  "Change Password",
  "Archives",
  "Account Management",
  "Terms & Policies",
  "Contact Us",
  "Log Out",
] as const;

type SettingsOption = (typeof SETTINGS_OPTIONS)[number];
type ArchivedAssignmentRow = {
  assignment_id: string;
  job_post_id: string;
  job_title: string;
  job_trades: string[] | null;
  service_type: string;
  job_address: string | null;
  preferred_start_time: string | null;
  agreed_price: number | string;
  price_type: string;
  status: string;
  created_at: string;
  client_hidden_at: string | null;
  worker_hidden_at: string | null;
  client_archive_removed_at: string | null;
  worker_archive_removed_at: string | null;
};
type ArchivedAssignment = ArchivedAssignmentRow & {
  kind: "assignment";
  archived_at: string;
  archived_from: "Job Matches" | "My Jobs";
};
type ArchivedJobPost = {
  kind: "job_post";
  job_post_id: string;
  job_title: string | null;
  job_trades: string[] | null;
  service_type: string | null;
  job_address: string | null;
  hiring_option: string | null;
  job_status: string | null;
  created_at: string | null;
  client_archived_at: string;
  client_archive_removed_at: string | null;
  archived_at: string;
};
type ArchivedProposal = {
  kind: "proposal";
  proposal_id: string;
  job_title: string | null;
  proposal_title: string;
  proposal_description: string;
  proposed_price: number | string;
  price_type: string;
  status: string;
  created_at: string;
  proposer_archived_at: string;
  proposer_archive_removed_at: string | null;
  archived_at: string;
};
type ArchivedItem = ArchivedAssignment | ArchivedJobPost | ArchivedProposal;
type PersonalInformation = {
  first_name: string;
  middle_name: string;
  last_name: string;
  phone: string;
  complete_address: string;
};
type Feedback = { title: string; message: string };

const EMPTY_PERSONAL_INFORMATION: PersonalInformation = {
  first_name: "",
  middle_name: "",
  last_name: "",
  phone: "",
  complete_address: "",
};

export default function SettingsScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [activeOption, setActiveOption] = useState<SettingsOption | null>(null);
  const [personalInformation, setPersonalInformation] =
    useState<PersonalInformation>(EMPTY_PERSONAL_INFORMATION);
  const [isLoadingPersonalInformation, setIsLoadingPersonalInformation] =
    useState(false);
  const [isSavingPersonalInformation, setIsSavingPersonalInformation] =
    useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [showLogoutConfirmation, setShowLogoutConfirmation] = useState(false);
  const [accountPassword, setAccountPassword] = useState("");
  const [accountPasswordError, setAccountPasswordError] = useState("");
  const [showAccountVerification, setShowAccountVerification] = useState(false);
  const [showAccountDeletionConfirmation, setShowAccountDeletionConfirmation] =
    useState(false);
  const [isProcessingAccountAction, setIsProcessingAccountAction] =
    useState(false);
  const [deactivationBlockers, setDeactivationBlockers] = useState<string[]>(
    [],
  );
  const [isLoadingAccountBlockers, setIsLoadingAccountBlockers] =
    useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [workerRole, setWorkerRole] = useState<
    "talent" | "contractor" | "equipment_owner" | undefined
  >(undefined);
  const [archivedAssignments, setArchivedAssignments] = useState<
    ArchivedItem[]
  >([]);
  const [selectedArchivedAssignment, setSelectedArchivedAssignment] =
    useState<ArchivedItem | null>(null);
  const [isLoadingArchives, setIsLoadingArchives] = useState(false);
  const [archiveItemToRemove, setArchiveItemToRemove] =
    useState<ArchivedItem | null>(null);
  const [isRemovingArchive, setIsRemovingArchive] = useState(false);

  const showFeedback = (title: string, message: string) =>
    setFeedback({ title, message });

  const loadPersonalInformation = useCallback(async () => {
    setIsLoadingPersonalInformation(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user)
        throw new Error(
          "You must be signed in to view your personal information.",
        );

      const { data, error } = await supabase
        .from("users_table")
        .select("first_name, middle_name, last_name, phone, complete_address")
        .eq("id", user.id)
        .single();
      if (error) throw error;

      setPersonalInformation({
        first_name: data.first_name ?? "",
        middle_name: data.middle_name ?? "",
        last_name: data.last_name ?? "",
        phone: data.phone ?? "",
        complete_address: data.complete_address ?? "",
      });
    } catch (error) {
      console.error("Failed to load personal information:", error);
      showFeedback(
        "Could not load personal information",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsLoadingPersonalInformation(false);
    }
  }, []);

  const loadArchivedAssignments = useCallback(async () => {
    setIsLoadingArchives(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user)
        throw new Error("You must be signed in to view your archives.");

      const columns =
        "assignment_id, job_post_id, job_title, job_trades, service_type, job_address, preferred_start_time, agreed_price, price_type, status, created_at, client_hidden_at, worker_hidden_at, client_archive_removed_at, worker_archive_removed_at";
      const [clientResult, workerResult, postsResult, proposalsResult] =
        await Promise.all([
          supabase
            .from("job_assignments")
            .select(columns)
            .eq("client_id", user.id)
            .not("client_hidden_at", "is", null)
            .is("client_archive_removed_at", null),
          supabase
            .from("job_assignments")
            .select(columns)
            .eq("worker_id", user.id)
            .not("worker_hidden_at", "is", null)
            .is("worker_archive_removed_at", null),
          supabase
            .from("job_posts")
            .select(
              "job_post_id, job_title, job_trades, service_type, job_address, hiring_option, job_status, created_at, client_archived_at, client_archive_removed_at",
            )
            .eq("client_id", user.id)
            .not("client_archived_at", "is", null)
            .is("client_archive_removed_at", null),
          supabase
            .from("job_proposals")
            .select(
              "proposal_id, job_title, proposal_title, proposal_description, proposed_price, price_type, status, created_at, proposer_archived_at, proposer_archive_removed_at",
            )
            .eq("proposer_id", user.id)
            .not("proposer_archived_at", "is", null)
            .is("proposer_archive_removed_at", null),
        ]);
      if (clientResult.error) throw clientResult.error;
      if (workerResult.error) throw workerResult.error;
      if (postsResult.error) throw postsResult.error;
      if (proposalsResult.error) throw proposalsResult.error;

      const clientAssignments = (clientResult.data ??
        []) as ArchivedAssignmentRow[];
      const workerAssignments = (workerResult.data ??
        []) as ArchivedAssignmentRow[];
      const archived = [
        ...clientAssignments.map((assignment) => ({
          ...assignment,
          kind: "assignment" as const,
          archived_at: assignment.client_hidden_at ?? assignment.created_at,
          archived_from: "Job Matches" as const,
        })),
        ...workerAssignments.map((assignment) => ({
          ...assignment,
          kind: "assignment" as const,
          archived_at: assignment.worker_hidden_at ?? assignment.created_at,
          archived_from: "My Jobs" as const,
        })),
        ...(
          (postsResult.data ?? []) as Omit<
            ArchivedJobPost,
            "kind" | "archived_at"
          >[]
        ).map((post) => ({
          ...post,
          kind: "job_post" as const,
          archived_at: post.client_archived_at,
        })),
        ...(
          (proposalsResult.data ?? []) as Omit<
            ArchivedProposal,
            "kind" | "archived_at"
          >[]
        ).map((proposal) => ({
          ...proposal,
          kind: "proposal" as const,
          archived_at: proposal.proposer_archived_at,
        })),
      ].sort(
        (first, second) =>
          new Date(second.archived_at).getTime() -
          new Date(first.archived_at).getTime(),
      );
      setArchivedAssignments(archived);
    } catch (error) {
      console.error("Failed to load archived jobs:", error);
      setArchivedAssignments([]);
      showFeedback(
        "Could not load archives",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsLoadingArchives(false);
    }
  }, []);

  useEffect(() => {
    let isCurrent = true;

    const loadNavigationRole = async () => {
      try {
        const supabase = getSupabaseClient();
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!user) throw new Error("You must be signed in to open settings.");

        const { data, error } = await supabase
          .from("users_table")
          .select("role")
          .eq("id", user.id)
          .single();
        if (error) throw error;
        if (!isCurrent) return;

        const role = String(data.role ?? "")
          .trim()
          .toLowerCase();
        if (
          role === "talent" ||
          role === "contractor" ||
          role === "equipment_owner"
        ) {
          setWorkerRole(role);
        }
      } catch (error) {
        console.error("Failed to load settings navigation role:", error);
        if (isCurrent) {
          setFeedback({
            title: "Could not load account navigation",
            message:
              error instanceof Error ? error.message : "Please try again.",
          });
        }
      }
    };

    void loadNavigationRole();
    return () => {
      isCurrent = false;
    };
  }, []);

  const savePersonalInformation = async () => {
    if (
      !personalInformation.first_name.trim() ||
      !personalInformation.last_name.trim()
    ) {
      showFeedback("Required fields", "First name and last name are required.");
      return;
    }

    setIsSavingPersonalInformation(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user)
        throw new Error(
          "You must be signed in to update your personal information.",
        );

      const { error } = await supabase
        .from("users_table")
        .update({
          first_name: personalInformation.first_name.trim(),
          middle_name: personalInformation.middle_name.trim() || null,
          last_name: personalInformation.last_name.trim(),
          phone: personalInformation.phone.trim() || null,
          complete_address: personalInformation.complete_address.trim() || null,
        })
        .eq("id", user.id);
      if (error) throw error;
      showFeedback(
        "Information saved",
        "Your personal information has been updated.",
      );
    } catch (error) {
      console.error("Failed to save personal information:", error);
      showFeedback(
        "Could not save personal information",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsSavingPersonalInformation(false);
    }
  };

  const updatePassword = async () => {
    if (password.length < 8) {
      showFeedback(
        "Password too short",
        "Your new password must be at least 8 characters.",
      );
      return;
    }
    if (password !== confirmPassword) {
      showFeedback(
        "Passwords do not match",
        "Enter the same new password in both fields.",
      );
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const { error } = await getSupabaseClient().auth.updateUser({ password });
      if (error) throw error;
      setPassword("");
      setConfirmPassword("");
      showFeedback("Password changed", "Your password has been updated.");
    } catch (error) {
      console.error("Failed to update password:", error);
      showFeedback(
        "Could not change password",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const logOut = async () => {
    setIsLoggingOut(true);
    try {
      const { error } = await getSupabaseClient().auth.signOut();
      if (error) throw error;
      setShowLogoutConfirmation(false);
      router.replace("/login" as never);
    } catch (error) {
      console.error("Failed to log out:", error);
      setShowLogoutConfirmation(false);
      showFeedback(
        "Could not log out",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsLoggingOut(false);
    }
  };

  const verifyAccountPassword = async () => {
    const supabase = getSupabaseClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error("You must be signed in to manage your account.");
    if (!accountPassword) throw new Error("Enter your password to continue.");

    if (user.email) {
      const { error } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: accountPassword,
      });
      if (error) throw new Error("Password is incorrect.");
      return;
    }

    if (user.phone) {
      const { error } = await supabase.auth.signInWithPassword({
        phone: user.phone,
        password: accountPassword,
      });
      if (error) throw new Error("Password is incorrect.");
      return;
    }

    throw new Error("This account has no verified login contact.");
  };

  const deactivateAccount = async () => {
    setIsProcessingAccountAction(true);
    setAccountPasswordError("");
    try {
      const supabase = getSupabaseClient();
      await verifyAccountPassword();
      const { error } = await supabase.rpc("deactivate_current_account");
      if (error) throw error;

      setShowAccountVerification(false);
      setAccountPassword("");
      setAccountPasswordError("");
      await supabase.auth.signOut({ scope: "local" });
      router.replace("/login" as never);
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "Password is incorrect."
      ) {
        setAccountPasswordError(error.message);
        return;
      }
      setAccountPasswordError(
        error instanceof Error
          ? error.message
          : "Could not deactivate account. Please try again.",
      );
    } finally {
      setIsProcessingAccountAction(false);
    }
  };

  const requestAccountDeletion = async () => {
    setIsProcessingAccountAction(true);
    setAccountPasswordError("");
    try {
      const supabase = getSupabaseClient();
      await verifyAccountPassword();
      const { data: scheduledFor, error } = await supabase.rpc(
        "request_account_deletion",
      );
      if (error) throw error;

      setShowAccountDeletionConfirmation(false);
      setAccountPassword("");
      const scheduledDate = new Date(scheduledFor);
      const dateText = Number.isNaN(scheduledDate.getTime())
        ? "30 days from now"
        : scheduledDate.toLocaleDateString();
      await requestAccountPrompt({
        title: "Account deletion scheduled",
        message: `Your account will be deleted on ${dateText}. You will no longer be able to access it, but its records will remain in the database. Sign in before then to cancel the scheduled deletion.`,
        confirmLabel: "OK",
      });
      await logOut();
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "Password is incorrect."
      ) {
        setAccountPasswordError(error.message);
        return;
      }
      console.error("Failed to schedule account deletion:", error);
      setShowAccountDeletionConfirmation(false);
      setAccountPassword("");
      showFeedback(
        "Could not schedule account deletion",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsProcessingAccountAction(false);
    }
  };

  const loadAccountDeactivationBlockers = async () => {
    setIsLoadingAccountBlockers(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user)
        throw new Error("You must be signed in to manage your account.");

      const [
        clientMatchesResult,
        workerMatchesResult,
        renterRentalsResult,
        ownerRentalsResult,
        openPostsResult,
        workerProposalsResult,
      ] = await Promise.all([
        supabase
          .from("job_matches")
          .select("job_match_id", { count: "exact", head: true })
          .eq("client_id", user.id)
          .not("status", "in", "(completed,cancelled,declined)"),
        supabase
          .from("job_matches")
          .select("job_match_id", { count: "exact", head: true })
          .eq("user_id", user.id)
          .not("status", "in", "(completed,cancelled,declined)"),
        supabase
          .from("equipment_rentals")
          .select("rental_id", { count: "exact", head: true })
          .eq("renter_id", user.id)
          .eq("rental_status", "active"),
        supabase
          .from("equipment_rentals")
          .select("rental_id", { count: "exact", head: true })
          .eq("owner_id", user.id)
          .eq("rental_status", "active"),
        supabase
          .from("job_posts")
          .select("job_post_id")
          .eq("client_id", user.id)
          .eq("job_status", "open"),
        supabase
          .from("job_proposals")
          .select("proposal_id", { count: "exact", head: true })
          .eq("proposer_id", user.id)
          .in("status", ["pending", "countered"]),
      ]);

      const results = [
        clientMatchesResult,
        workerMatchesResult,
        renterRentalsResult,
        ownerRentalsResult,
        openPostsResult,
        workerProposalsResult,
      ];
      const firstError = results.find((result) => result.error)?.error;
      if (firstError) throw firstError;

      const openPostIds = (openPostsResult.data ?? []).map(
        (post) => post.job_post_id,
      );
      let clientProposalCount = 0;
      if (openPostIds.length > 0) {
        const { count, error } = await supabase
          .from("job_proposals")
          .select("proposal_id", { count: "exact", head: true })
          .in("job_post_id", openPostIds)
          .in("status", ["pending", "countered"]);
        if (error) throw error;
        clientProposalCount = count ?? 0;
      }

      const blockers: string[] = [];
      if (
        (clientMatchesResult.count ?? 0) + (workerMatchesResult.count ?? 0) >
        0
      ) {
        blockers.push(
          "Active job matches must be completed or cancelled first.",
        );
      }
      if (
        (renterRentalsResult.count ?? 0) + (ownerRentalsResult.count ?? 0) >
        0
      ) {
        blockers.push(
          "Active equipment rentals must be returned or completed first.",
        );
      }
      if ((workerProposalsResult.count ?? 0) + clientProposalCount > 0) {
        blockers.push("Jobs with active proposals must be resolved first.");
      }
      setDeactivationBlockers(blockers);
    } catch (error) {
      console.error("Failed to load account deactivation blockers:", error);
      showFeedback(
        "Could not check account status",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsLoadingAccountBlockers(false);
    }
  };

  const openOption = (option: SettingsOption) => {
    if (option === "Log Out") {
      setShowLogoutConfirmation(true);
      return;
    }
    setSelectedArchivedAssignment(null);
    setActiveOption(option);
    if (option === "Personal Information") {
      void loadPersonalInformation();
    } else if (option === "Archives") {
      void loadArchivedAssignments();
    } else if (option === "Account Management") {
      void loadAccountDeactivationBlockers();
    }
  };

  const removeArchiveItem = async () => {
    if (!archiveItemToRemove) return;
    setIsRemovingArchive(true);
    try {
      const supabase = getSupabaseClient();
      let error: { message: string } | null = null;
      if (archiveItemToRemove.kind === "assignment") {
        const result = await supabase.rpc("hide_archived_job_assignment", {
          p_assignment_id: archiveItemToRemove.assignment_id,
          p_archived_from:
            archiveItemToRemove.archived_from === "My Jobs"
              ? "worker"
              : "client",
        });
        error = result.error;
      } else if (archiveItemToRemove.kind === "job_post") {
        const result = await supabase.rpc("hide_archived_job_post", {
          p_job_post_id: archiveItemToRemove.job_post_id,
        });
        error = result.error;
      } else {
        const result = await supabase.rpc("hide_archived_job_proposal", {
          p_proposal_id: archiveItemToRemove.proposal_id,
        });
        error = result.error;
      }
      if (error) throw error;

      const removedKey = getArchivedItemKey(archiveItemToRemove);
      setArchivedAssignments((current) =>
        current.filter((item) => getArchivedItemKey(item) !== removedKey),
      );
      if (
        selectedArchivedAssignment &&
        getArchivedItemKey(selectedArchivedAssignment) === removedKey
      ) {
        setSelectedArchivedAssignment(null);
      }
      setArchiveItemToRemove(null);
    } catch (error) {
      console.error("Failed to hide archived item:", error);
      showFeedback(
        "Could not remove archive",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsRemovingArchive(false);
    }
  };

  const renderOptionContent = (): ReactNode => {
    if (activeOption === "Archives") {
      if (isLoadingArchives) {
        return <ActivityIndicator color={SLATE} style={styles.loading} />;
      }

      if (selectedArchivedAssignment) {
        const assignment = selectedArchivedAssignment;
        if (assignment.kind === "job_post") {
          return (
            <View style={styles.archiveDetails}>
              <ArchivedDetail label="Type" value="Job post" styles={styles} />
              <ArchivedDetail
                label="Status"
                value={assignment.job_status ?? "Not available"}
                styles={styles}
              />
              <ArchivedDetail
                label="Service type"
                value={assignment.service_type || "Not provided"}
                styles={styles}
              />
              <ArchivedDetail
                label="Trades"
                value={
                  assignment.job_trades?.filter(Boolean).join(", ") ||
                  "Not provided"
                }
                styles={styles}
              />
              <ArchivedDetail
                label="Address"
                value={assignment.job_address || "Not provided"}
                styles={styles}
              />
              <ArchivedDetail
                label="Hiring for"
                value={assignment.hiring_option || "Not provided"}
                styles={styles}
              />
              <ArchivedDetail
                label="Posted"
                value={formatArchiveDate(assignment.created_at ?? "")}
                styles={styles}
              />
              <ArchivedDetail
                label="Archived"
                value={formatArchiveDate(assignment.archived_at)}
                styles={styles}
              />
            </View>
          );
        }
        if (assignment.kind === "proposal") {
          const priceType =
            (
              {
                per_day: "per day",
                per_week: "per week",
                per_month: "per month",
                per_milestone: "per milestone",
                per_project: "per project",
                per_task: "per task",
              } as Record<string, string>
            )[assignment.price_type] ?? assignment.price_type;
          return (
            <View style={styles.archiveDetails}>
              <ArchivedDetail
                label="Type"
                value="Declined proposal"
                styles={styles}
              />
              <ArchivedDetail
                label="Job post"
                value={assignment.job_title || "Not available"}
                styles={styles}
              />
              <ArchivedDetail
                label="Proposal title"
                value={assignment.proposal_title}
                styles={styles}
              />
              <ArchivedDetail
                label="Description"
                value={assignment.proposal_description}
                styles={styles}
              />
              <ArchivedDetail
                label="Proposed price"
                value={`₱${Number(assignment.proposed_price).toLocaleString(
                  "en-PH",
                  {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  },
                )} ${priceType}`}
                styles={styles}
              />
              <ArchivedDetail
                label="Sent"
                value={formatArchiveDate(assignment.created_at)}
                styles={styles}
              />
              <ArchivedDetail
                label="Archived"
                value={formatArchiveDate(assignment.archived_at)}
                styles={styles}
              />
            </View>
          );
        }
        const trades = assignment.job_trades?.filter(Boolean).join(", ");
        const priceType =
          (
            {
              per_day: "per day",
              per_week: "per week",
              per_month: "per month",
              per_milestone: "per milestone",
              per_project: "per project",
              per_task: "per task",
            } as Record<string, string>
          )[assignment.price_type] ?? assignment.price_type;

        return (
          <View style={styles.archiveDetails}>
            <ArchivedDetail
              label="Archive type"
              value={`${assignment.archived_from} / job post`}
              styles={styles}
            />
            <ArchivedDetail
              label="Status"
              value={assignment.status}
              styles={styles}
            />
            <ArchivedDetail
              label="Service type"
              value={assignment.service_type}
              styles={styles}
            />
            <ArchivedDetail
              label="Trades"
              value={trades || "Not provided"}
              styles={styles}
            />
            <ArchivedDetail
              label="Address"
              value={assignment.job_address || "Not provided"}
              styles={styles}
            />
            <ArchivedDetail
              label="Preferred start"
              value={assignment.preferred_start_time || "Not provided"}
              styles={styles}
            />
            <ArchivedDetail
              label="Agreed price"
              value={`₱${Number(assignment.agreed_price).toLocaleString(
                "en-PH",
                {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                },
              )} ${priceType}`}
              styles={styles}
            />
            <ArchivedDetail
              label="Job created"
              value={formatArchiveDate(assignment.created_at)}
              styles={styles}
            />
            <ArchivedDetail
              label="Archived"
              value={formatArchiveDate(assignment.archived_at)}
              styles={styles}
            />
          </View>
        );
      }

      if (archivedAssignments.length === 0) {
        return (
          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>No archived items</Text>
            <Text style={styles.infoDescription}>
              Archived job posts, matches, and declined proposals will appear
              here.
            </Text>
          </View>
        );
      }

      return (
        <View style={styles.archiveList}>
          <Text style={styles.infoDescription}>
            Select an archived item to view its saved information.
          </Text>
          {archivedAssignments.map((assignment) => (
            <View
              key={getArchivedItemKey(assignment)}
              style={styles.archiveItem}
            >
              <TouchableOpacity
                style={styles.archiveItemContent}
                activeOpacity={0.8}
                accessibilityRole="button"
                onPress={() => setSelectedArchivedAssignment(assignment)}
              >
                <Text style={styles.archiveItemTitle}>
                  {assignment.kind === "proposal"
                    ? assignment.job_title || assignment.proposal_title
                    : assignment.job_title || "Untitled job"}
                </Text>
                <Text style={styles.archiveItemMeta}>
                  {assignment.kind === "assignment"
                    ? assignment.archived_from
                    : assignment.kind === "job_post"
                      ? "Job post"
                      : "Declined proposal"}
                  {" · Archived "}
                  {formatArchiveDate(assignment.archived_at)}
                </Text>
                <Text style={styles.archiveItemMeta}>
                  {assignment.kind === "assignment"
                    ? `${assignment.status} · ₱${Number(
                        assignment.agreed_price,
                      ).toLocaleString("en-PH", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}`
                    : assignment.kind === "job_post"
                      ? (assignment.job_status ?? "Status unavailable")
                      : `${assignment.status} · ₱${Number(
                          assignment.proposed_price,
                        ).toLocaleString("en-PH", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.archiveDeleteButton}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Hide this item from Archives"
                onPress={() => setArchiveItemToRemove(assignment)}
              >
                <Trash2 size={16} color="#9B7777" />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      );
    }

    if (activeOption === "Personal Information") {
      if (isLoadingPersonalInformation) {
        return <ActivityIndicator color={SLATE} style={styles.loading} />;
      }

      return (
        <View style={styles.form}>
          <SettingsField
            label="First name"
            value={personalInformation.first_name}
            styles={styles}
            editable={false}
          />
          <SettingsField
            label="Middle name"
            value={personalInformation.middle_name}
            styles={styles}
            editable={false}
          />
          <SettingsField
            label="Last name"
            value={personalInformation.last_name}
            styles={styles}
            editable={false}
          />
          <SettingsField
            label="Phone"
            value={personalInformation.phone}
            keyboardType="phone-pad"
            styles={styles}
            editable={false}
          />
          <SettingsField
            label="Address"
            value={personalInformation.complete_address}
            onChangeText={(value) =>
              setPersonalInformation((current) => ({
                ...current,
                complete_address: value,
              }))
            }
            multiline
            styles={styles}
          />
          <TouchableOpacity
            style={[
              styles.primaryButton,
              isSavingPersonalInformation && styles.disabledButton,
            ]}
            onPress={savePersonalInformation}
            disabled={isSavingPersonalInformation}
            activeOpacity={0.85}
          >
            {isSavingPersonalInformation ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>Save information</Text>
            )}
          </TouchableOpacity>
        </View>
      );
    }

    if (activeOption === "Linked Bank Accounts") {
      return (
        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>No linked bank accounts</Text>
          <Text style={styles.infoDescription}>
            Bank-account linking is not configured yet. This screen does not
            collect or store financial account details.
          </Text>
        </View>
      );
    }

    if (activeOption === "Change Password") {
      return (
        <View style={styles.form}>
          <Text style={styles.helperText}>
            Choose a password with at least 8 characters.
          </Text>
          <SettingsField
            label="New password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            styles={styles}
          />
          <SettingsField
            label="Confirm new password"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry
            styles={styles}
          />
          <TouchableOpacity
            style={[
              styles.primaryButton,
              isUpdatingPassword && styles.disabledButton,
            ]}
            onPress={updatePassword}
            disabled={isUpdatingPassword}
            activeOpacity={0.85}
          >
            {isUpdatingPassword ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>Update password</Text>
            )}
          </TouchableOpacity>
        </View>
      );
    }

    if (activeOption === "Account Management") {
      return (
        <View style={styles.accountManagement}>
          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Account Management</Text>
            <Text style={styles.infoDescription}>
              Deactivate your account to pause it, or schedule account deletion
              after 30 days. Log in within 30 days to cancel. Once archived, you
              can no longer access your account, but its records remain in the
              database. Both actions are unavailable while you have active jobs,
              rentals, or proposals.
            </Text>
          </View>
          {isLoadingAccountBlockers ? (
            <ActivityIndicator color={SLATE} style={styles.accountLoading} />
          ) : deactivationBlockers.length > 0 ? (
            <View style={styles.accountBlockers}>
              <Text style={styles.accountBlockerTitle}>
                Deactivation and deletion are unavailable:
              </Text>
              {deactivationBlockers.map((blocker) => (
                <Text key={blocker} style={styles.accountBlockerText}>
                  - {blocker}
                </Text>
              ))}
            </View>
          ) : null}
          <TouchableOpacity
            style={[
              styles.secondaryButton,
              (isLoadingAccountBlockers || deactivationBlockers.length > 0) &&
                styles.disabledButton,
            ]}
            onPress={() => setShowAccountVerification(true)}
            disabled={
              isProcessingAccountAction ||
              isLoadingAccountBlockers ||
              deactivationBlockers.length > 0
            }
            activeOpacity={0.85}
          >
            <Text style={styles.secondaryButtonText}>Account Deactivation</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.accountDeletionButton,
              (isLoadingAccountBlockers || deactivationBlockers.length > 0) &&
                styles.accountDeletionButtonDisabled,
            ]}
            onPress={() => setShowAccountDeletionConfirmation(true)}
            disabled={
              isProcessingAccountAction ||
              isLoadingAccountBlockers ||
              deactivationBlockers.length > 0
            }
            activeOpacity={0.85}
          >
            <Text
              style={[
                styles.accountDeletionButtonText,
                (isLoadingAccountBlockers || deactivationBlockers.length > 0) &&
                  styles.accountDeletionButtonTextDisabled,
              ]}
            >
              Account Deletion
            </Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (activeOption === "Terms & Policies") {
      return (
        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>Terms & Policies</Text>
          <Text style={styles.infoDescription}>
            Terms of Service and Privacy Policy are not configured yet.
          </Text>
        </View>
      );
    }

    return (
      <View style={styles.infoCard}>
        <Text style={styles.infoTitle}>Contact Us</Text>
        <Text style={styles.infoDescription}>
          Support contact details are not configured yet.
        </Text>
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      <AppHeader />
      <KeyboardAvoidingView
        style={styles.keyboardContent}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <TouchableOpacity
            style={styles.backButton}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => {
              if (selectedArchivedAssignment) {
                setSelectedArchivedAssignment(null);
              } else if (activeOption) {
                setActiveOption(null);
              } else {
                router.back();
              }
            }}
          >
            <ArrowLeft size={18} color={TEXT_DARK} />
          </TouchableOpacity>
          {activeOption ? (
            <View style={styles.detailContent}>
              <Text style={styles.title}>
                {selectedArchivedAssignment?.job_title ?? activeOption}
              </Text>
              {renderOptionContent()}
            </View>
          ) : (
            <View style={styles.options}>
              {SETTINGS_OPTIONS.map((option) => (
                <TouchableOpacity
                  key={option}
                  style={[
                    styles.optionButton,
                    option === "Log Out" && styles.logoutButton,
                  ]}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  onPress={() => openOption(option)}
                  disabled={isLoggingOut}
                >
                  {option === "Log Out" && isLoggingOut ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.optionText}>{option}</Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <BottomNav workerRole={workerRole} />

      <Modal
        visible={archiveItemToRemove !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isRemovingArchive) setArchiveItemToRemove(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={[styles.modalTitle, styles.archiveRemoveTitle]}>
              Delete from Archives?
            </Text>
            <Text style={[styles.modalMessage, styles.archiveRemoveMessage]}>
              This is irreversible. The original record remains saved for
              reference.
            </Text>
            <View style={styles.archiveRemoveActions}>
              <TouchableOpacity
                style={[
                  styles.archiveRemoveActionButton,
                  styles.archiveRemoveConfirmButton,
                  isRemovingArchive && styles.disabledButton,
                ]}
                onPress={() => void removeArchiveItem()}
                disabled={isRemovingArchive || archiveItemToRemove === null}
              >
                {isRemovingArchive ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.archiveRemoveConfirmText}>
                    Delete Permanently
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.archiveRemoveActionButton}
                onPress={() => setArchiveItemToRemove(null)}
                disabled={isRemovingArchive}
              >
                <Text style={styles.archiveRemoveCancelText}>
                  Keep in Archives
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showLogoutConfirmation}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isLoggingOut) setShowLogoutConfirmation(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Log out?</Text>
            <Text style={styles.modalMessage}>
              You will need to sign in again to use GAWA.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => setShowLogoutConfirmation(false)}
                disabled={isLoggingOut}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalConfirmButton,
                  isLoggingOut && styles.disabledButton,
                ]}
                onPress={() => void logOut()}
                disabled={isLoggingOut}
              >
                {isLoggingOut ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmText}>Log Out</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showAccountVerification}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isProcessingAccountAction) {
            setShowAccountVerification(false);
            setAccountPassword("");
            setAccountPasswordError("");
          }
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Verify deactivation</Text>
            <Text style={styles.modalMessage}>
              Enter your account password to deactivate your account. You will
              be signed out after deactivation.
            </Text>
            <TextInput
              style={styles.input}
              value={accountPassword}
              onChangeText={(value) => {
                setAccountPassword(value);
                setAccountPasswordError("");
              }}
              placeholder="Password"
              placeholderTextColor="#9A9EAA"
              secureTextEntry
              autoCapitalize="none"
              editable={!isProcessingAccountAction}
            />
            {accountPasswordError ? (
              <Text style={styles.accountPasswordError}>
                {accountPasswordError}
              </Text>
            ) : null}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => {
                  setShowAccountVerification(false);
                  setAccountPassword("");
                  setAccountPasswordError("");
                }}
                disabled={isProcessingAccountAction}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalConfirmButton,
                  (!accountPassword || isProcessingAccountAction) &&
                    styles.disabledButton,
                ]}
                onPress={() => void deactivateAccount()}
                disabled={isProcessingAccountAction || !accountPassword}
              >
                {isProcessingAccountAction ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmText}>Deactivate</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showAccountDeletionConfirmation}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isProcessingAccountAction) {
            setShowAccountDeletionConfirmation(false);
            setAccountPassword("");
            setAccountPasswordError("");
          }
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Schedule account deletion?</Text>
            <Text style={styles.modalMessage}>
              Your account will be deleted after 30 days. You will no longer be
              able to access it, but your records will remain in the database.
              Sign in before the deadline to cancel deletion.
            </Text>
            <TextInput
              style={styles.input}
              value={accountPassword}
              onChangeText={(value) => {
                setAccountPassword(value);
                setAccountPasswordError("");
              }}
              placeholder="Password"
              placeholderTextColor="#9A9EAA"
              secureTextEntry
              autoCapitalize="none"
              editable={!isProcessingAccountAction}
            />
            {accountPasswordError ? (
              <Text style={styles.accountPasswordError}>
                {accountPasswordError}
              </Text>
            ) : null}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => {
                  setShowAccountDeletionConfirmation(false);
                  setAccountPassword("");
                  setAccountPasswordError("");
                }}
                disabled={isProcessingAccountAction}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalConfirmButton,
                  (!accountPassword || isProcessingAccountAction) &&
                    styles.disabledButton,
                ]}
                onPress={() => void requestAccountDeletion()}
                disabled={isProcessingAccountAction || !accountPassword}
              >
                {isProcessingAccountAction ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmText}>Schedule</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={feedback !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setFeedback(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{feedback?.title}</Text>
            <Text style={styles.modalMessage}>{feedback?.message}</Text>
            <TouchableOpacity
              style={styles.primaryButton}
              onPress={() => setFeedback(null)}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryButtonText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

type SettingsStyles = ReturnType<typeof createStyles>;

function getArchivedItemKey(item: ArchivedItem): string {
  if (item.kind === "assignment") {
    return `${item.kind}-${item.assignment_id}-${item.archived_from}`;
  }
  return item.kind === "job_post"
    ? `${item.kind}-${item.job_post_id}`
    : `${item.kind}-${item.proposal_id}`;
}

function formatArchiveDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not available"
    : date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
}

function ArchivedDetail({
  label,
  value,
  styles,
}: {
  label: string;
  value: string;
  styles: SettingsStyles;
}) {
  return (
    <View style={styles.archiveDetailRow}>
      <Text style={styles.archiveDetailLabel}>{label}</Text>
      <Text style={styles.archiveDetailValue}>{value}</Text>
    </View>
  );
}

function SettingsField({
  label,
  value,
  onChangeText,
  styles,
  editable = true,
  ...inputProps
}: {
  label: string;
  value: string;
  onChangeText?: (value: string) => void;
  styles: SettingsStyles;
  editable?: boolean;
} & Pick<
  import("react-native").TextInputProps,
  "keyboardType" | "multiline" | "secureTextEntry"
>) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={[
          styles.input,
          inputProps.multiline && styles.multilineInput,
          !editable && styles.readOnlyInput,
        ]}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        placeholder={label}
        placeholderTextColor="#9A9EAA"
        autoCapitalize={inputProps.secureTextEntry ? "none" : "words"}
        {...inputProps}
      />
    </View>
  );
}

function createStyles(scale: number) {
  const horizontalPadding = Math.round(32 * scale);
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: "#FFFFFF",
    },
    keyboardContent: {
      flex: 1,
    },
    content: {
      flexGrow: 1,
      paddingHorizontal: horizontalPadding,
      paddingTop: Math.round(18 * scale),
      paddingBottom: Math.round(32 * scale),
    },
    backButton: {
      width: Math.round(40 * scale),
      height: Math.round(40 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(20 * scale),
      backgroundColor: "#FFFFFF",
    },
    options: {
      flex: 1,
      justifyContent: "center",
      gap: Math.round(25 * scale),
      paddingVertical: Math.round(24 * scale),
    },
    optionButton: {
      minHeight: Math.round(52 * scale),
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: Math.round(12 * scale),
      borderRadius: Math.round(9 * scale),
      backgroundColor: SLATE,
    },
    logoutButton: {
      marginTop: Math.round(2 * scale),
    },
    optionText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
      textAlign: "center",
    },
    detailContent: {
      marginTop: Math.round(26 * scale),
    },
    title: {
      color: TEXT_DARK,
      fontSize: Math.round(21 * scale),
      fontWeight: "700",
      marginBottom: Math.round(18 * scale),
    },
    form: {
      gap: Math.round(14 * scale),
    },
    field: {
      gap: Math.round(6 * scale),
    },
    fieldLabel: {
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },
    input: {
      minHeight: Math.round(46 * scale),
      paddingHorizontal: Math.round(12 * scale),
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(8 * scale),
      color: TEXT_DARK,
      fontSize: Math.round(14 * scale),
    },
    readOnlyInput: {
      color: TEXT_MUTED,
      backgroundColor: "#F5F6F8",
    },
    multilineInput: {
      minHeight: Math.round(88 * scale),
      paddingTop: Math.round(12 * scale),
      textAlignVertical: "top",
    },
    helperText: {
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      lineHeight: Math.round(19 * scale),
    },
    primaryButton: {
      minHeight: Math.round(46 * scale),
      alignItems: "center",
      justifyContent: "center",
      marginTop: Math.round(4 * scale),
      borderRadius: Math.round(8 * scale),
      backgroundColor: ORANGE,
    },
    primaryButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
    },
    secondaryButton: {
      minHeight: Math.round(44 * scale),
      alignItems: "center",
      justifyContent: "center",
      marginTop: Math.round(16 * scale),
      borderWidth: 1,
      borderColor: SLATE,
      borderRadius: Math.round(8 * scale),
    },
    secondaryButtonText: {
      color: SLATE,
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },
    accountManagement: {
      gap: Math.round(14 * scale),
    },
    accountLoading: {
      marginVertical: Math.round(6 * scale),
    },
    accountBlockers: {
      gap: Math.round(5 * scale),
      padding: Math.round(12 * scale),
      borderRadius: Math.round(8 * scale),
      backgroundColor: "#FFF4F2",
    },
    accountBlockerTitle: {
      color: "#B42318",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },
    accountBlockerText: {
      color: "#B42318",
      fontSize: Math.round(12 * scale),
      lineHeight: Math.round(18 * scale),
    },
    accountDeletionButton: {
      minHeight: Math.round(44 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#B42318",
      borderRadius: Math.round(8 * scale),
    },
    accountDeletionButtonText: {
      color: "#B42318",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },
    accountDeletionButtonTextDisabled: {
      color: TEXT_MUTED,
    },
    accountDeletionButtonDisabled: {
      borderColor: "#D8DBE3",
      backgroundColor: "#F5F6F8",
    },
    disabledButton: {
      opacity: 0.65,
    },
    infoCard: {
      padding: Math.round(16 * scale),
      borderRadius: Math.round(12 * scale),
      backgroundColor: "#F5F6F8",
    },
    infoTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(15 * scale),
      fontWeight: "700",
    },
    infoDescription: {
      marginTop: Math.round(8 * scale),
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      lineHeight: Math.round(19 * scale),
    },
    archiveList: {
      gap: Math.round(12 * scale),
    },
    archiveItem: {
      position: "relative",
      padding: Math.round(10 * scale),
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(10 * scale),
      backgroundColor: "#FFFFFF",
    },
    archiveItemContent: {
      paddingTop: Math.round(4 * scale),
      paddingRight: Math.round(42 * scale),
      paddingBottom: Math.round(4 * scale),
      paddingLeft: Math.round(4 * scale),
    },
    archiveDeleteButton: {
      position: "absolute",
      top: Math.round(10 * scale),
      right: Math.round(10 * scale),
      width: Math.round(34 * scale),
      height: Math.round(34 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderRadius: Math.round(7 * scale),
      backgroundColor: "#F8F5F5",
    },
    archiveRemoveActions: {
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: Math.round(10 * scale),
      marginTop: Math.round(8 * scale),
    },
    archiveRemoveTitle: {
      textAlign: "center",
    },
    archiveRemoveMessage: {
      textAlign: "center",
    },
    archiveRemoveActionButton: {
      width: "100%",
      minHeight: Math.round(46 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(8 * scale),
    },
    archiveRemoveConfirmButton: {
      borderWidth: 0,
      backgroundColor: "#B06D6D",
    },
    archiveRemoveCancelText: {
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },
    archiveRemoveConfirmText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },
    archiveItemTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(15 * scale),
      fontWeight: "700",
    },
    archiveItemMeta: {
      marginTop: Math.round(6 * scale),
      color: TEXT_MUTED,
      fontSize: Math.round(12 * scale),
      lineHeight: Math.round(17 * scale),
      textTransform: "capitalize",
    },
    archiveDetails: {
      gap: Math.round(12 * scale),
    },
    archiveDetailRow: {
      padding: Math.round(12 * scale),
      borderRadius: Math.round(8 * scale),
      backgroundColor: "#F5F6F8",
    },
    archiveDetailLabel: {
      color: TEXT_MUTED,
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
    },
    archiveDetailValue: {
      marginTop: Math.round(4 * scale),
      color: TEXT_DARK,
      fontSize: Math.round(14 * scale),
      lineHeight: Math.round(20 * scale),
    },
    loading: {
      marginTop: Math.round(36 * scale),
    },
    modalOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: horizontalPadding,
      backgroundColor: "rgba(0, 0, 0, 0.5)",
    },
    modalCard: {
      width: "100%",
      maxWidth: 380,
      padding: Math.round(22 * scale),
      borderRadius: Math.round(14 * scale),
      backgroundColor: "#FFFFFF",
    },
    modalTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(17 * scale),
      fontWeight: "700",
    },
    modalMessage: {
      marginTop: Math.round(10 * scale),
      marginBottom: Math.round(14 * scale),
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      lineHeight: Math.round(19 * scale),
    },
    accountPasswordError: {
      marginTop: Math.round(6 * scale),
      color: "#B42318",
      fontSize: Math.round(12 * scale),
    },
    modalActions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      gap: Math.round(10 * scale),
      marginTop: Math.round(8 * scale),
    },
    modalCancelButton: {
      minWidth: Math.round(88 * scale),
      minHeight: Math.round(42 * scale),
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: Math.round(14 * scale),
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(8 * scale),
    },
    modalCancelText: {
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },
    modalConfirmButton: {
      minWidth: Math.round(88 * scale),
      minHeight: Math.round(42 * scale),
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: Math.round(14 * scale),
      borderRadius: Math.round(8 * scale),
      backgroundColor: "#B42318",
    },
    modalConfirmText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },
  });
}
