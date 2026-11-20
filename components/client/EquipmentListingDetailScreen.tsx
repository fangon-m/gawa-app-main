import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router } from "expo-router";
import { ArrowLeft, Check, ChevronDown, ChevronUp, CircleCheck, Mail, MapPin, MessageCircle, Package, Pencil, Phone, Star, Trash2, X } from "lucide-react-native";
import { ReportIssueButton } from "../ReportIssue";
import { getSupabaseClient } from "../../lib/supabase";

const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const STAR_GOLD = "#F5A623";

type EquipmentListing = {
  listing_id: string;
  owner_id: string;
  equipment_name: string;
  equipment_condition: string;
  equipment_description: string | null;
  equipment_images_url: string[] | null;
  stock: number;
  size: string | null;
  weight: number | string | null;
  number_of_items: number;
  skill_level: string | null;
  day_pricing: number | string;
  week_pricing: number | string | null;
  equipment_value: number | string | null;
  security_deposit: number | string | null;
  payment_method: string;
  status: string;
  created_at: string;
};

type EquipmentOwner = {
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  profile_image_url: string | null;
  complete_address: string | null;
  barangay: string | null;
  municipality: string | null;
  province: string | null;
  region: string | null;
  is_verified: boolean;
};

type EquipmentReviewRow = {
  review_id: string;
  reviewer_id: string;
  rating: number;
  review_text: string;
  created_at: string;
};

type EquipmentReview = EquipmentReviewRow & {
  reviewer: {
    first_name: string | null;
    last_name: string | null;
    profile_image_url: string | null;
  } | null;
};

type RentalPeriod = "day" | "week";

function formatCurrency(value: number | string | null): string {
  if (value === null) return "Not provided";
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "Not provided";
}

function formatLabel(value: string | null): string {
  if (!value) return "Not provided";
  return value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function initials(firstName: string | null, lastName: string | null): string {
  return `${firstName?.[0] ?? ""}${lastName?.[0] ?? ""}`.toUpperCase() || "?";
}

function formatReviewDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function getListingImagePath(publicUrl: string): string | null {
  const marker = "/storage/v1/object/public/equipment-listing-images/";
  const markerIndex = publicUrl.indexOf(marker);
  if (markerIndex < 0) return null;
  return decodeURIComponent(publicUrl.slice(markerIndex + marker.length).split("?")[0]);
}

export default function EquipmentListingDetailScreen({ listingId }: { listingId: string }) {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [listing, setListing] = useState<EquipmentListing | null>(null);
  const [isCurrentUserOwner, setIsCurrentUserOwner] = useState(false);
  const [requestState, setRequestState] = useState<"checking" | "clear" | "blocked" | "error">("checking");
  const [renterRequestState, setRenterRequestState] = useState<"checking" | "none" | "requested" | "error">("checking");
  const [isDeletingListing, setIsDeletingListing] = useState(false);
  const [owner, setOwner] = useState<EquipmentOwner | null>(null);
  const [ownerRating, setOwnerRating] = useState<number | null>(null);
  const [reviews, setReviews] = useState<EquipmentReview[]>([]);
  const [isLoadingReviews, setIsLoadingReviews] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [selectedRentalPeriod, setSelectedRentalPeriod] = useState<RentalPeriod | null>(null);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [areEquipmentDetailsExpanded, setAreEquipmentDetailsExpanded] = useState(false);
  const [areEquipmentReviewsExpanded, setAreEquipmentReviewsExpanded] = useState(false);
  const imageCarouselRef = useRef<ScrollView | null>(null);

  const loadListing = useCallback(async () => {
    setIsLoading(true);
    setIsLoadingReviews(true);
    setSelectedRentalPeriod(null);
    setActiveImageIndex(0);
    setReviews([]);
    setIsCurrentUserOwner(false);
    setRequestState("checking");
    setRenterRequestState("checking");
    try {
      const supabase = getSupabaseClient();
      const { data, error } = (await supabase
        .from("equipment_listings")
        .select(
          "listing_id, owner_id, equipment_name, equipment_condition, equipment_description, equipment_images_url, stock, size, weight, number_of_items, skill_level, day_pricing, week_pricing, equipment_value, security_deposit, payment_method, status, created_at"
        )
        .eq("listing_id", listingId)
        .maybeSingle()) as { data: EquipmentListing | null; error: Error | null };

      if (error) throw error;
      setListing(null);
      setOwner(null);
      setOwnerRating(null);

      if (data) {
        const { data: ownerStatus, error: ownerStatusError } = await supabase
          .from("users_table")
          .select("account_status, is_archived")
          .eq("id", data.owner_id)
          .maybeSingle();
        if (ownerStatusError) throw ownerStatusError;
        if (
          !ownerStatus ||
          ownerStatus.account_status !== "active" ||
          ownerStatus.is_archived === true
        ) {
          return;
        }

        setListing(data);
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        const ownsListing = user?.id === data.owner_id;
        setIsCurrentUserOwner(ownsListing);
        if (ownsListing && user) {
          setRenterRequestState("none");
          const { count, error: requestError } = await supabase
            .from("equipment_requests")
            .select("request_id", { count: "exact", head: true })
            .eq("listing_id", data.listing_id)
            .eq("owner_id", user.id)
            .in("request_status", ["pending", "approved"])
            .is("returned_at", null);
          if (requestError) {
            console.error("Failed to check equipment listing requests:", requestError);
            setRequestState("error");
          } else {
            setRequestState((count ?? 0) > 0 ? "blocked" : "clear");
          }
        } else {
          setRequestState("clear");
          if (user) {
            const { count, error: requestError } = await supabase
              .from("equipment_requests")
              .select("request_id", { count: "exact", head: true })
              .eq("listing_id", data.listing_id)
              .eq("requester_id", user.id)
              .in("request_status", ["pending", "approved"])
              .is("returned_at", null);
            if (requestError) {
              console.error("Failed to check whether the current user requested this equipment:", requestError);
              setRenterRequestState("error");
            } else {
              setRenterRequestState((count ?? 0) > 0 ? "requested" : "none");
            }
          } else {
            setRenterRequestState("none");
          }
        }

        const { data: ownerData, error: ownerError } = (await supabase
          .from("users_table")
          .select("first_name, last_name, phone, email, profile_image_url, complete_address, barangay, municipality, province, region, is_verified")
          .eq("id", data.owner_id)
          .maybeSingle()) as { data: EquipmentOwner | null; error: Error | null };

        if (ownerError) {
          console.error("Failed to load equipment owner:", ownerError);
        } else {
          setOwner(ownerData);
        }

        const { data: ratingData, error: ratingError } = (await supabase
          .from("user_review_stats")
          .select("average_rating")
          .eq("user_id", data.owner_id)
          .maybeSingle()) as {
          data: { average_rating: number | null } | null;
          error: Error | null;
        };

        if (ratingError) {
          console.error("Failed to load equipment owner rating:", ratingError);
        } else {
          setOwnerRating(ratingData?.average_rating ?? null);
        }

        try {
          const { data: reviewData, error: reviewError } = await supabase
            .from("equipment_reviews")
            .select("review_id, reviewer_id, rating, review_text, created_at")
            .eq("listing_id", data.listing_id)
            .order("created_at", { ascending: false });
          if (reviewError) throw reviewError;

          const reviewRows = (reviewData ?? []) as EquipmentReviewRow[];
          const reviewerIds = [...new Set(reviewRows.map((review) => review.reviewer_id))];
          const reviewersById = new Map<string, NonNullable<EquipmentReview["reviewer"]>>();

          if (reviewerIds.length > 0) {
            const { data: reviewerData, error: reviewerError } = await supabase
              .from("users_table")
              .select("id, first_name, last_name, profile_image_url")
              .in("id", reviewerIds);
            if (reviewerError) throw reviewerError;
            for (const reviewer of reviewerData ?? []) {
              reviewersById.set(reviewer.id, reviewer);
            }
          }

          setReviews(reviewRows.map((review) => ({
            ...review,
            reviewer: review.reviewer_id ? reviewersById.get(review.reviewer_id) ?? null : null,
          })));
        } catch (reviewError) {
          console.error("Failed to load equipment reviews:", reviewError);
          setReviews([]);
        }
      }
    } catch (error) {
      console.error("Failed to load equipment listing:", error);
      setListing(null);
    } finally {
      setIsLoading(false);
      setIsLoadingReviews(false);
    }
  }, [listingId]);

  useEffect(() => {
    loadListing();
  }, [loadListing]);

  const deleteListing = async () => {
    if (!listing || !isCurrentUserOwner || requestState !== "clear" || isDeletingListing) return;
    setIsDeletingListing(true);
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user || user.id !== listing.owner_id) throw new Error("You do not have permission to delete this listing.");

      const { count, error: requestError } = await supabase
        .from("equipment_requests")
        .select("request_id", { count: "exact", head: true })
        .eq("listing_id", listing.listing_id)
        .eq("owner_id", user.id)
        .in("request_status", ["pending", "approved"])
        .is("returned_at", null);
      if (requestError) throw requestError;
      if ((count ?? 0) > 0) {
        setRequestState("blocked");
        Alert.alert("Listing cannot be deleted", "This listing has a rental request.");
        return;
      }

      const { data, error } = await supabase
        .from("equipment_listings")
        .delete()
        .eq("listing_id", listing.listing_id)
        .eq("owner_id", user.id)
        .select("listing_id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("The listing could not be deleted.");

      const imagePaths = (listing.equipment_images_url ?? [])
        .map(getListingImagePath)
        .filter((path): path is string => path !== null);
      if (imagePaths.length > 0) {
        const { error: imageError } = await supabase.storage.from("equipment-listing-images").remove(imagePaths);
        if (imageError) console.error("Failed to remove deleted equipment listing images:", imageError);
      }
      router.replace("/equipment-owner/listings" as never);
    } catch (error) {
      console.error("Failed to delete equipment listing:", error);
      Alert.alert("Unable to delete listing", "Please try again.");
    } finally {
      setIsDeletingListing(false);
    }
  };

  const confirmDeleteListing = () => {
    Alert.alert("Delete this listing?", "This action cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => { void deleteListing(); } },
    ]);
  };

  const images = listing?.equipment_images_url?.filter(Boolean) ?? [];
  const detailRows = listing
    ? [
        ["Condition", formatLabel(listing.equipment_condition)],
        ["Available stock", String(listing.stock)],
        ["Number of items", String(listing.number_of_items)],
        ["Size", listing.size || "Not provided"],
        ["Weight", listing.weight === null ? "Not provided" : String(listing.weight)],
        ["Skill level", formatLabel(listing.skill_level)],
        ["Equipment value", formatCurrency(listing.equipment_value)],
        ["Security deposit", formatCurrency(listing.security_deposit)],
        ["Payment method", formatLabel(listing.payment_method)],
      ]
    : [];
  const ownerName = [owner?.first_name, owner?.last_name].filter(Boolean).join(" ") || "Equipment owner";
  const ownerAddress = owner
    ? owner.complete_address?.trim() ||
      [owner.barangay, owner.municipality, owner.province, owner.region].filter(Boolean).join(", ")
    : "";
  const averageRating = reviews.length > 0
    ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length
    : 0;
  const filledOverallStars = Math.round(averageRating);
  const normalizedStatus = listing?.status.toLowerCase() ?? "";

  return (
    <View style={styles.screenRoot}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
          activeOpacity={0.8}
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={18} color={TEXT_DARK} />
        </TouchableOpacity>

        {isLoading ? (
          <ActivityIndicator color={SLATE} style={styles.loading} />
        ) : !listing ? (
          <Text style={styles.emptyText}>Unable to load this listing.</Text>
        ) : (
          <>
            <View style={styles.gallery}>
              {images[0] ? (
                <ScrollView
                  ref={imageCarouselRef}
                  horizontal
                  pagingEnabled
                  showsHorizontalScrollIndicator={false}
                  onMomentumScrollEnd={({ nativeEvent }) =>
                    setActiveImageIndex(Math.round(nativeEvent.contentOffset.x / width))
                  }
                >
                  {images.map((imageUrl, index) => (
                    <TouchableOpacity
                      key={`${imageUrl}-${index}`}
                      activeOpacity={0.9}
                      accessibilityRole="button"
                      accessibilityLabel={`Expand ${listing.equipment_name} image ${index + 1}`}
                      onPress={() => setSelectedImage(imageUrl)}
                    >
                      <Image
                        source={{ uri: imageUrl }}
                        style={[styles.heroImage, { width }]}
                        resizeMode="contain"
                      />
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : (
                <View style={[styles.heroImage, styles.imageFallback]}>
                  <Package size={42} color={SLATE} />
                </View>
              )}
              {images.length > 1 && (
                <View style={styles.imagePagination} accessibilityLabel={`${images.length} listing images`}>
                  {images.map((_, index) => (
                    <TouchableOpacity
                      key={index}
                      style={styles.imageDotTarget}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`Show image ${index + 1}`}
                      onPress={() => {
                        setActiveImageIndex(index);
                        imageCarouselRef.current?.scrollTo({ x: index * width, animated: true });
                      }}
                    >
                      <View
                        style={[
                          styles.imageDot,
                          activeImageIndex === index && styles.activeImageDot,
                        ]}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            <View style={styles.listingHeader}>
              <View style={styles.titleRow}>
                <Text style={styles.title}>{listing.equipment_name}</Text>
                <View style={styles.listingHeaderActions}>
                  <View style={[styles.statusBadge, normalizedStatus === "available" && styles.availableBadge]}>
                    <Text style={[styles.statusText, normalizedStatus === "available" && styles.availableText]}>
                      {formatLabel(listing.status)}
                    </Text>
                  </View>
                  {!isCurrentUserOwner && (
                    <ReportIssueButton
                      targetType="equipment_listing"
                      targetId={listing.listing_id}
                      targetTitle={listing.equipment_name}
                      reportTitle="Report Equipment Listing"
                      compact
                    />
                  )}
                </View>
              </View>
              <Text style={styles.conditionText}>{formatLabel(listing.equipment_condition)}</Text>
            </View>

            {!isCurrentUserOwner && <Text style={styles.rentalPricingLabel}>Rental Pricing</Text>}
            <View style={styles.rentalPeriods}>
              <TouchableOpacity
                style={[
                  styles.rentalPeriodOption,
                  selectedRentalPeriod === "day" && styles.selectedRentalPeriod,
                  (listing.status !== "available" || listing.stock <= 1) && styles.disabledRentalPeriod,
                ]}
                disabled={isCurrentUserOwner || listing.status !== "available" || listing.stock <= 1}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{
                  selected: selectedRentalPeriod === "day",
                  disabled: isCurrentUserOwner || listing.status !== "available" || listing.stock <= 1,
                }}
                onPress={() => setSelectedRentalPeriod("day")}
              >
                <View style={styles.rentalPeriodText}>
                  <Text style={styles.priceLabel}>Per day</Text>
                  <Text style={styles.rentalPrice}>{formatCurrency(listing.day_pricing)}</Text>
                </View>
                {selectedRentalPeriod === "day" && <Check size={18} color={ORANGE} />}
              </TouchableOpacity>
              {listing.week_pricing !== null && (
                <TouchableOpacity
                  style={[
                    styles.rentalPeriodOption,
                    selectedRentalPeriod === "week" && styles.selectedRentalPeriod,
                    (listing.status !== "available" || listing.stock <= 1) && styles.disabledRentalPeriod,
                  ]}
                  disabled={isCurrentUserOwner || listing.status !== "available" || listing.stock <= 1}
                  activeOpacity={0.85}
                  accessibilityRole="radio"
                  accessibilityState={{
                    selected: selectedRentalPeriod === "week",
                    disabled: isCurrentUserOwner || listing.status !== "available" || listing.stock <= 1,
                  }}
                  onPress={() => setSelectedRentalPeriod("week")}
                >
                  <View style={styles.rentalPeriodText}>
                    <Text style={styles.priceLabel}>Per week</Text>
                    <Text style={styles.rentalPrice}>{formatCurrency(listing.week_pricing)}</Text>
                  </View>
                  {selectedRentalPeriod === "week" && <Check size={18} color={ORANGE} />}
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.accordionCard}>
              <TouchableOpacity
                style={styles.accordionHeader}
                onPress={() => setIsDescriptionExpanded((expanded) => !expanded)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityState={{ expanded: isDescriptionExpanded }}
              >
                <Text style={styles.accordionTitle}>Description</Text>
                {isDescriptionExpanded ? (
                  <ChevronUp size={18} color={TEXT_MUTED} />
                ) : (
                  <ChevronDown size={18} color={TEXT_MUTED} />
                )}
              </TouchableOpacity>
              {isDescriptionExpanded && (
                <Text style={styles.description}>
                  {listing.equipment_description?.trim() || "No description provided."}
                </Text>
              )}
            </View>

            <View style={styles.accordionCard}>
              <TouchableOpacity
                style={styles.accordionHeader}
                onPress={() => setAreEquipmentDetailsExpanded((expanded) => !expanded)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityState={{ expanded: areEquipmentDetailsExpanded }}
              >
                <Text style={styles.accordionTitle}>Equipment Details</Text>
                {areEquipmentDetailsExpanded ? (
                  <ChevronUp size={18} color={TEXT_MUTED} />
                ) : (
                  <ChevronDown size={18} color={TEXT_MUTED} />
                )}
              </TouchableOpacity>
              {areEquipmentDetailsExpanded && (
                <View style={styles.detailsGrid}>
                  {detailRows.map(([label, value]) => (
                    <View key={label} style={styles.detailRow}>
                      <Text style={styles.detailLabel}>{label}</Text>
                      <Text style={styles.detailValue}>{value}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>

            <View style={styles.accordionCard}>
              <TouchableOpacity
                style={styles.accordionHeader}
                onPress={() => setAreEquipmentReviewsExpanded((expanded) => !expanded)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityState={{ expanded: areEquipmentReviewsExpanded }}
              >
                <Text style={styles.accordionTitle}>Equipment Reviews</Text>
                <View style={styles.reviewsHeaderSummary}>
                  <View style={styles.reviewStars}>
                    {Array.from({ length: 5 }).map((_, index) => (
                      <Star
                        key={index}
                        size={14}
                        color={STAR_GOLD}
                        fill={index < filledOverallStars ? STAR_GOLD : "transparent"}
                      />
                    ))}
                  </View>
                  {reviews.length > 0 && (
                    <Text style={styles.ratingText}>{averageRating.toFixed(1)} ({reviews.length})</Text>
                  )}
                  {areEquipmentReviewsExpanded
                    ? <ChevronUp size={18} color={TEXT_MUTED} />
                    : <ChevronDown size={18} color={TEXT_MUTED} />}
                </View>
              </TouchableOpacity>

              {areEquipmentReviewsExpanded && (
                <View style={styles.reviewsContent}>
                  {isLoadingReviews ? (
                    <ActivityIndicator color={SLATE} style={styles.reviewsLoading} />
                  ) : reviews.length === 0 ? (
                    <Text style={styles.noReviewsText}>No equipment reviews yet.</Text>
                  ) : (
                    <View style={styles.reviewsList}>
                      {reviews.map((review) => {
                        const reviewerName = review.reviewer
                          ? [review.reviewer.first_name, review.reviewer.last_name].filter(Boolean).join(" ")
                          : "Anonymous";
                        const filledStars = Math.round(review.rating);

                        return (
                          <View key={review.review_id} style={styles.reviewCard}>
                            <View style={styles.reviewTopRow}>
                              <View style={styles.reviewerRow}>
                                {review.reviewer?.profile_image_url ? (
                                  <Image source={{ uri: review.reviewer.profile_image_url }} style={styles.reviewerImage} resizeMode="cover" />
                                ) : (
                                  <View style={[styles.reviewerImage, styles.reviewerImageFallback]}>
                                    <Text style={styles.reviewerInitials}>
                                      {initials(review.reviewer?.first_name ?? null, review.reviewer?.last_name ?? null)}
                                    </Text>
                                  </View>
                                )}
                                <Text style={styles.reviewerName}>{reviewerName}</Text>
                              </View>
                              <View style={styles.reviewMetaColumn}>
                                <View style={styles.reviewStars}>
                                  {Array.from({ length: 5 }).map((_, index) => (
                                    <Star
                                      key={index}
                                      size={12}
                                      color={STAR_GOLD}
                                      fill={index < filledStars ? STAR_GOLD : "transparent"}
                                    />
                                  ))}
                                </View>
                                <Text style={styles.reviewDate}>{formatReviewDate(review.created_at)}</Text>
                              </View>
                            </View>
                            {!!review.review_text && <Text style={styles.reviewComment}>{review.review_text}</Text>}
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              )}
            </View>

            {!isCurrentUserOwner ? (
              <View style={styles.ownerCard}>
              <Text style={styles.accordionTitle}>Listed by</Text>
              <View style={styles.ownerHeader}>
                {owner?.profile_image_url ? (
                  <Image source={{ uri: owner.profile_image_url }} style={styles.ownerImage} resizeMode="cover" />
                ) : (
                  <View style={[styles.ownerImage, styles.ownerImageFallback]}>
                    <Text style={styles.ownerInitials}>
                      {owner?.first_name?.[0] ?? "?"}{owner?.last_name?.[0] ?? ""}
                    </Text>
                  </View>
                )}
                <View style={styles.ownerInfo}>
                  <Text style={styles.ownerName}>{ownerName}</Text>
                  <View style={styles.ownerRatingRow}>
                    <View style={styles.ownerStars}>
                      {Array.from({ length: 5 }).map((_, index) => (
                        <Star
                          key={index}
                          size={14}
                          color={STAR_GOLD}
                          fill={index < Math.round(ownerRating ?? 0) ? STAR_GOLD : "transparent"}
                        />
                      ))}
                    </View>
                    {ownerRating !== null && (
                      <Text style={styles.ownerRatingText}>{ownerRating.toFixed(1)}</Text>
                    )}
                  </View>
                  {owner?.is_verified && (
                    <View style={styles.ownerMetaRow}>
                      <CircleCheck size={14} color="#2E9B5B" />
                      <Text style={styles.verifiedText}>Verified</Text>
                    </View>
                  )}
                </View>
              </View>

              <View style={styles.ownerDetails}>
                <View style={styles.ownerMetaRow}>
                  <Phone size={14} color={TEXT_MUTED} />
                  <Text style={styles.ownerMetaText}>{owner?.phone || "Mobile number not provided"}</Text>
                </View>
                <View style={styles.ownerMetaRow}>
                  <Mail size={14} color={TEXT_MUTED} />
                  <Text style={styles.ownerMetaText}>{owner?.email || "Email not provided"}</Text>
                </View>
                <View style={styles.ownerMetaRow}>
                  <MapPin size={14} color={TEXT_MUTED} />
                  <Text style={styles.ownerMetaText} numberOfLines={2}>
                    {ownerAddress || "Address not provided"}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.messageOwnerButton}
                activeOpacity={0.85}
                accessibilityLabel="Message equipment owner"
                onPress={() =>
                  router.push({ pathname: "/chat/[userId]", params: { userId: listing.owner_id } } as never)
                }
              >
                <MessageCircle size={16} color="#FFFFFF" />
                <Text style={styles.messageOwnerButtonText}>Message owner</Text>
              </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.ownerActions}>
                {requestState === "blocked" ? (
                  <Text style={styles.ownerActionNote}>
                    This listing has a request, so editing and deleting are unavailable.
                  </Text>
                ) : requestState === "error" ? (
                  <Text style={styles.ownerActionNote}>
                    Could not check for requests. Editing and deleting are temporarily unavailable.
                  </Text>
                ) : requestState === "checking" ? (
                  <Text style={styles.ownerActionNote}>Checking listing requests…</Text>
                ) : null}
                <View style={styles.ownerActionButtons}>
                  <TouchableOpacity
                    style={[
                      styles.ownerActionButton,
                      styles.deleteListingButton,
                      (requestState !== "clear" || isDeletingListing) && styles.disabledOwnerAction,
                    ]}
                    disabled={requestState !== "clear" || isDeletingListing}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Delete listing"
                    onPress={confirmDeleteListing}
                  >
                    {isDeletingListing
                      ? <ActivityIndicator color="#FFFFFF" />
                      : <Trash2 size={16} color="#FFFFFF" />}
                    <Text style={styles.ownerActionText}>Delete Listing</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.ownerActionButton,
                      styles.editListingButton,
                      requestState !== "clear" && styles.disabledOwnerAction,
                    ]}
                    disabled={requestState !== "clear" || isDeletingListing}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Edit listing"
                    onPress={() =>
                      router.push({
                        pathname: "/equipment-owner/edit-listing" as never,
                        params: { listingId: listing.listing_id },
                      })
                    }
                  >
                    <Pencil size={16} color="#FFFFFF" />
                    <Text style={styles.ownerActionText}>Edit Listing</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <Text style={styles.listedDate}>
              Listed {new Date(listing.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
            </Text>
          </>
        )}
      </ScrollView>

      {listing && !isCurrentUserOwner && (
        <View style={styles.rentActionBar}>
          {renterRequestState === "requested" ? (
            <Text style={styles.rentPricingNote}>You already requested to rent this item.</Text>
          ) : renterRequestState === "checking" || renterRequestState === "error" ? (
            <Text style={styles.rentPricingNote}>
              {renterRequestState === "checking"
                ? "Checking your rental request…"
                : "Could not check your rental request. Please try again."}
            </Text>
          ) : (
            <>
              {(listing.status !== "available" || listing.stock <= 1) ? (
                <Text style={styles.rentPricingNote}>This equipment is currently unavailable for rental.</Text>
              ) : !selectedRentalPeriod ? (
                <Text style={styles.rentPricingNote}>Choose a rental pricing option first.</Text>
              ) : null}
              <TouchableOpacity
                style={[
                  styles.rentNowButton,
                  (!selectedRentalPeriod || listing.status !== "available" || listing.stock <= 1) && styles.disabledRentNowButton,
                ]}
                disabled={!selectedRentalPeriod || listing.status !== "available" || listing.stock <= 1}
                activeOpacity={0.85}
                accessibilityLabel={selectedRentalPeriod
                  ? `Rent now, ${selectedRentalPeriod} rate`
                  : "Choose a rental pricing option first"}
                onPress={() => {
                  if (!selectedRentalPeriod) return;
                  router.push({
                    pathname: "/client/equipment-rental/[listingId]" as never,
                    params: {
                      listingId: listing.listing_id,
                      period: selectedRentalPeriod,
                    },
                  } as never);
                }}
              >
                <Text style={styles.rentNowText}>Rent now</Text>
                {selectedRentalPeriod && (
                  <Text style={styles.rentNowPrice}>
                    {formatCurrency(selectedRentalPeriod === "day" ? listing.day_pricing : listing.week_pricing)}
                    {selectedRentalPeriod === "day" ? " / day" : " / week"}
                  </Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>
      )}

      <Modal
        visible={selectedImage !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setSelectedImage(null)}
      >
        <View style={styles.imagePreviewOverlay}>
          {selectedImage && (
            <Image source={{ uri: selectedImage }} style={styles.imagePreview} resizeMode="contain" />
          )}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setSelectedImage(null)}
            accessibilityRole="button"
            accessibilityLabel="Close image preview"
          />
          <TouchableOpacity
            style={styles.closePreviewButton}
            onPress={() => setSelectedImage(null)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Close image preview"
          >
            <X size={22} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(20 * scale);
  const heroHeight = Math.round(360 * scale);

  return StyleSheet.create({
    screenRoot: { flex: 1, backgroundColor: "#FFFFFF" },
    container: { flex: 1, backgroundColor: "#FFFFFF" },
    contentContainer: { paddingTop: Math.round(16 * scale), paddingBottom: Math.round(32 * scale) },
    backButton: {
      width: Math.round(40 * scale),
      height: Math.round(40 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(20 * scale),
      marginHorizontal: horizontalPad,
      marginBottom: Math.round(16 * scale),
    },
    gallery: { gap: Math.round(4 * scale) },
    heroImage: {
      width: "100%",
      height: heroHeight,
      backgroundColor: "#000000",
    },
    imageFallback: { alignItems: "center", justifyContent: "center" },
    imagePagination: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
    },
    imageDotTarget: {
      width: Math.round(24 * scale),
      height: Math.round(24 * scale),
      alignItems: "center",
      justifyContent: "center",
    },
    imageDot: {
      width: Math.round(7 * scale),
      height: Math.round(7 * scale),
      borderRadius: Math.round(4 * scale),
      backgroundColor: "#CDD1D8",
    },
    activeImageDot: {
      width: Math.round(18 * scale),
      backgroundColor: ORANGE,
    },
    listingHeader: {
      paddingHorizontal: horizontalPad,
      paddingTop: Math.round(20 * scale),
      gap: Math.round(6 * scale),
    },
    titleRow: { flexDirection: "row", alignItems: "flex-start", gap: Math.round(10 * scale) },
    listingHeaderActions: { flexDirection: "row", alignItems: "center", gap: Math.round(6 * scale) },
    title: { flex: 1, color: TEXT_DARK, fontSize: Math.round(21 * scale), fontWeight: "700" },
    statusBadge: {
      paddingHorizontal: Math.round(9 * scale),
      paddingVertical: Math.round(5 * scale),
      borderRadius: Math.round(6 * scale),
      backgroundColor: "#F1F2F5",
    },
    availableBadge: { backgroundColor: "#E8F5EC" },
    statusText: { color: TEXT_MUTED, fontSize: Math.round(10 * scale), fontWeight: "700" },
    availableText: { color: "#2E8150" },
    conditionText: { color: TEXT_MUTED, fontSize: Math.round(13 * scale) },
    rentalPeriods: {
      flexDirection: "row",
      marginHorizontal: horizontalPad,
      marginTop: Math.round(18 * scale),
      gap: Math.round(10 * scale),
    },
    rentalPeriodOption: {
      flex: 1,
      minHeight: Math.round(74 * scale),
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: Math.round(12 * scale),
      paddingVertical: Math.round(10 * scale),
      borderWidth: 1,
      borderColor: "#D8DBE3",
      borderRadius: Math.round(8 * scale),
      backgroundColor: "#FFFFFF",
    },
    selectedRentalPeriod: {
      borderColor: ORANGE,
      backgroundColor: "#FFF8F4",
    },
    rentalPricingLabel: {
      marginHorizontal: horizontalPad,
      marginTop: Math.round(25 * scale),
      marginBottom: -Math.round(8 * scale),
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },
    rentalPeriodText: { gap: Math.round(4 * scale) },
    disabledRentalPeriod: {
      opacity: 0.45,
    },
    priceLabel: { color: TEXT_MUTED, fontSize: Math.round(11 * scale) },
    rentalPrice: { color: TEXT_DARK, fontSize: Math.round(15 * scale), fontWeight: "500" },
    rentActionBar: {
      paddingHorizontal: horizontalPad,
      paddingVertical: Math.round(10 * scale),
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "#EAEBEF",
      backgroundColor: "#FFFFFF",
    },
    rentPricingNote: {
      color: TEXT_MUTED,
      fontSize: Math.round(11 * scale),
      marginBottom: Math.round(7 * scale),
      textAlign: "center",
    },
    rentNowButton: {
      minHeight: Math.round(48 * scale),
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: Math.round(16 * scale),
      borderRadius: Math.round(8 * scale),
      backgroundColor: ORANGE,
    },
    disabledRentNowButton: { opacity: 0.5 },
    rentNowText: { color: "#FFFFFF", fontSize: Math.round(14 * scale), fontWeight: "700" },
    rentNowPrice: { color: "#FFFFFF", fontSize: Math.round(13 * scale), fontWeight: "600" },
    sectionTitle: { color: TEXT_DARK, fontSize: Math.round(16 * scale), fontWeight: "700" },
    accordionCard: {
      marginHorizontal: horizontalPad,
      marginTop: Math.round(16 * scale),
      padding: Math.round(12 * scale),
      borderWidth: 1,
      borderColor: "#EAEBEF",
      borderRadius: Math.round(10 * scale),
      backgroundColor: "#FCFCFD",
      gap: Math.round(8 * scale),
    },
    accordionTitle: {
      color: "#4B505A",
      fontSize: Math.round(14 * scale),
      fontWeight: "600",
      marginBottom: Math.round(10 * scale),
    },
    accordionHeader: {
      minHeight: Math.round(42 * scale),
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    description: { color: TEXT_DARK, fontSize: Math.round(13 * scale), lineHeight: Math.round(20 * scale) },
    detailsGrid: {
      borderTopWidth: 1,
      borderTopColor: "#EAEBEF",
    },
    detailRow: {
      minHeight: Math.round(42 * scale),
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: Math.round(12 * scale),
      borderBottomWidth: 1,
      borderBottomColor: "#EAEBEF",
    },
    detailLabel: { flex: 1, color: TEXT_MUTED, fontSize: Math.round(12 * scale) },
    detailValue: { flex: 1, color: TEXT_DARK, fontSize: Math.round(12 * scale), textAlign: "right" },
    ownerCard: {
      marginHorizontal: horizontalPad,
      marginTop: Math.round(16 * scale),
      padding: Math.round(12 * scale),
      borderWidth: 1,
      borderColor: "#EAEBEF",
      borderRadius: Math.round(10 * scale),
      backgroundColor: "#FCFCFD",
      gap: Math.round(8 * scale),
    },
    ownerActions: {
      marginHorizontal: horizontalPad,
      marginTop: Math.round(16 * scale),
      gap: Math.round(9 * scale),
    },
    ownerActionNote: {
      color: TEXT_MUTED,
      fontSize: Math.round(11 * scale),
      lineHeight: Math.round(16 * scale),
    },
    ownerActionButtons: { flexDirection: "row", gap: Math.round(10 * scale) },
    ownerActionButton: {
      flex: 1,
      minHeight: Math.round(44 * scale),
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: Math.round(7 * scale),
      borderRadius: Math.round(8 * scale),
    },
    editListingButton: { backgroundColor: ORANGE },
    deleteListingButton: { backgroundColor: "#B42318" },
    ownerActionText: { color: "#FFFFFF", fontSize: Math.round(12 * scale), fontWeight: "600" },
    disabledOwnerAction: { opacity: 0.45 },
    ownerHeader: { flexDirection: "row", alignItems: "flex-start", gap: Math.round(14 * scale) },
    ownerImage: {
      width: Math.round(72 * scale),
      height: Math.round(72 * scale),
      borderRadius: Math.round(10 * scale),
      backgroundColor: "#E4E6EC",
    },
    ownerImageFallback: { alignItems: "center", justifyContent: "center" },
    ownerInitials: { color: SLATE, fontSize: Math.round(22 * scale), fontWeight: "700" },
    ownerInfo: { flex: 1, justifyContent: "center", gap: Math.round(3 * scale) },
    ownerName: { color: TEXT_DARK, fontSize: Math.round(15 * scale), fontWeight: "700", marginBottom: Math.round(4 * scale) },
    ownerMetaRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(8 * scale),
      marginBottom: Math.round(4 * scale),
    },
    ownerMetaText: { flex: 1, color: TEXT_MUTED, fontSize: Math.round(12 * scale) },
    verifiedText: { color: "#2E9B5B", fontSize: Math.round(12 * scale), fontWeight: "500" },
    ownerDetails: {
      marginTop: Math.round(2 * scale),
      paddingTop: Math.round(12 * scale),
      borderTopWidth: 1,
      borderTopColor: "#EAEBEF",
      gap: Math.round(4 * scale),
    },
    ownerRatingRow: { flexDirection: "row", alignItems: "center", gap: Math.round(6 * scale) },
    ownerStars: { flexDirection: "row", gap: Math.round(2 * scale) },
    ownerRatingText: { color: TEXT_MUTED, fontSize: Math.round(11 * scale) },
    reviewsHeaderSummary: { flexDirection: "row", alignItems: "center", gap: Math.round(6 * scale) },
    reviewsContent: { gap: Math.round(10 * scale), borderTopWidth: 1, borderTopColor: "#EAEBEF", paddingTop: Math.round(10 * scale) },
    ratingSummary: { flexDirection: "row", alignItems: "center", gap: Math.round(4 * scale) },
    reviewStars: { flexDirection: "row", gap: Math.round(2 * scale) },
    ratingText: { color: TEXT_MUTED, fontSize: Math.round(11 * scale) },
    reviewsLoading: { marginVertical: Math.round(8 * scale) },
    noReviewsText: { color: TEXT_MUTED, fontSize: Math.round(13 * scale), paddingVertical: Math.round(8 * scale) },
    reviewsList: { gap: Math.round(12 * scale) },
    reviewCard: { backgroundColor: "#FFFFFF", borderRadius: Math.round(12 * scale), borderWidth: 1, borderColor: "#EAEBEF", padding: Math.round(14 * scale) },
    reviewTopRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
    reviewerRow: { flexDirection: "row", alignItems: "center", gap: Math.round(8 * scale), flex: 1, marginRight: Math.round(10 * scale) },
    reviewerImage: { width: Math.round(32 * scale), height: Math.round(32 * scale), borderRadius: Math.round(16 * scale), backgroundColor: "#E4E6EC" },
    reviewerImageFallback: { alignItems: "center", justifyContent: "center" },
    reviewerInitials: { fontSize: Math.round(12 * scale), fontWeight: "700", color: SLATE },
    reviewerName: { fontSize: Math.round(13 * scale), fontWeight: "700", color: TEXT_DARK, flexShrink: 1 },
    reviewMetaColumn: { alignItems: "flex-end", gap: Math.round(4 * scale) },
    reviewDate: { fontSize: Math.round(11 * scale), color: TEXT_MUTED },
    reviewComment: { fontSize: Math.round(12 * scale), color: TEXT_DARK, lineHeight: Math.round(18 * scale), marginTop: Math.round(10 * scale) },
    messageOwnerButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: Math.round(8 * scale),
      alignSelf: "stretch",
      minHeight: Math.round(44 * scale),
      marginTop: Math.round(8 * scale),
      marginHorizontal: -Math.round(12 * scale),
      marginBottom: -Math.round(12 * scale),
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "#F1DDD2",
      borderBottomLeftRadius: Math.round(10 * scale),
      borderBottomRightRadius: Math.round(10 * scale),
      backgroundColor: ORANGE,
    },
    messageOwnerButtonText: { color: "#FFFFFF", fontSize: Math.round(13 * scale), fontWeight: "600" },
    listedDate: {
      marginHorizontal: horizontalPad,
      marginTop: Math.round(18 * scale),
      color: TEXT_MUTED,
      fontSize: Math.round(11 * scale),
    },
    loading: { marginTop: Math.round(48 * scale) },
    emptyText: {
      marginHorizontal: horizontalPad,
      marginTop: Math.round(32 * scale),
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      textAlign: "center",
    },
    imagePreviewOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(0, 0, 0, 0.92)",
    },
    imagePreview: { width: "100%", height: "82%" },
    closePreviewButton: {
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
  });
}