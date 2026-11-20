import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import {
  ArrowLeft,
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Package,
  Search,
  SlidersHorizontal,
  Star,
  Clock3,
  type LucideIcon,
} from "lucide-react-native";
import { getSupabaseClient } from "../../lib/supabase";

const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const BG = "#FFFFFF";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#D8DBE3";
const STAR_GOLD = "#F5A623";
const PAGE_SIZE = 9;

type EquipmentListing = {
  listing_id: string;
  equipment_name: string;
  equipment_images_url: string[] | null;
  day_pricing: number;
  stock: number;
  owner_id: string;
  skill_names: string[];
  review_count: number;
  average_rating: number | null;
};

type EquipmentListingRow = Omit<EquipmentListing, "skill_names" | "review_count" | "average_rating"> & {
  equipment_listing_skills: { skill: { skill_name: string } | null }[] | null;
};

type SortOrder = "newest" | "low" | "high" | "popular";
type ActiveDropdown = "sortby" | "rating" | "distance" | "trade" | null;

const SORT_OPTIONS: { label: string; value: SortOrder; icon: LucideIcon }[] = [
  { label: "Newest", value: "newest", icon: Clock3 },
  { label: "Price: Low to high", value: "low", icon: ArrowUpWideNarrow },
  { label: "Price: High to low", value: "high", icon: ArrowDownWideNarrow },
  { label: "Most reviewed", value: "popular", icon: Star },
];
const DISTANCE_OPTIONS = ["Any distance", "Within 1km", "Within 5km", "Within 10km"];

export default function ListingsScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const params = useLocalSearchParams<{ rating?: string; sort?: string }>();
  const initialSort: SortOrder = params.sort === "low" || params.sort === "high" || params.sort === "popular" ? params.sort : "newest";
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>(initialSort);
  const [selectedRating, setSelectedRating] = useState(params.rating === "4" ? 4 : 0);
  const [distanceFilter, setDistanceFilter] = useState(DISTANCE_OPTIONS[0]);
  const [selectedTrades, setSelectedTrades] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<ActiveDropdown>(null);
  const [listings, setListings] = useState<EquipmentListing[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);

  const loadListings = useCallback(async () => {
    try {
      const supabase = getSupabaseClient();
      const { data: activeListingStats, error: statsError } = await supabase
        .from("equipment_listing_review_stats")
        .select("listing_id, created_at")
        .eq("status", "available")
        .gt("stock", 1)
        .order("created_at", { ascending: false });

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
        .select("listing_id, equipment_name, equipment_images_url, day_pricing, stock, owner_id, equipment_listing_skills(skill:skills(skill_name))")
        .in("listing_id", listingIds);

      if (error) throw error;
      const listingsById = new Map(
        ((data ?? []) as unknown as EquipmentListingRow[]).map((listing) => [
          listing.listing_id,
          listing,
        ]),
      );
      const loadedListings = listingIds.flatMap((id) => {
        const listing = listingsById.get(id);
        return listing ? [listing] : [];
      }).map((listing) => ({
        listing_id: listing.listing_id,
        equipment_name: listing.equipment_name,
        equipment_images_url: listing.equipment_images_url,
        day_pricing: listing.day_pricing,
        stock: listing.stock,
        owner_id: listing.owner_id,
        skill_names: (listing.equipment_listing_skills ?? [])
          .map((entry) => entry.skill?.skill_name)
          .filter((name): name is string => Boolean(name)),
      }));
      const loadedListingIds = loadedListings.map(
        (listing) => listing.listing_id,
      );
      const statsBatches = await Promise.all(
        Array.from(
          { length: Math.ceil(loadedListingIds.length / 100) },
          (_, index) =>
            supabase
              .from("equipment_listing_review_stats")
              .select("listing_id, review_count, average_rating")
              .in(
                "listing_id",
                loadedListingIds.slice(index * 100, (index + 1) * 100),
              ),
        )
      );
      const failedBatch = statsBatches.find((batch) => batch.error);
      if (failedBatch?.error) throw failedBatch.error;
      const statsById = new Map(
        statsBatches.flatMap((batch) => batch.data ?? []).map((stats) => [stats.listing_id, stats])
      );
      setListings(loadedListings.map((listing) => ({
        ...listing,
        review_count: statsById.get(listing.listing_id)?.review_count ?? 0,
        average_rating: statsById.get(listing.listing_id)?.average_rating ?? null,
      })));
    } catch (error) {
      console.error("Failed to load equipment listings:", error);
      setListings([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void loadListings();
  }, [loadListings]));
  useAutoRefresh(loadListings);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, sortOrder, selectedRating, distanceFilter, selectedTrades]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const tradeOptions = ["All trades", ...Array.from(new Set(listings.flatMap((listing) => listing.skill_names))).sort()];
  const filteredListings = listings
    .filter((listing) => listing.equipment_name.toLowerCase().includes(normalizedQuery))
    .filter((listing) => selectedRating === 0 || (listing.average_rating ?? 0) >= selectedRating)
    .filter((listing) => selectedTrades.length === 0 || selectedTrades.some((trade) => listing.skill_names.includes(trade)))
    .sort((a, b) => {
      if (sortOrder === "low") return a.day_pricing - b.day_pricing;
      if (sortOrder === "high") return b.day_pricing - a.day_pricing;
      if (sortOrder === "popular") {
        return b.review_count - a.review_count ||
          (b.average_rating ?? 0) - (a.average_rating ?? 0);
      }
      return 0;
    });
  const totalPages = Math.ceil(filteredListings.length / PAGE_SIZE);
  const displayedListings = filteredListings.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );
  const gridGap = Math.round(8 * scale);
  const gridPad = Math.round(12 * scale);
  const gridCardWidth = Math.floor((width - gridPad * 2 - gridGap * 2) / 3);
  const selectedSortOption = SORT_OPTIONS.find((option) => option.value === sortOrder) ?? SORT_OPTIONS[0];
  const tradeSummary = selectedTrades.length === 1 ? selectedTrades[0] : `${selectedTrades.length} trades`;
  const browseFilterSummary = [
    distanceFilter !== DISTANCE_OPTIONS[0] ? distanceFilter.replace("Within ", "") : null,
  ].filter(Boolean).join(" | ");

  return (
    <View style={styles.root}>
      {filtersOpen && <Pressable style={styles.dropdownOverlay} onPress={() => { setFiltersOpen(false); setActiveDropdown(null); }} />}
      <View style={styles.searchControls}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.8} accessibilityLabel="Go back">
          <ArrowLeft size={18} color={TEXT_DARK} />
        </TouchableOpacity>
        <View style={styles.searchBar}>
          <Search size={16} color="#C9CEDA" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search listings by name"
            placeholderTextColor="#C9CEDA"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
        <TouchableOpacity style={styles.filterMenuButton} activeOpacity={0.8} onPress={() => { setFiltersOpen((open) => !open); setActiveDropdown(null); }} accessibilityLabel="Open listing filters">
          <SlidersHorizontal size={16} color={TEXT_DARK} />
        </TouchableOpacity>
        {filtersOpen && (
          <View style={styles.filterMenuPanel}>
            <View style={styles.filterMenuRow}>
              <FilterButton label="Sort by" icon={selectedSortOption.icon} active={activeDropdown === "sortby"} onPress={() => setActiveDropdown((value) => value === "sortby" ? null : "sortby")} styles={styles} />
              <FilterButton label={selectedRating === 0 ? "Rating" : `${selectedRating}+ Stars`} active={activeDropdown === "rating"} onPress={() => setActiveDropdown((value) => value === "rating" ? null : "rating")} styles={styles} />
            </View>
            <View style={styles.filterMenuRow}>
              <FilterButton label={distanceFilter} active={activeDropdown === "distance"} onPress={() => setActiveDropdown((value) => value === "distance" ? null : "distance")} styles={styles} />
              <FilterButton label={selectedTrades.length === 0 ? "Trade" : tradeSummary} active={activeDropdown === "trade"} onPress={() => setActiveDropdown((value) => value === "trade" ? null : "trade")} styles={styles} />
            </View>
            {activeDropdown === "sortby" && <View style={styles.dropdownPanel}>{SORT_OPTIONS.map((option) => <TouchableOpacity key={option.value} style={styles.dropdownRow} activeOpacity={0.7} onPress={() => { setSortOrder(option.value); setActiveDropdown(null); }}><View style={[styles.radio, sortOrder === option.value && styles.radioSelected]} /><option.icon size={16} color={ORANGE} /><Text style={styles.dropdownRowText}>{option.label}</Text></TouchableOpacity>)}</View>}
            {activeDropdown === "rating" && <View style={styles.dropdownPanel}>{[0, 5, 4, 3, 2].map((rating) => <TouchableOpacity key={rating} style={styles.dropdownRow} activeOpacity={0.7} onPress={() => { setSelectedRating(rating); setActiveDropdown(null); }}><View style={[styles.radio, selectedRating === rating && styles.radioSelected]} /><View style={styles.ratingOption}>{rating === 0 ? <Text style={styles.dropdownRowText}>Any rating</Text> : <>{Array.from({ length: 5 }).map((_, index) => <Star key={index} size={14} color={STAR_GOLD} fill={index < rating ? STAR_GOLD : "transparent"} />)}{rating < 5 && <Text style={styles.dropdownRowText}> & above</Text>}</>}</View></TouchableOpacity>)}</View>}
            {activeDropdown === "distance" && <View style={styles.dropdownPanel}>{DISTANCE_OPTIONS.map((option) => <TouchableOpacity key={option} style={styles.dropdownRow} activeOpacity={0.7} onPress={() => { setDistanceFilter(option); setActiveDropdown(null); }}><View style={[styles.radio, distanceFilter === option && styles.radioSelected]} /><Text style={styles.dropdownRowText}>{option}</Text></TouchableOpacity>)}</View>}
            {activeDropdown === "trade" && <View style={styles.dropdownPanel}>{tradeOptions.map((option) => { const checked = option === "All trades" ? selectedTrades.length === 0 : selectedTrades.includes(option); return <TouchableOpacity key={option} style={styles.dropdownRow} activeOpacity={0.7} onPress={() => { if (option === "All trades") { setSelectedTrades([]); return; } setSelectedTrades((trades) => checked ? trades.filter((trade) => trade !== option) : [...trades, option]); }}><View style={[styles.checkbox, checked && styles.checkboxChecked]}>{checked && <Check size={12} color="#FFFFFF" />}</View><Text style={styles.dropdownRowText}>{option}</Text></TouchableOpacity>; })}</View>}
          </View>
        )}
      </View>

      <ScrollView style={styles.container} contentContainerStyle={styles.contentContainer} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" scrollEnabled={!filtersOpen}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>{selectedTrades.length > 0 ? tradeSummary : "Browse Listings"}</Text>
            <View style={styles.ratingSummary}><Text style={styles.sectionTitle}> | </Text><selectedSortOption.icon size={16} color={ORANGE} /></View>
            {browseFilterSummary && <Text style={styles.sectionTitle}> | {browseFilterSummary}</Text>}
            {selectedRating > 0 && <View style={styles.ratingSummary}><Text style={styles.sectionTitle}> | </Text>{Array.from({ length: 5 }).map((_, index) => <Star key={index} size={14} color={STAR_GOLD} fill={index < selectedRating ? STAR_GOLD : "transparent"} />)}<Text style={styles.sectionTitle}>+</Text></View>}
          </View>
        </View>
        {isLoading ? (
          <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
        ) : displayedListings.length === 0 ? (
          <Text style={styles.emptyText}>{searchQuery ? "No listings found." : "No listings available yet."}</Text>
        ) : (
          <View style={styles.grid}>
            {displayedListings.map((listing) => (
              <TouchableOpacity key={listing.listing_id} style={[styles.listingCard, { width: gridCardWidth }]} activeOpacity={0.85} onPress={() => router.push({ pathname: "/listings/[equipmentId]" as never, params: { equipmentId: listing.listing_id } })}>
                {listing.equipment_images_url?.[0] ? (
                  <Image source={{ uri: listing.equipment_images_url[0] }} style={[styles.listingImage, { width: gridCardWidth, height: gridCardWidth }]} resizeMode="cover" />
                ) : (
                  <View style={[styles.listingImage, styles.listingImageFallback, { width: gridCardWidth, height: gridCardWidth }]}>
                    <Package size={24} color={SLATE} />
                  </View>
                )}
                <Text style={styles.listingName} numberOfLines={1} ellipsizeMode="tail">{listing.equipment_name}</Text>
                <Text style={styles.listingPrice} numberOfLines={1}>₱{listing.day_pricing.toLocaleString()}/day</Text>
                <View style={styles.listingRating}>
                  {Array.from({ length: 5 }).map((_, index) => (
                    <Star
                      key={index}
                      size={10}
                      color={STAR_GOLD}
                      fill={index < Math.round(listing.average_rating ?? 0) ? STAR_GOLD : "transparent"}
                    />
                  ))}
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
        {totalPages > 1 && !isLoading && (
          <View style={styles.paginationRow}>
            <TouchableOpacity style={[styles.pageButton, currentPage === 1 && styles.pageButtonDisabled]} disabled={currentPage === 1} onPress={() => setCurrentPage((page) => Math.max(1, page - 1))}>
              <ChevronLeft size={16} color={currentPage === 1 ? "#A0A5B1" : TEXT_DARK} />
            </TouchableOpacity>
            <Text style={styles.pageInfoText}>Page {currentPage} of {totalPages}</Text>
            <TouchableOpacity style={[styles.pageButton, currentPage === totalPages && styles.pageButtonDisabled]} disabled={currentPage === totalPages} onPress={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}>
              <ChevronRight size={16} color={currentPage === totalPages ? "#A0A5B1" : TEXT_DARK} />
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function FilterButton({
  label,
  icon: Icon,
  active,
  onPress,
  styles,
}: {
  label: string;
  icon?: LucideIcon;
  active: boolean;
  onPress: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <TouchableOpacity style={[styles.filterButton, active && styles.filterButtonActive]} activeOpacity={0.8} onPress={onPress}>
      <Text style={styles.filterButtonText} numberOfLines={1}>{label}</Text>
      {Icon && <Icon size={14} color={ORANGE} />}
      {active ? <ChevronUp size={14} color={ORANGE} /> : <ChevronDown size={14} color={TEXT_MUTED} />}
    </TouchableOpacity>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(12 * scale);
  const gridGap = Math.round(8 * scale);

  return StyleSheet.create({
    root: { flex: 1, backgroundColor: BG },
    container: { flex: 1 },
    contentContainer: { paddingBottom: Math.round(40 * scale) },
    searchControls: { flexDirection: "row", alignItems: "center", marginHorizontal: horizontalPad, marginTop: Math.round(52 * scale), position: "relative", zIndex: 40, elevation: 10 },
    backButton: { width: Math.round(40 * scale), height: Math.round(40 * scale), alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER, borderRadius: Math.round(20 * scale), backgroundColor: BG, marginRight: Math.round(6 * scale) },
    searchBar: { flex: 1, flexDirection: "row", alignItems: "center", backgroundColor: SLATE, marginTop: Math.round(4 * scale), borderRadius: Math.round(24 * scale), paddingHorizontal: Math.round(16 * scale), paddingVertical: Math.round(12 * scale), gap: Math.round(8 * scale) },
    searchInput: { flex: 1, color: "#FFFFFF", fontSize: Math.round(13 * scale), padding: 0 },
    filterMenuButton: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: BORDER, borderRadius: Math.round(24 * scale), paddingHorizontal: Math.round(12 * scale), height: Math.round(40 * scale), marginLeft: Math.round(6 * scale) },
    filterMenuPanel: { position: "absolute", top: "100%", right: 0, left: 0, marginTop: Math.round(6 * scale), padding: Math.round(10 * scale), backgroundColor: BG, borderRadius: Math.round(12 * scale), borderWidth: 1, borderColor: BORDER, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, zIndex: 50, elevation: 50 },
    filterMenuRow: { flexDirection: "row", alignItems: "flex-start", gap: Math.round(6 * scale), marginBottom: Math.round(6 * scale) },
    filterButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: BORDER, borderRadius: Math.round(20 * scale), paddingHorizontal: Math.round(6 * scale), paddingVertical: Math.round(8 * scale), gap: Math.round(2 * scale) },
    filterButtonActive: { borderColor: "#E7A477" },
    filterButtonText: { flex: 1, fontSize: Math.round(11 * scale), fontWeight: "600", color: TEXT_DARK },
    dropdownPanel: { marginTop: Math.round(4 * scale), backgroundColor: BG, borderWidth: 1, borderColor: BORDER, borderRadius: Math.round(10 * scale), paddingVertical: Math.round(6 * scale) },
    dropdownRow: { flexDirection: "row", alignItems: "center", gap: Math.round(10 * scale), paddingHorizontal: Math.round(14 * scale), paddingVertical: Math.round(10 * scale) },
    dropdownRowText: { fontSize: Math.round(13 * scale), color: TEXT_DARK, fontWeight: "500" },
    ratingOption: { flexDirection: "row", alignItems: "center", gap: Math.round(3 * scale) },
    radio: { width: Math.round(16 * scale), height: Math.round(16 * scale), borderRadius: Math.round(8 * scale), borderWidth: 1.5, borderColor: BORDER },
    radioSelected: { borderColor: ORANGE, borderWidth: 5 },
    checkbox: { width: Math.round(18 * scale), height: Math.round(18 * scale), borderRadius: Math.round(4 * scale), borderWidth: 1.5, borderColor: BORDER, alignItems: "center", justifyContent: "center" },
    checkboxChecked: { backgroundColor: ORANGE, borderColor: ORANGE },
    dropdownOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 1, elevation: 0 },
    sectionHeader: { paddingHorizontal: horizontalPad, marginTop: Math.round(20 * scale), marginBottom: Math.round(12 * scale) },
    sectionTitleRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
    sectionTitle: { fontSize: Math.round(17 * scale), fontWeight: "500", color: TEXT_DARK },
    ratingSummary: { flexDirection: "row", alignItems: "center", gap: Math.round(1 * scale) },
    loadingSpacer: { marginHorizontal: horizontalPad, marginVertical: Math.round(24 * scale) },
    emptyText: { marginHorizontal: horizontalPad, fontSize: Math.round(13 * scale), color: TEXT_MUTED, textAlign: "center", paddingVertical: Math.round(32 * scale) },
    grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: horizontalPad, gap: gridGap },
    listingCard: { marginBottom: Math.round(16 * scale) },
    listingImage: { borderRadius: Math.round(10 * scale), backgroundColor: "#E4E6EC", marginBottom: Math.round(4 * scale) },
    listingImageFallback: { alignItems: "center", justifyContent: "center" },
    listingName: { fontSize: Math.round(12 * scale), fontWeight: "700", color: TEXT_DARK, lineHeight: Math.round(15 * scale) },
    listingPrice: { fontSize: Math.round(10 * scale), color: ORANGE, fontWeight: "700", marginTop: Math.round(2 * scale) },
    listingRating: { flexDirection: "row", alignItems: "center", gap: Math.round(1 * scale), marginTop: Math.round(3 * scale) },
    paginationRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: Math.round(16 * scale), gap: Math.round(16 * scale) },
    pageButton: { width: Math.round(32 * scale), height: Math.round(32 * scale), borderRadius: Math.round(16 * scale), borderWidth: 1, borderColor: BORDER, alignItems: "center", justifyContent: "center", backgroundColor: BG },
    pageButtonDisabled: { borderColor: "#EAECEF", backgroundColor: "#F7F8FA" },
    pageInfoText: { fontSize: Math.round(12 * scale), fontWeight: "600", color: TEXT_DARK },
  });
}