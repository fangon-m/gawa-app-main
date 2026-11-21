import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { ArrowLeft, BriefcaseBusiness, Check, ChevronDown, CircleCheck, Mail, MapPin, MessageCircle, Pencil, Phone, Plus, Star, Trash2, X } from "lucide-react-native";
import GawaPointsTopUpModal from "../GawaPointsTopUpModal";
import { ReportIssueButton } from "../ReportIssue";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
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

function initials(firstName: string | null, lastName: string | null): string {
  const a = firstName?.[0] ?? "";
  const b = lastName?.[0] ?? "";
  return (a + b).toUpperCase() || "?";
}

function formatDate(createdAt: string): string {
  return new Date(createdAt).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function isWorkerRole(role: string | null | undefined): boolean {
  const normalizedRole = role?.trim().toLowerCase();
  return normalizedRole === "talent" || normalizedRole === "contractor";
}

function getProfileReportTitle(role: string | null): string {
  const normalizedRole = role?.trim().toLowerCase();
  if (normalizedRole === "talent" || normalizedRole === "contractor" || normalizedRole === "owner" || normalizedRole === "client") {
    return `Report ${normalizedRole.charAt(0).toUpperCase()}${normalizedRole.slice(1)}`;
  }
  return "Report User";
}

function getPortfolioImagePath(imageUrl: string): string | null {
  const bucketMarker = "/storage/v1/object/public/job-supporting-images/";
  const markerIndex = imageUrl.indexOf(bucketMarker);
  if (markerIndex < 0) return null;

  try {
    return decodeURIComponent(imageUrl.slice(markerIndex + bucketMarker.length));
  } catch {
    return null;
  }
}

// ASSUMPTION: exact column set of users_table row we need for the profile header
type UserProfile = {
  id: string;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  birth_date: string | null;
  region: string | null;
  province: string | null;
  municipality: string | null;
  barangay: string | null;
  phone: string | null;
  email: string | null;
  complete_address: string | null;
  profile_image_url: string | null;
  is_verified: boolean;
  role: string | null;
  account_status: string;
  is_archived: boolean | null;
  created_at: string;
  updated_at: string;
};

// ASSUMPTION: reviews table shape — reviewee_id/reviewer_id/rating/comment/created_at.
// Confirm actual column names against your schema before relying on this.
type ReviewRow = {
  review_id: string;
  reviewer_id: string | null;
  rating: number;
  comment: string | null;
  created_at: string;
  reviewer: {
    first_name: string | null;
    last_name: string | null;
    profile_image_url: string | null;
  } | null;
};

type ProfileScreenProps = {
  userId?: string;
};

type ProfileStats = {
  average_rating: number | null;
  skill_names: string[] | string | null;
};

type PortfolioWork = {
  portfolio_id: string;
  work_title: string;
  work_description: string;
  work_trades: string[];
  supporting_images: string[];
};

type PortfolioFeedback = {
  title: string;
  message: string;
  returnToForm?: boolean;
};

function parseSkillNames(rawSkills: ProfileStats["skill_names"]): string[] {
  if (Array.isArray(rawSkills)) {
    return rawSkills.map((skill) => String(skill).trim()).filter(Boolean);
  }

  if (typeof rawSkills !== "string") return [];

  const value = rawSkills.trim();
  if (!value) return [];

  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return parsed.map((skill) => String(skill).trim()).filter(Boolean);
    }
  } catch {
    // Leaderboard skills may also be returned as a PostgreSQL array string.
  }

  return value
    .replace(/^\{|\}$/g, "")
    .split(",")
    .map((skill) => skill.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
}

export default function ProfileScreen({ userId: targetUserId }: ProfileScreenProps) {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [trades, setTrades] = useState<string[]>([]);
  const [leaderboardRating, setLeaderboardRating] = useState<number | null>(null);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [portfolioWorks, setPortfolioWorks] = useState<PortfolioWork[]>([]);
  const [editingPortfolioWork, setEditingPortfolioWork] = useState<PortfolioWork | null>(null);
  const [portfolioWorkToDelete, setPortfolioWorkToDelete] = useState<PortfolioWork | null>(null);
  const [isDeletingPortfolio, setIsDeletingPortfolio] = useState(false);
  const [selectedPortfolioImage, setSelectedPortfolioImage] = useState<string | null>(null);
  const [isAddPortfolioVisible, setIsAddPortfolioVisible] = useState(false);
  const [portfolioTitleDraft, setPortfolioTitleDraft] = useState("");
  const [portfolioDescriptionDraft, setPortfolioDescriptionDraft] = useState("");
  const [portfolioTradesDraft, setPortfolioTradesDraft] = useState<string[]>([]);
  const [isPortfolioTradesDropdownOpen, setIsPortfolioTradesDropdownOpen] = useState(false);
  const [portfolioImageDrafts, setPortfolioImageDrafts] = useState<string[]>([]);
  const [isPickingPortfolioImages, setIsPickingPortfolioImages] = useState(false);
  const [isSavingPortfolio, setIsSavingPortfolio] = useState(false);
  const [portfolioFeedback, setPortfolioFeedback] = useState<PortfolioFeedback | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [isLoadingReviews, setIsLoadingReviews] = useState(true);
  const [isLoadingPortfolio, setIsLoadingPortfolio] = useState(true);
  const [gawaPointsBalance, setGawaPointsBalance] = useState(0);
  const [isGawaPointsTopUpVisible, setIsGawaPointsTopUpVisible] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<
    "verified" | "pending" | "rejected" | "unverified"
  >("unverified");
  const [verificationSummary, setVerificationSummary] = useState<VerificationSummary | null>(null);
  const [showRejectionReason, setShowRejectionReason] = useState(false);
  const [verificationNow, setVerificationNow] = useState(() => Date.now());

  const loadProfile = useCallback(async () => {
    setIsLoadingProfile(true);
    try {
      const supabase = getSupabaseClient();
      const userId = targetUserId ?? (await supabase.auth.getUser()).data.user?.id;

      if (!userId) {
        setProfile(null);
        return;
      }

      const { data, error } = (await supabase
        .from("users_table")
        .select(
          "id, email, phone, role, created_at, updated_at, first_name, middle_name, last_name, birth_date, region, province, municipality, barangay, complete_address, profile_image_url, is_verified, account_status, is_archived"
        )
        .eq("id", userId)
        .maybeSingle()) as { data: UserProfile | null; error: Error | null };

      if (error) throw error;

      if (
        targetUserId &&
        isWorkerRole(data?.role) &&
        data &&
        (data.account_status !== "active" || data.is_archived === true)
      ) {
        setProfile(null);
        setTrades([]);
        setLeaderboardRating(null);
        return;
      }

      setProfile(data ?? null);
      setGawaPointsBalance(0);

      if (!targetUserId && isWorkerRole(data?.role)) {
        try {
          const { data: wallet, error: walletError } = await supabase
            .from("gawa_points_wallets")
            .select("balance")
            .eq("user_id", userId)
            .maybeSingle();
          if (walletError) throw walletError;
          setGawaPointsBalance(wallet?.balance ?? 0);
        } catch (walletError) {
          console.error("Failed to load GAWA Points balance:", walletError);
        }
      }

      const [
        { data: statsData, error: statsError },
        { data: reviewStats, error: reviewStatsError },
      ] = await Promise.all([
        supabase
          .from("worker_leaderboard")
          .select("skill_names")
          .eq("id", userId)
          .maybeSingle(),
        supabase
          .from("user_review_stats")
          .select("average_rating")
          .eq("user_id", userId)
          .maybeSingle(),
      ]);

      if (statsError) throw statsError;
      if (reviewStatsError) throw reviewStatsError;
      setTrades(parseSkillNames(statsData?.skill_names ?? null));
      setLeaderboardRating(reviewStats?.average_rating ?? null);

      if (!targetUserId && isWorkerRole(data?.role)) {
        try {
          const { data: userSkillRows, error: userSkillsError } = await supabase
            .from("user_skills")
            .select("skill_id")
            .eq("user_id", userId);
          if (userSkillsError) throw userSkillsError;

          const skillIds = (userSkillRows ?? []).map((row) => row.skill_id);
          if (skillIds.length === 0) {
            setTrades([]);
          } else {
            const { data: skillRows, error: skillsError } = await supabase
              .from("skills")
              .select("skill_name")
              .in("skill_id", skillIds);
            if (skillsError) throw skillsError;
            setTrades(Array.from(new Set(
              (skillRows ?? []).map((skill) => skill.skill_name).filter(Boolean)
            )));
          }
        } catch (skillsError) {
          console.error("Failed to load own profile skills:", skillsError);
        }
      }

      if (!targetUserId) {
        const verification = await getVerificationSummary(userId);
        setVerificationSummary(verification);
        setVerificationStatus(verification.status === "accepted" ? "verified" : verification.status);
      }
    } catch (error) {
      console.error("Failed to load profile:", error);
      setProfile(null);
      setTrades([]);
      setLeaderboardRating(null);
    } finally {
      setIsLoadingProfile(false);
    }
  }, [setGawaPointsBalance, targetUserId]);

  useEffect(() => {
    if (verificationSummary?.status !== "rejected") return;
    const timer = setInterval(() => setVerificationNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [verificationSummary?.status]);

  const canRetryVerification = verificationSummary
    ? isVerificationRetryAvailable(verificationSummary, verificationNow)
    : false;


  const loadReviews = useCallback(async () => {
    setIsLoadingReviews(true);
    try {
      const supabase = getSupabaseClient();
      const userId = targetUserId ?? (await supabase.auth.getUser()).data.user?.id;

      if (!userId) {
        setReviews([]);
        return;
      }

      const { data: reviewData, error } = (await supabase
        .from("reviews")
        .select("review_id, reviewer_id, rating, comment, created_at")
        .eq("reviewee_id", userId)
        .order("created_at", { ascending: false })) as {
        data: Omit<ReviewRow, "reviewer">[] | null;
        error: Error | null;
      };

      if (error) throw error;

      const reviewsWithoutReviewers = reviewData ?? [];
      const reviewerIds = [
        ...new Set(
          reviewsWithoutReviewers
            .map((review) => review.reviewer_id)
            .filter((reviewerId): reviewerId is string => Boolean(reviewerId))
        ),
      ];

      const reviewerById = new Map<
        string,
        NonNullable<ReviewRow["reviewer"]>
      >();

      if (reviewerIds.length > 0) {
        const { data: reviewerData, error: reviewerError } = (await supabase
          .from("users_table")
          .select("id, first_name, last_name, profile_image_url")
          .in("id", reviewerIds)) as {
          data: {
            id: string;
            first_name: string | null;
            last_name: string | null;
            profile_image_url: string | null;
          }[] | null;
          error: Error | null;
        };

        if (reviewerError) throw reviewerError;

        for (const reviewer of reviewerData ?? []) {
          reviewerById.set(reviewer.id, reviewer);
        }
      }

      setReviews(
        reviewsWithoutReviewers.map((review) => ({
          ...review,
          reviewer: review.reviewer_id
            ? reviewerById.get(review.reviewer_id) ?? null
            : null,
        }))
      );
    } catch (error) {
      console.error("Failed to load reviews:", error);
      setReviews([]);
    } finally {
      setIsLoadingReviews(false);
    }
  }, [targetUserId]);

  const loadPortfolio = useCallback(async () => {
    setIsLoadingPortfolio(true);
    try {
      const supabase = getSupabaseClient();
      const userId = targetUserId ?? (await supabase.auth.getUser()).data.user?.id;

      if (!userId) {
        setPortfolioWorks([]);
        return;
      }

      const { data, error } = (await supabase
        .from("work_portfolios")
        .select("portfolio_id, work_title, work_description, work_trades, supporting_images")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })) as {
        data: PortfolioWork[] | null;
        error: { code?: string; message: string } | null;
      };

      if (error) {
        if (error.code === "42P01" || error.code === "PGRST205") {
          setPortfolioWorks([]);
          return;
        }
        throw error;
      }

      setPortfolioWorks(data ?? []);
    } catch (error) {
      console.error("Failed to load work portfolio:", error);
      setPortfolioWorks([]);
    } finally {
      setIsLoadingPortfolio(false);
    }
  }, [targetUserId]);

  const closeAddPortfolioModal = () => {
    if (isSavingPortfolio) return;
    setIsAddPortfolioVisible(false);
    setEditingPortfolioWork(null);
    setPortfolioTitleDraft("");
    setPortfolioDescriptionDraft("");
    setPortfolioTradesDraft([]);
    setIsPortfolioTradesDropdownOpen(false);
    setPortfolioImageDrafts([]);
  };

  const openAddPortfolioModal = () => {
    setEditingPortfolioWork(null);
    setPortfolioTitleDraft("");
    setPortfolioDescriptionDraft("");
    setPortfolioTradesDraft([]);
    setIsPortfolioTradesDropdownOpen(false);
    setPortfolioImageDrafts([]);
    setIsAddPortfolioVisible(true);
  };

  const openEditPortfolioModal = (work: PortfolioWork) => {
    setEditingPortfolioWork(work);
    setPortfolioTitleDraft(work.work_title);
    setPortfolioDescriptionDraft(work.work_description);
    setPortfolioTradesDraft(work.work_trades ?? []);
    setIsPortfolioTradesDropdownOpen(false);
    setPortfolioImageDrafts(work.supporting_images ?? []);
    setIsAddPortfolioVisible(true);
  };

  const showPortfolioFeedback = (feedback: PortfolioFeedback) => {
    setPortfolioFeedback(feedback);
    if (feedback.returnToForm) {
      setIsAddPortfolioVisible(false);
    }
  };

  const closePortfolioFeedback = () => {
    const shouldReturnToForm = portfolioFeedback?.returnToForm ?? false;
    setPortfolioFeedback(null);
    if (shouldReturnToForm) {
      setIsAddPortfolioVisible(true);
    }
  };

  const pickPortfolioImages = async () => {
    setIsPickingPortfolioImages(true);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        showPortfolioFeedback({
          title: "Photo library permission needed",
          message: "Allow photo library access to choose supporting images.",
          returnToForm: true,
        });
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: true,
        quality: 0.8,
      });

      if (!result.canceled) {
        setPortfolioImageDrafts((current) => [
          ...current,
          ...result.assets.map((asset) => asset.uri).filter((uri) => !current.includes(uri)),
        ]);
      }
    } catch (error) {
      console.error("Failed to choose portfolio images:", error);
      showPortfolioFeedback({
        title: "Could not choose images",
        message: error instanceof Error ? error.message : "Please try again.",
        returnToForm: true,
      });
    } finally {
      setIsPickingPortfolioImages(false);
    }
  };

  const savePortfolioWork = async () => {
    const workTitle = portfolioTitleDraft.trim();
    const workDescription = portfolioDescriptionDraft.trim();
    if (
      !workTitle ||
      !workDescription ||
      portfolioTradesDraft.length === 0 ||
      portfolioImageDrafts.length === 0
    ) {
      showPortfolioFeedback({
        title: "Required fields",
        message: "Enter a work title and description, select at least one trade, and add at least one supporting image.",
        returnToForm: true,
      });
      return;
    }

    setIsSavingPortfolio(true);
    const supabase = getSupabaseClient();
    const uploadedImagePaths: string[] = [];
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("You must be signed in to add portfolio work.");
      const storage = supabase.storage.from("job-supporting-images");
      const imageUrls: string[] = [];
      const timestamp = Date.now();
      for (const [index, uri] of portfolioImageDrafts.entries()) {
        if (uri.startsWith("http://") || uri.startsWith("https://")) {
          imageUrls.push(uri);
          continue;
        }

        const extensionFromUri = uri.split("?")[0].split(".").pop()?.toLowerCase() ?? "jpg";
        const extension = ["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(extensionFromUri)
          ? extensionFromUri
          : "jpg";
        const contentType = extension === "jpg" || extension === "jpeg"
          ? "image/jpeg"
          : `image/${extension}`;
        const path = `${user.id}/portfolio/${timestamp}-${index}.${extension}`;
        const base64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) {
          bytes[byteIndex] = binary.charCodeAt(byteIndex);
        }

        const { error: uploadError } = await storage.upload(path, bytes, {
          contentType,
          upsert: false,
        });
        if (uploadError) throw uploadError;
        uploadedImagePaths.push(path);
        imageUrls.push(storage.getPublicUrl(path).data.publicUrl);
      }

      const saveQuery = editingPortfolioWork
        ? supabase
            .from("work_portfolios")
            .update({
              work_title: workTitle,
              work_description: workDescription,
              work_trades: portfolioTradesDraft,
              supporting_images: imageUrls,
            })
            .eq("portfolio_id", editingPortfolioWork.portfolio_id)
            .eq("user_id", user.id)
        : supabase
            .from("work_portfolios")
            .insert({
              user_id: user.id,
              work_title: workTitle,
              work_description: workDescription,
              work_trades: portfolioTradesDraft,
              supporting_images: imageUrls,
            });
      const { data: savedWork, error: saveError } = (await saveQuery
        .select("portfolio_id, work_title, work_description, work_trades, supporting_images")
        .single()) as { data: PortfolioWork | null; error: Error | null };
      if (saveError) throw saveError;
      if (!savedWork) throw new Error("The portfolio work was not returned after saving.");

      let imageCleanupWarning = false;
      if (editingPortfolioWork) {
        const retainedImages = new Set(imageUrls);
        const removedImagePaths = editingPortfolioWork.supporting_images
          .filter((imageUrl) => !retainedImages.has(imageUrl))
          .map(getPortfolioImagePath)
          .filter((path): path is string => path !== null);
        if (removedImagePaths.length > 0) {
          try {
            const { error: cleanupError } = await storage.remove(removedImagePaths);
            if (cleanupError) {
              imageCleanupWarning = true;
              console.error("Failed to clean up removed portfolio images:", cleanupError);
            }
          } catch (cleanupError) {
            imageCleanupWarning = true;
            console.error("Failed to clean up removed portfolio images:", cleanupError);
          }
        }
        setPortfolioWorks((current) =>
          current.map((work) =>
            work.portfolio_id === savedWork.portfolio_id ? savedWork : work
          )
        );
      } else {
        setPortfolioWorks((current) => [savedWork, ...current]);
      }
      setIsAddPortfolioVisible(false);
      setEditingPortfolioWork(null);
      setPortfolioTitleDraft("");
      setPortfolioDescriptionDraft("");
      setPortfolioTradesDraft([]);
      setIsPortfolioTradesDropdownOpen(false);
      setPortfolioImageDrafts([]);
      showPortfolioFeedback({
        title: editingPortfolioWork ? "Portfolio work updated" : "Portfolio work added",
        message: editingPortfolioWork
          ? imageCleanupWarning
            ? "Your portfolio changes were saved, but some removed images could not be cleaned up."
            : "Your portfolio changes have been saved."
          : "Your work portfolio has been updated.",
      });
    } catch (error) {
      console.error("Failed to save work portfolio:", error);
      if (uploadedImagePaths.length > 0) {
        try {
          const { error: cleanupError } = await supabase.storage
            .from("job-supporting-images")
            .remove(uploadedImagePaths);
          if (cleanupError) {
            console.error("Failed to clean up portfolio images:", cleanupError);
          }
        } catch (cleanupError) {
          console.error("Failed to clean up portfolio images:", cleanupError);
        }
      }
      showPortfolioFeedback({
        title: editingPortfolioWork ? "Could not update portfolio work" : "Could not add portfolio work",
        message: error instanceof Error ? error.message : "Please try again.",
        returnToForm: true,
      });
    } finally {
      setIsSavingPortfolio(false);
    }
  };

  const deletePortfolioWork = async () => {
    if (!portfolioWorkToDelete) return;
    setIsDeletingPortfolio(true);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("You must be signed in to delete portfolio work.");

      const workToDelete = portfolioWorkToDelete;
      const { data: deletedRows, error: deleteError } = await supabase
        .from("work_portfolios")
        .delete()
        .select("portfolio_id")
        .eq("portfolio_id", workToDelete.portfolio_id)
        .eq("user_id", user.id);
      if (deleteError) throw deleteError;
      if (!deletedRows || deletedRows.length === 0) {
        throw new Error("Portfolio work could not be found or you do not have permission to delete it.");
      }

      setPortfolioWorks((current) =>
        current.filter((work) => work.portfolio_id !== workToDelete.portfolio_id)
      );
      setPortfolioWorkToDelete(null);

      const imagePaths = workToDelete.supporting_images
        .map(getPortfolioImagePath)
        .filter((path): path is string => path !== null);
      let imageCleanupWarning = false;
      if (imagePaths.length > 0) {
        try {
          const { error: cleanupError } = await supabase.storage
            .from("job-supporting-images")
            .remove(imagePaths);
          if (cleanupError) {
            imageCleanupWarning = true;
            console.error("Failed to clean up deleted portfolio images:", cleanupError);
          }
        } catch (cleanupError) {
          imageCleanupWarning = true;
          console.error("Failed to clean up deleted portfolio images:", cleanupError);
        }
      }
      showPortfolioFeedback({
        title: "Portfolio work deleted",
        message: imageCleanupWarning
          ? "The portfolio entry was deleted, but some supporting images could not be removed."
          : "The portfolio entry has been deleted.",
      });
    } catch (error) {
      console.error("Failed to delete work portfolio:", error);
      setPortfolioWorkToDelete(null);
      showPortfolioFeedback({
        title: "Could not delete portfolio work",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsDeletingPortfolio(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadProfile();
      loadReviews();
      loadPortfolio();
    }, [loadProfile, loadReviews, loadPortfolio])
  );
  useAutoRefresh(async () => {
    await Promise.all([loadProfile(), loadReviews(), loadPortfolio()]);
  });

  const averageRating = reviews.length > 0
    ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length
    : leaderboardRating ?? 0;
  const filledOverallStars = Math.round(averageRating);
  const isViewingOtherProfile = Boolean(targetUserId);
  const showOwnSkills = !isViewingOtherProfile && isWorkerRole(profile?.role) && trades.length > 0;
  const showTradeDetails = isViewingOtherProfile || showOwnSkills;

  const fullName = profile
    ? [
        profile.first_name,
        profile.middle_name?.trim()
          ? `${profile.middle_name.trim().charAt(0)}.`
          : null,
        profile.last_name,
      ]
        .filter(Boolean)
        .join(" ")
    : "";
  const address = profile
    ? profile.complete_address?.trim() ||
      [profile.barangay, profile.municipality, profile.province, profile.region]
        .filter(Boolean)
        .join(", ")
    : "";

  return (
    <View style={styles.screenRoot}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
      >
      {isViewingOtherProfile && (
        <TouchableOpacity
          style={styles.backButton}
          activeOpacity={0.8}
          onPress={() => router.back()}
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={18} color={TEXT_DARK} />
        </TouchableOpacity>
      )}

      {isLoadingProfile ? (
        <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
      ) : profile && (isViewingOtherProfile || verificationStatus === "verified") ? (
        <View style={styles.profileCard}>
          <View style={styles.profileTopRow}>
            {profile.profile_image_url ? (
              <Image
                source={{ uri: profile.profile_image_url }}
                style={styles.profileImage}
                resizeMode="cover"
              />
            ) : (
              <View style={[styles.profileImage, styles.profileImageFallback]}>
                <Text style={styles.profileInitials}>
                  {initials(profile.first_name, profile.last_name)}
                </Text>
              </View>
            )}

            <View style={styles.profileInfo}>
              <Text style={styles.profileName} numberOfLines={1} ellipsizeMode="tail">
                {fullName || "Unnamed"}
              </Text>

              {showTradeDetails && (
                <View style={[styles.profileMetaRow, styles.tradeDetailsRow]}>
                  <BriefcaseBusiness size={14} color={TEXT_MUTED} />
                  {trades.length > 0 ? (
                    <ProfileTradesSummary
                      key={trades.join("\u0000")}
                      trades={trades}
                      scale={scale}
                    />
                  ) : (
                    <Text style={styles.profileMeta}>No trades listed</Text>
                  )}
                </View>
              )}

              {!isViewingOtherProfile && !showOwnSkills && address && (
                <View style={styles.profileMetaRow}>
                  <MapPin size={14} color={TEXT_MUTED} />
                  <Text style={styles.profileMeta} numberOfLines={1} ellipsizeMode="tail">
                    {address}
                  </Text>
                </View>
              )}

              {(isViewingOtherProfile ? profile.is_verified : verificationStatus === "verified") && (
                <View style={styles.profileMetaRow}>
                  <CircleCheck size={14} color="#2E9B5B" />
                  <Text style={styles.verifiedMeta}>Verified</Text>
                </View>
              )}
            </View>

            {isViewingOtherProfile && (
              <ReportIssueButton
                targetType="profile"
                targetId={profile.id}
                targetTitle={fullName || "this profile"}
                reportTitle={getProfileReportTitle(profile.role)}
                compact
              />
            )}
          </View>

          {isViewingOtherProfile ? (
            <View style={styles.publicDetails}>
              <View style={styles.profileMetaRow}>
                <Phone size={14} color={TEXT_MUTED} />
                <Text style={styles.profileMeta}>{profile.phone || "Mobile number not provided"}</Text>
              </View>
              <View style={styles.profileMetaRow}>
                <Mail size={14} color={TEXT_MUTED} />
                <Text style={styles.profileMeta}>{profile.email || "Email not provided"}</Text>
              </View>
              <View style={[styles.profileMetaRow, styles.tradeDetailsRow]}>
                <MapPin size={14} color={TEXT_MUTED} />
                <Text style={styles.profileMeta} numberOfLines={2}>
                  {address || "Address not provided"}
                </Text>
              </View>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.settingsButton}
              activeOpacity={0.85}
              onPress={() => router.push("/settings" as never)}
            >
              <Text style={styles.settingsButtonText}>Settings</Text>
            </TouchableOpacity>
          )}
          {isViewingOtherProfile &&
            ["talent", "contractor", "equipment_owner", "owner", "client"].includes(
              profile.role?.trim().toLowerCase() ?? ""
            ) && (
              <TouchableOpacity
                style={styles.messageProfileButton}
                activeOpacity={0.85}
                accessibilityLabel={`Message ${profile.role?.toLowerCase()}`}
                onPress={() =>
                  router.push({ pathname: "/chat/[userId]", params: { userId: profile.id } } as never)
                }
              >
                <MessageCircle size={16} color={"#FFFFFF"} />
                <Text style={styles.messageProfileButtonText}>
                  {`Message ${
                    profile.role?.trim().toLowerCase() === "equipment_owner" ||
                    profile.role?.trim().toLowerCase() === "owner"
                      ? "equipment owner"
                      : profile.role?.trim().toLowerCase()
                  }`}
                </Text>
              </TouchableOpacity>
            )}
        </View>
      ) : profile && verificationStatus !== "verified" ? (
        <View style={styles.verifyCard}>
          <Image
            source={VERIFY_ILLUSTRATION}
            style={styles.verifyIllustration}
            resizeMode="contain"
          />
          <View style={styles.verifyTextBlock}>
            <Text style={styles.verifyTitle}>
              {verificationStatus === "pending"
                ? "Verification Pending"
                : verificationStatus === "rejected"
                  ? "Verification Rejected"
                  : "Verify Your Identity"}
            </Text>
            <Text style={styles.verifySubtitle}>
              {verificationStatus === "pending"
                ? "Your verification is being reviewed. We’ll update you once it’s approved."
                : verificationStatus === "rejected"
                  ? "Your last verification attempt was rejected."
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
            {verificationStatus === "rejected" && (
              <>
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
              </>
            )}
          </View>
        </View>
      ) : (
        <Text style={styles.emptyText}>
          {isViewingOtherProfile
            ? "This profile is not available."
            : "Unable to load your profile."}
        </Text>
      )}

      {!isViewingOtherProfile &&
        profile &&
        verificationStatus !== "verified" &&
        !isLoadingProfile && (
          <TouchableOpacity
            style={styles.unverifiedSettingsButton}
            activeOpacity={0.85}
            onPress={() => router.push("/settings" as never)}
          >
            <Text style={styles.settingsButtonText}>Settings</Text>
          </TouchableOpacity>
        )}

      {!isViewingOtherProfile &&
        profile &&
        isWorkerRole(profile.role) &&
        verificationStatus === "verified" && (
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

      {profile && ["talent", "contractor"].includes(profile.role?.trim().toLowerCase() ?? "") && (
        <View style={styles.portfolioSection}>
          <View style={styles.portfolioHeader}>
            <Text style={[styles.sectionTitle, styles.portfolioHeading]}>Work Portfolio</Text>
            {!isViewingOtherProfile && verificationStatus === "verified" && (
              <TouchableOpacity
                style={styles.addPortfolioButton}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Add work portfolio"
                onPress={openAddPortfolioModal}
              >
                <Plus size={18} color={ORANGE} />
              </TouchableOpacity>
            )}
          </View>
          {isLoadingPortfolio ? (
            <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
          ) : portfolioWorks.length === 0 ? (
            <Text style={styles.emptyText}>No portfolio work added yet.</Text>
          ) : (
            <View style={styles.portfolioList}>
              {portfolioWorks.map((work) => (
                <View key={work.portfolio_id} style={styles.portfolioCard}>
                  <View style={styles.portfolioCardHeader}>
                    <Text style={styles.portfolioTitle}>{work.work_title}</Text>
                    {!isViewingOtherProfile && verificationStatus === "verified" && (
                      <View style={styles.portfolioCardActions}>
                        <TouchableOpacity
                          style={styles.portfolioCardAction}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityLabel={`Edit ${work.work_title}`}
                          onPress={() => openEditPortfolioModal(work)}
                        >
                          <Pencil size={16} color={SLATE} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.portfolioCardAction, styles.deletePortfolioAction]}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityLabel={`Delete ${work.work_title}`}
                          onPress={() => setPortfolioWorkToDelete(work)}
                        >
                          <Trash2 size={16} color="#B42318" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                  {work.work_trades.length > 0 && (
                    <Text style={styles.portfolioTrades}>
                      Trades: {work.work_trades.join(", ")}
                    </Text>
                  )}
                  <Text style={styles.portfolioDescription}>{work.work_description}</Text>
                  {work.supporting_images.length > 0 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.portfolioImages}
                    >
                      {work.supporting_images.map((imageUrl, index) => (
                        <TouchableOpacity
                          key={`${work.portfolio_id}-${index}`}
                          activeOpacity={0.85}
                          accessibilityRole="button"
                          accessibilityLabel={`Expand ${work.work_title} image ${index + 1}`}
                          onPress={() => setSelectedPortfolioImage(imageUrl)}
                        >
                          <Image
                            source={{ uri: imageUrl }}
                            style={styles.portfolioImage}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      {/* Reviews */}
      <View style={styles.reviewsHeaderRow}>
        <Text style={styles.sectionTitle}>Reviews</Text>
        <View style={styles.ratingSummary}>
          <View style={styles.starsRow}>
            {Array.from({ length: 5 }).map((_, i) => (
              <Star
                key={i}
                size={14}
                color={STAR_GOLD}
                fill={i < filledOverallStars ? STAR_GOLD : "transparent"}
              />
            ))}
          </View>
          {(reviews.length > 0 || leaderboardRating !== null) && (
            <Text style={styles.ratingText}>
              {averageRating.toFixed(1)}
              {reviews.length > 0 ? ` (${reviews.length})` : ""}
            </Text>
          )}
        </View>
      </View>

      {isLoadingReviews ? (
        <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
      ) : reviews.length === 0 ? (
        <Text style={styles.emptyText}>No reviews yet.</Text>
      ) : (
        <View style={styles.reviewsList}>
          {reviews.map((review) => {
            const reviewerName = review.reviewer
              ? [review.reviewer.first_name, review.reviewer.last_name]
                  .filter(Boolean)
                  .join(" ")
              : "Anonymous";
            const filledStars = Math.round(review.rating);

            return (
              <View key={review.review_id} style={styles.reviewCard}>
                <View style={styles.reviewTopRow}>
                  <View style={styles.reviewerRow}>
                    {review.reviewer?.profile_image_url ? (
                      <Image
                        source={{ uri: review.reviewer.profile_image_url }}
                        style={styles.reviewerImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={[styles.reviewerImage, styles.reviewerImageFallback]}>
                        <Text style={styles.reviewerInitials}>
                          {initials(
                            review.reviewer?.first_name ?? null,
                            review.reviewer?.last_name ?? null
                          )}
                        </Text>
                      </View>
                    )}
                    <Text style={styles.reviewerName}>{reviewerName}</Text>
                  </View>

                  <View style={styles.reviewMetaColumn}>
                    <View style={styles.starsRow}>
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star
                          key={i}
                          size={12}
                          color={STAR_GOLD}
                          fill={i < filledStars ? STAR_GOLD : "transparent"}
                        />
                      ))}
                    </View>
                    <Text style={styles.reviewDate}>{formatDate(review.created_at)}</Text>
                  </View>
                </View>

                {review.comment && (
                  <Text style={styles.reviewComment}>{review.comment}</Text>
                )}
              </View>
            );
          })}
        </View>
      )}
      </ScrollView>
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

      <Modal
        visible={isAddPortfolioVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={closeAddPortfolioModal}
      >
        <KeyboardAvoidingView
          style={styles.addPortfolioOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.addPortfolioCard}>
            <View style={styles.addPortfolioHeader}>
              <Text style={styles.addPortfolioTitle}>
                {editingPortfolioWork ? "Edit Work Portfolio" : "Add Work Portfolio"}
              </Text>
              <TouchableOpacity
                style={styles.addPortfolioClose}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Close add work portfolio"
                onPress={closeAddPortfolioModal}
              >
                <X size={20} color={TEXT_DARK} />
              </TouchableOpacity>
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.addPortfolioForm}
            >
              <View style={styles.portfolioField}>
                <Text style={styles.portfolioFieldLabel}>
                  Work Title<Text style={styles.requiredAsterisk}> *</Text>
                </Text>
                <TextInput
                  style={styles.portfolioTextInput}
                  value={portfolioTitleDraft}
                  onChangeText={setPortfolioTitleDraft}
                  placeholder="Enter a title for your work"
                  placeholderTextColor="#9A9EAA"
                  maxLength={120}
                  editable={!isSavingPortfolio}
                />
              </View>
              <View style={styles.portfolioField}>
                <Text style={styles.portfolioFieldLabel}>
                  Work Description<Text style={styles.requiredAsterisk}> *</Text>
                </Text>
                <TextInput
                  style={[styles.portfolioTextInput, styles.portfolioDescriptionInput]}
                  value={portfolioDescriptionDraft}
                  onChangeText={setPortfolioDescriptionDraft}
                  placeholder="Describe the work you completed"
                  placeholderTextColor="#9A9EAA"
                  multiline
                  textAlignVertical="top"
                  maxLength={2000}
                  editable={!isSavingPortfolio}
                />
              </View>
              <View style={styles.portfolioField}>
                <Text style={styles.portfolioFieldLabel}>
                  Trades<Text style={styles.requiredAsterisk}> *</Text>
                </Text>
                <View style={styles.portfolioTradesDropdown}>
                  <TouchableOpacity
                    style={[
                      styles.portfolioTradesTrigger,
                      isPortfolioTradesDropdownOpen && styles.portfolioTradesTriggerOpen,
                    ]}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Select work trades"
                    accessibilityState={{ expanded: isPortfolioTradesDropdownOpen }}
                    onPress={() =>
                      setIsPortfolioTradesDropdownOpen((isOpen) => !isOpen)
                    }

                    disabled={isSavingPortfolio}
                  >
                    <Text
                      style={[
                        portfolioTradesDraft.length > 0
                          ? styles.portfolioTradesValue
                          : styles.portfolioTradesPlaceholder,
                      ]}
                      numberOfLines={1}
                    >
                      {portfolioTradesDraft.length > 0
                        ? portfolioTradesDraft.join(", ")
                        : "Select trades"}
                    </Text>
                    <ChevronDown
                      size={18}
                      color={TEXT_MUTED}
                      style={isPortfolioTradesDropdownOpen ? styles.chevronUp : undefined}
                    />
                  </TouchableOpacity>
                  {isPortfolioTradesDropdownOpen && (
                    <View style={styles.portfolioTradesOptions}>
                      {trades.length > 0 ? (
                        trades.map((trade) => {
                          const isSelected = portfolioTradesDraft.includes(trade);
                          return (
                            <TouchableOpacity
                              key={trade}
                              style={styles.portfolioTradeOption}
                              activeOpacity={0.75}
                              accessibilityRole="checkbox"
                              accessibilityState={{ checked: isSelected }}
                              onPress={() =>
                                setPortfolioTradesDraft((current) =>
                                  isSelected
                                    ? current.filter((selectedTrade) => selectedTrade !== trade)
                                    : [...current, trade]
                                )
                              }
                            >
                              <View
                                style={[
                                  styles.portfolioTradeCheckbox,
                                  isSelected && styles.portfolioTradeCheckboxChecked,
                                ]}
                              >
                                {isSelected && <Check size={13} color="#FFFFFF" />}
                              </View>
                              <Text style={styles.portfolioTradeOptionText}>{trade}</Text>
                            </TouchableOpacity>
                          );
                        })
                      ) : (
                        <Text style={styles.portfolioTradesEmpty}>
                          Add trades to your profile before creating portfolio work.
                        </Text>
                      )}
                    </View>
                  )}
                </View>
              </View>
              <View style={styles.portfolioField}>
                <Text style={styles.portfolioFieldLabel}>
                  Supporting Images<Text style={styles.requiredAsterisk}> *</Text>
                </Text>
                <TouchableOpacity
                  style={styles.choosePortfolioImagesButton}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  onPress={pickPortfolioImages}
                  disabled={isPickingPortfolioImages || isSavingPortfolio}
                >
                  {isPickingPortfolioImages ? (
                    <ActivityIndicator color={ORANGE} />
                  ) : (
                    <>
                      <Plus size={16} color={ORANGE} />
                      <Text style={styles.choosePortfolioImagesText}>
                        {portfolioImageDrafts.length > 0 ? "Add more images" : "Choose images"}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
                {portfolioImageDrafts.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.portfolioDraftImages}
                  >
                    {portfolioImageDrafts.map((uri, index) => (
                      <View key={`${uri}-${index}`} style={styles.portfolioDraftImageWrapper}>
                        <Image source={{ uri }} style={styles.portfolioDraftImage} />
                        <TouchableOpacity
                          style={styles.removePortfolioImageButton}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove supporting image ${index + 1}`}
                          onPress={() =>
                            setPortfolioImageDrafts((current) =>
                              current.filter((_, imageIndex) => imageIndex !== index)
                            )
                          }
                          disabled={isSavingPortfolio}
                        >
                          <X size={14} color="#FFFFFF" />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </ScrollView>
                )}
              </View>
              <TouchableOpacity
                style={[styles.savePortfolioButton, isSavingPortfolio && styles.disabledButton]}
                activeOpacity={0.85}
                onPress={savePortfolioWork}
                disabled={isSavingPortfolio || isPickingPortfolioImages}
              >
                {isSavingPortfolio ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.savePortfolioButtonText}>
                    {editingPortfolioWork ? "Save changes" : "Add to portfolio"}
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cancelPortfolioButton}
                activeOpacity={0.8}
                onPress={closeAddPortfolioModal}
                disabled={isSavingPortfolio}
              >
                <Text style={styles.cancelPortfolioButtonText}>Cancel</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Modal
        visible={portfolioWorkToDelete !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!isDeletingPortfolio) setPortfolioWorkToDelete(null);
        }}
      >
        <View style={styles.portfolioFeedbackOverlay}>
          <View style={styles.portfolioFeedbackCard}>
            <Text style={styles.portfolioFeedbackTitle}>Delete portfolio work?</Text>
            <Text style={styles.portfolioFeedbackMessage}>
              This will permanently delete “{portfolioWorkToDelete?.work_title}” and its supporting images.
            </Text>
            <View style={styles.deletePortfolioButtons}>
              <TouchableOpacity
                style={styles.cancelDeletePortfolioButton}
                activeOpacity={0.85}
                onPress={() => setPortfolioWorkToDelete(null)}
                disabled={isDeletingPortfolio}
              >
                <Text style={styles.cancelDeletePortfolioText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confirmDeletePortfolioButton, isDeletingPortfolio && styles.disabledButton]}
                activeOpacity={0.85}
                onPress={deletePortfolioWork}
                disabled={isDeletingPortfolio}
              >
                {isDeletingPortfolio ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmDeletePortfolioText}>Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={portfolioFeedback !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closePortfolioFeedback}
      >
        <View style={styles.portfolioFeedbackOverlay}>
          <View style={styles.portfolioFeedbackCard}>
            <Text style={styles.portfolioFeedbackTitle}>{portfolioFeedback?.title}</Text>
            <Text style={styles.portfolioFeedbackMessage}>{portfolioFeedback?.message}</Text>
            <TouchableOpacity
              style={styles.portfolioFeedbackButton}
              activeOpacity={0.85}
              onPress={closePortfolioFeedback}
            >
              <Text style={styles.portfolioFeedbackButtonText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={selectedPortfolioImage !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setSelectedPortfolioImage(null)}
      >
        <View style={styles.imagePreviewOverlay}>
          {selectedPortfolioImage && (
            <Image
              source={{ uri: selectedPortfolioImage }}
              style={styles.imagePreview}
              resizeMode="contain"
            />
          )}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setSelectedPortfolioImage(null)}
            accessibilityRole="button"
            accessibilityLabel="Close image preview"
          />
          <TouchableOpacity
            style={styles.imagePreviewClose}
            onPress={() => setSelectedPortfolioImage(null)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Close image preview"
          >
            <X size={22} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </Modal>
      <GawaPointsTopUpModal
        visible={isGawaPointsTopUpVisible}
        balance={gawaPointsBalance}
        onBalanceChange={setGawaPointsBalance}
        onClose={() => setIsGawaPointsTopUpVisible(false)}
      />
    </View>
  );
}

function ProfileTradesSummary({
  trades,
  scale,
}: {
  trades: string[];
  scale: number;
}) {
  const [containerWidth, setContainerWidth] = useState(0);
  const [tradeWidths, setTradeWidths] = useState<number[]>([]);
  const [overflowMarkerWidth, setOverflowMarkerWidth] = useState(0);
  const segments = trades.map((trade, index) => (index === 0 ? trade : `, ${trade}`));
  const measurementsReady =
    containerWidth > 0 &&
    overflowMarkerWidth > 0 &&
    tradeWidths.length === trades.length &&
    tradeWidths.every((tradeWidth) => tradeWidth > 0);

  let visibleTradeCount = trades.length;
  if (measurementsReady) {
    const totalWidth = tradeWidths.reduce((sum, tradeWidth) => sum + tradeWidth, 0);
    if (totalWidth > containerWidth) {
      visibleTradeCount = 0;
      let occupiedWidth = 0;
      for (let index = 0; index < tradeWidths.length; index += 1) {
        const nextWidth = occupiedWidth + tradeWidths[index];
        if (nextWidth + overflowMarkerWidth > containerWidth) break;
        occupiedWidth = nextWidth;
        visibleTradeCount += 1;
      }
    }
  }

  return (
    <View
      style={{ flex: 1, minWidth: 0 }}
      onLayout={(event) => {
        const nextWidth = event.nativeEvent.layout.width;
        setContainerWidth((currentWidth) =>
          Math.abs(currentWidth - nextWidth) > 0.5 ? nextWidth : currentWidth
        );
      }}
    >
      <Text style={{ flex: 1, minWidth: 0, fontSize: Math.round(12 * scale), color: TEXT_MUTED }} numberOfLines={1}>
        {segments.slice(0, visibleTradeCount).join("")}
        {visibleTradeCount < trades.length ? " +" : ""}
      </Text>
      <View
        pointerEvents="none"
        style={{ position: "absolute", top: 0, left: 0, flexDirection: "row", opacity: 0 }}
      >
        {segments.map((segment, index) => (
          <Text
            key={`${index}-${trades[index]}`}
            style={{ flexShrink: 0, fontSize: Math.round(12 * scale), color: TEXT_MUTED }}
            onLayout={(event) => {
              const nextWidth = event.nativeEvent.layout.width;
              setTradeWidths((currentWidths) => {
                if (currentWidths[index] === nextWidth) return currentWidths;
                const updatedWidths = [...currentWidths];
                updatedWidths[index] = nextWidth;
                return updatedWidths;
              });
            }}
          >
            {segment}
          </Text>
        ))}
        <Text
          style={{ flexShrink: 0, fontSize: Math.round(12 * scale), color: TEXT_MUTED }}
          onLayout={(event) => {
            const nextWidth = event.nativeEvent.layout.width;
            setOverflowMarkerWidth((currentWidth) =>
              Math.abs(currentWidth - nextWidth) > 0.5 ? nextWidth : currentWidth
            );
          }}
        >
          {" +"}
        </Text>
      </View>
    </View>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(20 * scale);
  const cardRadius = Math.round(16 * scale);
  const profileImageSize = Math.round(72 * scale);
  const reviewerImageSize = Math.round(32 * scale);
  const verifyImageSize = Math.round(124 * scale);

  return StyleSheet.create({
    screenRoot: {
      flex: 1,
      backgroundColor: BG,
    },
    container: {
      flex: 1,
      backgroundColor: BG,
    },
    contentContainer: {
      paddingBottom: Math.round(40 * scale),
      paddingTop: Math.round(16 * scale),
    },
    backButton: {
      width: Math.round(40 * scale),
      height: Math.round(40 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(20 * scale),
      backgroundColor: BG,
      marginHorizontal: horizontalPad,
      marginRight: Math.round(6 * scale),
    },
    profileCard: {
      marginHorizontal: horizontalPad,
      marginTop: Math.round(24 * scale),
      backgroundColor: "#FFFFFF",
      borderRadius: cardRadius,
      padding: Math.round(16 * scale),
      shadowColor: "#000",
      shadowOpacity: 0.06,
      shadowRadius: Math.round(8 * scale),
      shadowOffset: { width: 0, height: Math.round(4 * scale) },
      elevation: 2,
    },
    pointsCard: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: Math.round(12 * scale),
      marginHorizontal: horizontalPad,
      marginTop: Math.round(14 * scale),
      padding: Math.round(16 * scale),
      borderWidth: 1,
      borderColor: "#3F4C6B",
      borderRadius: Math.round(12 * scale),
      backgroundColor: "#3F4C6B",
    },
    pointsCardCopy: { flex: 1, gap: Math.round(3 * scale) },
    pointsCardTitle: { color: "#FFFFFF", fontSize: Math.round(13 * scale), fontWeight: "700" },
    pointsCardBalance: { color: "#FFFFFF", fontSize: Math.round(20 * scale), fontWeight: "800" },
    pointsCardHint: { color: "#E0E5EE", fontSize: Math.round(11 * scale) },
    pointsTopUpButton: { minHeight: Math.round(40 * scale), flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Math.round(5 * scale), paddingHorizontal: Math.round(12 * scale), borderRadius: Math.round(8 * scale), backgroundColor: ORANGE },
    pointsTopUpText: { color: "#FFFFFF", fontSize: Math.round(12 * scale), fontWeight: "700" },
    profileTopRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: Math.round(14 * scale),
    },
    profileImage: {
      width: profileImageSize,
      height: profileImageSize,
      borderRadius: Math.round(10 * scale),
      backgroundColor: "#E4E6EC",
    },
    profileImageFallback: {
      alignItems: "center",
      justifyContent: "center",
    },
    profileInitials: {
      fontSize: Math.round(22 * scale),
      fontWeight: "700",
      color: SLATE,
    },
    profileInfo: {
      flex: 1,
      justifyContent: "center",
      gap: Math.round(3 * scale),
    },
    profileName: {
      fontSize: Math.round(15 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
      marginBottom: Math.round(6 * scale),
    },
    profileMetaRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(8 * scale),
      marginBottom: Math.round(6 * scale),
    },
    profileMeta: {
      flex: 1,
      fontSize: Math.round(12 * scale),
      color: TEXT_MUTED,
    },
    verifiedMeta: {
      fontSize: Math.round(12 * scale),
      fontWeight: "500",
      color: "#2E9B5B",
    },
    settingsButton: {
      marginTop: Math.round(14 * scale),
      backgroundColor: ORANGE,
      borderRadius: Math.round(8 * scale),
      paddingVertical: Math.round(10 * scale),
      alignItems: "center",
    },
    settingsButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },
    unverifiedSettingsButton: {
      marginHorizontal: horizontalPad,
      marginTop: Math.round(14 * scale),
      backgroundColor: ORANGE,
      borderRadius: Math.round(8 * scale),
      paddingVertical: Math.round(10 * scale),
      alignItems: "center",
    },
    publicDetails: {
      marginTop: Math.round(14 * scale),
      paddingTop: Math.round(12 * scale),
      borderTopWidth: 1,
      borderTopColor: "#EAEBEF",
      gap: Math.round(4 * scale),
    },
    tradeDetailsRow: {
      alignItems: "flex-start",
    },
    messageProfileButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: Math.round(8 * scale),
      alignSelf: "stretch",
      minHeight: Math.round(44 * scale),
      marginTop: Math.round(16 * scale),
      marginHorizontal: -Math.round(16 * scale),
      marginBottom: -Math.round(16 * scale),
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "#F1DDD2",
      borderBottomLeftRadius: cardRadius,
      borderBottomRightRadius: cardRadius,
      backgroundColor: ORANGE,
    },
    messageProfileButtonText: {
      color: "#ffffff",
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },

    verifyCard: {
      flexDirection: "row",
      backgroundColor: "#FFFFFF",
      marginHorizontal: horizontalPad,
      marginTop: Math.round(16 * scale),
      borderRadius: cardRadius,
      padding: Math.round(16 * scale),
      gap: Math.round(14 * scale),
      shadowColor: "#000",
      shadowOpacity: 0.06,
      shadowRadius: Math.round(8 * scale),
      shadowOffset: { width: 0, height: Math.round(4 * scale) },
      elevation: 2,
    },
    verifyIllustration: {
      width: verifyImageSize,
      height: verifyImageSize,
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
    verifySubtitle: {
      fontSize: Math.round(12 * scale),
      color: TEXT_MUTED,
      lineHeight: Math.round(17 * scale),
      marginBottom: Math.round(12 * scale),
    },
    verifyButton: {
      backgroundColor: ORANGE,
      borderRadius: Math.round(8 * scale),
      paddingVertical: Math.round(10 * scale),
      alignItems: "center",
    },
    verifyButtonDisabled: {
      backgroundColor: "#B8BDC8",
    },
    verifyButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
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
    modalOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: horizontalPad,
      backgroundColor: "rgba(0, 0, 0, 0.5)",
    },
    modalCard: {
      width: "100%",
      maxWidth: 360,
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
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      lineHeight: Math.round(19 * scale),
    },
    modalPrimaryButton: {
      minHeight: Math.round(42 * scale),
      alignItems: "center",
      justifyContent: "center",
      marginTop: Math.round(18 * scale),
      borderRadius: Math.round(8 * scale),
      backgroundColor: ORANGE,
    },
    modalPrimaryButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },

    sectionTitle: {
      fontSize: Math.round(17 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
    },
    reviewsHeaderRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: horizontalPad,
      marginTop: Math.round(28 * scale),
      marginBottom: Math.round(14 * scale),
    },
    starsRow: {
      flexDirection: "row",
      gap: Math.round(2 * scale),
    },
    ratingSummary: {
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(3 * scale),
    },
    ratingText: {
      fontSize: Math.round(11 * scale),
      color: TEXT_MUTED,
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
    portfolioSection: {
      marginTop: Math.round(28 * scale),
      gap: Math.round(12 * scale),
    },
    portfolioHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingRight: horizontalPad,
    },
    portfolioHeading: {
      marginHorizontal: horizontalPad,
    },
    addPortfolioButton: {
      width: Math.round(36 * scale),
      height: Math.round(36 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: ORANGE,
      borderRadius: Math.round(18 * scale),
      backgroundColor: "#FFF3EC",
    },
    portfolioList: {
      paddingHorizontal: horizontalPad,
      gap: Math.round(12 * scale),
    },
    portfolioCard: {
      backgroundColor: "#FFFFFF",
      borderRadius: Math.round(12 * scale),
      borderWidth: 1,
      borderColor: "#EAEBEF",
      padding: Math.round(14 * scale),
      gap: Math.round(8 * scale),
    },
    portfolioCardHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: Math.round(8 * scale),
    },
    portfolioCardActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(6 * scale),
    },
    portfolioCardAction: {
      width: Math.round(32 * scale),
      height: Math.round(32 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderRadius: Math.round(16 * scale),
      backgroundColor: "#F2F4F7",
    },
    deletePortfolioAction: {
      backgroundColor: "#FFF1F0",
    },
    portfolioTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
      flex: 1,
    },
    portfolioDescription: {
      color: TEXT_DARK,
      fontSize: Math.round(12 * scale),
      lineHeight: Math.round(18 * scale),
    },
    portfolioTrades: {
      color: TEXT_MUTED,
      fontSize: Math.round(12 * scale),
    },
    portfolioImages: {
      gap: Math.round(8 * scale),
      paddingTop: Math.round(2 * scale),
    },
    portfolioImage: {
      width: Math.round(148 * scale),
      height: Math.round(104 * scale),
      borderRadius: Math.round(8 * scale),
      backgroundColor: "#E4E6EC",
    },
    addPortfolioOverlay: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      paddingHorizontal: horizontalPad,
      backgroundColor: "rgba(0, 0, 0, 0.5)",
    },
    addPortfolioCard: {
      width: "100%",
      maxWidth: 440,
      maxHeight: "90%",
      padding: Math.round(20 * scale),
      borderRadius: Math.round(16 * scale),
      backgroundColor: "#FFFFFF",
    },
    addPortfolioHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: Math.round(14 * scale),
    },
    addPortfolioTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(18 * scale),
      fontWeight: "700",
    },
    addPortfolioClose: {
      width: Math.round(36 * scale),
      height: Math.round(36 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderRadius: Math.round(18 * scale),
      backgroundColor: "#F3F4F6",
    },
    addPortfolioForm: {
      gap: Math.round(14 * scale),
      paddingBottom: Math.round(2 * scale),
    },
    portfolioField: {
      gap: Math.round(7 * scale),
    },
    portfolioFieldLabel: {
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },
    requiredAsterisk: {
      color: ORANGE,
      fontWeight: "700",
    },
    portfolioTextInput: {
      minHeight: Math.round(46 * scale),
      paddingHorizontal: Math.round(12 * scale),
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(8 * scale),
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
      backgroundColor: "#FFFFFF",
    },
    portfolioDescriptionInput: {
      minHeight: Math.round(112 * scale),
      paddingTop: Math.round(12 * scale),
    },
    choosePortfolioImagesButton: {
      minHeight: Math.round(44 * scale),
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: Math.round(8 * scale),
      borderWidth: 1,
      borderStyle: "dashed",
      borderColor: ORANGE,
      borderRadius: Math.round(8 * scale),
      backgroundColor: "#FFF9F5",
    },
    choosePortfolioImagesText: {
      color: ORANGE,
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },
    portfolioDraftImages: {
      gap: Math.round(8 * scale),
      paddingTop: Math.round(2 * scale),
    },
    portfolioTradesDropdown: {
      position: "relative",
    },
    portfolioTradesTrigger: {
      minHeight: Math.round(46 * scale),
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: Math.round(8 * scale),
      paddingHorizontal: Math.round(12 * scale),
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(8 * scale),
      backgroundColor: "#FFFFFF",
    },
    portfolioTradesTriggerOpen: {
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
    },
    portfolioTradesValue: {
      flex: 1,
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
    },
    portfolioTradesPlaceholder: {
      flex: 1,
      color: "#9A9EAA",
      fontSize: Math.round(13 * scale),
    },
    chevronUp: {
      transform: [{ rotate: "180deg" }],
    },
    portfolioTradesOptions: {
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderTopWidth: 0,
      borderBottomLeftRadius: Math.round(8 * scale),
      borderBottomRightRadius: Math.round(8 * scale),
      backgroundColor: "#FFFFFF",
    },
    portfolioTradeOption: {
      minHeight: Math.round(42 * scale),
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(9 * scale),
      paddingHorizontal: Math.round(11 * scale),
      borderTopWidth: 1,
      borderTopColor: "#F0F1F4",
    },
    portfolioTradeCheckbox: {
      width: Math.round(17 * scale),
      height: Math.round(17 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#8B91A1",
      borderRadius: Math.round(3 * scale),
    },
    portfolioTradeCheckboxChecked: {
      borderColor: ORANGE,
      backgroundColor: ORANGE,
    },
    portfolioTradeOptionText: {
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
    },
    portfolioTradesEmpty: {
      padding: Math.round(12 * scale),
      color: TEXT_MUTED,
      fontSize: Math.round(12 * scale),
    },
    portfolioDraftImageWrapper: {
      position: "relative",
    },
    portfolioDraftImage: {
      width: Math.round(88 * scale),
      height: Math.round(72 * scale),
      borderRadius: Math.round(8 * scale),
      backgroundColor: "#E4E6EC",
    },
    removePortfolioImageButton: {
      position: "absolute",
      top: Math.round(4 * scale),
      right: Math.round(4 * scale),
      width: Math.round(22 * scale),
      height: Math.round(22 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderRadius: Math.round(11 * scale),
      backgroundColor: "rgba(0, 0, 0, 0.65)",
    },
    savePortfolioButton: {
      minHeight: Math.round(46 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderRadius: Math.round(8 * scale),
      backgroundColor: ORANGE,
      marginTop: Math.round(4 * scale),
    },
    savePortfolioButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
    },
    disabledButton: {
      opacity: 0.65,
    },
    cancelPortfolioButton: {
      minHeight: Math.round(40 * scale),
      alignItems: "center",
      justifyContent: "center",
    },
    cancelPortfolioButtonText: {
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },
    portfolioFeedbackOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: horizontalPad,
      backgroundColor: "rgba(0, 0, 0, 0.5)",
    },
    portfolioFeedbackCard: {
      width: "100%",
      maxWidth: 360,
      padding: Math.round(22 * scale),
      borderRadius: Math.round(14 * scale),
      backgroundColor: "#FFFFFF",
    },
    portfolioFeedbackTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(17 * scale),
      fontWeight: "700",
    },
    portfolioFeedbackMessage: {
      marginTop: Math.round(10 * scale),
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      lineHeight: Math.round(19 * scale),
    },
    portfolioFeedbackButton: {
      minHeight: Math.round(42 * scale),
      alignItems: "center",
      justifyContent: "center",
      marginTop: Math.round(18 * scale),
      borderRadius: Math.round(8 * scale),
      backgroundColor: ORANGE,
    },
    portfolioFeedbackButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },
    deletePortfolioButtons: {
      flexDirection: "row",
      justifyContent: "flex-end",
      gap: Math.round(10 * scale),
      marginTop: Math.round(18 * scale),
    },
    cancelDeletePortfolioButton: {
      minWidth: Math.round(88 * scale),
      minHeight: Math.round(42 * scale),
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: Math.round(14 * scale),
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(8 * scale),
    },
    cancelDeletePortfolioText: {
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },
    confirmDeletePortfolioButton: {
      minWidth: Math.round(88 * scale),
      minHeight: Math.round(42 * scale),
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: Math.round(14 * scale),
      borderRadius: Math.round(8 * scale),
      backgroundColor: "#B42318",
    },
    confirmDeletePortfolioText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },
    imagePreviewOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(0, 0, 0, 0.92)",
    },
    imagePreview: {
      width: "100%",
      height: "82%",
    },
    imagePreviewClose: {
      position: "absolute",
      top: 48,
      right: 20,
      width: Math.round(44 * scale),
      height: Math.round(44 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderRadius: Math.round(22 * scale),
      backgroundColor: "rgba(255, 255, 255, 0.16)",
    },

    reviewsList: {
      paddingHorizontal: horizontalPad,
      gap: Math.round(12 * scale),
    },
    reviewCard: {
      backgroundColor: "#FFFFFF",
      borderRadius: Math.round(12 * scale),
      borderWidth: 1,
      borderColor: "#EAEBEF",
      padding: Math.round(14 * scale),
    },
    reviewTopRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
    },
    reviewerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(8 * scale),
      flex: 1,
      marginRight: Math.round(10 * scale),
    },
    reviewerImage: {
      width: reviewerImageSize,
      height: reviewerImageSize,
      borderRadius: reviewerImageSize / 2,
      backgroundColor: "#E4E6EC",
    },
    reviewerImageFallback: {
      alignItems: "center",
      justifyContent: "center",
    },
    reviewerInitials: {
      fontSize: Math.round(12 * scale),
      fontWeight: "700",
      color: SLATE,
    },
    reviewerName: {
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
      flexShrink: 1,
    },
    reviewMetaColumn: {
      alignItems: "flex-end",
      gap: Math.round(4 * scale),
    },
    reviewDate: {
      fontSize: Math.round(11 * scale),
      color: TEXT_MUTED,
    },
    reviewComment: {
      fontSize: Math.round(12 * scale),
      color: TEXT_DARK,
      lineHeight: Math.round(18 * scale),
      marginTop: Math.round(10 * scale),
    },
  });
}