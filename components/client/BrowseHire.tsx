import { useCallback, useEffect, useRef, useState } from "react";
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
import { router, useLocalSearchParams } from "expo-router";
import { GestureHandlerRootView, ScrollView as GestureScrollView } from "react-native-gesture-handler";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Search,
  SlidersHorizontal,
  Star,
} from "lucide-react-native";
import { getSupabaseClient } from "../../lib/supabase";

const NAVY = "#282C3E";
const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const BG = "#FFFFFF";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#D8DBE3";
const STAR_GOLD = "#F5A623";

const PAGE_SIZE = 9; // 3 columns x 3 rows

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
  skill_names: string[] | string | null;
};

type RoleFilter = "talent" | "contractor";
type ActiveDropdown = "role" | "trade" | "distance" | "rating" | null;

const DISTANCE_OPTIONS = ["Any distance", "Within 1km", "Within 5km", "Within 10km"];

function parseSkillNames(rawSkills: string[] | string | null | undefined): string[] {
  if (!rawSkills) return [];

  if (Array.isArray(rawSkills)) {
    return rawSkills.map((s) => String(s).trim()).filter(Boolean);
  }

  if (typeof rawSkills === "string") {
    let cleaned = rawSkills.trim();

    if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
      try {
        const parsed = JSON.parse(cleaned);
        if (Array.isArray(parsed)) {
          return parsed.map((s) => String(s).trim()).filter(Boolean);
        }
      } catch {
        // Ignore JSON parse errors and fall through
      }
    }

    if (cleaned.startsWith("{") && cleaned.endsWith("}")) {
      cleaned = cleaned.slice(1, -1);
    }

    if (!cleaned) return [];

    return cleaned
      .split(",")
      .map((item) => item.replace(/^"|"$/g, "").trim())
      .filter(Boolean);
  }

  return [];
}

function initials(firstName: string | null, lastName: string | null): string {
  const a = firstName?.[0] ?? "";
  const b = lastName?.[0] ?? "";
  return (a + b).toUpperCase() || "?";
}

export default function BrowseHire() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);

  const params = useLocalSearchParams<{
    service?: string;
    role?: string;
    rating?: string;
  }>();

  const initialRole: RoleFilter = params.role === "contractor" ? "contractor" : "talent";
  const initialRating = params.rating === "4" || params.rating === "5" ? Number(params.rating) : 0;

  const [searchQuery, setSearchQuery] = useState("");
  const [allSkills, setAllSkills] = useState<Skill[]>([]);
  const [selectedTrades, setSelectedTrades] = useState<string[]>(
    params.service ? [params.service] : []
  );
  const [distanceFilter, setDistanceFilter] = useState(DISTANCE_OPTIONS[0]);
  const [selectedRating, setSelectedRating] = useState<number>(initialRating);
  const [selectedRole, setSelectedRole] = useState<RoleFilter>(initialRole);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<ActiveDropdown>(null);

  const [results, setResults] = useState<LeaderboardEntry[]>([]);
  const [isLoadingResults, setIsLoadingResults] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedTradesRef = useRef(selectedTrades);
  const searchQueryRef = useRef(searchQuery);

  useEffect(() => {
    selectedTradesRef.current = selectedTrades;
  }, [selectedTrades]);

  useEffect(() => {
    searchQueryRef.current = searchQuery;
  }, [searchQuery]);

  const loadSkills = useCallback(async () => {
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase
        .from("skills")
        .select("skill_id, skill_name, icon")
        .order("created_at", { ascending: true });

      if (error) throw error;
      setAllSkills(data ?? []);
    } catch (error) {
      console.error("Failed to load skills:", error);
      setAllSkills([]);
    }
  }, []);

  const loadResults = useCallback(async () => {
    setIsLoadingResults(true);

    const activeTrades = selectedTradesRef.current;
    const currentSearch = searchQueryRef.current.trim();

    try {
      const supabase = getSupabaseClient();

      const { data, error } = await supabase
        .from("worker_leaderboard")
        .select("*")
        .eq("role", selectedRole);

      if (error) throw error;

      let filteredData: LeaderboardEntry[] = data ?? [];
      const normalizedSearch = currentSearch.toLocaleLowerCase();
      filteredData = filteredData
        .filter((entry) => {
          if (!normalizedSearch) return true;
          const fullName = `${entry.first_name ?? ""} ${entry.last_name ?? ""}`.toLocaleLowerCase();
          return fullName.includes(normalizedSearch) ||
            parseSkillNames(entry.skill_names).some((skill) => skill.toLocaleLowerCase().includes(normalizedSearch));
        })
        .filter((entry) =>
          activeTrades.length === 0 ||
          activeTrades.some((trade) => parseSkillNames(entry.skill_names).includes(trade))
        )
        .sort((left, right) =>
          right.completed_projects - left.completed_projects ||
          right.review_count - left.review_count ||
          (right.average_rating ?? 0) - (left.average_rating ?? 0)
        );

      // Filter by star rating if selected
      if (selectedRating > 0) {
        filteredData = filteredData.filter((entry) => {
          const rating = entry.average_rating ?? 0;
          return rating >= selectedRating;
        });
      }

      setResults(filteredData);
      setCurrentPage(1); // Reset to page 1 on search / filter updates
    } catch (error) {
      console.error("Failed to load talents:", error);
      setResults([]);
    } finally {
      setIsLoadingResults(false);
    }
  }, [selectedRating, selectedRole]);

  useEffect(() => {
    loadSkills();
  }, [loadSkills]);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      loadResults();
    }, 200);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [selectedTrades, searchQuery, selectedRating, selectedRole, loadResults]);

  const toggleTrade = useCallback((skillName: string) => {
    setSelectedTrades((prev) =>
      prev.includes(skillName)
        ? prev.filter((name) => name !== skillName)
        : [...prev, skillName]
    );
  }, []);

  const tradeButtonLabel =
    selectedTrades.length === 0
      ? "Trades"
      : selectedTrades.length === 1
      ? selectedTrades[0]
      : `${selectedTrades.length} Trades`;

  const roleButtonLabel = selectedRole === "talent" ? "Talents" : "Contractors";
  const browseFilterSummary = [
    selectedTrades.length === 1
      ? selectedTrades[0]
      : selectedTrades.length > 1
      ? `${selectedTrades.length} trades`
      : null,
    distanceFilter !== DISTANCE_OPTIONS[0] ? distanceFilter.replace("Within ", "") : null,
  ]
    .filter(Boolean)
    .join(" | ");
  const browseTitle = `Browse ${roleButtonLabel}${browseFilterSummary ? ` | ${browseFilterSummary}` : ""}`;

  // Pagination calculation
  const totalPages = Math.ceil(results.length / PAGE_SIZE);
  const displayedResults = results.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const renderLeaderboardCard = (entry: LeaderboardEntry, cardWidth: number) => {
    const fullName = `${entry.first_name ?? ""} ${entry.last_name ?? ""}`.trim();
    const rating = entry.average_rating ?? 0;
    const filledStars = Math.round(rating);
    const parsedSkills = parseSkillNames(entry.skill_names);

    const displayedSkills =
      selectedTrades.length > 0
        ? parsedSkills.filter((skill) =>
            selectedTrades.some((trade) => trade.trim().toLowerCase() === skill.trim().toLowerCase())
          )
        : parsedSkills;

    return (
      <TouchableOpacity
        key={entry.id}
        style={[styles.talentCard, { width: cardWidth }]}
        activeOpacity={0.85}
        onPress={() =>
          router.push({ pathname: "/talents/[userId]" as never, params: { userId: entry.id } })
        }
      >
        {entry.profile_image_url ? (
          <Image
            source={{ uri: entry.profile_image_url }}
            style={[styles.talentImage, { width: cardWidth, height: cardWidth }]}
            resizeMode="cover"
          />
        ) : (
          <View
            style={[
              styles.talentImage,
              styles.talentImageFallback,
              { width: cardWidth, height: cardWidth },
            ]}
          >
            <Text style={styles.talentInitials}>{initials(entry.first_name, entry.last_name)}</Text>
          </View>
        )}

        <Text style={styles.talentName} numberOfLines={2}>
          {fullName || "Unnamed"}
        </Text>

        <Text style={styles.talentSkills} numberOfLines={1}>
          {displayedSkills.length > 0 ? displayedSkills.join(", ") : "General Worker"}
        </Text>

        <View style={styles.talentMetaRow}>
          {entry.average_rating !== null && (
            <View style={styles.starsRow}>
              {Array.from({ length: 5 }).map((_, i) => (
                <Star
                  key={i}
                  size={10}
                  color={STAR_GOLD}
                  fill={i < filledStars ? STAR_GOLD : "transparent"}
                />
              ))}
            </View>
          )}
          <Text style={styles.completedProjects}>
            {entry.completed_projects} completed
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  const gridGap = Math.round(8 * scale);
  const gridPad = Math.round(12 * scale);
  const gridCardWidth = Math.floor((width - gridPad * 2 - gridGap * 2) / 3);

  const renderFilterDropdown = (dropdown: Exclude<ActiveDropdown, null>) => {
    if (activeDropdown !== dropdown) return null;

    if (dropdown === "role") {
      return (
        <View style={styles.dropdownPanel}>
          {["talent", "contractor"].map((role) => (
            <TouchableOpacity key={role} style={styles.dropdownRow} activeOpacity={0.7} onPress={() => {
              setSelectedRole(role as RoleFilter);
              setActiveDropdown(null);
            }}>
              <View style={[styles.radio, selectedRole === role && styles.radioSelected]} />
              <Text style={styles.dropdownRowText}>{role === "talent" ? "Talents" : "Contractors"}</Text>
            </TouchableOpacity>
          ))}
        </View>
      );
    }

    if (dropdown === "trade") {
      return (
        <View style={styles.dropdownPanel}>
          <GestureScrollView
            style={styles.tradeScroll}
            contentContainerStyle={styles.tradeScrollContent}
            showsVerticalScrollIndicator
            keyboardShouldPersistTaps="handled"
          >
            {allSkills.map((skill) => {
              const checked = selectedTrades.includes(skill.skill_name);
              return (
                <TouchableOpacity
                  key={skill.skill_id}
                  style={styles.dropdownRow}
                  activeOpacity={0.7}
                  onPress={() => toggleTrade(skill.skill_name)}
                >
                  <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                    {checked && <Check size={12} color="#FFFFFF" />}
                  </View>
                  <Text style={styles.dropdownRowText}>{skill.skill_name}</Text>
                </TouchableOpacity>
              );
            })}
            {allSkills.length === 0 && (
              <Text style={styles.dropdownEmptyText}>No trades available.</Text>
            )}
          </GestureScrollView>
        </View>
      );
    }

    if (dropdown === "rating") {
      return (
        <View style={styles.dropdownPanel}>
          <TouchableOpacity
            style={styles.dropdownRow}
            activeOpacity={0.7}
            onPress={() => {
              setSelectedRating(0);
              setActiveDropdown(null);
            }}
          >
            <View style={[styles.radio, selectedRating === 0 && styles.radioSelected]} />
            <Text style={styles.dropdownRowText}>Any rating</Text>
          </TouchableOpacity>

          {[5, 4, 3, 2].map((stars) => (
            <TouchableOpacity
              key={stars}
              style={styles.dropdownRow}
              activeOpacity={0.7}
              onPress={() => {
                setSelectedRating(stars);
                setActiveDropdown(null);
              }}
            >
              <View style={[styles.radio, selectedRating === stars && styles.radioSelected]} />
              <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star
                    key={i}
                    size={14}
                    color={STAR_GOLD}
                    fill={i < stars ? STAR_GOLD : "transparent"}
                  />
                ))}
                {stars < 5 && (
                  <Text style={[styles.dropdownRowText, { color: TEXT_MUTED, fontSize: 12 }]}>
                    & above
                  </Text>
                )}
              </View>
            </TouchableOpacity>
          ))}
        </View>
      );
    }

    return (
      <View style={styles.dropdownPanel}>
        {DISTANCE_OPTIONS.map((option) => (
          <TouchableOpacity
            key={option}
            style={styles.dropdownRow}
            activeOpacity={0.7}
            onPress={() => {
              setDistanceFilter(option);
              setActiveDropdown(null);
            }}
          >
            <View style={[styles.radio, distanceFilter === option && styles.radioSelected]} />
            <Text style={styles.dropdownRowText}>{option}</Text>
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <View style={styles.root}>
      {/* Dismiss Dropdown Overlay */}
      {filtersOpen && (
        <Pressable
          style={styles.dropdownOverlay}
          onPress={() => {
            setFiltersOpen(false);
            setActiveDropdown(null);
          }}
        />
      )}

      {/* Search and filters */}
      <View style={styles.searchControls}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
          activeOpacity={0.8}
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={18} color={TEXT_DARK} />
        </TouchableOpacity>

        <View style={styles.searchBar}>
          <Search size={16} color="#C9CEDA" />
          <TextInput
            style={styles.searchInput}
            placeholder={`Search ${selectedRole === "talent" ? "talents" : "contractors"} by name`}
            placeholderTextColor="#C9CEDA"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
        <TouchableOpacity
          style={styles.filterMenuButton}
          activeOpacity={0.8}
          onPress={() => {
            setFiltersOpen((open) => !open);
            setActiveDropdown(null);
          }}
        >
          <SlidersHorizontal size={16} color={TEXT_DARK} />
        </TouchableOpacity>

        {filtersOpen && (
          <View style={styles.filterMenuPanel}>
            <View style={styles.filterMenuRow}>
              <TouchableOpacity
                style={[styles.filterButton, activeDropdown === "role" && styles.filterButtonActive]}
                activeOpacity={0.8}
                onPress={() => setActiveDropdown((d) => (d === "role" ? null : "role"))}
              >
                <Text style={styles.filterButtonText} numberOfLines={1}>{roleButtonLabel}</Text>
                {activeDropdown === "role" ? (
                  <ChevronUp size={14} color={ORANGE} />
                ) : (
                  <ChevronDown size={14} color={TEXT_MUTED} />
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.filterButton, activeDropdown === "trade" && styles.filterButtonActive]}
                activeOpacity={0.8}
                onPress={() => setActiveDropdown((d) => (d === "trade" ? null : "trade"))}
              >
                <Text style={styles.filterButtonText} numberOfLines={1}>{tradeButtonLabel}</Text>
                {activeDropdown === "trade" ? (
                  <ChevronUp size={14} color={ORANGE} />
                ) : (
                  <ChevronDown size={14} color={TEXT_MUTED} />
                )}
              </TouchableOpacity>
            </View>
            <View style={styles.filterMenuRow}>
              <TouchableOpacity
                style={[styles.filterButton, activeDropdown === "rating" && styles.filterButtonActive]}
                activeOpacity={0.8}
                onPress={() => setActiveDropdown((d) => (d === "rating" ? null : "rating"))}
              >
                <Text style={styles.filterButtonText} numberOfLines={1}>
                  {selectedRating === 0 ? "Rating" : `${selectedRating}+ Stars`}
                </Text>
                {activeDropdown === "rating" ? (
                  <ChevronUp size={14} color={ORANGE} />
                ) : (
                  <ChevronDown size={14} color={TEXT_MUTED} />
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.filterButton, activeDropdown === "distance" && styles.filterButtonActive]}
                activeOpacity={0.8}
                onPress={() => setActiveDropdown((d) => (d === "distance" ? null : "distance"))}
              >
                <Text style={styles.filterButtonText} numberOfLines={1}>{distanceFilter}</Text>
                {activeDropdown === "distance" ? (
                  <ChevronUp size={14} color={ORANGE} />
                ) : (
                  <ChevronDown size={14} color={TEXT_MUTED} />
                )}
              </TouchableOpacity>
            </View>
            {activeDropdown && renderFilterDropdown(activeDropdown)}
          </View>
        )}
      </View>

      {/* Main Container — disabled while the filter panel is open so its
          swipe gesture doesn't compete with the trade dropdown's own
          ScrollView, which visually overlaps it as a sibling rather than
          a true parent/child nested scroll view. */}
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!filtersOpen}
      >
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>{browseTitle}</Text>
            {selectedRating > 0 && (
              <View style={styles.ratingSummary}>
                <Text style={styles.sectionTitle}> | </Text>
                {Array.from({ length: 5 }).map((_, index) => (
                  <Star
                    key={index}
                    size={14}
                    color={STAR_GOLD}
                    fill={index < selectedRating ? STAR_GOLD : "transparent"}
                  />
                ))}
                <Text style={styles.sectionTitle}>+</Text>
              </View>
            )}
          </View>
        </View>

        {isLoadingResults ? (
          <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
        ) : displayedResults.length === 0 ? (
          <Text style={styles.emptyText}>No matches found for these filters.</Text>
        ) : (
          <View style={styles.grid}>
            {displayedResults.map((entry) => renderLeaderboardCard(entry, gridCardWidth))}
          </View>
        )}

        {/* Pagination Controls */}
        {totalPages > 1 && !isLoadingResults && (
          <View style={styles.paginationRow}>
            <TouchableOpacity
              style={[styles.pageButton, currentPage === 1 && styles.pageButtonDisabled]}
              disabled={currentPage === 1}
              onPress={() => setCurrentPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft size={16} color={currentPage === 1 ? "#A0A5B1" : TEXT_DARK} />
            </TouchableOpacity>

            <Text style={styles.pageInfoText}>
              Page {currentPage} of {totalPages}
            </Text>

            <TouchableOpacity
              style={[
                styles.pageButton,
                currentPage === totalPages && styles.pageButtonDisabled,
              ]}
              disabled={currentPage === totalPages}
              onPress={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            >
              <ChevronRight size={16} color={currentPage === totalPages ? "#A0A5B1" : TEXT_DARK} />
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

    </View>
    </GestureHandlerRootView>
  );
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(12 * scale);
  const sectionTopMargin = Math.round(20 * scale);
  const sectionBottomMargin = Math.round(12 * scale);
  const gridGap = Math.round(8 * scale);

  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: BG,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: horizontalPad,
      paddingTop: Math.round(52 * scale),
      paddingBottom: Math.round(10 * scale),
      backgroundColor: BG,
    },
    container: {
      flex: 1,
    },
    contentContainer: {
      paddingBottom: Math.round(40 * scale),
    },

    searchBar: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: SLATE,
      marginTop: Math.round(4 * scale),
      borderRadius: Math.round(24 * scale),
      paddingHorizontal: Math.round(16 * scale),
      paddingVertical: Math.round(12 * scale),
      gap: Math.round(8 * scale),
    },
    searchControls: {
      flexDirection: "row",
      alignItems: "center",
      marginHorizontal: horizontalPad,
      marginTop: Math.round(52 * scale),
      position: "relative",
      zIndex: 40,
      elevation: 10,
    },
    backButton: {
      width: Math.round(40 * scale),
      height: Math.round(40 * scale),
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: Math.round(20 * scale),
      backgroundColor: BG,
      marginRight: Math.round(6 * scale),
    },
    filterMenuButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: Math.round(24 * scale),
      paddingHorizontal: Math.round(12 * scale),
      height: Math.round(40 * scale),
      gap: Math.round(2 * scale),
      marginLeft: Math.round(6 * scale),
    },
    filterMenuButtonText: {
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
      color: TEXT_DARK,
    },
    filterMenuPanel: {
      position: "absolute",
      top: "100%",
      right: 0,
      left: 0,
      marginTop: Math.round(6 * scale),
      padding: Math.round(10 * scale),
      backgroundColor: BG,
      borderRadius: Math.round(12 * scale),
      borderWidth: 1,
      borderColor: BORDER,
      shadowColor: "#000",
      shadowOpacity: 0.12,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 6 },
      zIndex: 50,
      elevation: 50,
    },
    filterMenuRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: Math.round(6 * scale),
      marginBottom: Math.round(6 * scale),
    },
    filterOptionGroup: {
      flex: 1,
      position: "relative",
    },
    activeFilterOptionGroup: {
      zIndex: 10,
      elevation: 10,
    },
    searchInput: {
      flex: 1,
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      padding: 0,
    },

    filtersWrapper: {
      position: "relative",
      zIndex: 30,
      elevation: 6,
      minHeight: Math.round(10 * scale),
    },
    filtersWrapperOpen: {
      marginTop: Math.round(106 * scale),
    },
    filtersRow: {
      flexDirection: "row",
      gap: Math.round(6 * scale),
      paddingHorizontal: horizontalPad,
      marginTop: Math.round(12 * scale),
    },
    filterButton: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: Math.round(20 * scale),
      paddingHorizontal: Math.round(6 * scale),
      paddingVertical: Math.round(8 * scale),
      gap: Math.round(2 * scale),
    },
    filterButtonActive: {
      borderColor: "#E7A477",
    },
    filterButtonText: {
      flex: 1,
      fontSize: Math.round(11 * scale),
      fontWeight: "600",
      color: TEXT_DARK,
    },

    dropdownPanel: {
      marginTop: Math.round(4 * scale),
      backgroundColor: "#FFFFFF",
      borderWidth: 1,
      borderColor: BORDER,
      borderRadius: Math.round(10 * scale),
      paddingVertical: Math.round(6 * scale),
    },
    dropdownRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(10 * scale),
      paddingHorizontal: Math.round(14 * scale),
      paddingVertical: Math.round(10 * scale),
    },
    dropdownRowText: {
      fontSize: Math.round(13 * scale),
      color: TEXT_DARK,
      fontWeight: "500",
    },
    tradeScroll: {
      height: Math.round(240 * scale),
    },
    tradeScrollContent: {
      flexGrow: 0,
    },
    dropdownEmptyText: {
      paddingHorizontal: Math.round(14 * scale),
      paddingVertical: Math.round(10 * scale),
      fontSize: Math.round(12 * scale),
      color: TEXT_MUTED,
    },
    checkbox: {
      width: Math.round(18 * scale),
      height: Math.round(18 * scale),
      borderRadius: Math.round(4 * scale),
      borderWidth: 1.5,
      borderColor: BORDER,
      alignItems: "center",
      justifyContent: "center",
    },
    checkboxChecked: {
      backgroundColor: ORANGE,
      borderColor: ORANGE,
    },
    radio: {
      width: Math.round(16 * scale),
      height: Math.round(16 * scale),
      borderRadius: Math.round(8 * scale),
      borderWidth: 1.5,
      borderColor: BORDER,
    },
    radioSelected: {
      borderColor: ORANGE,
      borderWidth: 5,
    },

    dropdownOverlay: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 1,
      elevation: 0,
    },

    sectionHeader: {
      paddingHorizontal: horizontalPad,
      marginTop: sectionTopMargin,
      marginBottom: sectionBottomMargin,
    },
    sectionTitleRow: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
    },
    sectionTitle: {
      fontSize: Math.round(17 * scale),
      fontWeight: "500",
      color: TEXT_DARK,
    },
    ratingSummary: {
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(1 * scale),
    },

    loadingSpacer: {
      marginHorizontal: horizontalPad,
      marginVertical: Math.round(24 * scale),
    },
    emptyText: {
      marginHorizontal: horizontalPad,
      fontSize: Math.round(13 * scale),
      color: TEXT_MUTED,
      textAlign: "center",
      paddingVertical: Math.round(32 * scale),
    },

    grid: {
      flexDirection: "row",
      flexWrap: "wrap",
      paddingHorizontal: horizontalPad,
      gap: gridGap,
    },

    talentCard: {
      marginBottom: Math.round(16 * scale),
    },
    talentImage: {
      borderRadius: Math.round(10 * scale),
      backgroundColor: "#E4E6EC",
      marginBottom: Math.round(4 * scale),
    },
    talentImageFallback: {
      alignItems: "center",
      justifyContent: "center",
    },
    talentInitials: {
      fontSize: Math.round(16 * scale),
      fontWeight: "700",
      color: SLATE,
    },
    talentName: {
      fontSize: Math.round(12 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
      lineHeight: Math.round(15 * scale),
    },
    talentSkills: {
      fontSize: Math.round(10 * scale),
      color: TEXT_MUTED,
      marginTop: Math.round(2 * scale),
    },
    talentMetaRow: {
      marginTop: Math.round(4 * scale),
      gap: Math.round(3 * scale),
    },
    completedProjects: {
      color: TEXT_MUTED,
      fontSize: Math.round(9 * scale),
    },
    starsRow: {
      flexDirection: "row",
      gap: Math.round(1.5 * scale),
    },

    paginationRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      marginTop: Math.round(16 * scale),
      gap: Math.round(16 * scale),
    },
    pageButton: {
      width: Math.round(32 * scale),
      height: Math.round(32 * scale),
      borderRadius: Math.round(16 * scale),
      borderWidth: 1,
      borderColor: BORDER,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#FFFFFF",
    },
    pageButtonDisabled: {
      borderColor: "#EAECEF",
      backgroundColor: "#F7F8FA",
    },
    pageInfoText: {
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
      color: TEXT_DARK,
    },
  });
}