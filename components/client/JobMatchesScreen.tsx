import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { router, useFocusEffect } from "expo-router";
import { ArrowLeft, Check, ImagePlus, Star, Trash2 } from "lucide-react-native";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import { notifyInteraction } from "../../lib/notifications";
import { getSupabaseClient } from "../../lib/supabase";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { ReportIssueButton } from "../ReportIssue";

type Match = {
  assignment_id: string;
  proposal_id: string;
  job_post_id: string;
  worker_id: string;
  job_title: string;
  profile_image_url: string | null;
  agreed_price: number | string;
  price_type: string;
  status: "active" | "completed" | "cancelled";
  check_in_at: string | null;
  client_check_in_confirmed_at: string | null;
  payment_requested_at: string | null;
  payment_request_images_url: string[] | null;
  payment_sent_at: string | null;
  proposal_milestones: string[] | null;
  payment_method: string[] | null;
  hiring_option: "talent" | "contractor" | null;
  worker_name: string;
  created_at: string;
  has_rated_worker: boolean;
  payment_requests: PaymentRequest[];
};
type PaymentRequest = {
  assignment_id: string;
  request_id: string;
  milestone_index: number | null;
  amount: number | string;
  status: "requested" | "sent" | "confirmed";
  payment_sent_at: string | null;
  payment_confirmed_at: string | null;
  payment_method_used: string | null;
  payment_request_images_url: string[] | null;
};

function formatPriceType(priceType: string | undefined): string {
  return (
    (
      {
        per_day: "Day",
        per_week: "Week",
        per_month: "Month",
        per_milestone: "Milestone",
        per_project: "Project",
        per_task: "Task",
      } as Record<string, string>
    )[priceType ?? ""] ?? "Task"
  );
}

export default function JobMatchesScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [matches, setMatches] = useState<Match[]>([]);
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const [previewCompletionImage, setPreviewCompletionImage] = useState<
    string | null
  >(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRemovingMatch, setIsRemovingMatch] =
    useState(false);
  const [matchToArchive, setMatchToArchive] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState<string | null>(null);
  const [checkInConfirmationId, setCheckInConfirmationId] = useState<
    string | null
  >(null);
  const [isCancelling, setIsCancelling] = useState<string | null>(null);
  const [isPaymentModalVisible, setIsPaymentModalVisible] = useState(false);
  const [paymentMatch, setPaymentMatch] = useState<Match | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState("Cash");
  const [isSendingPayment, setIsSendingPayment] = useState(false);
  const [isPaymentSentModalVisible, setIsPaymentSentModalVisible] =
    useState(false);
  const [paymentSentRole, setPaymentSentRole] = useState<
    "talent" | "contractor"
  >("talent");
  const [isRatingModalVisible, setIsRatingModalVisible] = useState(false);
  const [talentRating, setTalentRating] = useState(0);
  const [ratingMessage, setRatingMessage] = useState("");
  const [ratingImages, setRatingImages] = useState<string[]>([]);
  const [isRatingSubmitting, setIsRatingSubmitting] = useState(false);
  const [feedbackModal, setFeedbackModal] = useState<{
    title: string;
    message: string;
    showIllustration?: boolean;
    illustration?: "all" | "worker";
    accent?: "orange";
  } | null>(null);

  const loadMatches = useCallback(async () => {
    setIsLoading(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setMatches([]);
        return;
      }

      const { data, error } = await supabase
        .from("job_assignments")
        .select(
          "assignment_id, proposal_id, job_post_id, worker_id, job_title, agreed_price, price_type, status, check_in_at, client_check_in_confirmed_at, payment_requested_at, payment_request_images_url, payment_sent_at, created_at",
        )
        .eq("client_id", user.id)
        .is("client_hidden_at", null)
        .order("created_at", { ascending: false });
      if (error) throw error;
      const rows = (data ?? []) as Omit<
        Match,
        | "worker_name"
        | "has_rated_worker"
        | "proposal_milestones"
        | "payment_requests"
      >[];
      const { data: paymentRequests, error: paymentRequestsError } = rows.length
        ? await supabase
            .from("job_payment_requests")
            .select(
              "request_id, assignment_id, milestone_index, amount, status, payment_sent_at, payment_confirmed_at, payment_method_used, payment_request_images_url",
            )
            .in(
              "assignment_id",
              rows.map((row) => row.assignment_id),
            )
        : { data: [], error: null };
      if (paymentRequestsError) throw paymentRequestsError;
      const workerIds = Array.from(new Set(rows.map((row) => row.worker_id)));
      const jobPostIds = Array.from(
        new Set(rows.map((row) => row.job_post_id)),
      );
      const proposalIds = rows.map((row) => row.proposal_id);
      const { data: workers, error: workersError } = workerIds.length
        ? await supabase
            .from("users_table")
            .select("id, first_name, last_name, profile_image_url")
            .in("id", workerIds)
        : { data: [], error: null };
      if (workersError) throw workersError;
      const { data: jobPosts, error: jobPostsError } = jobPostIds.length
        ? await supabase
            .from("job_posts")
            .select("job_post_id, payment_method, hiring_option")
            .in("job_post_id", jobPostIds)
        : { data: [], error: null };
      if (jobPostsError) throw jobPostsError;
      const { data: proposals, error: proposalsError } = proposalIds.length
        ? await supabase
            .from("job_proposals")
            .select("proposal_id, proposal_milestones")
            .in("proposal_id", proposalIds)
        : { data: [], error: null };
      if (proposalsError) throw proposalsError;
      const proposalMilestones = new Map(
        (proposals ?? []).map((proposal) => [
          proposal.proposal_id,
          Array.isArray(proposal.proposal_milestones)
            ? proposal.proposal_milestones.filter(
                (milestone): milestone is string =>
                  typeof milestone === "string",
              )
            : null,
        ]),
      );
      const paymentMethods = new Map(
        (jobPosts ?? []).map((post) => [
          post.job_post_id,
          post.payment_method ?? [],
        ]),
      );
      const hiringOptions = new Map(
        (jobPosts ?? []).map((post) => [
          post.job_post_id,
          post.hiring_option as "talent" | "contractor" | null,
        ]),
      );
      const names = new Map(
        (workers ?? []).map((worker) => [
          worker.id,
          [worker.first_name, worker.last_name].filter(Boolean).join(" ") ||
            "Worker",
        ]),
      );
      const profileRows = new Map(
        (workers ?? []).map((worker) => [
          worker.id,
          worker.profile_image_url ?? null,
        ]),
      );
      const assignmentIds = rows.map((row) => row.assignment_id);
      let ratedAssignmentIds = new Set<string>();
      if (assignmentIds.length > 0) {
        const { data: reviews, error: reviewsError } = await supabase
          .from("reviews")
          .select("assignment_id")
          .eq("reviewer_id", user.id)
          .in("assignment_id", assignmentIds);
        if (reviewsError?.message.toLowerCase().includes("assignment_id")) {
          console.warn(
            "Job review tracking is unavailable. Apply supabase/migrations/20261110000001_track_job_assignment_reviews.sql to check ratings per job.",
          );
        } else {
          if (reviewsError) throw reviewsError;
          ratedAssignmentIds = new Set(
            (reviews ?? []).map((review) => review.assignment_id),
          );
        }
      }
      const loadedMatches = rows.map((row) => ({
        ...row,
        payment_method: paymentMethods.get(row.job_post_id) ?? [],
        hiring_option: hiringOptions.get(row.job_post_id) ?? null,
        worker_name: names.get(row.worker_id) ?? "Worker",
        profile_image_url: profileRows.get(row.worker_id) ?? null,
        proposal_milestones: proposalMilestones.get(row.proposal_id) ?? null,
        has_rated_worker: ratedAssignmentIds.has(row.assignment_id),
        payment_requests: (paymentRequests ?? []).filter(
          (request) => request.assignment_id === row.assignment_id,
        ) as PaymentRequest[],
      }));
      setMatches(
        loadedMatches.sort((first, second) => {
          const statusRank = (value: Match["status"]) =>
            value === "active" ? 0 : value === "completed" ? 2 : 1;
          return statusRank(first.status) - statusRank(second.status);
        }),
      );
      setSelectedMatch((current) =>
        current
          ? (loadedMatches.find(
              (match) => match.assignment_id === current.assignment_id,
            ) ?? current)
          : current,
      );
    } catch (error) {
      console.error("Failed to load job matches:", error);
      setMatches([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadMatches();
    }, [loadMatches]),
  );
  useAutoRefresh(loadMatches);

  const confirmCheckIn = async (assignmentId: string) => {
    setCheckInConfirmationId(assignmentId);
  };

  const completeCheckInConfirmation = async (assignmentId: string) => {
    setIsConfirming(assignmentId);
    try {
      const { error } = await getSupabaseClient().rpc(
        "confirm_worker_check_in",
        { p_assignment_id: assignmentId },
      );
      if (error) throw error;
      await notifyInteraction({
        entity: "job_assignment",
        entityId: assignmentId,
        event: "client_confirmed_check_in",
      });
      setMatches((current) =>
        current.map((match) =>
          match.assignment_id === assignmentId
            ? {
                ...match,
                client_check_in_confirmed_at: new Date().toISOString(),
              }
            : match,
        ),
      );
      setSelectedMatch((match) =>
        match?.assignment_id === assignmentId
          ? { ...match, client_check_in_confirmed_at: new Date().toISOString() }
          : match,
      );
      setFeedbackModal({
        title: "Check-in confirmed",
        message: "The worker can now request payment after completing the job.",
        accent: "orange",
      });
    } catch (error) {
      console.error("Failed to confirm worker check-in:", error);
      setFeedbackModal({
        title: "Could not confirm check-in",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsConfirming(null);
    }
  };

  const cancelJobMatch = (assignmentId: string) => {
    Alert.alert(
      "Cancel job match",
      "Are you sure you want to cancel this job match?",
      [
        { text: "Keep job", style: "cancel" },
        {
          text: "Cancel job match",
          style: "destructive",
          onPress: () => {
            void completeJobMatchCancellation(assignmentId);
          },
        },
      ],
    );
  };

  const completeJobMatchCancellation = async (assignmentId: string) => {
    setIsCancelling(assignmentId);
    try {
      const { error } = await getSupabaseClient().rpc("cancel_job_match", {
        p_assignment_id: assignmentId,
      });
      if (error) throw error;
      await notifyInteraction({
        entity: "job_assignment",
        entityId: assignmentId,
        event: "client_cancelled_job",
      });
      setMatches((current) =>
        current.map((match) =>
          match.assignment_id === assignmentId
            ? { ...match, status: "cancelled" }
            : match,
        ),
      );
      setSelectedMatch((match) =>
        match?.assignment_id === assignmentId
          ? { ...match, status: "cancelled" }
          : match,
      );
    } catch (error) {
      console.error("Failed to cancel job match:", error);
      Alert.alert(
        "Could not cancel job match",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsCancelling(null);
    }
  };

  const archiveJobMatch = (assignmentId: string) => {
    setMatchToArchive(assignmentId);
  };

  const completeJobMatchRemoval = async (assignmentId: string) => {
    setIsRemovingMatch(true);
    try {
      const { error } = await getSupabaseClient().rpc(
        "hide_completed_job_match",
        {
          p_assignment_id: assignmentId,
        },
      );
      if (error) throw error;
      setMatches((current) =>
        current.filter((match) => match.assignment_id !== assignmentId),
      );
      setMatchToArchive(null);
      setSelectedMatch(null);
    } catch (error) {
      console.error("Failed to remove job match:", error);
      setFeedbackModal({
        title: "Could not remove job match",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsRemovingMatch(false);
    }
  };

  const openPaymentModal = (match: Match) => {
    setPaymentMatch(match);
    setSelectedPaymentMethod(match.payment_method?.[0] ?? "Cash");
    setIsPaymentModalVisible(true);
  };

  const pendingPaymentRequest =
    paymentMatch?.payment_requests.find(
      (request) => request.status === "requested",
    ) ?? null;
  const pendingMilestoneName =
    pendingPaymentRequest?.milestone_index !== null &&
    pendingPaymentRequest?.milestone_index !== undefined
      ? paymentMatch?.proposal_milestones?.[
          pendingPaymentRequest.milestone_index
        ]
      : null;

  const sendPayment = async () => {
    if (!paymentMatch) return;
    setIsSendingPayment(true);
    try {
      const requestToPay = paymentMatch.payment_requests.find(
        (request) => request.status === "requested",
      );
      if (!requestToPay)
        throw new Error("There is no pending payment request for this job.");
      const { error } = await getSupabaseClient().rpc(
        "send_job_payment_request",
        {
          p_request_id: String(requestToPay.request_id),
          p_payment_method: selectedPaymentMethod,
        },
      );
      if (error) throw error;
      await notifyInteraction({
        entity: "job_assignment",
        entityId: paymentMatch.assignment_id,
        event: "client_sent_payment",
      });
      const sentAt = new Date().toISOString();
      const isPaymentConfirmed = selectedPaymentMethod.toLowerCase() !== "cash";
      const confirmedAt = isPaymentConfirmed ? sentAt : null;
      setMatches((current) =>
        current.map((match) =>
          match.assignment_id === paymentMatch.assignment_id
            ? {
                ...match,
                payment_sent_at: sentAt,
                status:
                  isPaymentConfirmed &&
                  (match.price_type === "per_task" ||
                    match.price_type === "per_project" ||
                    (match.price_type === "per_milestone" &&
                      requestToPay.milestone_index ===
                        (match.proposal_milestones?.length ?? 1) - 1))
                    ? "completed"
                    : match.status,
                payment_requests: match.payment_requests.map((request) =>
                  request.request_id === requestToPay.request_id
                    ? {
                        ...request,
                        status: isPaymentConfirmed ? "confirmed" : "sent",
                        payment_sent_at: sentAt,
                        payment_confirmed_at: confirmedAt,
                        payment_method_used: selectedPaymentMethod,
                      }
                    : request,
                ),
              }
            : match,
        ),
      );
      setSelectedMatch((match) =>
        match?.assignment_id === paymentMatch.assignment_id
          ? {
              ...match,
              payment_sent_at: sentAt,
              status:
                isPaymentConfirmed &&
                (match.price_type === "per_task" ||
                  match.price_type === "per_project" ||
                  (match.price_type === "per_milestone" &&
                    requestToPay.milestone_index ===
                      (match.proposal_milestones?.length ?? 1) - 1))
                  ? "completed"
                  : match.status,
              payment_requests: match.payment_requests.map((request) =>
                request.request_id === requestToPay.request_id
                  ? {
                      ...request,
                      status: isPaymentConfirmed ? "confirmed" : "sent",
                      payment_sent_at: sentAt,
                      payment_confirmed_at: confirmedAt,
                      payment_method_used: selectedPaymentMethod,
                    }
                  : request,
              ),
            }
          : match,
      );
      setIsPaymentModalVisible(false);
      setPaymentMatch(null);
      setPaymentSentRole(
        paymentMatch.hiring_option === "contractor" ? "contractor" : "talent",
      );
      setIsPaymentSentModalVisible(true);
    } catch (error) {
      console.error("Failed to send payment:", error);
      Alert.alert(
        "Could not send payment",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsSendingPayment(false);
    }
  };

  const chooseRatingImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Photo library permission needed",
        "Allow photo library access to choose a supporting image.",
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      allowsEditing: true,
    });
    if (!result.canceled && result.assets[0]) {
      setRatingImages((current) =>
        current.length < 5 ? [...current, result.assets[0].uri] : current,
      );
    }
  };

  const submitTalentRating = async () => {
    if (!selectedMatch || talentRating <= 0) return;
    setIsRatingSubmitting(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("You must be signed in to rate this talent.");
      const imageUrls: string[] = [];
      for (const [index, uri] of ratingImages.entries()) {
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) {
          bytes[byteIndex] = binary.charCodeAt(byteIndex);
        }
        const path = `${user.id}/${selectedMatch.assignment_id}/rating-${Date.now()}-${index}.jpg`;
        const { error: uploadError } = await supabase.storage
          .from("job-supporting-images")
          .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
        if (uploadError) throw uploadError;
        imageUrls.push(
          supabase.storage.from("job-supporting-images").getPublicUrl(path).data
            .publicUrl,
        );
      }

      const reviewPayload = {
        reviewer_id: user.id,
        reviewee_id: selectedMatch.worker_id,
        rating: talentRating,
        comment: ratingMessage.trim() || null,
      };
      let { error } = await supabase.from("reviews").insert({
        ...reviewPayload,
        assignment_id: selectedMatch.assignment_id,
        supporting_images_url: imageUrls,
      });
      if (error?.message.toLowerCase().includes("supporting_images_url")) {
        console.warn(
          "Review image storage is unavailable; submitting the rating without images.",
        );
        ({ error } = await supabase.from("reviews").insert({
          ...reviewPayload,
          assignment_id: selectedMatch.assignment_id,
        }));
      }
      if (error?.message.toLowerCase().includes("assignment_id")) {
        throw new Error(
          "Job review tracking is unavailable. Apply supabase/migrations/20261110000001_track_job_assignment_reviews.sql, then try again.",
        );
      }
      if (error) throw error;
      const ratedMatch = { ...selectedMatch, has_rated_worker: true };
      setMatches((current) =>
        current.map((match) =>
          match.assignment_id === ratedMatch.assignment_id ? ratedMatch : match,
        ),
      );
      setSelectedMatch(ratedMatch);
      setIsRatingModalVisible(false);
      setTalentRating(0);
      setRatingMessage("");
      setRatingImages([]);
      await notifyInteraction({
        entity: "job_assignment",
        entityId: selectedMatch.assignment_id,
        event: "job_review_received",
      });
      setFeedbackModal({
        title: "Talent rated",
        message: "Thank you for sharing your feedback.",
        showIllustration: true,
        illustration: "all",
        accent: "orange",
      });
    } catch (error) {
      console.error("Failed to submit talent rating:", error);
      Alert.alert(
        "Could not submit rating",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setIsRatingSubmitting(false);
    }
  };

  if (selectedMatch) {
    const latestConfirmedPayment = selectedMatch.payment_requests
      .filter((request) => request.status === "confirmed")
      .sort((first, second) =>
        (
          second.payment_confirmed_at ??
          second.payment_sent_at ??
          ""
        ).localeCompare(
          first.payment_confirmed_at ?? first.payment_sent_at ?? "",
        ),
      )[0];
    const latestConfirmedPaymentAt =
      latestConfirmedPayment?.payment_confirmed_at ??
      latestConfirmedPayment?.payment_sent_at;
    const completionProofs = selectedMatch.payment_requests
      .map((request) => ({
        request,
        images: (request.payment_request_images_url ?? []).filter(
          (url) => typeof url === "string" && url.trim().length > 0,
        ),
      }))
      .filter((proof) => proof.images.length > 0);
    const legacyCompletionImages =
      completionProofs.length === 0
        ? (selectedMatch.payment_request_images_url ?? []).filter(
            (url) => typeof url === "string" && url.trim().length > 0,
          )
        : [];

    return (
      <View style={styles.root}>
        <View style={styles.detailHeader}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => setSelectedMatch(null)}
            accessibilityLabel="Back to job matches"
          >
            <ArrowLeft size={18} color="#1A1A1A" />
          </TouchableOpacity>
          <Text style={styles.detailTitle}>Job Match</Text>
          {(selectedMatch.status === "completed" ||
            selectedMatch.status === "cancelled") && (
            <TouchableOpacity
              style={styles.removeCompletedButton}
              onPress={() => archiveJobMatch(selectedMatch.assignment_id)}
              disabled={isRemovingMatch}
              accessibilityRole="button"
              accessibilityLabel={
                selectedMatch.status === "cancelled"
                  ? "Remove cancelled job from list"
                  : "Remove finished job from list"
              }
            >
              {isRemovingMatch ? (
                <ActivityIndicator size="small" color="#B06D6D" />
              ) : (
                <Trash2 size={15} color="#B06D6D" />
              )}
            </TouchableOpacity>
          )}
          {(selectedMatch.status === "cancelled" ||
            (selectedMatch.check_in_at &&
              selectedMatch.client_check_in_confirmed_at)) && (
              <ReportIssueButton
                targetType="job_match"
                targetId={selectedMatch.assignment_id}
                targetTitle={selectedMatch.job_title}
                reportTitle="Report Job Match"
                compact
              />
            )}
        </View>
        <ScrollView contentContainerStyle={styles.detailContent}>
          <View style={styles.profileCard}>
            {selectedMatch.profile_image_url ? (
              <Image
                source={{ uri: selectedMatch.profile_image_url }}
                style={styles.profileImage}
              />
            ) : (
              <View style={styles.profileFallback}>
                <Text style={styles.profileInitial}>
                  {selectedMatch.worker_name[0]?.toUpperCase() ?? "?"}
                </Text>
              </View>
            )}
            <View style={styles.profileCopy}>
              <Text style={styles.profileName}>
                {selectedMatch.worker_name}
              </Text>
              <Text style={styles.profileLabel}>Hired worker</Text>
            </View>
          </View>
          {(completionProofs.length > 0 ||
            legacyCompletionImages.length > 0) && (
            <View style={styles.completionProofCard}>
              <Text style={styles.progressTitle}>Job Completion</Text>
              {completionProofs.map(({ request, images }) => (
                <View
                  key={request.request_id}
                  style={styles.completionProofGroup}
                >
                  {request.milestone_index !== null && (
                    <Text style={styles.progressRow}>
                      {`Milestone ${request.milestone_index + 1}`}
                    </Text>
                  )}
                  <View style={styles.completionProofImages}>
                    {images.map((imageUrl, index) => (
                      <TouchableOpacity
                        key={`${request.request_id}-${index}`}
                        onPress={() => setPreviewCompletionImage(imageUrl)}
                        accessibilityLabel="View completion photo"
                      >
                        <Image
                          source={{ uri: imageUrl }}
                          style={styles.completionProofImage}
                          resizeMode="cover"
                        />
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))}
              {legacyCompletionImages.length > 0 && (
                <View style={styles.completionProofImages}>
                  {legacyCompletionImages.map((imageUrl, index) => (
                    <TouchableOpacity
                      key={`legacy-completion-${index}`}
                      onPress={() => setPreviewCompletionImage(imageUrl)}
                      accessibilityLabel="View completion photo"
                    >
                      <Image
                        source={{ uri: imageUrl }}
                        style={styles.completionProofImage}
                        resizeMode="cover"
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          )}
          <View style={styles.progressCard}>
            <Text style={styles.progressTitle}>Job Progress</Text>
            <Text style={styles.progressRow}>
              Date hired · {formatDate(selectedMatch.created_at)}
            </Text>
            <Text style={styles.progressRow}>
              Checked in ·{" "}
              {selectedMatch.check_in_at
                ? formatDate(selectedMatch.check_in_at)
                : "Not yet checked in"}
            </Text>
            <Text style={styles.progressRow}>
              Payment requested ·{" "}
              {selectedMatch.payment_requested_at
                ? formatDate(selectedMatch.payment_requested_at)
                : "Not yet requested"}
            </Text>
            {selectedMatch.price_type === "per_day" &&
            latestConfirmedPayment ? (
              <Text style={styles.progressRow}>
                Payment received ·{" "}
                {latestConfirmedPayment.payment_method_used || "Payment"} · ₱
                {Number(latestConfirmedPayment.amount).toLocaleString("en-PH", {
                  minimumFractionDigits: 2,
                })}{" "}
                ·{" "}
                {latestConfirmedPaymentAt
                  ? formatDate(latestConfirmedPaymentAt)
                  : "Date unavailable"}
              </Text>
            ) : (
              <Text style={styles.progressRow}>
                Payment sent ·{" "}
                {selectedMatch.payment_sent_at
                  ? formatDate(selectedMatch.payment_sent_at)
                  : "Not yet sent"}
              </Text>
            )}
            {selectedMatch.price_type === "per_milestone" &&
            selectedMatch.proposal_milestones?.length ? (
              <View style={styles.milestoneProgress}>
                <Text style={styles.progressTitle}>Milestone Progress</Text>
                {selectedMatch.proposal_milestones.map((milestone, index) => (
                  <View
                    key={`${selectedMatch.assignment_id}-milestone-${index}`}
                    style={styles.milestoneRow}
                  >
                    <Text style={styles.milestoneName} numberOfLines={2}>
                      {`Milestone ${index + 1}: ${milestone}`}
                    </Text>
                    <Text
                      style={[
                        styles.milestoneStatus,
                        selectedMatch.payment_requests.find(
                          (request) => request.milestone_index === index,
                        )?.status === "requested" &&
                          styles.paymentRequestedStatus,
                        selectedMatch.payment_requests.find(
                          (request) => request.milestone_index === index,
                        )?.status === "confirmed" && styles.paidStatus,
                      ]}
                    >
                      {selectedMatch.payment_requests.find(
                        (request) => request.milestone_index === index,
                      )?.status === "confirmed"
                        ? "Paid"
                        : selectedMatch.payment_requests.find(
                              (request) => request.milestone_index === index,
                            )?.status === "sent"
                          ? "Payment sent"
                          : selectedMatch.payment_requests.find(
                                (request) => request.milestone_index === index,
                              )?.status === "requested"
                            ? "Payment requested"
                            : "Pending"}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
          {selectedMatch.status === "completed" &&
            !selectedMatch.has_rated_worker && (
              <TouchableOpacity
                style={styles.paymentButton}
                onPress={() => setIsRatingModalVisible(true)}
                accessibilityRole="button"
                accessibilityLabel={
                  selectedMatch.hiring_option === "contractor"
                    ? "Rate contractor"
                    : "Rate talent"
                }
              >
                <Text style={styles.paymentText}>
                  {selectedMatch.hiring_option === "contractor"
                    ? "Rate Contractor"
                    : "Rate Talent"}
                </Text>
              </TouchableOpacity>
            )}
          {!selectedMatch.client_check_in_confirmed_at &&
            selectedMatch.status === "active" && (
              <View style={styles.actionGroup}>
                <TouchableOpacity
                  style={[
                    styles.confirmButton,
                    !selectedMatch.check_in_at && styles.disabledButton,
                  ]}
                  disabled={
                    !selectedMatch.check_in_at ||
                    isConfirming === selectedMatch.assignment_id
                  }
                  onPress={() => confirmCheckIn(selectedMatch.assignment_id)}
                >
                  <Check size={16} color="#FFFFFF" />
                  <Text style={styles.confirmText}>Confirm Check-In</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.cancelButton}
                  disabled={isCancelling === selectedMatch.assignment_id}
                  onPress={() => cancelJobMatch(selectedMatch.assignment_id)}
                >
                  <Text style={styles.cancelText}>Cancel Job Match</Text>
                </TouchableOpacity>
              </View>
            )}
          {selectedMatch.check_in_at &&
            selectedMatch.client_check_in_confirmed_at &&
            selectedMatch.payment_requests.some(
              (request) => request.status === "requested",
            ) && (
              <TouchableOpacity
                style={styles.paymentButton}
                onPress={() => openPaymentModal(selectedMatch)}
              >
                <Text style={styles.paymentText}>Send Payment</Text>
              </TouchableOpacity>
            )}
        </ScrollView>
        <Modal
          visible={checkInConfirmationId !== null}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (isConfirming === null) setCheckInConfirmationId(null);
          }}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.checkInConfirmationModal}>
              <Text style={styles.modalTitle}>Confirm check-in</Text>
              <Text style={styles.modalMessage}>
                Once you confirm this check-in, you cannot cancel the job
                anymore.
              </Text>
              <View style={styles.checkInModalActions}>
                <TouchableOpacity
                  style={styles.modalSecondaryButton}
                  activeOpacity={0.8}
                  disabled={isConfirming !== null}
                  onPress={() => setCheckInConfirmationId(null)}
                >
                  <Text style={styles.modalSecondaryText}>Keep Reviewing</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.modalPaymentButton}
                  activeOpacity={0.8}
                  disabled={isConfirming !== null}
                  onPress={() => {
                    if (checkInConfirmationId) {
                      setCheckInConfirmationId(null);
                      void completeCheckInConfirmation(checkInConfirmationId);
                    }
                  }}
                >
                  {isConfirming !== null && (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  )}
                  <Text style={styles.modalPrimaryText}>
                    {isConfirming !== null
                      ? "Confirming..."
                      : "Confirm Check-in"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
        <Modal
          visible={isRatingModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!isRatingSubmitting) setIsRatingModalVisible(false);
          }}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.paymentModal}>
              <ScrollView
                contentContainerStyle={styles.paymentModalContent}
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.modalTitle}>
                  {selectedMatch?.hiring_option === "contractor"
                    ? "Rate Contractor"
                    : "Rate Talent"}
                </Text>
                <Text style={styles.modalMessage}>
                  Your feedback helps build trust on GAWA.
                </Text>
                <Text style={styles.paymentLabel}>
                  Rating <Text style={styles.requiredAsterisk}>*</Text>
                </Text>
                <View style={styles.ratingStars}>
                  {Array.from({ length: 5 }, (_, index) => (
                    <TouchableOpacity
                      key={index}
                      style={styles.ratingStarButton}
                      onPress={() => setTalentRating(index + 1)}
                      accessibilityLabel={`Rate ${index + 1} out of 5`}
                    >
                      <Star
                        size={30 * scale}
                        color={index < talentRating ? "#E87B3E" : "#D8DBE3"}
                        fill={index < talentRating ? "#E87B3E" : "#F1F2F5"}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.ratingHint}>Tap to rate</Text>
                <Text style={styles.ratingValue}>
                  {talentRating > 0 ? `${talentRating}/5` : "0/5"}
                </Text>
                <TextInput
                  style={styles.ratingInput}
                  placeholder="Message (optional)"
                  placeholderTextColor="#8A94A6"
                  value={ratingMessage}
                  onChangeText={setRatingMessage}
                  multiline
                />
                <View style={styles.imageSlots}>
                  {Array.from({ length: 3 }, (_, index) => (
                    <TouchableOpacity
                      key={index}
                      style={styles.imageSlot}
                      onPress={() => {
                        void chooseRatingImage();
                      }}
                    >
                      {ratingImages[index] ? (
                        <Image
                          source={{ uri: ratingImages[index] }}
                          style={styles.imagePreview}
                          resizeMode="cover"
                        />
                      ) : (
                        <ImagePlus size={22} color="#7A7F8C" />
                      )}
                    </TouchableOpacity>
                  ))}
                </View>
                {ratingImages.length < 5 && (
                  <TouchableOpacity
                    style={styles.addMoreImagesButton}
                    onPress={() => {
                      void chooseRatingImage();
                    }}
                  >
                    <ImagePlus size={16} color="#E87B3E" />
                    <Text style={styles.addMoreImagesText}>
                      Add supporting images (optional)
                    </Text>
                  </TouchableOpacity>
                )}
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.modalSecondaryButton}
                    disabled={isRatingSubmitting}
                    onPress={() => setIsRatingModalVisible(false)}
                  >
                    <Text style={styles.modalSecondaryText}>Not now</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.modalPaymentButton}
                    disabled={isRatingSubmitting || talentRating <= 0}
                    onPress={() => {
                      void submitTalentRating();
                    }}
                  >
                    {isRatingSubmitting && (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    )}
                    <Text style={styles.paymentText}>
                      {isRatingSubmitting ? "Submitting..." : "Submit Rating"}
                    </Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>
        <Modal
          visible={isPaymentModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setIsPaymentModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.paymentModal}>
              <ScrollView
                contentContainerStyle={styles.paymentModalContent}
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.modalTitle}>Send Payment</Text>
                <Text style={styles.modalMessage}>
                  Review the payment details before sending payment to the
                  worker.
                </Text>
                {pendingMilestoneName && (
                  <>
                    <Text style={styles.paymentLabel}>Milestone</Text>
                    <Text style={styles.paymentValue}>
                      {`Milestone ${(pendingPaymentRequest?.milestone_index ?? 0) + 1}: ${pendingMilestoneName}`}
                    </Text>
                  </>
                )}
                <Text style={styles.paymentLabel}>Agreed Price</Text>
                <Text style={styles.paymentValue}>
                  ₱
                  {Number(
                    pendingPaymentRequest?.amount ??
                      paymentMatch?.agreed_price ??
                      0,
                  ).toLocaleString("en-PH", { minimumFractionDigits: 2 })}{" "}
                  / {formatPriceType(paymentMatch?.price_type)}
                </Text>
                <Text style={styles.paymentLabel}>Payment Method</Text>
                <View style={styles.methodOptions}>
                  {(paymentMatch?.payment_method?.length
                    ? paymentMatch.payment_method
                    : ["Cash"]
                  ).map((method) => (
                    <TouchableOpacity
                      key={method}
                      style={[
                        styles.methodOption,
                        selectedPaymentMethod === method &&
                          styles.methodOptionSelected,
                      ]}
                      onPress={() => setSelectedPaymentMethod(method)}
                    >
                      <Text style={styles.methodOptionText}>{method}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {paymentMatch &&
                  selectedPaymentMethod.toLowerCase() !== "cash" && (
                    <>
                      <Text style={styles.modalMessage}>
                        Scan the QR code to send payment online.
                      </Text>
                      <View style={styles.qrCode}>
                        <QRCode
                          value={`gawa://job-payment?assignment=${paymentMatch.assignment_id}&amount=${paymentMatch.agreed_price}`}
                          size={150}
                        />
                      </View>
                    </>
                  )}
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.modalSecondaryButton}
                    onPress={() => setIsPaymentModalVisible(false)}
                  >
                    <Text style={styles.modalSecondaryText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.modalPaymentButton}
                    disabled={isSendingPayment || !paymentMatch}
                    onPress={() => {
                      void sendPayment();
                    }}
                  >
                    {isSendingPayment && (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    )}
                    <Text style={styles.paymentText}>Send Payment</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>
        <Modal
          visible={isPaymentSentModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setIsPaymentSentModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.paymentSentModal}>
              <Image
                source={require("../../assets/images/roles/client.png")}
                style={styles.paymentSentIllustration}
                resizeMode="contain"
              />
              <Text style={styles.modalTitle}>Payment sent</Text>
              <Text style={styles.modalMessage}>
                Your payment has been sent. The {paymentSentRole} will confirm
                once they receive it.
              </Text>
              <TouchableOpacity
                style={styles.paymentButton}
                onPress={() => setIsPaymentSentModalVisible(false)}
              >
                <Text style={styles.paymentText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
        <Modal
          visible={matchToArchive !== null}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!isRemovingMatch) setMatchToArchive(null);
          }}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.checkInConfirmationModal}>
              <Text style={styles.modalTitle}>
                {selectedMatch?.status === "cancelled"
                  ? "Remove cancelled job?"
                  : "Archive this job?"}
              </Text>
              <Text style={styles.modalMessage}>
                This hides the job from your Job Matches list. The job and its
                payment history will remain saved.
              </Text>
              <View style={styles.checkInModalActions}>
                <TouchableOpacity
                  style={styles.modalSecondaryButton}
                  activeOpacity={0.8}
                  disabled={isRemovingMatch}
                  onPress={() => setMatchToArchive(null)}
                >
                  <Text style={styles.modalSecondaryText}>Keep Job</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.archiveModalButton}
                  activeOpacity={0.8}
                  disabled={
                    isRemovingMatch || matchToArchive === null
                  }
                  onPress={() => {
                    if (matchToArchive) {
                      void completeJobMatchRemoval(matchToArchive);
                    }
                  }}
                >
                  {isRemovingMatch && (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  )}
                  <Text style={styles.modalPrimaryText}>
                    {isRemovingMatch ? "Removing..." : "Archive"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
        <Modal
          visible={Boolean(feedbackModal)}
          transparent
          animationType="fade"
          onRequestClose={() => setFeedbackModal(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.feedbackModal}>
              {feedbackModal?.showIllustration && (
                <Image
                  source={
                    feedbackModal.illustration === "all"
                      ? require("../../assets/images/roles/all.png")
                      : require("../../assets/images/roles/client.png")
                  }
                  style={styles.feedbackIllustration}
                  resizeMode="contain"
                />
              )}
              <Text style={styles.modalTitle}>{feedbackModal?.title}</Text>
              <Text style={styles.modalMessage}>{feedbackModal?.message}</Text>
              <TouchableOpacity
                style={[
                  styles.modalPrimaryButton,
                  styles.feedbackPrimaryButton,
                  feedbackModal?.showIllustration &&
                    styles.paymentFeedbackButton,
                  feedbackModal?.accent === "orange" &&
                    styles.paymentFeedbackButton,
                ]}
                onPress={() => setFeedbackModal(null)}
              >
                <Text style={styles.modalPrimaryText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
        <Modal
          visible={previewCompletionImage !== null}
          transparent
          animationType="fade"
          onRequestClose={() => setPreviewCompletionImage(null)}
        >
          <TouchableOpacity
            style={styles.completionImageOverlay}
            activeOpacity={1}
            onPress={() => setPreviewCompletionImage(null)}
            accessibilityLabel="Close completion photo"
          >
            {previewCompletionImage && (
              <Image
                source={{ uri: previewCompletionImage }}
                style={styles.completionImageLarge}
                resizeMode="contain"
              />
            )}
          </TouchableOpacity>
        </Modal>
      </View>
    );
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.heading}>
        <TouchableOpacity
          style={styles.listBackButton}
          onPress={() => router.back()}
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={18} color="#1A1A1A" />
        </TouchableOpacity>
        <Text style={styles.title}>Job Matches</Text>
      </View>
      {isLoading ? (
        <ActivityIndicator color="#3F4C6B" style={styles.loading} />
      ) : matches.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>No job matches yet</Text>
          <Text style={styles.emptyCopy}>
            Workers you hire will appear here.
          </Text>
        </View>
      ) : (
        matches.map((match) => (
          <TouchableOpacity
            key={match.assignment_id}
            style={styles.card}
            activeOpacity={0.85}
            onPress={() => setSelectedMatch(match)}
          >
            <View style={styles.cardHeading}>
              <Text style={styles.jobTitle}>{match.job_title}</Text>
              <Text
                style={[
                  styles.status,
                  match.status === "completed" && styles.completedStatus,
                ]}
              >
                {match.status[0].toUpperCase() + match.status.slice(1)}
              </Text>
            </View>
            <Text style={styles.trade}>{match.worker_name}</Text>
            <Text style={styles.price}>
              ₱
              {Number(match.agreed_price).toLocaleString("en-PH", {
                minimumFractionDigits: 2,
              })}{" "}
              {match.price_type === "per_day" ? "per day" : "per task"}
            </Text>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: "#FFFFFF" },
    content: {
      padding: 20 * scale,
      gap: 12 * scale,
      paddingBottom: 30 * scale,
    },
    heading: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10 * scale,
      marginBottom: 10 * scale,
    },
    listBackButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: "#D8DBE3",
      alignItems: "center",
      justifyContent: "center",
    },
    title: { color: "#1A1A1A", fontSize: 20 * scale, fontWeight: "700" },
    subtitle: { color: "#7A7F8C", fontSize: 12 * scale, marginTop: 2 },
    loading: { paddingVertical: 40 * scale },
    card: {
      gap: 8 * scale,
      padding: 15 * scale,
      borderWidth: 1,
      borderColor: "#3F4C6B",
      borderRadius: 10,
      backgroundColor: "#3F4C6B",
    },
    cardHeading: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: 10 * scale,
    },
    jobTitle: {
      flex: 1,
      color: "#FFFFFF",
      fontSize: 15 * scale,
      fontWeight: "700",
    },
    status: {
      color: "#28734A",
      backgroundColor: "#E8F5EE",
      borderRadius: 5,
      paddingHorizontal: 8,
      paddingVertical: 4,
      fontSize: 11 * scale,
      fontWeight: "700",
    },
    completedStatus: { color: "#626A79", backgroundColor: "#EEF0F4" },
    trade: { color: "#E0E5EE", fontSize: 12 * scale },
    workerName: { color: "#606675", fontSize: 13 * scale },
    price: { color: "#FFFFFF", fontSize: 13 * scale, fontWeight: "700" },
    actionGroup: { gap: 8 * scale },
    confirmButton: {
      minHeight: 42 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      borderRadius: 7,
      backgroundColor: "#3F4C6B",
    },
    disabledButton: { opacity: 0.55 },
    confirmText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700" },
    confirmed: { color: "#B7E4C7", fontSize: 12 * scale, fontWeight: "700" },
    cancelButton: {
      minHeight: 38 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#FFFFFF",
      borderRadius: 7,
      backgroundColor: "#FFFFFF",
    },
    cancelText: { color: "#4f4e4e", fontSize: 12 * scale, fontWeight: "500" },
    paymentButton: {
      minHeight: 50 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 7,
      backgroundColor: "#E87B3E",
    },
    paymentText: { color: "#FFFFFF", fontSize: 12 * scale, fontWeight: "700" },
    issueButton: {
      minHeight: 42 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#1A1A1A",
      borderRadius: 7,
      backgroundColor: "#FFFFFF",
    },
    issueText: { color: "#1A1A1A", fontSize: 12 * scale, fontWeight: "700" },
    empty: { alignItems: "center", paddingVertical: 80 * scale, gap: 8 },
    emptyTitle: { color: "#1A1A1A", fontSize: 16 * scale, fontWeight: "700" },
    emptyCopy: { color: "#7A7F8C", fontSize: 13 * scale },
    detailHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12 * scale,
      padding: 18 * scale,
      borderBottomWidth: 1,
      borderBottomColor: "#E8EDF5",
    },
    backButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: "#D8DBE3",
      alignItems: "center",
      justifyContent: "center",
    },
    detailTitle: {
      flex: 1,
      color: "#3F4C6B",
      fontSize: 16 * scale,
      fontWeight: "700",
    },
    removeCompletedButton: {
      width: 28,
      minHeight: 28,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 0,
      backgroundColor: "transparent",
    },
    detailContent: { padding: 20 * scale, gap: 12 * scale },
    profileCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12 * scale,
      padding: 14 * scale,
      borderWidth: 1,
      borderColor: "#D7E5FF",
      borderRadius: 10,
      backgroundColor: "#F4F8FF",
    },
    profileImage: {
      width: 52 * scale,
      height: 52 * scale,
      borderRadius: 26 * scale,
    },
    profileFallback: {
      width: 52 * scale,
      height: 52 * scale,
      borderRadius: 26 * scale,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#3F4C6B",
    },
    profileInitial: {
      color: "#FFFFFF",
      fontSize: 19 * scale,
      fontWeight: "700",
    },
    profileCopy: { gap: 3 * scale },
    profileName: { color: "#3F4C6B", fontSize: 16 * scale, fontWeight: "700" },
    profileLabel: { color: "#7A7F8C", fontSize: 11 * scale },
    progressCard: {
      gap: 8 * scale,
      padding: 14 * scale,
      borderWidth: 1,
      borderColor: "#E3E5EA",
      borderRadius: 10,
      backgroundColor: "#FFFFFF",
    },
    progressTitle: {
      color: "#3F4C6B",
      fontSize: 14 * scale,
      fontWeight: "700",
    },
    progressRow: { color: "#7A7F8C", fontSize: 12 * scale },
    muted: { color: "#7A7F8C", fontSize: 13 * scale },
    completionProofCard: {
      gap: 10 * scale,
      padding: 14 * scale,
      borderWidth: 1,
      borderColor: "#E3E5EA",
      borderRadius: 10,
      backgroundColor: "#FFFFFF",
    },
    completionProofGroup: { gap: 7 * scale },
    completionProofImages: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8 * scale,
    },
    completionProofImage: {
      width: 92 * scale,
      height: 92 * scale,
      borderRadius: 7,
    },
    completionImageOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 20 * scale,
      backgroundColor: "rgba(20, 24, 36, 0.9)",
    },
    completionImageLarge: { width: "100%", height: "80%" },
    milestoneProgress: {
      gap: 8 * scale,
      marginTop: 4 * scale,
      paddingTop: 10 * scale,
      borderTopWidth: 1,
      borderTopColor: "#E8EDF5",
    },
    milestoneRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8 * scale,
    },
    milestoneName: {
      flex: 1,
      color: "#606675",
      fontSize: 12 * scale,
      lineHeight: 17 * scale,
    },
    milestoneStatus: {
      color: "#3F4C6B",
      fontSize: 11 * scale,
      fontWeight: "700",
    },
    paymentRequestedStatus: {
      color: "#B75D27",
      backgroundColor: "#FFF2E8",
      borderRadius: 5,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    paidStatus: {
      color: "#28734A",
      backgroundColor: "#E8F5EE",
      borderRadius: 5,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    paymentModal: {
      width: "100%",
      maxWidth: 380 * scale,
      maxHeight: "88%",
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    paymentModalContent: { gap: 12 * scale, paddingBottom: 2 * scale },
    modalOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 20 * scale,
      backgroundColor: "rgba(20, 24, 36, 0.45)",
    },
    modalTitle: {
      color: "#1A1A1A",
      fontSize: 18 * scale,
      fontWeight: "800",
      textAlign: "center",
    },
    modalMessage: {
      color: "#606675",
      fontSize: 13 * scale,
      lineHeight: 20 * scale,
      textAlign: "center",
    },
    paymentLabel: { color: "#7A7F8C", fontSize: 11 * scale, fontWeight: "700" },
    paymentValue: { color: "#344563", fontSize: 14 * scale, fontWeight: "700" },
    methodOptions: { flexDirection: "row", flexWrap: "wrap", gap: 8 * scale },
    methodOption: {
      paddingHorizontal: 12 * scale,
      paddingVertical: 9 * scale,
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
    },
    methodOptionSelected: {
      borderColor: "#E87B3E",
      backgroundColor: "#FFF2EA",
    },
    methodOptionText: {
      color: "#344563",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    qrCode: { alignItems: "center", paddingVertical: 4 * scale },
    modalActions: { flexDirection: "row", gap: 8 * scale },
    modalSecondaryButton: {
      flex: 1,
      minHeight: 42 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
    },
    modalPrimaryButton: {
      minHeight: 48 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 7,
      backgroundColor: "#3F4C6B",
    },
    modalPrimaryText: {
      color: "#FFFFFF",
      fontSize: 13 * scale,
      fontWeight: "700",
    },
    modalPaymentButton: {
      flex: 1,
      minHeight: 50 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      borderRadius: 7,
      backgroundColor: "#E87B3E",
    },
    modalSecondaryText: {
      color: "#343434",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    feedbackModal: {
      width: "100%",
      maxWidth: 380 * scale,
      maxHeight: "90%",
      alignItems: "stretch",
      gap: 12 * scale,
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    feedbackIllustration: {
      width: "100%",
      height: 130 * scale,
      marginBottom: 2 * scale,
    },
    feedbackPrimaryButton: { marginTop: 6 * scale },
    paymentFeedbackButton: { backgroundColor: "#E87B3E" },
    checkInConfirmationModal: {
      width: "90%",
      maxWidth: 380 * scale,
      alignItems: "stretch",
      gap: 14 * scale,
      marginHorizontal: 20 * scale,
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    checkInModalActions: {
      flexDirection: "row",
      gap: 8 * scale,
      width: "100%",
      marginTop: 4 * scale,
    },
    archiveModalButton: {
      flex: 1,
      minHeight: 50 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      borderRadius: 7,
      backgroundColor: "#B06D6D",
    },
    ratingStars: {
      width: 220 * scale,
      minHeight: 52 * scale,
      alignSelf: "center",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 8 * scale,
    },
    ratingStarButton: {
      width: 38 * scale,
      height: 42 * scale,
      alignItems: "center",
      justifyContent: "center",
    },
    ratingHint: {
      color: "#7A7F8C",
      fontSize: 11 * scale,
      fontWeight: "600",
      textAlign: "center",
    },
    ratingValue: {
      color: "#E87B3E",
      fontSize: 14 * scale,
      fontWeight: "800",
      textAlign: "center",
    },
    requiredAsterisk: { color: "#E87B3E" },
    ratingInput: {
      minHeight: 76 * scale,
      padding: 10 * scale,
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
      color: "#1A1A1A",
      textAlignVertical: "top",
    },
    imageSlots: { flexDirection: "row", gap: 8 * scale },
    imageSlot: {
      flex: 1,
      height: 92 * scale,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: 7,
      backgroundColor: "#F7F8FA",
    },
    imagePreview: { width: "100%", height: "100%" },
    addMoreImagesButton: {
      minHeight: 36 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6 * scale,
      borderWidth: 1,
      borderColor: "#E87B3E",
      borderRadius: 7,
    },
    addMoreImagesText: {
      color: "#E87B3E",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    ratedText: {
      color: "#28734A",
      fontSize: 13 * scale,
      fontWeight: "700",
      textAlign: "center",
    },
    paymentSentModal: {
      width: "100%",
      maxWidth: 380 * scale,
      alignItems: "stretch",
      gap: 12 * scale,
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    paymentSentIllustration: { width: "100%", height: 150 * scale },
  });
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : date.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}
