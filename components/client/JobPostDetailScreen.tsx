import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import {
  ArrowLeft,
  Briefcase,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ImagePlus,
  Info,
  Mail,
  Pencil,
  Phone,
  Plus,
  Star,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react-native";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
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
import { notifyInteraction } from "../../lib/notifications";
import { getSupabaseClient } from "../../lib/supabase";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import GawaPointsTopUpModal from "../GawaPointsTopUpModal";
import { ReportIssueButton } from "../ReportIssue";

const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#E3E5EA";
const JOB_IMAGES_BUCKET = "job-supporting-images";
const MAX_PROPOSAL_IMAGES = 3;

type ProposalLegalDocument = "terms" | "platformRules";

const proposalLegalDocumentDetails = {
  terms: {
    title: "GAWA Terms of Service",
    content:
      "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer nec odio. Praesent libero. Sed cursus ante dapibus diam. Sed nisi. Nulla quis sem at nibh elementum imperdiet.\n\n" +
      "Duis sagittis ipsum. Praesent mauris. Fusce nec tellus sed augue semper porta. Mauris massa. Vestibulum lacinia arcu eget nulla. Class aptent taciti sociosqu ad litora torquent per conubia nostra, per inceptos himenaeos.\n\n" +
      "Curabitur sodales ligula in libero. Sed dignissim lacinia nunc. Curabitur tortor. Pellentesque nibh. Aenean quam. In scelerisque sem at dolor. Maecenas mattis. Sed convallis tristique sem.\n\n" +
      "Proin ut ligula vel nunc egestas porttitor. Morbi lectus risus, iaculis vel, suscipit quis, luctus non, massa. Fusce ac turpis quis ligula lacinia aliquet. Mauris ipsum. Nulla metus metus, ullamcorper vel, tincidunt sed, euismod in, nibh.\n\n" +
      "Quisque volutpat condimentum velit. Class aptent taciti sociosqu ad litora torquent per conubia nostra, per inceptos himenaeos. Nam nec ante. Sed lacinia, urna non tincidunt mattis, tortor neque adipiscing diam, a cursus ipsum ante quis turpis.",
  },
  platformRules: {
    title: "GAWA Platform Rules",
    content:
      "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer nec odio. Praesent libero. Sed cursus ante dapibus diam. Sed nisi. Nulla quis sem at nibh elementum imperdiet.\n\n" +
      "Duis sagittis ipsum. Praesent mauris. Fusce nec tellus sed augue semper porta. Mauris massa. Vestibulum lacinia arcu eget nulla. Class aptent taciti sociosqu ad litora torquent per conubia nostra, per inceptos himenaeos.\n\n" +
      "Curabitur sodales ligula in libero. Sed dignissim lacinia nunc. Curabitur tortor. Pellentesque nibh. Aenean quam. In scelerisque sem at dolor. Maecenas mattis. Sed convallis tristique sem.\n\n" +
      "Proin ut ligula vel nunc egestas porttitor. Morbi lectus risus, iaculis vel, suscipit quis, luctus non, massa. Fusce ac turpis quis ligula lacinia aliquet. Mauris ipsum. Nulla metus metus, ullamcorper vel, tincidunt sed, euismod in, nibh.\n\n" +
      "Quisque volutpat condimentum velit. Class aptent taciti sociosqu ad litora torquent per conubia nostra, per inceptos himenaeos. Nam nec ante. Sed lacinia, urna non tincidunt mattis, tortor neque adipiscing diam, a cursus ipsum ante quis turpis.",
  },
} as const;

type JobPost = {
  job_post_id: string;
  client_id: string;
  job_title: string;
  job_trades: string[] | null;
  hiring_option: string;
  service_type: string;
  job_address: string | null;
  preferred_start_time: string | null;
  job_description: string | null;
  budget: number | string | null;
  payment_method: string[];
  supporting_images_url: string[] | null;
  job_status: string;
  created_at: string;
  updated_at: string;
};

type ClientInfo = {
  first_name: string | null;
  last_name: string | null;
  profile_image_url: string | null;
  phone: string | null;
  email: string | null;
  average_rating: number | null;
  review_count: number;
};

type ProposalRow = {
  proposal_id: string;
  proposer_id: string;
  job_title: string | null;
  proposal_title: string;
  proposed_price: number | string;
  counter_offer_price: number | string | null;
  counter_offer_price_type: string | null;
  counter_offer_milestones: string[] | null;
  status: "pending" | "countered" | "accepted" | "declined";
  price_type: string;
  proposal_description: string;
  proposal_milestones: string[] | null;
  supporting_images_url: string[] | null;
  created_at: string;
  updated_at: string;
};

type ProposalProfile = {
  profile_image_url: string | null;
  average_rating: number | null;
  review_count: number;
};

type Proposal = ProposalRow & {
  proposer_name: string;
  proposer_profile: ProposalProfile;
};

type GawaPointsTransaction = {
  transaction_id: string;
  transaction_type: string;
  amount: number;
  description: string;
  created_at: string;
};

type ProposalConfirmation = {
  proposal: Proposal;
  action: "accept" | "reject";
};

type ProposalFeedback = {
  title: string;
  message: string;
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "Not provided";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatPrice(value: number | string, priceType: string): string {
  const amount = Number(value);
  const formattedAmount = Number.isFinite(amount)
    ? `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "Price unavailable";
  const units: Record<string, string> = {
    per_day: "per day",
    per_week: "per week",
    per_month: "per month",
    per_milestone: "per milestone",
    per_project: "per project",
    per_task: "per task",
  };
  const unit = units[priceType] ?? priceType;
  return `${formattedAmount} ${unit}`;
}

function formatBudget(value: number | string | null): string {
  if (value === null) return "Not provided";
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "Not provided";
}

function initials(firstName: string | null, lastName: string | null): string {
  return `${firstName?.[0] ?? ""}${lastName?.[0] ?? ""}`.toUpperCase() || "?";
}

type ProposalPointCost = {
  baseCost: number;
  jobTypeModifier: number;
  competitionModifier: number;
  credibilityModifier: number;
  total: number;
};

function getProposalPointCost(
  value: number | string | null,
  hiringOption = "talent",
  proposalsReceived = 0,
  credibilityScore = 75,
): ProposalPointCost {
  if (value === null) {
    return {
      baseCost: 0,
      jobTypeModifier: 0,
      competitionModifier: 0,
      credibilityModifier: 0,
      total: 0,
    };
  }
  const budget = Number(value);
  if (!Number.isFinite(budget) || budget <= 0) {
    return {
      baseCost: 0,
      jobTypeModifier: 0,
      competitionModifier: 0,
      credibilityModifier: 0,
      total: 0,
    };
  }
  const baseCost =
    budget < 1000
      ? 1
      : budget <= 5000
        ? 2
        : budget <= 15000
          ? 3
          : budget <= 30000
            ? 4
            : 5;
  const jobTypeModifier = hiringOption === "contractor" ? 2 : 0;
  const competitionModifier =
    proposalsReceived > 20 ? 2 : proposalsReceived > 10 ? 1 : 0;
  const credibilityModifier =
    credibilityScore >= 90
      ? -1
      : credibilityScore < 50
        ? 3
        : credibilityScore < 75
          ? 1
          : 0;

  return {
    baseCost,
    jobTypeModifier,
    competitionModifier,
    credibilityModifier,
    total: Math.max(
      0,
      baseCost + jobTypeModifier + competitionModifier + credibilityModifier,
    ),
  };
}

function DetailRow({
  label,
  value,
  styles,
}: {
  label: string;
  value: string | null | undefined;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value?.trim() || "Not provided"}</Text>
    </View>
  );
}

function ImageStrip({
  images,
  styles,
}: {
  images: string[];
  styles: ReturnType<typeof createStyles>;
}) {
  const visibleImages = images.filter(Boolean);
  if (visibleImages.length === 0)
    return <Text style={styles.mutedText}>No supporting images</Text>;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.imageStrip}
    >
      {visibleImages.map((imageUrl, index) => (
        <Image
          key={`${imageUrl}-${index}`}
          source={{ uri: imageUrl }}
          style={styles.supportingImage}
          resizeMode="cover"
        />
      ))}
    </ScrollView>
  );
}

export default function JobPostDetailScreen() {
  const { jobPostId, workerRole } = useLocalSearchParams<{
    jobPostId: string;
    workerRole?: "talent" | "contractor";
  }>();
  const isWorkerView = workerRole === "talent" || workerRole === "contractor";
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const modalScreenHeight = Dimensions.get("screen").height;
  const styles = createStyles(scale, modalScreenHeight);
  const [jobPost, setJobPost] = useState<JobPost | null>(null);
  const [clientInfo, setClientInfo] = useState<ClientInfo | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [hasWorkerProposal, setHasWorkerProposal] = useState(false);
  const [gawaPointsBalance, setGawaPointsBalance] = useState(0);
  const [proposalsReceived, setProposalsReceived] = useState(0);
  const [credibilityScore, setCredibilityScore] = useState(75);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isJobInfoExpanded, setIsJobInfoExpanded] = useState(false);
  const [isDeleteModalVisible, setIsDeleteModalVisible] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isClientInfoExpanded, setIsClientInfoExpanded] = useState(false);
  const [isProposalScreenVisible, setIsProposalScreenVisible] = useState(false);
  const [expandedProposalId, setExpandedProposalId] = useState<string | null>(
    null,
  );
  const [isProposalSuccessModalVisible, setIsProposalSuccessModalVisible] =
    useState(false);
  const [
    isInsufficientPointsModalVisible,
    setIsInsufficientPointsModalVisible,
  ] = useState(false);
  const [isProposalCostInfoVisible, setIsProposalCostInfoVisible] =
    useState(false);
  const [isProposalCostRulesExpanded, setIsProposalCostRulesExpanded] =
    useState(false);
  const [isGawaPointsTopUpModalVisible, setIsGawaPointsTopUpModalVisible] =
    useState(false);
  const [proposalPointsCharged, setProposalPointsCharged] = useState(0);
  const [isPointsWalletModalVisible, setIsPointsWalletModalVisible] =
    useState(false);
  const [pointsTransactions, setPointsTransactions] = useState<
    GawaPointsTransaction[]
  >([]);
  const [isLoadingPointsTransactions, setIsLoadingPointsTransactions] =
    useState(false);
  const [pointsTransactionsError, setPointsTransactionsError] = useState<
    string | null
  >(null);
  const [proposalTitle, setProposalTitle] = useState("");
  const [proposalPrice, setProposalPrice] = useState("");
  const [proposalPriceType, setProposalPriceType] = useState<
    | "per_day"
    | "per_week"
    | "per_month"
    | "per_milestone"
    | "per_project"
    | "per_task"
  >("per_day");
  const [proposalMilestones, setProposalMilestones] = useState<string[]>([]);
  const [isPriceTypeDropdownOpen, setIsPriceTypeDropdownOpen] = useState(false);
  const [proposalDescription, setProposalDescription] = useState("");
  const [proposalSupportingImageUris, setProposalSupportingImageUris] =
    useState<string[]>([]);
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [isSubmittingProposal, setIsSubmittingProposal] = useState(false);
  const [hasConfirmedProposalAccuracy, setHasConfirmedProposalAccuracy] =
    useState(false);
  const [hasAgreedToProposalTerms, setHasAgreedToProposalTerms] =
    useState(false);
  const [proposalLegalDocument, setProposalLegalDocument] =
    useState<ProposalLegalDocument | null>(null);
  const [counterProposal, setCounterProposal] = useState<Proposal | null>(null);
  const [counterOfferPrice, setCounterOfferPrice] = useState("");
  const [counterOfferPriceType, setCounterOfferPriceType] = useState<
    | "per_day"
    | "per_week"
    | "per_month"
    | "per_milestone"
    | "per_project"
    | "per_task"
  >("per_task");
  const [isCounterPriceTypeDropdownOpen, setIsCounterPriceTypeDropdownOpen] =
    useState(false);
  const [counterOfferError, setCounterOfferError] = useState<string | null>(
    null,
  );
  const [proposalActionId, setProposalActionId] = useState<string | null>(null);
  const [proposalConfirmation, setProposalConfirmation] =
    useState<ProposalConfirmation | null>(null);
  const [proposalFeedback, setProposalFeedback] =
    useState<ProposalFeedback | null>(null);
  const [isCounterSuccessModalVisible, setIsCounterSuccessModalVisible] =
    useState(false);
  const [proposalToHire, setProposalToHire] = useState<Proposal | null>(null);
  const [hasConfirmedHiringTerms, setHasConfirmedHiringTerms] = useState(false);
  const [isHiringSuccessModalVisible, setIsHiringSuccessModalVisible] =
    useState(false);

  const loadDetails = useCallback(async () => {
    if (!jobPostId) {
      setLoadError("Job post not found.");
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Sign in to view this job post.");

      let postQuery = supabase
        .from("job_posts")
        .select(
          "job_post_id, client_id, job_title, job_trades, hiring_option, service_type, job_address, preferred_start_time, job_description, budget, payment_method, supporting_images_url, job_status, created_at, updated_at",
        )
        .eq("job_post_id", jobPostId);
      if (isWorkerView) {
        postQuery = postQuery
          .eq("job_status", "open")
          .eq("hiring_option", workerRole);
      } else {
        postQuery = postQuery.eq("client_id", user.id);
      }
      const { data: postData, error: postError } =
        await postQuery.maybeSingle();
      if (postError) throw postError;
      if (!postData) throw new Error("This job post could not be found.");

      let workerHasProposal = false;
      let workerPointBalance = 0;
      let jobProposalCount = 0;
      let workerCredibilityScore = 75;
      if (isWorkerView) {
        const [
          proposalResult,
          walletResult,
          competitionResult,
          credibilityResult,
        ] = await Promise.all([
          supabase
            .from("job_proposals")
            .select("proposal_id")
            .eq("job_post_id", jobPostId)
            .eq("proposer_id", user.id)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from("gawa_points_wallets")
            .select("balance")
            .eq("user_id", user.id)
            .maybeSingle(),
          supabase
            .from("job_proposals")
            .select("proposal_id", { count: "exact", head: true })
            .eq("job_post_id", jobPostId),
          supabase
            .from("users_table")
            .select("credibility_score")
            .eq("id", user.id)
            .maybeSingle(),
        ]);
        if (proposalResult.error) throw proposalResult.error;
        if (walletResult.error) throw walletResult.error;
        if (competitionResult.error) throw competitionResult.error;
        if (credibilityResult.error) throw credibilityResult.error;
        workerHasProposal = Boolean(proposalResult.data);
        workerPointBalance = walletResult.data?.balance ?? 0;
        jobProposalCount = competitionResult.count ?? 0;
        workerCredibilityScore =
          credibilityResult.data?.credibility_score ?? 75;
      }

      let loadedClientInfo: ClientInfo | null = null;
      if (isWorkerView) {
        const [clientResult, reviewsResult] = await Promise.all([
          supabase
            .from("users_table")
            .select("first_name, last_name, profile_image_url, phone, email")
            .eq("id", postData.client_id)
            .maybeSingle(),
          supabase
            .from("reviews")
            .select("rating")
            .eq("reviewee_id", postData.client_id),
        ]);
        if (clientResult.error)
          console.error(
            "Failed to load client information:",
            clientResult.error,
          );
        if (reviewsResult.error)
          console.error("Failed to load client reviews:", reviewsResult.error);

        const clientReviews = reviewsResult.data ?? [];
        loadedClientInfo = {
          first_name: clientResult.data?.first_name ?? null,
          last_name: clientResult.data?.last_name ?? null,
          profile_image_url: clientResult.data?.profile_image_url ?? null,
          phone: clientResult.data?.phone ?? null,
          email: clientResult.data?.email ?? null,
          average_rating:
            clientReviews.length > 0
              ? clientReviews.reduce(
                  (total, review) => total + Number(review.rating),
                  0,
                ) / clientReviews.length
              : null,
          review_count: clientReviews.length,
        };
      }

      let loadedProposals: Proposal[] = [];
      if (!isWorkerView) {
        const { data: proposalData, error: proposalsError } = await supabase
          .from("job_proposals")
          .select(
            "proposal_id, proposer_id, job_title, proposal_title, proposed_price, counter_offer_price, counter_offer_price_type, counter_offer_milestones, status, price_type, proposal_description, proposal_milestones, supporting_images_url, created_at, updated_at",
          )
          .eq("job_post_id", jobPostId)
          .neq("status", "declined")
          .order("created_at", { ascending: false });
        if (proposalsError) throw proposalsError;

        const proposalRows = (proposalData ?? []) as ProposalRow[];
        const proposerIds = [
          ...new Set(proposalRows.map((proposal) => proposal.proposer_id)),
        ];
        const proposerProfiles: Record<string, ProposalProfile> = {};
        const proposerNames: Record<string, string> = {};
        if (proposerIds.length > 0) {
          const { data: users, error: usersError } = await supabase
            .from("users_table")
            .select("id, first_name, last_name, profile_image_url")
            .in("id", proposerIds);
          if (usersError) throw usersError;
          const { data: reviews, error: reviewsError } = await supabase
            .from("reviews")
            .select("reviewee_id, rating")
            .in("reviewee_id", proposerIds);
          if (reviewsError) throw reviewsError;
          const reviewStats: Record<string, number[]> = {};
          for (const review of reviews ?? []) {
            if (!reviewStats[review.reviewee_id])
              reviewStats[review.reviewee_id] = [];
            reviewStats[review.reviewee_id].push(Number(review.rating));
          }
          for (const userRow of users ?? []) {
            const fullName = [userRow.first_name, userRow.last_name]
              .filter(Boolean)
              .join(" ")
              .trim();
            proposerNames[userRow.id] = fullName || "Gawa user";
            const ratings = reviewStats[userRow.id] ?? [];
            proposerProfiles[userRow.id] = {
              profile_image_url: userRow.profile_image_url ?? null,
              average_rating:
                ratings.length > 0
                  ? ratings.reduce((sum, rating) => sum + rating, 0) /
                    ratings.length
                  : null,
              review_count: ratings.length,
            };
          }
        }
        loadedProposals = proposalRows.map((proposal) => ({
          ...proposal,
          proposer_name: proposerNames[proposal.proposer_id] ?? "Gawa user",
          proposer_profile: proposerProfiles[proposal.proposer_id] ?? {
            profile_image_url: null,
            average_rating: null,
            review_count: 0,
          },
        }));
      }

      setJobPost(postData as JobPost);
      setClientInfo(loadedClientInfo);
      setProposals(loadedProposals);
      setHasWorkerProposal(workerHasProposal);
      setGawaPointsBalance(workerPointBalance);
      setProposalsReceived(jobProposalCount);
      setCredibilityScore(workerCredibilityScore);
    } catch (error) {
      console.error("Failed to load job post details:", error);
      setLoadError(
        error instanceof Error
          ? error.message
          : "Unable to load job post details.",
      );
      setJobPost(null);
      setClientInfo(null);
      setProposals([]);
      setHasWorkerProposal(false);
      setGawaPointsBalance(0);
      setProposalsReceived(0);
      setCredibilityScore(75);
    } finally {
      setIsLoading(false);
    }
  }, [isWorkerView, jobPostId, workerRole]);

  useFocusEffect(
    useCallback(() => {
      loadDetails();
    }, [loadDetails]),
  );
  useAutoRefresh(loadDetails);

  const closeGawaPointsTopUpModal = () => {
    setIsGawaPointsTopUpModalVisible(false);
  };

  const openGawaPointsWallet = async () => {
    setIsPointsWalletModalVisible(true);
    setIsLoadingPointsTransactions(true);
    setPointsTransactionsError(null);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Sign in to view your GAWA Points activity.");

      const { data, error } = await supabase
        .from("gawa_points_transactions")
        .select(
          "transaction_id, transaction_type, amount, description, created_at",
        )
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      setPointsTransactions((data ?? []) as GawaPointsTransaction[]);
    } catch (error) {
      console.error("Failed to load GAWA Points activity:", error);
      setPointsTransactionsError("Could not load GAWA Points activity.");
      setPointsTransactions([]);
    } finally {
      setIsLoadingPointsTransactions(false);
    }
  };

  const pickProposalSupportingImages = async () => {
    const remainingSlots =
      MAX_PROPOSAL_IMAGES - proposalSupportingImageUris.length;
    if (remainingSlots <= 0) return;

    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setProposalError(
          "Photo library permission is required to add supporting images.",
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: true,
        selectionLimit: remainingSlots,
        quality: 0.8,
      });
      if (!result.canceled) {
        setProposalSupportingImageUris((current) =>
          [...current, ...result.assets.map((asset) => asset.uri)].slice(
            0,
            MAX_PROPOSAL_IMAGES,
          ),
        );
        setProposalError(null);
      }
    } catch (error) {
      console.error("Failed to pick proposal images:", error);
      setProposalError("Could not open your photo library. Please try again.");
    }
  };

  const sendProposal = async () => {
    if (!jobPost) return;
    if (!hasConfirmedProposalAccuracy || !hasAgreedToProposalTerms) {
      setProposalError("Confirm both statements before sending your proposal.");
      return;
    }
    const amount = Number(proposalPrice.replace(/,/g, "").trim());
    const pointsCost = proposalCostEstimate.total;
    if (
      !proposalTitle.trim() ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !proposalDescription.trim()
    ) {
      setProposalError(
        "Enter a proposal title, a valid price, and a description.",
      );
      return;
    }
    if (
      proposalPriceType === "per_milestone" &&
      (proposalMilestones.length === 0 ||
        proposalMilestones.some((milestone) => !milestone.trim()))
    ) {
      setProposalError("Enter a description for every milestone.");
      return;
    }
    if (milestoneBudgetExceeded) {
      setProposalError(milestoneBudgetWarning);
      return;
    }
    if (proposalCostEstimate.baseCost === 0) {
      setProposalError(
        "This job does not have a valid budget for calculating GAWA Points.",
      );
      return;
    }
    if (gawaPointsBalance < pointsCost) {
      setIsProposalScreenVisible(false);
      setIsInsufficientPointsModalVisible(true);
      return;
    }

    setProposalError(null);
    setIsSubmittingProposal(true);
    const uploadedImagePaths: string[] = [];
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Sign in to send a proposal.");

      const imageUrls: string[] = [];
      const imageTimestamp = Date.now();
      for (const [index, uri] of proposalSupportingImageUris.entries()) {
        const extensionFromUri =
          uri.split("?")[0].split(".").pop()?.toLowerCase() ?? "jpg";
        const fileExtension = [
          "jpg",
          "jpeg",
          "png",
          "webp",
          "heic",
          "heif",
        ].includes(extensionFromUri)
          ? extensionFromUri
          : "jpg";
        const contentType =
          fileExtension === "jpg" || fileExtension === "jpeg"
            ? "image/jpeg"
            : `image/${fileExtension}`;
        const path = `${user.id}/${imageTimestamp}-${index}.${fileExtension}`;
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) {
          bytes[byteIndex] = binary.charCodeAt(byteIndex);
        }

        const storage = supabase.storage.from(JOB_IMAGES_BUCKET);
        const { error: uploadError } = await storage.upload(path, bytes, {
          contentType,
        });
        if (uploadError) throw uploadError;
        uploadedImagePaths.push(path);
        imageUrls.push(storage.getPublicUrl(path).data.publicUrl);
      }

      const { data, error } = await supabase.rpc(
        "create_job_proposal_with_points",
        {
          p_job_post_id: jobPost.job_post_id,
          p_proposal_title: proposalTitle.trim(),
          p_proposed_price: amount,
          p_price_type: proposalPriceType,
          p_proposal_description: proposalDescription.trim(),
          p_supporting_images_url: imageUrls.length > 0 ? imageUrls : null,
          p_proposal_milestones:
            proposalPriceType === "per_milestone"
              ? proposalMilestones.map((milestone) => milestone.trim())
              : null,
        },
      );
      if (error) throw error;
      const receipt = (Array.isArray(data) ? data[0] : data) as {
        proposal_id: string;
        points_charged: number;
        points_balance: number;
      } | null;
      if (!receipt)
        throw new Error(
          "Proposal sent, but its GAWA Points receipt could not be loaded.",
        );
      await notifyInteraction({
        entity: "job_proposal",
        entityId: receipt.proposal_id,
        event: "proposal_received",
      });

      setIsProposalScreenVisible(false);
      setHasWorkerProposal(true);
      setProposalPointsCharged(Number(receipt.points_charged));
      setGawaPointsBalance(Number(receipt.points_balance));
      setProposalsReceived((count) => count + 1);
      setProposalTitle("");
      setProposalPrice("");
      setProposalPriceType("per_day");
      setProposalMilestones([]);
      setProposalDescription("");
      setProposalSupportingImageUris([]);
      setHasConfirmedProposalAccuracy(false);
      setHasAgreedToProposalTerms(false);
      setIsPriceTypeDropdownOpen(false);
      setIsProposalSuccessModalVisible(true);
    } catch (error) {
      console.error("Failed to send proposal:", error);
      if (uploadedImagePaths.length > 0) {
        const { error: cleanupError } = await getSupabaseClient()
          .storage.from(JOB_IMAGES_BUCKET)
          .remove(uploadedImagePaths);
        if (cleanupError)
          console.error("Failed to clean up proposal images:", cleanupError);
      }
      setProposalError(
        error instanceof Error
          ? error.message
          : "Could not send your proposal. Please try again.",
      );
    } finally {
      setIsSubmittingProposal(false);
    }
  };

  const respondToProposal = async (
    proposalId: string,
    action: "accept" | "counter" | "accept_counter" | "decline_counter",
    counterPrice: number | null = null,
  ) => {
    setProposalActionId(proposalId);
    try {
      const supabase = getSupabaseClient();
      const { error } =
        action === "counter"
          ? await supabase.rpc("counter_job_proposal", {
              p_proposal_id: proposalId,
              p_counter_price: counterPrice,
              p_counter_price_type: counterOfferPriceType,
              p_counter_milestones:
                counterOfferPriceType === "per_milestone"
                  ? (counterProposal?.proposal_milestones?.map((milestone) =>
                      milestone.trim(),
                    ) ?? null)
                  : null,
            })
          : await supabase.rpc("respond_to_job_proposal", {
              p_proposal_id: proposalId,
              p_action: action,
              p_counter_price: counterPrice,
            });
      if (error) throw error;
      const notificationEvent =
        action === "counter"
          ? "proposal_countered"
          : action === "accept"
            ? "proposal_accepted"
            : action === "accept_counter"
              ? "counter_accepted"
              : "counter_declined";
      await notifyInteraction({
        entity: "job_proposal",
        entityId: proposalId,
        event: notificationEvent,
      });

      setCounterProposal(null);
      setCounterOfferPrice("");
      setCounterOfferPriceType("per_task");
      setIsCounterPriceTypeDropdownOpen(false);
      setCounterOfferError(null);
      await loadDetails();
      if (action === "counter") {
        setIsCounterSuccessModalVisible(true);
      } else if (action === "accept") {
        setIsHiringSuccessModalVisible(true);
      } else {
        setProposalFeedback({
          title: "Proposal updated",
          message:
            action === "accept_counter"
              ? "The proposal has been accepted and the job assigned."
              : "The counter-offer has been declined.",
        });
      }
    } catch (error) {
      console.error("Failed to respond to job proposal:", error);
      const message =
        error instanceof Error
          ? error.message
          : "Could not update this proposal.";
      if (action === "counter") {
        setCounterOfferError(message);
      } else {
        setProposalFeedback({ title: "Could not update proposal", message });
      }
    } finally {
      setProposalActionId(null);
    }
  };

  const rejectProposal = async (proposal: Proposal) => {
    setProposalActionId(proposal.proposal_id);
    try {
      const { error } = await getSupabaseClient().rpc("reject_job_proposal", {
        p_proposal_id: proposal.proposal_id,
      });
      if (error) throw error;
      await notifyInteraction({
        entity: "job_proposal",
        entityId: proposal.proposal_id,
        event: "proposal_rejected",
      });
      await loadDetails();
      setProposalFeedback({
        title: "Proposal rejected",
        message: "The proposal has been declined.",
      });
    } catch (error) {
      console.error("Failed to reject job proposal:", error);
      setProposalFeedback({
        title: "Could not reject proposal",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setProposalActionId(null);
    }
  };

  const confirmProposalRejection = (proposal: Proposal) => {
    setProposalConfirmation({ proposal, action: "reject" });
  };

  const submitCounterOffer = () => {
    const amount = Number(counterOfferPrice.replace(/,/g, "").trim());
    if (!counterProposal || !Number.isFinite(amount) || amount <= 0) {
      setCounterOfferError("Enter a valid counter-offer price.");
      return;
    }
    if (
      counterOfferPriceType === "per_milestone" &&
      (!counterProposal.proposal_milestones?.length ||
        counterProposal.proposal_milestones.some(
          (milestone) => !milestone.trim(),
        ))
    ) {
      setCounterOfferError(
        "Per Milestone pricing requires milestones in the worker's proposal.",
      );
      return;
    }
    setCounterOfferError(null);
    void respondToProposal(counterProposal.proposal_id, "counter", amount);
  };

  const confirmProposalAcceptance = (proposal: Proposal) => {
    setProposalConfirmation({ proposal, action: "accept" });
  };

  const continueProposalConfirmation = () => {
    if (!proposalConfirmation) return;
    const { proposal, action } = proposalConfirmation;
    setProposalConfirmation(null);
    if (action === "accept") {
      setProposalToHire(proposal);
      setHasConfirmedHiringTerms(false);
    } else {
      void rejectProposal(proposal);
    }
  };

  const archiveJobPost = async () => {
    if (!jobPost) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const { error } = await getSupabaseClient().rpc("archive_job_post", {
        p_job_post_id: jobPost.job_post_id,
      });
      if (error) throw error;
      setIsDeleteModalVisible(false);
      router.back();
    } catch (error) {
      console.error("Failed to archive job post:", error);
      setDeleteError(
        error instanceof Error
          ? error.message
          : "Could not archive this job post. Please try again.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const status = jobPost?.job_status?.trim() || "open";
  const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
  const isOpen = status.toLowerCase() === "open";
  const isArchivable =
    !isWorkerView &&
    (["declined", "closed", "completed"].includes(status.toLowerCase()) ||
      (status.toLowerCase() === "open" && proposals.length === 0));
  const proposalCostEstimate = getProposalPointCost(
    jobPost?.budget ?? null,
    jobPost?.hiring_option ?? "talent",
    proposalsReceived,
    credibilityScore,
  );
  const proposedPriceAmount = Number(proposalPrice.replace(/,/g, "").trim());
  const totalMilestonePayment =
    Number.isFinite(proposedPriceAmount) && proposedPriceAmount > 0
      ? proposedPriceAmount * proposalMilestones.length
      : null;
  const jobBudgetAmount = Number(jobPost?.budget ?? 0);
  const milestoneBudgetExceeded =
    proposalPriceType === "per_milestone" &&
    totalMilestonePayment !== null &&
    Number.isFinite(jobBudgetAmount) &&
    jobBudgetAmount > 0 &&
    totalMilestonePayment > jobBudgetAmount;
  const milestoneBudgetWarning = `Total milestone payment exceeds the budget of ₱${jobBudgetAmount.toLocaleString(
    "en-PH",
    { minimumFractionDigits: 2, maximumFractionDigits: 2 },
  )}.`;

  if (proposalToHire) {
    return (
      <View style={styles.screen}>
        <View style={styles.hiringReviewScreenHeader}>
          <TouchableOpacity
            style={styles.backButton}
            activeOpacity={0.8}
            onPress={() => {
              if (proposalActionId === null) setProposalToHire(null);
            }}
            accessibilityLabel="Back to job details"
          >
            <ArrowLeft size={18} color={TEXT_DARK} />
          </TouchableOpacity>
          <Text style={styles.hiringReviewScreenTitle}>
            Review &amp; Confirm
          </Text>
        </View>
        <ScrollView
          style={styles.hiringReviewScreenScroll}
          contentContainerStyle={styles.hiringReviewScreenContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.hiringReviewIntro}>
            Review the following details before completing the hiring process
            for {proposalToHire.proposer_name}.
          </Text>
          <Text style={styles.hiringReviewHeading}>Scope of Work</Text>
          <Text style={styles.hiringReviewText}>
            Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer
            vitae sem vel augue tincidunt consequat. Praesent commodo, justo at
            facilisis consequat, libero neque suscipit erat, vitae posuere lorem
            ipsum non velit. Curabitur at nibh sed arcu tincidunt consequat.
            Donec vitae mauris ac nulla interdum luctus. Sed euismod, nisl at
            tincidunt facilisis, justo lorem posuere magna, vitae pulvinar neque
            erat non erat.
          </Text>
          <Text style={styles.hiringReviewHeading}>Payment Terms</Text>
          <Text style={styles.hiringReviewText}>
            Lorem ipsum dolor sit amet, consectetur adipiscing elit. Quisque
            feugiat, sem at consequat aliquet, neque lorem vulputate nunc, vitae
            feugiat lorem arcu sed justo. Payment details, milestones, and
            approved adjustments must remain within GAWA. Any applicable terms
            will be recorded with the job assignment.
          </Text>
          <Text style={styles.hiringReviewHeading}>Platform Rules</Text>
          <Text style={styles.hiringReviewText}>
            Lorem ipsum dolor sit amet, consectetur adipiscing elit. Keep
            communication and agreements on the platform, respect all
            participants, and report concerns through GAWA. Do not request or
            send payments outside the platform or through third parties.
          </Text>
          <TouchableOpacity
            style={styles.hiringAgreementRow}
            activeOpacity={0.8}
            onPress={() => setHasConfirmedHiringTerms((checked) => !checked)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: hasConfirmedHiringTerms }}
          >
            <View
              style={[
                styles.hiringCheckbox,
                hasConfirmedHiringTerms && styles.hiringCheckboxChecked,
              ]}
            >
              {hasConfirmedHiringTerms && <Check size={15} color="#FFFFFF" />}
            </View>
            <Text style={styles.hiringAgreementText}>
              I have reviewed all details and agree to the platform rules and
              hiring terms.
            </Text>
          </TouchableOpacity>
          <View style={styles.hiringScreenActions}>
            <TouchableOpacity
              style={[
                styles.modalButton,
                styles.hiringScreenActionButton,
                styles.sendProposalModalButton,
                !hasConfirmedHiringTerms && styles.hiringButtonDisabled,
              ]}
              activeOpacity={0.8}
              disabled={!hasConfirmedHiringTerms || proposalActionId !== null}
              onPress={() => {
                const proposalId = proposalToHire.proposal_id;
                setProposalToHire(null);
                void respondToProposal(proposalId, "accept");
              }}
            >
              {proposalActionId !== null && (
                <ActivityIndicator size="small" color="#FFFFFF" />
              )}
              <Text style={styles.modalDeleteText}>
                {proposalActionId !== null ? "Hiring..." : "Complete Hiring"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.modalButton,
                styles.hiringScreenActionButton,
                styles.modalCancelButton,
              ]}
              activeOpacity={0.8}
              disabled={proposalActionId !== null}
              onPress={() => setProposalToHire(null)}
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {!isProposalScreenVisible && (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => router.back()}
              activeOpacity={0.8}
              accessibilityLabel="Go back"
            >
              <ArrowLeft size={18} color={TEXT_DARK} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Job Details</Text>
            {jobPost && !isWorkerView && (
              <View style={styles.headerActions}>
                {proposals.length === 0 && (
                  <TouchableOpacity
                    style={styles.headerActionButton}
                    onPress={() =>
                      router.push({
                        pathname: "/jobs",
                        params: { jobPostId: jobPost.job_post_id },
                      } as never)
                    }
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Edit job post"
                  >
                    <Pencil size={16} color={TEXT_MUTED} />
                  </TouchableOpacity>
                )}
                {isArchivable && (
                  <TouchableOpacity
                    style={[
                      styles.headerActionButton,
                      styles.deleteActionButton,
                    ]}
                    onPress={() => {
                      setDeleteError(null);
                      setIsDeleteModalVisible(true);
                    }}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Archive job post"
                  >
                    <Trash2 size={16} color="#C83E3E" />
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>

          {isLoading ? (
            <View style={styles.stateContainer}>
              <ActivityIndicator color={ORANGE} />
            </View>
          ) : loadError ? (
            <View style={styles.stateContainer}>
              <Text style={styles.stateTitle}>Unable to load job details</Text>
              <Text style={styles.mutedText}>{loadError}</Text>
              <TouchableOpacity
                style={styles.retryButton}
                onPress={loadDetails}
                activeOpacity={0.8}
              >
                <Text style={styles.retryText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : jobPost ? (
            <>
              <Text style={styles.title}>{jobPost.job_title}</Text>
              <View style={styles.statusLine}>
                <Text style={styles.statusLabel}>Status</Text>
                <View style={styles.statusActions}>
                  <View
                    style={[
                      styles.statusBadge,
                      isOpen ? styles.openBadge : styles.closedBadge,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        isOpen
                          ? styles.openStatusText
                          : styles.closedStatusText,
                      ]}
                    >
                      {statusLabel}
                    </Text>
                  </View>
                  {isWorkerView && (
                    <ReportIssueButton
                      targetType="job_post"
                      targetId={jobPost.job_post_id}
                      targetTitle={jobPost.job_title}
                      reportTitle="Report Job Post"
                      compact
                    />
                  )}
                </View>
              </View>

              <View style={styles.jobInfoDropdown}>
                <TouchableOpacity
                  style={styles.jobInfoHeader}
                  onPress={() => setIsJobInfoExpanded((expanded) => !expanded)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isJobInfoExpanded }}
                >
                  <View style={styles.jobInfoHeading}>
                    <Briefcase size={17} color={ORANGE} />
                    <Text style={styles.sectionTitle}>Job Info</Text>
                  </View>
                  {isJobInfoExpanded ? (
                    <ChevronUp size={19} color={TEXT_MUTED} />
                  ) : (
                    <ChevronDown size={19} color={TEXT_MUTED} />
                  )}
                </TouchableOpacity>
                {isJobInfoExpanded && (
                  <View style={styles.jobInfoContent}>
                    <DetailRow
                      label="Trades"
                      value={jobPost.job_trades?.join(", ")}
                      styles={styles}
                    />
                    <DetailRow
                      label="Service type"
                      value={jobPost.service_type}
                      styles={styles}
                    />
                    {jobPost.service_type?.toLowerCase() === "home service" && (
                      <DetailRow
                        label="Address"
                        value={jobPost.job_address}
                        styles={styles}
                      />
                    )}
                    <DetailRow
                      label="Preferred start"
                      value={jobPost.preferred_start_time}
                      styles={styles}
                    />
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Description</Text>
                      <Text
                        style={styles.detailValue}
                        numberOfLines={2}
                        ellipsizeMode="tail"
                      >
                        {jobPost.job_description?.trim() || "Not provided"}
                      </Text>
                    </View>
                    <DetailRow
                      label="Budget"
                      value={formatBudget(jobPost.budget)}
                      styles={styles}
                    />
                    <DetailRow
                      label="Payment methods"
                      value={jobPost.payment_method?.join(", ")}
                      styles={styles}
                    />
                    {jobPost.supporting_images_url?.some((imageUrl) =>
                      Boolean(imageUrl?.trim()),
                    ) && (
                      <View style={styles.imageGroup}>
                        <Text style={styles.detailLabel}>
                          Supporting images
                        </Text>
                        <ImageStrip
                          images={jobPost.supporting_images_url ?? []}
                          styles={styles}
                        />
                      </View>
                    )}
                  </View>
                )}
              </View>

              {isWorkerView && (
                <View style={styles.jobInfoDropdown}>
                  <TouchableOpacity
                    style={styles.jobInfoHeader}
                    onPress={() =>
                      setIsClientInfoExpanded((expanded) => !expanded)
                    }
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isClientInfoExpanded }}
                  >
                    <View style={styles.jobInfoHeading}>
                      <UserRound size={17} color={ORANGE} />
                      <Text style={styles.sectionTitle}>Client Info</Text>
                    </View>
                    {isClientInfoExpanded ? (
                      <ChevronUp size={19} color={TEXT_MUTED} />
                    ) : (
                      <ChevronDown size={19} color={TEXT_MUTED} />
                    )}
                  </TouchableOpacity>
                  {isClientInfoExpanded && (
                    <View style={styles.jobInfoContent}>
                      <View style={styles.clientProfileCard}>
                        <View style={styles.clientProfileHeader}>
                          {clientInfo?.profile_image_url ? (
                            <Image
                              source={{ uri: clientInfo.profile_image_url }}
                              style={styles.clientProfileImage}
                              resizeMode="cover"
                            />
                          ) : (
                            <View
                              style={[
                                styles.clientProfileImage,
                                styles.clientProfileImageFallback,
                              ]}
                            >
                              <Text style={styles.clientProfileInitials}>
                                {initials(
                                  clientInfo?.first_name ?? null,
                                  clientInfo?.last_name ?? null,
                                )}
                              </Text>
                            </View>
                          )}
                          <View style={styles.clientProfileIdentity}>
                            <Text
                              style={styles.clientProfileName}
                              numberOfLines={2}
                            >
                              {[clientInfo?.first_name, clientInfo?.last_name]
                                .filter(Boolean)
                                .join(" ") || "Gawa client"}
                            </Text>
                            <View style={styles.clientRatingRow}>
                              <Star
                                size={14}
                                color="#F5A623"
                                fill={
                                  clientInfo?.average_rating
                                    ? "#F5A623"
                                    : "transparent"
                                }
                              />
                              <Text style={styles.clientRatingText}>
                                {clientInfo?.average_rating === null ||
                                clientInfo?.average_rating === undefined
                                  ? `Not rated (${clientInfo?.review_count ?? 0})`
                                  : `${clientInfo.average_rating.toFixed(1)} (${clientInfo.review_count} ${clientInfo.review_count === 1 ? "review" : "reviews"})`}
                              </Text>
                            </View>
                          </View>
                        </View>
                        <View style={styles.clientContactList}>
                          <View style={styles.clientContactRow}>
                            <Phone size={14} color={TEXT_MUTED} />
                            <Text style={styles.clientContactText}>
                              {clientInfo?.phone ||
                                "Mobile number not provided"}
                            </Text>
                          </View>
                          <View style={styles.clientContactRow}>
                            <Mail size={14} color={TEXT_MUTED} />
                            <Text style={styles.clientContactText}>
                              {clientInfo?.email || "Email not provided"}
                            </Text>
                          </View>
                        </View>
                      </View>
                      <TouchableOpacity
                        style={styles.viewProfileButton}
                        activeOpacity={0.8}
                        onPress={() =>
                          router.push({
                            pathname: "/talents/[userId]" as never,
                            params: { userId: jobPost.client_id },
                          } as never)
                        }
                      >
                        <Text style={styles.viewProfileButtonText}>
                          View Profile
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}

              {isWorkerView && (isOpen || hasWorkerProposal) && (
                <>
                  {!hasWorkerProposal && (
                    <>
                      <View style={styles.proposalPointsRow}>
                        <TouchableOpacity
                          style={styles.proposalCostInfoButton}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityLabel="Show proposal cost calculation"
                          onPress={() => setIsProposalCostInfoVisible(true)}
                        >
                          <Info size={18} color={ORANGE} />
                        </TouchableOpacity>
                        <Text style={styles.proposalPointsRequired}>
                          GAWA Points required: {proposalCostEstimate.total}
                        </Text>
                        <TouchableOpacity
                          style={styles.pointsBalanceButton}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityLabel={`Open GAWA Points activity. Balance ${gawaPointsBalance}`}
                          onPress={() => {
                            void openGawaPointsWallet();
                          }}
                        >
                          <Text style={styles.pointsBalanceButtonText}>
                            Balance: {gawaPointsBalance}
                          </Text>
                          <ChevronRight size={14} color={ORANGE} />
                        </TouchableOpacity>
                      </View>
                      {proposalCostEstimate.credibilityModifier !== 0 && (
                        <Text style={styles.proposalPointsAdjustment}>
                          Credibility{" "}
                          {proposalCostEstimate.credibilityModifier < 0
                            ? "discount"
                            : "surcharge"}
                          : {Math.abs(proposalCostEstimate.credibilityModifier)}{" "}
                          GAWA Point
                          {Math.abs(
                            proposalCostEstimate.credibilityModifier,
                          ) === 1
                            ? ""
                            : "s"}
                        </Text>
                      )}
                    </>
                  )}
                  <TouchableOpacity
                    style={styles.workerProposalButton}
                    activeOpacity={0.85}
                    onPress={() => {
                      if (hasWorkerProposal) {
                        router.push(`/${workerRole}/proposals` as never);
                        return;
                      }
                      if (gawaPointsBalance < proposalCostEstimate.total) {
                        setIsInsufficientPointsModalVisible(true);
                        return;
                      }
                      setProposalError(null);
                      setProposalPriceType("per_day");
                      setProposalMilestones([]);
                      setProposalSupportingImageUris([]);
                      setHasConfirmedProposalAccuracy(false);
                      setHasAgreedToProposalTerms(false);
                      setIsPriceTypeDropdownOpen(false);
                      setIsProposalScreenVisible(true);
                    }}
                  >
                    <Text style={styles.workerProposalButtonText}>
                      {hasWorkerProposal
                        ? "View Proposal"
                        : gawaPointsBalance < proposalCostEstimate.total
                          ? "Top Up GAWA Points"
                          : "Send Proposal"}
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {!isWorkerView && (
                <>
                  <View style={styles.proposalsHeader}>
                    <View style={styles.sectionHeading}>
                      <Users size={17} color={ORANGE} />
                      <Text style={styles.sectionTitle}>Proposals</Text>
                    </View>
                    <Text style={styles.proposalCount}>{proposals.length}</Text>
                  </View>
                  {proposals.length === 0 ? (
                    <Text style={styles.mutedText}>No proposals yet.</Text>
                  ) : (
                    <View style={styles.proposalList}>
                      {proposals.map((proposal) => (
                        <View
                          key={proposal.proposal_id}
                          style={styles.proposalCard}
                        >
                          <TouchableOpacity
                            style={styles.proposalSummary}
                            activeOpacity={0.8}
                            onPress={() =>
                              setExpandedProposalId((current) =>
                                current === proposal.proposal_id
                                  ? null
                                  : proposal.proposal_id,
                              )
                            }
                            accessibilityRole="button"
                            accessibilityState={{
                              expanded:
                                expandedProposalId === proposal.proposal_id,
                            }}
                          >
                            <View style={styles.proposalSummaryCopy}>
                              <Text style={styles.proposalTitle}>
                                {proposal.proposal_title}
                              </Text>
                              <View style={styles.proposalSummaryMeta}>
                                <Text
                                  style={
                                    proposal.status === "accepted"
                                      ? styles.acceptedProposalLabel
                                      : styles.proposalPrice
                                  }
                                >
                                  {proposal.status === "accepted"
                                    ? "Accepted"
                                    : formatPrice(
                                        proposal.proposed_price,
                                        proposal.price_type,
                                      )}
                                </Text>
                              </View>
                            </View>
                            {expandedProposalId === proposal.proposal_id ? (
                              <ChevronUp size={19} color={TEXT_MUTED} />
                            ) : (
                              <ChevronDown size={19} color={TEXT_MUTED} />
                            )}
                          </TouchableOpacity>
                          {expandedProposalId === proposal.proposal_id && (
                            <View style={styles.proposalExpanded}>
                              <View style={styles.proposerProfile}>
                                {proposal.proposer_profile.profile_image_url ? (
                                  <Image
                                    source={{
                                      uri: proposal.proposer_profile
                                        .profile_image_url,
                                    }}
                                    style={styles.proposerImage}
                                    resizeMode="cover"
                                  />
                                ) : (
                                  <View
                                    style={[
                                      styles.proposerImage,
                                      styles.proposerImageFallback,
                                    ]}
                                  >
                                    <Text style={styles.proposerInitials}>
                                      {initials(
                                        proposal.proposer_name.split(" ")[0] ??
                                          null,
                                        proposal.proposer_name
                                          .split(" ")
                                          .slice(1)
                                          .join(" ") || null,
                                      )}
                                    </Text>
                                  </View>
                                )}
                                <View style={styles.proposerProfileCopy}>
                                  <Text style={styles.proposerProfileName}>
                                    {proposal.proposer_name}
                                  </Text>
                                  <View style={styles.proposerRating}>
                                    <Star
                                      size={14}
                                      color="#F5A623"
                                      fill={
                                        proposal.proposer_profile.average_rating
                                          ? "#F5A623"
                                          : "transparent"
                                      }
                                    />
                                    <Text style={styles.proposerRatingText}>
                                      {proposal.proposer_profile
                                        .average_rating === null
                                        ? `Not rated (${proposal.proposer_profile.review_count})`
                                        : `${proposal.proposer_profile.average_rating.toFixed(1)} (${proposal.proposer_profile.review_count} reviews)`}
                                    </Text>
                                  </View>
                                </View>
                              </View>
                              {proposal.status === "countered" ? (
                                proposal.counter_offer_price !== null && (
                                  <Text style={styles.counterOfferPrice}>
                                    Your offer:{" "}
                                    {formatPrice(
                                      proposal.counter_offer_price,
                                      proposal.counter_offer_price_type ??
                                        proposal.price_type,
                                    )}
                                  </Text>
                                )
                              ) : proposal.status === "declined" &&
                                proposal.counter_offer_price !== null ? (
                                <Text style={styles.proposalStatus}>
                                  Declined Counter-offer
                                </Text>
                              ) : (
                                <Text style={styles.proposalStatus}>
                                  {proposal.status[0].toUpperCase() +
                                    proposal.status.slice(1)}
                                </Text>
                              )}
                              <Text style={styles.proposalDescription}>
                                {proposal.proposal_description}
                              </Text>
                              {(proposal.status === "countered"
                                ? (proposal.counter_offer_price_type ??
                                  proposal.price_type)
                                : proposal.price_type) === "per_milestone" &&
                              (proposal.status === "countered"
                                ? (proposal.counter_offer_milestones ??
                                  proposal.proposal_milestones)
                                : proposal.proposal_milestones
                              )?.length ? (
                                <View style={styles.proposalMilestones}>
                                  <Text style={styles.proposalMilestonesTitle}>
                                    Milestones
                                  </Text>
                                  {(proposal.status === "countered"
                                    ? (proposal.counter_offer_milestones ??
                                      proposal.proposal_milestones)
                                    : proposal.proposal_milestones)!.map(
                                    (milestone, index) => (
                                      <Text
                                        key={`${proposal.proposal_id}-milestone-${index}`}
                                        style={styles.proposalMilestoneText}
                                      >
                                        {`Milestone ${index + 1}: ${milestone}`}
                                      </Text>
                                    ),
                                  )}
                                  <View
                                    style={styles.proposalMilestoneTotalRow}
                                  >
                                    <Text
                                      style={styles.proposalMilestonesTitle}
                                    >
                                      {proposal.status === "countered"
                                        ? "Total counter-offer payment"
                                        : "Total milestone payment"}
                                    </Text>
                                    <Text style={styles.proposalMilestoneTotal}>
                                      {`₱${(
                                        Number(
                                          proposal.status === "countered" &&
                                            proposal.counter_offer_price !==
                                              null
                                            ? proposal.counter_offer_price
                                            : proposal.proposed_price,
                                        ) *
                                        (proposal.status === "countered"
                                          ? (proposal.counter_offer_milestones
                                              ?.length ??
                                            proposal.proposal_milestones
                                              ?.length ??
                                            0)
                                          : (proposal.proposal_milestones
                                              ?.length ?? 0))
                                      ).toLocaleString("en-PH", {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}`}
                                    </Text>
                                  </View>
                                </View>
                              ) : null}
                              <ImageStrip
                                images={proposal.supporting_images_url ?? []}
                                styles={styles}
                              />
                              <View style={styles.proposalDates}>
                                <View style={styles.proposalDateHeader}>
                                  <Text style={styles.proposalDate}>
                                    Submitted {formatDate(proposal.created_at)}
                                  </Text>
                                  <ReportIssueButton
                                    targetType="job_proposal"
                                    targetId={proposal.proposal_id}
                                    targetTitle={proposal.proposal_title}
                                    reportTitle="Report Job Proposal"
                                    compact
                                  />
                                </View>
                                {proposal.updated_at !==
                                  proposal.created_at && (
                                  <Text style={styles.proposalDate}>
                                    Updated {formatDate(proposal.updated_at)}
                                  </Text>
                                )}
                              </View>
                              {isOpen &&
                                (proposal.status === "pending" ||
                                  (proposal.status === "declined" &&
                                    proposal.counter_offer_price !== null)) && (
                                  <View style={styles.proposalActions}>
                                    <TouchableOpacity
                                      style={styles.rejectButton}
                                      activeOpacity={0.8}
                                      disabled={proposalActionId !== null}
                                      onPress={() =>
                                        confirmProposalRejection(proposal)
                                      }
                                    >
                                      {proposalActionId ===
                                      proposal.proposal_id ? (
                                        <ActivityIndicator
                                          size="small"
                                          color="#B42318"
                                        />
                                      ) : (
                                        <Text style={styles.rejectButtonText}>
                                          Reject
                                        </Text>
                                      )}
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                      style={styles.counterButton}
                                      activeOpacity={0.8}
                                      disabled={proposalActionId !== null}
                                      onPress={() => {
                                        setCounterProposal(proposal);
                                        setCounterOfferPrice(
                                          String(proposal.proposed_price),
                                        );
                                        setCounterOfferPriceType(
                                          proposal.price_type === "per_day" ||
                                            (jobPost.hiring_option ===
                                              "contractor" &&
                                              [
                                                "per_week",
                                                "per_month",
                                                "per_milestone",
                                                "per_project",
                                              ].includes(proposal.price_type))
                                            ? (proposal.price_type as typeof counterOfferPriceType)
                                            : "per_task",
                                        );
                                        setIsCounterPriceTypeDropdownOpen(
                                          false,
                                        );
                                        setCounterOfferError(null);
                                      }}
                                    >
                                      <Text style={styles.counterButtonText}>
                                        Counter Offer
                                      </Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                      style={styles.acceptButton}
                                      activeOpacity={0.8}
                                      disabled={proposalActionId !== null}
                                      onPress={() =>
                                        confirmProposalAcceptance(proposal)
                                      }
                                    >
                                      {proposalActionId ===
                                      proposal.proposal_id ? (
                                        <ActivityIndicator
                                          size="small"
                                          color="#FFFFFF"
                                        />
                                      ) : (
                                        <Text style={styles.acceptButtonText}>
                                          Accept
                                        </Text>
                                      )}
                                    </TouchableOpacity>
                                  </View>
                                )}
                            </View>
                          )}
                        </View>
                      ))}
                    </View>
                  )}
                </>
              )}
            </>
          ) : null}
        </ScrollView>
      )}
      <Modal
        visible={isDeleteModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isDeleting) setIsDeleteModalVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.deleteModal}>
            <View style={styles.modalIcon}>
              <Trash2 size={21} color="#C83E3E" />
            </View>
            <Text style={styles.modalTitle}>
              {deleteError ? "Unable to archive job post" : "Archive job post?"}
            </Text>
            <Text style={styles.modalMessage}>
              {deleteError ??
                `“${jobPost?.job_title || "Untitled job"}” will be hidden from your Job Posts list. Its details and proposals will remain saved.`}
            </Text>
            {deleteError ? (
              <TouchableOpacity
                style={[styles.modalButton, styles.modalCancelButton]}
                onPress={() => {
                  setIsDeleteModalVisible(false);
                  setDeleteError(null);
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.modalCancelText}>Close</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.modalCancelButton]}
                  onPress={() => setIsDeleteModalVisible(false)}
                  disabled={isDeleting}
                  activeOpacity={0.8}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalButton, styles.modalDeleteButton]}
                  onPress={() => {
                    void archiveJobPost();
                  }}
                  disabled={isDeleting}
                  activeOpacity={0.8}
                >
                  {isDeleting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Trash2 size={15} color="#FFFFFF" />
                  )}
                  <Text style={styles.modalDeleteText}>
                    {isDeleting ? "Archiving..." : "Archive"}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>
      {jobPost && isProposalScreenVisible && (
        <View style={styles.proposalScreen}>
          <View style={styles.proposalScreenHeader}>
            <TouchableOpacity
              style={styles.backButton}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Back to job details"
              disabled={isSubmittingProposal}
              onPress={() => setIsProposalScreenVisible(false)}
            >
              <ArrowLeft size={18} color={TEXT_DARK} />
            </TouchableOpacity>
            <Text style={styles.proposalScreenTitle}>Send Proposal</Text>
          </View>
          <ScrollView
            style={styles.proposalScreenScroll}
            contentContainerStyle={styles.proposalModalContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.proposalFieldLabel}>
              Proposal Title <Text style={styles.requiredAsterisk}>*</Text>
            </Text>
            <TextInput
              style={styles.proposalInput}
              value={proposalTitle}
              onChangeText={setProposalTitle}
              placeholder="e.g. Electrical repair service"
              placeholderTextColor={TEXT_MUTED}
              autoCapitalize="words"
              maxLength={120}
            />
            <View style={styles.proposalPriceLabelRow}>
              <Text style={styles.proposalFieldLabel}>
                Proposed Price <Text style={styles.requiredAsterisk}>*</Text>
              </Text>
              {jobPost.budget !== null && (
                <Text style={styles.clientBudgetHint}>
                  Client budget: {formatBudget(jobPost.budget)}
                </Text>
              )}
            </View>
            <View style={styles.priceAndBasisRow}>
              <TextInput
                style={[styles.proposalInput, styles.proposalPriceInput]}
                value={proposalPrice}
                onChangeText={setProposalPrice}
                placeholder="Price (PHP)"
                placeholderTextColor={TEXT_MUTED}
                keyboardType="decimal-pad"
              />
              <View style={styles.priceBasisDropdownWrap}>
                <TouchableOpacity
                  style={styles.priceBasisDropdownButton}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Select price basis"
                  accessibilityState={{ expanded: isPriceTypeDropdownOpen }}
                  onPress={() => setIsPriceTypeDropdownOpen((open) => !open)}
                >
                  <Text style={styles.priceBasisDropdownText} numberOfLines={1}>
                    {proposalPriceType === "per_day"
                      ? "Per Day"
                      : proposalPriceType === "per_task"
                        ? "Per Task"
                        : proposalPriceType === "per_week"
                          ? "Per Week"
                          : proposalPriceType === "per_month"
                            ? "Per Month"
                            : proposalPriceType === "per_milestone"
                              ? "Per Milestone"
                              : "Per Project"}
                  </Text>
                  <ChevronDown size={15} color={TEXT_DARK} />
                </TouchableOpacity>
                {isPriceTypeDropdownOpen && (
                  <View style={styles.priceBasisDropdownMenu}>
                    {(jobPost?.hiring_option === "contractor"
                      ? ([
                          ["per_day", "Per Day"],
                          ["per_week", "Per Week"],
                          ["per_month", "Per Month"],
                          ["per_milestone", "Per Milestone"],
                          ["per_project", "Per Project"],
                        ] as const)
                      : ([
                          ["per_day", "Per Day"],
                          ["per_task", "Per Task"],
                        ] as const)
                    ).map(([priceType, label]) => (
                      <TouchableOpacity
                        key={priceType}
                        style={styles.priceBasisDropdownOption}
                        activeOpacity={0.8}
                        onPress={() => {
                          setProposalPriceType(priceType);
                          if (
                            priceType === "per_milestone" &&
                            proposalMilestones.length === 0
                          ) {
                            setProposalMilestones([""]);
                          }
                          setIsPriceTypeDropdownOpen(false);
                        }}
                      >
                        <Text style={styles.priceBasisDropdownText}>
                          {label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            </View>
            {proposalPriceType === "per_milestone" && (
              <View style={styles.proposalMilestoneFields}>
                {proposalMilestones.map((milestone, index) => (
                  <View key={`proposal-milestone-${index}`}>
                    <Text style={styles.proposalFieldLabel}>
                      Milestone {index + 1}{" "}
                      <Text style={styles.requiredAsterisk}>*</Text>
                    </Text>
                    <View style={styles.milestoneInputRow}>
                      <TextInput
                        style={[styles.proposalInput, styles.milestoneInput]}
                        value={milestone}
                        onChangeText={(value) =>
                          setProposalMilestones((current) =>
                            current.map((existing, milestoneIndex) =>
                              milestoneIndex === index ? value : existing,
                            ),
                          )
                        }
                        placeholder={`Describe milestone ${index + 1}`}
                        placeholderTextColor={TEXT_MUTED}
                        autoCapitalize="sentences"
                        maxLength={240}
                      />
                      <TouchableOpacity
                        style={styles.removeMilestoneButton}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove milestone ${index + 1}`}
                        onPress={() =>
                          setProposalMilestones((current) =>
                            current.length > 1
                              ? current.filter(
                                  (_, milestoneIndex) =>
                                    milestoneIndex !== index,
                                )
                              : current,
                          )
                        }
                      >
                        <X size={15} color="#9AA1AE" />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
                <TouchableOpacity
                  style={styles.addMilestoneButton}
                  activeOpacity={0.8}
                  onPress={() =>
                    setProposalMilestones((current) => [...current, ""])
                  }
                >
                  <Text style={styles.addMilestoneLabel}>Add Milestone</Text>
                  <View style={styles.addMilestoneControl}>
                    <Text style={styles.addMilestoneControlText}>Add</Text>
                    <Plus size={14} color="#FFFFFF" />
                  </View>
                </TouchableOpacity>
                <View style={styles.milestoneTotalRow}>
                  <Text style={styles.milestoneTotalLabel}>
                    Total Payment / Milestone
                  </Text>
                  <Text style={styles.milestoneTotalValue}>
                    {totalMilestonePayment === null
                      ? "Enter a proposed price"
                      : `₱${totalMilestonePayment.toLocaleString("en-PH", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`}
                  </Text>
                </View>
              </View>
            )}
            <Text style={styles.proposalFieldLabel}>
              Description <Text style={styles.requiredAsterisk}>*</Text>
            </Text>
            <TextInput
              style={[styles.proposalInput, styles.proposalDescriptionInput]}
              value={proposalDescription}
              onChangeText={setProposalDescription}
              placeholder="Describe your approach and experience"
              placeholderTextColor={TEXT_MUTED}
              autoCapitalize="sentences"
              multiline
              textAlignVertical="top"
              maxLength={2000}
            />
            <Text style={styles.proposalFieldLabel}>Supporting Images</Text>
            <TouchableOpacity
              style={styles.addProposalImagesButton}
              activeOpacity={0.8}
              disabled={
                proposalSupportingImageUris.length >= MAX_PROPOSAL_IMAGES ||
                isSubmittingProposal
              }
              onPress={() => {
                void pickProposalSupportingImages();
              }}
            >
              <ImagePlus size={18} color={ORANGE} />
              <Text style={styles.addProposalImagesText}>
                {proposalSupportingImageUris.length >= MAX_PROPOSAL_IMAGES
                  ? "Image limit reached"
                  : `Add images (${proposalSupportingImageUris.length}/${MAX_PROPOSAL_IMAGES})`}
              </Text>
            </TouchableOpacity>
            {proposalSupportingImageUris.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.proposalImagesRow}
              >
                {proposalSupportingImageUris.map((uri, index) => (
                  <View
                    key={`${uri}-${index}`}
                    style={styles.proposalImageTile}
                  >
                    <Image
                      source={{ uri }}
                      style={styles.proposalImagePreview}
                      resizeMode="cover"
                    />
                    <TouchableOpacity
                      style={styles.removeProposalImageButton}
                      activeOpacity={0.8}
                      disabled={isSubmittingProposal}
                      accessibilityLabel={`Remove supporting image ${index + 1}`}
                      onPress={() =>
                        setProposalSupportingImageUris((images) =>
                          images.filter(
                            (_, imageIndex) => imageIndex !== index,
                          ),
                        )
                      }
                    >
                      <X size={13} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}
            <View style={styles.proposalPointsRow}>
              <TouchableOpacity
                style={styles.proposalCostInfoButton}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Show proposal cost calculation"
                onPress={() => setIsProposalCostInfoVisible(true)}
              >
                <Info size={18} color={ORANGE} />
              </TouchableOpacity>
              <Text style={styles.proposalPointsRequired}>
                GAWA Points required: {proposalCostEstimate.total}
              </Text>
              <TouchableOpacity
                style={styles.pointsBalanceButton}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`Open GAWA Points activity. Balance ${gawaPointsBalance}`}
                onPress={() => {
                  void openGawaPointsWallet();
                }}
              >
                <Text style={styles.pointsBalanceButtonText}>
                  Balance: {gawaPointsBalance}
                </Text>
                <ChevronRight size={14} color={ORANGE} />
              </TouchableOpacity>
            </View>
            {proposalCostEstimate.credibilityModifier !== 0 && (
              <Text style={styles.proposalPointsAdjustment}>
                Credibility{" "}
                {proposalCostEstimate.credibilityModifier < 0
                  ? "discount"
                  : "surcharge"}
                : {Math.abs(proposalCostEstimate.credibilityModifier)} GAWA
                Point
                {Math.abs(proposalCostEstimate.credibilityModifier) === 1
                  ? ""
                  : "s"}
              </Text>
            )}
            <View style={styles.proposalAgreementRow}>
              <TouchableOpacity
                onPress={() =>
                  setHasConfirmedProposalAccuracy((checked) => !checked)
                }
                activeOpacity={0.7}
                accessibilityRole="checkbox"
                accessibilityLabel="I confirm that all information in this proposal is true and accurate."
                accessibilityState={{ checked: hasConfirmedProposalAccuracy }}
              >
                <View
                  style={[
                    styles.hiringCheckbox,
                    hasConfirmedProposalAccuracy &&
                      styles.hiringCheckboxChecked,
                  ]}
                >
                  {hasConfirmedProposalAccuracy && (
                    <Check size={15} color="#FFFFFF" />
                  )}
                </View>
              </TouchableOpacity>
              <Text style={styles.hiringAgreementText}>
                I confirm that all information in this proposal is true and
                accurate.
              </Text>
            </View>
            <View style={styles.proposalAgreementRow}>
              <TouchableOpacity
                onPress={() =>
                  setHasAgreedToProposalTerms((checked) => !checked)
                }
                activeOpacity={0.7}
                accessibilityRole="checkbox"
                accessibilityLabel="I agree to GAWA's Terms of Service and Platform Rules, and I accept responsibility for my work and any helper I bring."
                accessibilityState={{ checked: hasAgreedToProposalTerms }}
              >
                <View
                  style={[
                    styles.hiringCheckbox,
                    hasAgreedToProposalTerms && styles.hiringCheckboxChecked,
                  ]}
                >
                  {hasAgreedToProposalTerms && (
                    <Check size={15} color="#FFFFFF" />
                  )}
                </View>
              </TouchableOpacity>
              <Text style={styles.hiringAgreementText}>
                I agree to GAWA&apos;s{" "}
                <Text
                  style={styles.proposalLegalLink}
                  onPress={() => setProposalLegalDocument("terms")}
                >
                  Terms of Service
                </Text>{" "}
                and{" "}
                <Text
                  style={styles.proposalLegalLink}
                  onPress={() => setProposalLegalDocument("platformRules")}
                >
                  Platform Rules
                </Text>
                , and I accept responsibility for my work and any helper I
                bring.
              </Text>
            </View>
            {proposalError && proposalError !== milestoneBudgetWarning && (
              <Text style={styles.proposalError}>{proposalError}</Text>
            )}
            <View style={styles.proposalFormActions}>
              {milestoneBudgetExceeded && (
                <Text style={styles.proposalBudgetWarning}>
                  {milestoneBudgetWarning}
                </Text>
              )}
              <TouchableOpacity
                style={[
                  styles.modalButton,
                  styles.sendProposalModalButton,
                  styles.proposalFormButton,
                  (!hasConfirmedProposalAccuracy ||
                    !hasAgreedToProposalTerms) &&
                    styles.proposalSubmitDisabled,
                ]}
                onPress={() => {
                  void sendProposal();
                }}
                disabled={
                  isSubmittingProposal ||
                  !hasConfirmedProposalAccuracy ||
                  !hasAgreedToProposalTerms
                }
                activeOpacity={
                  isSubmittingProposal ||
                  !hasConfirmedProposalAccuracy ||
                  !hasAgreedToProposalTerms
                    ? 1
                    : 0.8
                }
              >
                {isSubmittingProposal && (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                )}
                <Text style={styles.modalDeleteText}>
                  {isSubmittingProposal
                    ? "Sending..."
                    : gawaPointsBalance < proposalCostEstimate.total
                      ? "Top Up GAWA Points"
                      : "Send Proposal"}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalButton,
                  styles.modalCancelButton,
                  styles.proposalFormButton,
                ]}
                onPress={() => setIsProposalScreenVisible(false)}
                disabled={isSubmittingProposal}
                activeOpacity={0.8}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.proposalNotice}>
              You&apos;ll be notified if a client counter-offers or accepts your
              proposal.
            </Text>
          </ScrollView>
        </View>
      )}
      <Modal
        visible={isProposalCostInfoVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsProposalCostInfoVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.proposalCostInfoModal}>
            <Text style={styles.modalTitle}>Proposal Cost Calculation</Text>
            <ScrollView
              style={styles.proposalCostInfoScroll}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.proposalCostInfoContent}>
                <View style={styles.proposalCostBreakdown}>
                  <View style={styles.proposalCostBreakdownRow}>
                    <Text style={styles.proposalCostBreakdownLabel}>
                      Base cost · Budget {formatBudget(jobPost?.budget ?? null)}
                    </Text>
                    <Text style={styles.proposalCostBreakdownValue}>
                      +{proposalCostEstimate.baseCost}
                    </Text>
                  </View>
                  <View style={styles.proposalCostBreakdownRow}>
                    <Text style={styles.proposalCostBreakdownLabel}>
                      Job type ·{" "}
                      {jobPost?.hiring_option === "contractor"
                        ? "Contractor"
                        : "Talent"}
                    </Text>
                    <Text style={styles.proposalCostBreakdownValue}>
                      {proposalCostEstimate.jobTypeModifier > 0 ? "+" : ""}
                      {proposalCostEstimate.jobTypeModifier}
                    </Text>
                  </View>
                  <View style={styles.proposalCostBreakdownRow}>
                    <Text style={styles.proposalCostBreakdownLabel}>
                      Competition · {proposalsReceived} existing{" "}
                      {proposalsReceived === 1 ? "proposal" : "proposals"}
                    </Text>
                    <Text style={styles.proposalCostBreakdownValue}>
                      {proposalCostEstimate.competitionModifier > 0 ? "+" : ""}
                      {proposalCostEstimate.competitionModifier}
                    </Text>
                  </View>
                  <View style={styles.proposalCostBreakdownRow}>
                    <Text style={styles.proposalCostBreakdownLabel}>
                      Your credibility · {credibilityScore}/100
                    </Text>
                    <Text style={styles.proposalCostBreakdownValue}>
                      {proposalCostEstimate.credibilityModifier > 0 ? "+" : ""}
                      {proposalCostEstimate.credibilityModifier}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.proposalCostBreakdownRow,
                      styles.proposalCostTotalRow,
                    ]}
                  >
                    <Text style={styles.proposalCostTotalLabel}>
                      Total GAWA Points
                    </Text>
                    <Text style={styles.proposalCostTotalValue}>
                      {proposalCostEstimate.total}
                    </Text>
                  </View>
                </View>
                <View style={styles.proposalCostRules}>
                  <TouchableOpacity
                    style={styles.proposalCostRulesHeader}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{
                      expanded: isProposalCostRulesExpanded,
                    }}
                    onPress={() =>
                      setIsProposalCostRulesExpanded((expanded) => !expanded)
                    }
                  >
                    <Text style={styles.proposalCostRuleTitle}>
                      Proposal Cost Modifiers & Rules
                    </Text>
                    {isProposalCostRulesExpanded ? (
                      <ChevronUp size={17} color={TEXT_MUTED} />
                    ) : (
                      <ChevronDown size={17} color={TEXT_MUTED} />
                    )}
                  </TouchableOpacity>
                  {isProposalCostRulesExpanded && (
                    <View style={styles.proposalCostRuleGroups}>
                      <View style={styles.proposalCostRuleGroup}>
                        <Text style={styles.proposalCostRuleTitle}>
                          Budget · base cost
                        </Text>
                        <Text style={styles.proposalCostRuleText}>
                          Below ₱1,000: 1 point; ₱1,000–₱5,000: 2; above
                          ₱5,000–₱15,000: 3; above ₱15,000–₱30,000: 4; above
                          ₱30,000: 5.
                        </Text>
                      </View>
                      <View style={styles.proposalCostRuleGroup}>
                        <Text style={styles.proposalCostRuleTitle}>
                          Job type
                        </Text>
                        <Text style={styles.proposalCostRuleText}>
                          Talent: +0 points. Contractor: +2 points.
                        </Text>
                      </View>
                      <View style={styles.proposalCostRuleGroup}>
                        <Text style={styles.proposalCostRuleTitle}>
                          Competition
                        </Text>
                        <Text style={styles.proposalCostRuleText}>
                          0–10 proposals: +0 points. 11–20: +1. More than 20:
                          +2.
                        </Text>
                      </View>
                      <View style={styles.proposalCostRuleGroup}>
                        <Text style={styles.proposalCostRuleTitle}>
                          Worker credibility
                        </Text>
                        <Text style={styles.proposalCostRuleText}>
                          Below 50: +3 points. 50–74: +1. 75–89: +0. 90 or
                          higher: −1.
                        </Text>
                      </View>
                    </View>
                  )}
                </View>
              </View>
            </ScrollView>
            <TouchableOpacity
              style={[
                styles.modalButton,
                styles.sendProposalModalButton,
                styles.proposalCostInfoCloseButton,
              ]}
              activeOpacity={0.8}
              onPress={() => setIsProposalCostInfoVisible(false)}
            >
              <Text style={styles.modalDeleteText}>Got It</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={proposalLegalDocument !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setProposalLegalDocument(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.proposalLegalModal}>
            <View style={styles.pointsWalletHeader}>
              <Text style={styles.modalTitle}>
                {proposalLegalDocument
                  ? proposalLegalDocumentDetails[proposalLegalDocument].title
                  : ""}
              </Text>
              <TouchableOpacity
                style={styles.pointsWalletCloseButton}
                onPress={() => setProposalLegalDocument(null)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Close document"
              >
                <X size={18} color={TEXT_DARK} />
              </TouchableOpacity>
            </View>
            <ScrollView
              style={styles.proposalLegalScroll}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.hiringReviewText}>
                {proposalLegalDocument
                  ? proposalLegalDocumentDetails[proposalLegalDocument].content
                  : ""}
              </Text>
            </ScrollView>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isProposalSuccessModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsProposalSuccessModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.proposalSuccessModal}>
            <View style={styles.proposalSuccessIcon}>
              <Check size={24} color="#FFFFFF" />
            </View>
            <Text style={styles.modalTitle}>Proposal Sent</Text>
            <Text style={styles.modalMessage}>
              Your proposal was sent to the client. {proposalPointsCharged} GAWA
              Point{proposalPointsCharged === 1 ? "" : "s"} used.
            </Text>
            <TouchableOpacity
              style={styles.pointsBalanceButton}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Open GAWA Points activity. Balance ${gawaPointsBalance}`}
              onPress={() => {
                void openGawaPointsWallet();
              }}
            >
              <Text style={styles.pointsBalanceButtonText}>
                Balance: {gawaPointsBalance}
              </Text>
              <ChevronRight size={14} color={ORANGE} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.proposalSuccessPrimaryButton}
              activeOpacity={0.85}
              onPress={() => {
                setIsProposalSuccessModalVisible(false);
                router.push(`/${workerRole}/proposals` as never);
              }}
            >
              <Text style={styles.proposalSuccessPrimaryText}>
                View Proposal
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.proposalSuccessSecondaryButton}
              activeOpacity={0.8}
              onPress={() => setIsProposalSuccessModalVisible(false)}
            >
              <Text style={styles.modalCancelText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isInsufficientPointsModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setIsInsufficientPointsModalVisible(false);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.insufficientPointsModal}>
            <Image
              source={require("../../assets/images/illustrations/gawa-pts.png")}
              style={styles.insufficientPointsIllustration}
              resizeMode="contain"
            />
            <Text style={styles.modalTitle}>Not Enough GAWA Points</Text>
            <Text style={styles.modalMessage}>
              This proposal requires {proposalCostEstimate.total} GAWA Points.
              Your balance is {gawaPointsBalance}. Would you like to top up?
            </Text>
            <TouchableOpacity
              style={styles.proposalSuccessPrimaryButton}
              activeOpacity={0.85}
              onPress={() => {
                setIsInsufficientPointsModalVisible(false);
                setIsGawaPointsTopUpModalVisible(true);
              }}
            >
              <Text style={styles.proposalSuccessPrimaryText}>
                View GAWA Points Packs
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.proposalSuccessSecondaryButton}
              activeOpacity={0.8}
              onPress={() => setIsInsufficientPointsModalVisible(false)}
            >
              <Text style={styles.modalCancelText}>Not now</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <GawaPointsTopUpModal
        visible={isGawaPointsTopUpModalVisible}
        balance={gawaPointsBalance}
        onBalanceChange={setGawaPointsBalance}
        onClose={closeGawaPointsTopUpModal}
      />
      <Modal
        visible={proposalConfirmation !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (proposalActionId === null) setProposalConfirmation(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.deleteModal}>
            <Text style={styles.modalTitle}>
              {proposalConfirmation?.action === "accept"
                ? "Accept proposal?"
                : "Reject proposal?"}
            </Text>
            <Text style={styles.modalMessage}>
              {proposalConfirmation?.action === "accept"
                ? `Continue to review and confirm ${proposalConfirmation.proposal.proposer_name}'s proposal?`
                : `Decline ${proposalConfirmation?.proposal.proposer_name}'s proposal?`}
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalCancelButton]}
                activeOpacity={0.8}
                disabled={proposalActionId !== null}
                onPress={() => setProposalConfirmation(null)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalButton,
                  proposalConfirmation?.action === "reject"
                    ? styles.modalDeleteButton
                    : styles.sendProposalModalButton,
                ]}
                activeOpacity={0.8}
                disabled={proposalActionId !== null}
                onPress={continueProposalConfirmation}
              >
                <Text style={styles.modalDeleteText}>
                  {proposalConfirmation?.action === "accept"
                    ? "Continue"
                    : "Reject"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={proposalFeedback !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setProposalFeedback(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.deleteModal}>
            <Text style={styles.modalTitle}>{proposalFeedback?.title}</Text>
            <Text style={styles.modalMessage}>{proposalFeedback?.message}</Text>
            <TouchableOpacity
              style={[
                styles.modalButton,
                styles.sendProposalModalButton,
                styles.feedbackCloseButton,
              ]}
              activeOpacity={0.8}
              onPress={() => setProposalFeedback(null)}
            >
              <Text style={styles.modalDeleteText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={counterProposal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (proposalActionId === null) setCounterProposal(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.counterModal}>
            <Text style={styles.modalTitle}>Counter-offer</Text>
            {!!counterProposal && (
              <Text style={styles.modalMessage}>
                Proposed:{" "}
                {formatPrice(
                  counterProposal.proposed_price,
                  counterProposal.price_type,
                )}
              </Text>
            )}
            <Text style={styles.proposalFieldLabel}>
              Your Proposed Price (PHP)
            </Text>
            <View style={styles.counterPriceInputRow}>
              <TextInput
                style={[styles.proposalInput, styles.counterPriceInput]}
                value={counterOfferPrice}
                onChangeText={setCounterOfferPrice}
                placeholder="Enter your counter-offer"
                placeholderTextColor={TEXT_MUTED}
                keyboardType="decimal-pad"
              />
              <View style={styles.priceTypeDropdown}>
                <TouchableOpacity
                  style={styles.priceTypeDropdownButton}
                  activeOpacity={0.8}
                  onPress={() =>
                    setIsCounterPriceTypeDropdownOpen((open) => !open)
                  }
                  accessibilityRole="button"
                  accessibilityState={{
                    expanded: isCounterPriceTypeDropdownOpen,
                  }}
                >
                  <Text style={styles.priceTypeDropdownText}>
                    {counterOfferPriceType === "per_day"
                      ? "Per Day"
                      : counterOfferPriceType === "per_week"
                        ? "Per Week"
                        : counterOfferPriceType === "per_month"
                          ? "Per Month"
                          : counterOfferPriceType === "per_milestone"
                            ? "Per Milestone"
                            : counterOfferPriceType === "per_project"
                              ? "Per Project"
                              : "Per Task"}
                  </Text>
                  {isCounterPriceTypeDropdownOpen ? (
                    <ChevronUp size={16} color={TEXT_MUTED} />
                  ) : (
                    <ChevronDown size={16} color={TEXT_MUTED} />
                  )}
                </TouchableOpacity>
                {isCounterPriceTypeDropdownOpen && (
                  <View style={styles.priceTypeOptions}>
                    {(jobPost?.hiring_option === "contractor"
                      ? ([
                          ["per_day", "Per Day"],
                          ["per_week", "Per Week"],
                          ["per_month", "Per Month"],
                          ["per_milestone", "Per Milestone"],
                          ["per_project", "Per Project"],
                        ] as const)
                      : ([
                          ["per_task", "Per Task"],
                          ["per_day", "Per Day"],
                        ] as const)
                    ).map(([priceType, label]) => (
                      <TouchableOpacity
                        key={priceType}
                        style={styles.priceTypeOption}
                        activeOpacity={0.8}
                        onPress={() => {
                          setCounterOfferPriceType(
                            priceType as typeof counterOfferPriceType,
                          );
                          setIsCounterPriceTypeDropdownOpen(false);
                        }}
                      >
                        <Text style={styles.priceTypeOptionText}>{label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            </View>
            {counterOfferPriceType === "per_milestone" && (
              <View style={styles.counterMilestoneTotalRow}>
                <Text style={styles.counterMilestoneTotalLabel}>
                  Total Milestone Payment
                </Text>
                <Text style={styles.counterMilestoneTotalValue}>
                  {(() => {
                    const unitPrice = Number(
                      counterOfferPrice.replace(/,/g, "").trim(),
                    );
                    const milestoneCount =
                      counterProposal?.proposal_milestones?.length ?? 0;
                    return Number.isFinite(unitPrice) &&
                      unitPrice > 0 &&
                      milestoneCount > 0
                      ? `₱${(unitPrice * milestoneCount).toLocaleString(
                          "en-PH",
                          {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          },
                        )}`
                      : "—";
                  })()}
                </Text>
              </View>
            )}
            {counterOfferError && (
              <Text style={styles.proposalError}>{counterOfferError}</Text>
            )}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalCancelButton]}
                activeOpacity={0.8}
                disabled={proposalActionId !== null}
                onPress={() => setCounterProposal(null)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.sendProposalModalButton]}
                activeOpacity={0.8}
                disabled={proposalActionId !== null}
                onPress={submitCounterOffer}
              >
                {proposalActionId !== null && (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                )}
                <Text style={styles.modalDeleteText}>
                  {proposalActionId !== null ? "Sending..." : "Counter Offer"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isCounterSuccessModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCounterSuccessModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.proposalSuccessModal}>
            <View style={styles.proposalSuccessIcon}>
              <Check size={24} color="#FFFFFF" />
            </View>
            <Text style={styles.modalTitle}>Counter-offer sent</Text>
            <Text style={styles.modalMessage}>
              Your counter-offer was sent to the worker. They can now accept or
              decline it.
            </Text>
            <TouchableOpacity
              style={styles.proposalSuccessPrimaryButton}
              activeOpacity={0.85}
              onPress={() => setIsCounterSuccessModalVisible(false)}
            >
              <Text style={styles.proposalSuccessPrimaryText}>Continue</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isHiringSuccessModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsHiringSuccessModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.hiringSuccessModal}>
            <Text style={styles.hiringSuccessTitle}>
              {jobPost?.hiring_option === "talent"
                ? "Talent Hired!"
                : "Contractor Hired!"}
            </Text>
            <Text style={styles.hiringSuccessMessage}>
              Your job is now ongoing. We will notify you once your hired{" "}
              {jobPost?.hiring_option === "talent" ? "talent" : "contractor"}{" "}
              checks in.
            </Text>
            <Image
              source={require("../../assets/images/roles/all.png")}
              style={styles.hiringSuccessIllustration}
              resizeMode="contain"
              accessibilityLabel="Hiring success illustration"
            />
            <TouchableOpacity
              style={[
                styles.modalButton,
                styles.sendProposalModalButton,
                styles.hiringSuccessButton,
              ]}
              activeOpacity={0.8}
              onPress={() => setIsHiringSuccessModalVisible(false)}
            >
              <Text style={styles.modalDeleteText}>Track Jobs</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={isPointsWalletModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsPointsWalletModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.pointsWalletModal}>
            <View style={styles.pointsWalletHeader}>
              <Text style={styles.modalTitle}>GAWA Points</Text>
              <TouchableOpacity
                style={styles.pointsWalletCloseButton}
                activeOpacity={0.8}
                accessibilityLabel="Close GAWA Points activity"
                onPress={() => setIsPointsWalletModalVisible(false)}
              >
                <X size={18} color={TEXT_DARK} />
              </TouchableOpacity>
            </View>
            <Text style={styles.pointsWalletBalance}>
              {gawaPointsBalance} points
            </Text>
            <Text style={styles.pointsWalletSectionTitle}>Recent Activity</Text>
            {isLoadingPointsTransactions ? (
              <ActivityIndicator
                color={ORANGE}
                style={styles.pointsWalletLoading}
              />
            ) : pointsTransactionsError ? (
              <Text style={styles.mutedText}>{pointsTransactionsError}</Text>
            ) : pointsTransactions.length === 0 ? (
              <Text style={styles.mutedText}>No point activity yet.</Text>
            ) : (
              <ScrollView
                style={styles.pointsWalletList}
                showsVerticalScrollIndicator={false}
              >
                {pointsTransactions.map((transaction) => (
                  <View
                    key={transaction.transaction_id}
                    style={styles.pointsTransactionRow}
                  >
                    <View style={styles.pointsTransactionDetails}>
                      <Text style={styles.pointsTransactionDescription}>
                        {transaction.description}
                      </Text>
                      <Text style={styles.pointsTransactionDate}>
                        {new Date(transaction.created_at).toLocaleDateString()}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.pointsTransactionAmount,
                        transaction.amount > 0
                          ? styles.pointsCredit
                          : styles.pointsCharge,
                      ]}
                    >
                      {transaction.amount > 0 ? "+" : ""}
                      {transaction.amount}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(scale: number, modalScreenHeight: number) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#FFFFFF" },
    content: {
      paddingHorizontal: 20 * scale,
      paddingTop: 18 * scale,
      paddingBottom: 34 * scale,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12 * scale,
      marginBottom: 22 * scale,
      marginTop: 22 * scale,
    },
    backButton: {
      width: 40 * scale,
      height: 40 * scale,
      borderRadius: 20 * scale,
      borderWidth: 1,
      borderColor: BORDER,
      alignItems: "center",
      justifyContent: "center",
    },
    headerTitle: {
      flex: 1,
      color: TEXT_DARK,
      fontSize: 18 * scale,
      fontWeight: "500",
    },
    headerActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8 * scale,
    },
    headerActionButton: {
      width: 34 * scale,
      height: 34 * scale,
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: 7,
      alignItems: "center",
      justifyContent: "center",
    },
    deleteActionButton: { borderColor: "#E8B6B6" },
    title: {
      color: TEXT_DARK,
      fontSize: 18 * scale,
      fontWeight: "500",
      lineHeight: 31 * scale,
    },
    statusLine: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 12 * scale,
      borderBottomWidth: 1,
      borderBottomColor: BORDER,
    },
    statusActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8 * scale,
    },
    statusLabel: { color: TEXT_MUTED, fontSize: 13 * scale },
    statusBadge: {
      borderRadius: 6,
      paddingHorizontal: 9 * scale,
      paddingVertical: 4 * scale,
    },
    openBadge: { backgroundColor: "#E8F5EE" },
    closedBadge: { backgroundColor: "#EEF0F4" },
    statusText: { fontSize: 11 * scale, fontWeight: "700" },
    openStatusText: { color: "#28734A" },
    closedStatusText: { color: "#626A79" },
    jobInfoDropdown: { borderBottomWidth: 1, borderBottomColor: BORDER },
    jobInfoHeader: {
      minHeight: 52 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    jobInfoHeading: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8 * scale,
    },
    jobInfoContent: { gap: 12 * scale, paddingBottom: 16 * scale },
    clientProfileCard: {
      gap: 14 * scale,
      padding: 14 * scale,
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: 10,
    },
    clientProfileHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12 * scale,
    },
    clientProfileImage: {
      width: 54 * scale,
      height: 54 * scale,
      borderRadius: 27 * scale,
      backgroundColor: "#E4E6EC",
    },
    clientProfileImageFallback: {
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#3F4C6B",
    },
    clientProfileInitials: {
      color: "#FFFFFF",
      fontSize: 17 * scale,
      fontWeight: "700",
    },
    clientProfileIdentity: { flex: 1, gap: 6 * scale },
    clientProfileName: {
      color: TEXT_DARK,
      fontSize: 15 * scale,
      fontWeight: "700",
    },
    clientRatingRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5 * scale,
    },
    clientRatingText: { color: TEXT_MUTED, fontSize: 11 * scale },
    clientContactList: {
      gap: 9 * scale,
      paddingTop: 12 * scale,
      borderTopWidth: 1,
      borderTopColor: "#EEF0F3",
    },
    clientContactRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8 * scale,
    },
    clientContactText: { flex: 1, color: TEXT_DARK, fontSize: 12 * scale },
    viewProfileButton: {
      minHeight: 40 * scale,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 4 * scale,
      borderWidth: 1,
      borderColor: ORANGE,
      borderRadius: 8,
    },
    viewProfileButtonText: {
      color: ORANGE,
      fontSize: 13 * scale,
      fontWeight: "700",
    },
    workerProposalButton: {
      minHeight: 48 * scale,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 20 * scale,
      borderRadius: 8,
      backgroundColor: ORANGE,
    },
    workerProposalButtonText: {
      color: "#FFFFFF",
      fontSize: 14 * scale,
      fontWeight: "700",
    },
    proposalPointsRow: {
      width: "100%",
      minHeight: 42 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8 * scale,
      marginTop: 12 * scale,
    },
    proposalPointsRequired: {
      flex: 1,
      color: TEXT_DARK,
      fontSize: 12 * scale,
      fontWeight: "600",
    },
    proposalCostInfoButton: {
      width: 34 * scale,
      height: 34 * scale,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "transparent",
    },
    proposalCostInfoModal: {
      width: "100%",
      maxWidth: 400 * scale,
      maxHeight: "85%",
      gap: 14 * scale,
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    proposalCostInfoScroll: { flexShrink: 1 },
    proposalCostInfoContent: { gap: 16 * scale },
    proposalCostBreakdown: { gap: 9 * scale },
    proposalCostBreakdownRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12 * scale,
    },
    proposalCostBreakdownLabel: {
      flex: 1,
      color: TEXT_MUTED,
      fontSize: 12 * scale,
      lineHeight: 17 * scale,
    },
    proposalCostBreakdownValue: {
      color: TEXT_DARK,
      fontSize: 13 * scale,
      fontWeight: "700",
    },
    proposalCostTotalRow: {
      marginTop: 3 * scale,
      paddingTop: 10 * scale,
      borderTopWidth: 1,
      borderTopColor: BORDER,
    },
    proposalCostTotalLabel: {
      flex: 1,
      color: TEXT_DARK,
      fontSize: 13 * scale,
      fontWeight: "700",
    },
    proposalCostTotalValue: {
      color: ORANGE,
      fontSize: 15 * scale,
      fontWeight: "800",
    },
    proposalCostRules: { gap: 11 * scale },
    proposalCostRulesHeader: {
      minHeight: 40 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 6 * scale,
      borderTopWidth: 1,
      borderTopColor: BORDER,
      borderBottomWidth: 1,
      borderBottomColor: BORDER,
    },
    proposalCostRuleGroups: { gap: 11 * scale },
    proposalCostRuleGroup: { gap: 3 * scale },
    proposalCostRuleTitle: {
      color: TEXT_DARK,
      fontSize: 11 * scale,
      fontWeight: "700",
    },
    proposalCostRuleText: {
      color: TEXT_MUTED,
      fontSize: 11 * scale,
      lineHeight: 16 * scale,
      textAlign: "justify",
    },
    proposalCostInfoNote: {
      color: TEXT_MUTED,
      fontSize: 11 * scale,
      lineHeight: 17 * scale,
    },
    proposalCostInfoCloseButton: { width: "100%" },
    pointsBalanceButton: {
      minHeight: 36 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: 2 * scale,
      paddingLeft: 8 * scale,
    },
    pointsBalanceButtonText: {
      color: ORANGE,
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    proposalPointsAdjustment: {
      color: TEXT_MUTED,
      fontSize: 11 * scale,
      textAlign: "center",
    },
    pointsWalletModal: {
      width: "100%",
      maxWidth: 380,
      maxHeight: "75%",
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    pointsWalletHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    pointsWalletCloseButton: {
      width: 34 * scale,
      height: 34 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: 17 * scale,
    },
    pointsWalletBalance: {
      color: ORANGE,
      fontSize: 24 * scale,
      fontWeight: "800",
      marginTop: 8 * scale,
    },
    pointsWalletSectionTitle: {
      color: TEXT_DARK,
      fontSize: 13 * scale,
      fontWeight: "700",
      marginTop: 20 * scale,
      marginBottom: 8 * scale,
    },
    pointsWalletLoading: { paddingVertical: 30 * scale },
    pointsWalletList: { maxHeight: 280 * scale },
    pointsTransactionRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12 * scale,
      paddingVertical: 10 * scale,
      borderTopWidth: 1,
      borderTopColor: "#EEF0F3",
    },
    pointsTransactionDetails: { flex: 1, gap: 3 * scale },
    pointsTransactionDescription: { color: TEXT_DARK, fontSize: 12 * scale },
    pointsTransactionDate: { color: TEXT_MUTED, fontSize: 10 * scale },
    pointsTransactionAmount: { fontSize: 13 * scale, fontWeight: "700" },
    pointsCredit: { color: "#28734A" },
    pointsCharge: { color: "#B42318" },
    sectionHeading: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8 * scale,
    },
    sectionTitle: { color: TEXT_DARK, fontSize: 14 * scale, fontWeight: "500" },
    detailRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: 16 * scale,
    },
    detailLabel: { color: TEXT_MUTED, fontSize: 12 * scale, flex: 0.8 },
    detailValue: {
      color: TEXT_DARK,
      fontSize: 13 * scale,
      lineHeight: 19 * scale,
      textAlign: "right",
      flex: 1.4,
    },
    imageGroup: { gap: 6 * scale },
    imageStrip: { gap: 9 * scale, paddingTop: 2 * scale },
    supportingImage: {
      width: 104 * scale,
      height: 92 * scale,
      borderRadius: 8,
      backgroundColor: "#F0F1F4",
    },
    proposalsHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingTop: 20 * scale,
      paddingBottom: 12 * scale,
      marginTop: 2 * scale,
    },
    proposalCount: {
      color: TEXT_MUTED,
      fontSize: 13 * scale,
      fontWeight: "700",
    },
    proposalList: { marginTop: 10 * scale, gap: 10 * scale },
    proposalCard: {
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: 10,
      padding: 14 * scale,
    },
    proposalSummary: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10 * scale,
    },
    proposalSummaryCopy: { flex: 1, gap: 8 * scale },
    proposalSummaryMeta: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10 * scale,
    },
    proposalExpanded: {
      gap: 9 * scale,
      marginTop: 14 * scale,
      paddingTop: 14 * scale,
      borderTopWidth: 1,
      borderTopColor: "#F0F1F4",
    },
    proposerName: {
      color: TEXT_MUTED,
      fontSize: 12 * scale,
      fontWeight: "600",
    },
    proposalTitle: {
      color: "#2b2e36",
      fontSize: 13 * scale,
      fontWeight: "500",
    },
    proposalPrice: {
      color: "#28734A",
      fontSize: 13 * scale,
      fontWeight: "500",
    },
    acceptedProposalLabel: {
      color: "#28734A",
      fontSize: 13 * scale,
      fontWeight: "700",
    },
    proposerProfile: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10 * scale,
      paddingBottom: 4 * scale,
    },
    proposerImage: {
      width: 48 * scale,
      height: 48 * scale,
      borderRadius: 24 * scale,
      backgroundColor: "#E4E6EC",
    },
    proposerImageFallback: {
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#3F4C6B",
    },
    proposerInitials: {
      color: "#FFFFFF",
      fontSize: 15 * scale,
      fontWeight: "700",
    },
    proposerProfileCopy: { flex: 1, gap: 5 * scale },
    proposerProfileName: {
      color: TEXT_DARK,
      fontSize: 14 * scale,
      fontWeight: "500",
    },
    proposerRating: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5 * scale,
    },
    proposerRatingText: { color: TEXT_MUTED, fontSize: 11 * scale },
    proposalStatus: {
      color: TEXT_MUTED,
      fontSize: 12 * scale,
      fontWeight: "500",
    },
    counterOfferPrice: {
      color: ORANGE,
      fontSize: 13 * scale,
      fontWeight: "500",
    },
    proposalDescription: {
      color: TEXT_DARK,
      fontSize: 13 * scale,
      lineHeight: 20 * scale,
    },
    proposalDates: {
      borderTopWidth: 1,
      borderTopColor: "#F0F1F4",
      paddingTop: 8 * scale,
      gap: 3 * scale,
    },
    proposalDateHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    proposalDate: { color: TEXT_MUTED, fontSize: 11 * scale },
    proposalActions: {
      flexDirection: "row",
      gap: 8 * scale,
      paddingTop: 4 * scale,
    },
    counterButton: {
      flex: 1,
      minHeight: 38 * scale,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 8 * scale,
      borderRadius: 7,
      backgroundColor: "#3F4C6B",
    },
    counterButtonText: {
      color: "#FFFFFF",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    rejectButton: {
      flex: 1,
      minHeight: 38 * scale,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 8 * scale,
      borderWidth: 1,
      borderColor: "#E8B6B6",
      borderRadius: 7,
    },
    rejectButtonText: {
      color: "#B42318",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    acceptButton: {
      flex: 1,
      minHeight: 38 * scale,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 8 * scale,
      borderRadius: 7,
      backgroundColor: ORANGE,
    },
    acceptButtonText: {
      color: "#FFFFFF",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    counterModal: {
      width: "100%",
      maxWidth: 380,
      backgroundColor: "#FFFFFF",
      borderRadius: 12,
      padding: 22 * scale,
    },
    counterMilestoneTotalRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8 * scale,
      marginTop: 12 * scale,
      marginBottom: 8 * scale,
      paddingTop: 10 * scale,
      borderTopWidth: 1,
      borderTopColor: "#F0F1F4",
    },
    counterMilestoneTotalLabel: {
      color: TEXT_MUTED,
      fontSize: 11 * scale,
      fontWeight: "500",
    },
    counterMilestoneTotalValue: {
      color: TEXT_DARK,
      fontSize: 12 * scale,
      fontWeight: "600",
    },
    counterPriceInputRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8 * scale,
      zIndex: 2,
    },
    counterPriceInput: { flex: 1 },
    priceTypeDropdown: { position: "relative", zIndex: 2 },
    priceTypeDropdownButton: {
      minHeight: 44 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 6 * scale,
      paddingHorizontal: 9 * scale,
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: 7,
    },
    priceTypeDropdownText: { color: TEXT_DARK, fontSize: 13 * scale },
    priceTypeOptions: {
      position: "absolute",
      top: 50 * scale,
      left: 0,
      right: 0,
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: 8,
      backgroundColor: "#FFFFFF",
      overflow: "hidden",
      elevation: 3,
    },
    priceTypeOption: {
      paddingHorizontal: 12 * scale,
      paddingVertical: 11 * scale,
    },
    priceTypeOptionText: { color: TEXT_DARK, fontSize: 11 * scale },
    mutedText: {
      color: TEXT_MUTED,
      fontSize: 13 * scale,
      lineHeight: 19 * scale,
    },
    stateContainer: {
      minHeight: 220 * scale,
      justifyContent: "center",
      alignItems: "center",
      gap: 12 * scale,
    },
    stateTitle: {
      color: TEXT_DARK,
      fontSize: 17 * scale,
      fontWeight: "700",
      textAlign: "center",
    },
    retryButton: {
      minHeight: 40 * scale,
      justifyContent: "center",
      paddingHorizontal: 16 * scale,
      borderRadius: 8,
      backgroundColor: ORANGE,
    },
    retryText: { color: "#FFFFFF", fontSize: 13 * scale, fontWeight: "700" },
    modalOverlay: {
      flex: 1,
      backgroundColor: "rgba(20, 24, 32, 0.48)",
      alignItems: "center",
      justifyContent: "center",
      padding: 22 * scale,
    },
    deleteModal: {
      width: "100%",
      maxWidth: 380,
      backgroundColor: "#FFFFFF",
      borderRadius: 12,
      padding: 22 * scale,
      alignItems: "center",
    },
    hiringReviewModal: {
      width: "100%",
      maxWidth: 400,
      maxHeight: "88%",
      backgroundColor: "#FFFFFF",
      borderRadius: 12,
      padding: 22 * scale,
    },
    hiringReviewScroll: { maxHeight: Math.round(modalScreenHeight * 0.48) },
    hiringReviewContent: { gap: 10 * scale, paddingBottom: 8 * scale },
    hiringReviewScreenHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12 * scale,
      paddingHorizontal: 20 * scale,
      paddingTop: 22 * scale,
      paddingBottom: 18 * scale,
      borderBottomWidth: 1,
      borderBottomColor: BORDER,
    },
    hiringReviewScreenTitle: {
      color: TEXT_DARK,
      fontSize: 18 * scale,
      fontWeight: "700",
    },
    hiringReviewScreenScroll: { flex: 1 },
    hiringReviewScreenContent: {
      gap: 10 * scale,
      padding: 22 * scale,
      paddingBottom: 34 * scale,
    },
    hiringScreenActions: {
      width: "100%",
      gap: 10 * scale,
      marginTop: 14 * scale,
    },
    hiringScreenActionButton: { width: "100%", flex: 0 },
    hiringReviewIntro: {
      color: TEXT_MUTED,
      fontSize: 12 * scale,
      lineHeight: 18 * scale,
    },
    hiringReviewHeading: {
      color: TEXT_DARK,
      fontSize: 13 * scale,
      fontWeight: "700",
      marginTop: 6 * scale,
    },
    hiringReviewText: {
      color: TEXT_MUTED,
      fontSize: 12 * scale,
      lineHeight: 19 * scale,
    },
    hiringAgreementRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 10 * scale,
      marginTop: 12 * scale,
      paddingVertical: 4 * scale,
    },
    hiringCheckbox: {
      width: 22 * scale,
      height: 22 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: 5,
    },
    hiringCheckboxChecked: { borderColor: ORANGE, backgroundColor: ORANGE },
    hiringAgreementText: {
      flex: 1,
      color: TEXT_DARK,
      fontSize: 12 * scale,
      lineHeight: 18 * scale,
    },
    proposalAgreementRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 10 * scale,
      paddingVertical: 4 * scale,
    },
    proposalLegalLink: {
      color: ORANGE,
      textDecorationLine: "underline",
      fontWeight: "600",
    },
    proposalLegalModal: {
      width: "100%",
      maxWidth: 400,
      maxHeight: "88%",
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    proposalLegalScroll: {
      maxHeight: Math.round(modalScreenHeight * 0.6),
      marginTop: 16 * scale,
    },
    proposalSubmitDisabled: { opacity: 0.45 },
    hiringButtonDisabled: { opacity: 0.45 },
    hiringSuccessModal: {
      width: "100%",
      maxWidth: 380,
      alignItems: "center",
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    hiringSuccessTitle: {
      color: TEXT_DARK,
      fontSize: 18 * scale,
      fontWeight: "800",
      textAlign: "center",
    },
    hiringSuccessMessage: {
      color: TEXT_MUTED,
      fontSize: 12 * scale,
      lineHeight: 19 * scale,
      textAlign: "center",
      marginTop: 10 * scale,
    },
    hiringSuccessIllustration: {
      width: "100%",
      height: 220 * scale,
      marginTop: 10 * scale,
    },
    hiringSuccessButton: { width: "100%", marginTop: 8 * scale },
    proposalScreen: { flex: 1, backgroundColor: "#FFFFFF" },
    proposalScreenHeader: {
      minHeight: 64 * scale,
      flexDirection: "row",
      alignItems: "center",
      gap: 12 * scale,
      paddingHorizontal: 20 * scale,
      paddingTop: 8 * scale,
      borderBottomWidth: 1,
      borderBottomColor: BORDER,
    },
    proposalScreenTitle: {
      color: TEXT_DARK,
      fontSize: 18 * scale,
      fontWeight: "700",
    },
    proposalScreenScroll: { flex: 1 },
    proposalModalContent: {
      padding: 22 * scale,
      paddingBottom: 36 * scale,
      gap: 15 * scale,
      flexGrow: 0,
    },
    proposalFormActions: {
      width: "100%",
      flexDirection: "column",
      alignItems: "center",
      gap: 5 * scale,
      marginTop: 8 * scale,
    },
    proposalFormButton: { width: "100%" },
    proposalNotice: {
      color: TEXT_MUTED,
      fontSize: 11 * scale,
      lineHeight: 16 * scale,
      textAlign: "center",
      marginTop: 2 * scale,
    },
    proposalSuccessModal: {
      width: "100%",
      maxWidth: 360,
      alignItems: "center",
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    proposalSuccessIcon: {
      width: 48 * scale,
      height: 48 * scale,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 14 * scale,
      borderRadius: 24 * scale,
      backgroundColor: "#28734A",
    },
    proposalSuccessPrimaryButton: {
      width: "100%",
      minHeight: 44 * scale,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 20 * scale,
      borderRadius: 8,
      backgroundColor: ORANGE,
    },
    proposalSuccessPrimaryText: {
      color: "#FFFFFF",
      fontSize: 13 * scale,
      fontWeight: "700",
    },
    proposalSuccessSecondaryButton: {
      alignItems: "center",
      paddingVertical: 12 * scale,
    },
    insufficientPointsModal: {
      width: "100%",
      maxWidth: 360,
      alignItems: "center",
      padding: 22 * scale,
      borderRadius: 12,
      backgroundColor: "#FFFFFF",
    },
    insufficientPointsIllustration: {
      width: "100%",
      height: 150 * scale,
      marginBottom: 8 * scale,
    },
    proposalFieldLabel: {
      color: TEXT_DARK,
      fontSize: 12 * scale,
      fontWeight: "600",
      marginTop: 14 * scale,
      marginBottom: 14 * scale,
    },
    proposalPriceLabelRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8 * scale,
    },
    clientBudgetHint: {
      color: TEXT_MUTED,
      fontSize: 10 * scale,
      marginTop: 14 * scale,
      marginBottom: 14 * scale,
    },
    requiredAsterisk: { color: ORANGE, fontWeight: "800" },
    proposalInput: {
      minHeight: 44 * scale,
      paddingHorizontal: 12 * scale,
      paddingVertical: 10 * scale,
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: 8,
      color: TEXT_DARK,
      fontSize: 13 * scale,
    },
    proposalDescriptionInput: { minHeight: 100 * scale },
    proposalMilestoneFields: { gap: 12 * scale },
    milestoneInputRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8 * scale,
    },
    milestoneInput: { flex: 1 },
    removeMilestoneButton: {
      width: 34 * scale,
      height: 34 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 17 * scale,
    },
    milestoneTotalRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12 * scale,
      padding: 12 * scale,
      borderRadius: 8,
      backgroundColor: "#FFF5EF",
    },
    milestoneTotalLabel: {
      flex: 1,
      color: TEXT_DARK,
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    milestoneTotalValue: {
      color: ORANGE,
      fontSize: 14 * scale,
      fontWeight: "800",
      textAlign: "right",
    },
    proposalBudgetWarning: {
      color: "#A86B6B",
      fontSize: 11 * scale,
      lineHeight: 15 * scale,
      textAlign: "center",
    },
    proposalMilestones: {
      gap: 6 * scale,
      padding: 10 * scale,
      backgroundColor: "#F7F8FA",
      borderRadius: 8,
    },
    proposalMilestonesTitle: {
      color: TEXT_DARK,
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    proposalMilestoneText: {
      color: TEXT_MUTED,
      fontSize: 12 * scale,
      lineHeight: 17 * scale,
    },
    proposalMilestoneTotalRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8 * scale,
      marginTop: 6 * scale,
      paddingTop: 8 * scale,
      borderTopWidth: 1,
      borderTopColor: BORDER,
    },
    proposalMilestoneTotal: {
      color: TEXT_DARK,
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    addMilestoneButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      alignSelf: "flex-start",
      gap: 10 * scale,
      paddingVertical: 4 * scale,
    },
    addMilestoneLabel: {
      color: TEXT_DARK,
      fontSize: 12 * scale,
      fontWeight: "600",
    },
    addMilestoneControl: {
      minHeight: 38 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6 * scale,
      paddingHorizontal: 14 * scale,
      borderRadius: 7,
      backgroundColor: "#3F4C6B",
    },
    addMilestoneControlText: {
      color: "#FFFFFF",
      fontSize: 12 * scale,
      fontWeight: "700",
    },
    priceAndBasisRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8 * scale,
      zIndex: 2,
    },
    proposalPriceInput: { flex: 1 },
    priceBasisDropdownWrap: {
      width: 118 * scale,
      position: "relative",
      zIndex: 3,
      elevation: 3,
    },
    priceBasisDropdownButton: {
      minHeight: 44 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 6 * scale,
      paddingHorizontal: 10 * scale,
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: 8,
      backgroundColor: "#FFFFFF",
    },
    priceBasisDropdownText: {
      flexShrink: 1,
      color: TEXT_DARK,
      fontSize: 12 * scale,
      fontWeight: "600",
    },
    priceBasisDropdownMenu: {
      position: "absolute",
      top: 48 * scale,
      right: 0,
      width: "100%",
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: 8,
      backgroundColor: "#FFFFFF",
      elevation: 5,
      zIndex: 5,
      shadowColor: "#000000",
      shadowOpacity: 0.12,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 3 },
    },
    priceBasisDropdownOption: {
      minHeight: 40 * scale,
      justifyContent: "center",
      paddingHorizontal: 10 * scale,
    },
    proposalError: {
      color: "#B42318",
      fontSize: 12 * scale,
      lineHeight: 12 * scale,
      marginTop: 4 * scale,
    },
    addProposalImagesButton: {
      minHeight: 42 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8 * scale,
      borderWidth: 1,
      borderColor: BORDER,
      borderStyle: "dashed",
      borderRadius: 8,
    },
    addProposalImagesText: {
      color: TEXT_DARK,
      fontSize: 12 * scale,
      fontWeight: "600",
    },
    proposalImagesRow: { gap: 8 * scale, paddingVertical: 2 * scale },
    proposalImageTile: {
      position: "relative",
      width: 68 * scale,
      height: 68 * scale,
    },
    proposalImagePreview: {
      width: "100%",
      height: "100%",
      borderRadius: 7,
      backgroundColor: "#F0F1F4",
    },
    removeProposalImageButton: {
      position: "absolute",
      top: 3 * scale,
      right: 3 * scale,
      width: 22 * scale,
      height: 22 * scale,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 11 * scale,
      backgroundColor: "rgba(26,26,26,0.72)",
    },
    sendProposalModalButton: { backgroundColor: ORANGE },
    modalIcon: {
      width: 46 * scale,
      height: 46 * scale,
      borderRadius: 23 * scale,
      backgroundColor: "#FFF0F0",
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 14 * scale,
    },
    modalTitle: {
      color: TEXT_DARK,
      fontSize: 18 * scale,
      fontWeight: "700",
      textAlign: "center",
    },
    modalMessage: {
      color: TEXT_MUTED,
      fontSize: 13 * scale,
      lineHeight: 19 * scale,
      textAlign: "center",
      marginTop: 8 * scale,
    },
    modalActions: {
      width: "100%",
      flexDirection: "row",
      justifyContent: "center",
      gap: 10 * scale,
      marginTop: 22 * scale,
    },
    modalButton: {
      minHeight: 42 * scale,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6 * scale,
      borderRadius: 8,
      paddingHorizontal: 16 * scale,
    },
    modalCancelButton: {
      borderWidth: 1,
      borderColor: BORDER,
      backgroundColor: "#FFFFFF",
    },
    modalCancelText: {
      color: TEXT_DARK,
      fontSize: 13 * scale,
      fontWeight: "600",
    },
    modalDeleteButton: { backgroundColor: "#C83E3E" },
    feedbackCloseButton: { alignSelf: "stretch", marginTop: 18 * scale },
    modalDeleteText: {
      color: "#FFFFFF",
      fontSize: 13 * scale,
      fontWeight: "700",
    },
  });
}
