import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router } from "expo-router";
import {
  ArrowLeft,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  MapPin,
  Search,
  SlidersHorizontal,
} from "lucide-react-native";
import { getSupabaseClient } from "../../lib/supabase";
import {
  filterJobsByAssessedTrades,
  filterJobsByMatchingTrades,
  getUserSkillNames,
} from "./workerJobMatching";

const ORANGE = "#E87B3E";
const NAVY = "#282C3E";
const BG = "#FFFFFF";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";
const BORDER = "#D8DBE3";

type WorkerRole = "talent" | "contractor";
type ActiveDropdown = "trade" | "service" | "budget" | null;
type ServiceFilter = "Any" | "Home service" | "Pickup";
type BudgetFilter = "Any" | "Under ₱1,000" | "₱1,000 - ₱5,000" | "₱5,000+";

type JobPost = {
  job_post_id: string;
  job_title: string | null;
  job_trades: string[] | null;
  service_type: string | null;
  job_address: string | null;
  budget: number | string | null;
  created_at: string | null;
};

function formatBudget(value: number | string | null): string {
  if (value === null) return "Budget not specified";
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₱${amount.toLocaleString("en-PH", { maximumFractionDigits: 2 })}`
    : "Budget not specified";
}

export default function AllJobsScreen({ role }: { role: WorkerRole }) {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);

  const [searchQuery, setSearchQuery] = useState("");
  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [workerTrades, setWorkerTrades] = useState<string[]>([]);
  const [selectedTrades, setSelectedTrades] = useState<string[]>([]);
  const [serviceFilter, setServiceFilter] = useState<ServiceFilter>("Any");
  const [budgetFilter, setBudgetFilter] = useState<BudgetFilter>("Any");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<ActiveDropdown>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadJobs = useCallback(async () => {
    setIsLoading(true);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) throw userError;
      if (!user) {
        setJobs([]);
        setWorkerTrades([]);
        return;
      }

      const userTrades = await getUserSkillNames(user.id);
      const skillNames = new Set(userTrades.map((trade) => trade.toLowerCase()));
      const { data, error } = await supabase
        .from("job_posts")
        .select("job_post_id, job_title, job_trades, service_type, job_address, budget, created_at")
        .eq("job_status", "open")
        .eq("hiring_option", role)
        .order("budget", { ascending: false, nullsFirst: false });

      if (error) throw error;
      const openJobs = (data ?? []) as JobPost[];
      setWorkerTrades(userTrades);
      setJobs(
        role === "contractor"
          ? filterJobsByAssessedTrades(openJobs, skillNames)
          : filterJobsByMatchingTrades(openJobs, skillNames)
      );
    } catch (error) {
      console.error("Failed to load jobs for browse screen:", error);
      setJobs([]);
      setWorkerTrades([]);
    } finally {
      setIsLoading(false);
    }
  }, [role]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const tradeOptions = useMemo(
    () => Array.from(new Map(
      [...workerTrades, ...(jobs ?? []).flatMap((job) => job.job_trades ?? [])]
        .map((trade) => [trade.trim().toLowerCase(), trade.trim()] as const)
        .filter(([key, label]) => key.length > 0 && label.length > 0)
    ).values()).sort((first, second) => first.localeCompare(second)),
    [jobs, workerTrades]
  );

  const filteredJobs = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return jobs.filter((job) => {
      const searchableText = [
        job.job_title,
        job.job_trades?.join(" "),
        job.service_type,
        job.job_address,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      if (normalizedQuery && !searchableText.includes(normalizedQuery)) {
        return false;
      }

      if (selectedTrades.length > 0) {
        const selectedTradeNames = new Set(selectedTrades.map((trade) => trade.trim().toLowerCase()));
        const matchesTrade = (job.job_trades ?? []).some((trade) => selectedTradeNames.has(trade.trim().toLowerCase()));
        if (!matchesTrade) return false;
      }

      if (serviceFilter !== "Any" && job.service_type !== serviceFilter) {
        return false;
      }

      if (budgetFilter !== "Any") {
        const amount = Number(job.budget ?? 0);
        if (budgetFilter === "Under ₱1,000") {
          if (!Number.isFinite(amount) || amount >= 1000) return false;
        } else if (budgetFilter === "₱1,000 - ₱5,000") {
          if (!Number.isFinite(amount) || amount < 1000 || amount > 5000) return false;
        } else if (budgetFilter === "₱5,000+") {
          if (!Number.isFinite(amount) || amount < 5000) return false;
        }
      }

      return true;
    });
  }, [jobs, searchQuery, selectedTrades, serviceFilter, budgetFilter]);

  const tradeSummary = selectedTrades.length === 1 ? selectedTrades[0] : `${selectedTrades.length} trades`;
  const serviceSummary = serviceFilter === "Any" ? "Service" : serviceFilter;
  const budgetSummary = budgetFilter === "Any" ? "Budget" : budgetFilter;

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
        activeOpacity={0.85}
        onPress={() => {
          router.push({
            pathname: `/${role}/job-posts/[jobPostId]` as never,
            params: { jobPostId: job.job_post_id, workerRole: role },
          } as never);
        }}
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
                <MapPin size={14} color="#D7DBE6" />
              ) : (
                <Briefcase size={14} color="#D7DBE6" />
              )}
              <Text style={styles.metaText} numberOfLines={1}>{serviceText}</Text>
            </View>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.root}>
      {filtersOpen && (
        <Pressable
          style={styles.dropdownOverlay}
          onPress={() => {
            setFiltersOpen(false);
            setActiveDropdown(null);
          }}
        />
      )}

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
            placeholder="Search jobs by title or trade"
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
          accessibilityLabel="Open job filters"
        >
          <SlidersHorizontal size={16} color={TEXT_DARK} />
        </TouchableOpacity>

        {filtersOpen && (
          <View style={styles.filterMenuPanel}>
            <View style={styles.filterMenuRow}>
              <FilterButton
                label={tradeSummary}
                active={activeDropdown === "trade"}
                onPress={() => setActiveDropdown((value) => (value === "trade" ? null : "trade"))}
                styles={styles}
              />
              <FilterButton
                label={serviceSummary}
                active={activeDropdown === "service"}
                onPress={() => setActiveDropdown((value) => (value === "service" ? null : "service"))}
                styles={styles}
              />
            </View>
            <View style={styles.filterMenuRow}>
              <FilterButton
                label={budgetSummary}
                active={activeDropdown === "budget"}
                onPress={() => setActiveDropdown((value) => (value === "budget" ? null : "budget"))}
                styles={styles}
              />
            </View>

            {activeDropdown === "trade" && (
              <View style={styles.dropdownPanel}>
                {tradeOptions.length === 0 ? (
                  <Text style={styles.emptyDropdownText}>No trade filters available.</Text>
                ) : (
                  ["All trades", ...tradeOptions].map((option) => {
                    const checked = option === "All trades" ? selectedTrades.length === 0 : selectedTrades.includes(option);
                    return (
                      <TouchableOpacity
                        key={option}
                        style={styles.dropdownRow}
                        activeOpacity={0.7}
                        onPress={() => {
                          if (option === "All trades") {
                            setSelectedTrades([]);
                            return;
                          }
                          setSelectedTrades((trades) =>
                            checked ? trades.filter((trade) => trade !== option) : [...trades, option]
                          );
                        }}
                      >
                        <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                          {checked && <Check size={12} color="#FFFFFF" />}
                        </View>
                        <Text style={styles.dropdownRowText}>{option}</Text>
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            )}

            {activeDropdown === "service" && (
              <View style={styles.dropdownPanel}>
                {(["Any", "Home service", "Pickup"] as ServiceFilter[]).map((option) => (
                  <TouchableOpacity
                    key={option}
                    style={styles.dropdownRow}
                    activeOpacity={0.7}
                    onPress={() => {
                      setServiceFilter(option);
                      setActiveDropdown(null);
                    }}
                  >
                    <View style={[styles.radio, serviceFilter === option && styles.radioSelected]} />
                    <Text style={styles.dropdownRowText}>{option}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {activeDropdown === "budget" && (
              <View style={styles.dropdownPanel}>
                {(["Any", "Under ₱1,000", "₱1,000 - ₱5,000", "₱5,000+"] as BudgetFilter[]).map((option) => (
                  <TouchableOpacity
                    key={option}
                    style={styles.dropdownRow}
                    activeOpacity={0.7}
                    onPress={() => {
                      setBudgetFilter(option);
                      setActiveDropdown(null);
                    }}
                  >
                    <View style={[styles.radio, budgetFilter === option && styles.radioSelected]} />
                    <Text style={styles.dropdownRowText}>{option}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        )}
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!filtersOpen}
      >
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Open jobs</Text>
          <Text style={styles.sectionSubtitle}>{filteredJobs.length} {filteredJobs.length === 1 ? "result" : "results"}</Text>
        </View>

        {isLoading ? (
          <ActivityIndicator color={ORANGE} style={styles.loadingSpacer} />
        ) : filteredJobs.length === 0 ? (
          <Text style={styles.emptyText}>No jobs match your search.</Text>
        ) : (
          <View style={styles.jobList}>{filteredJobs.map(renderJobCard)}</View>
        )}
      </ScrollView>
    </View>
  );
}

function FilterButton({
  label,
  active,
  onPress,
  styles,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <TouchableOpacity
      style={[styles.filterButton, active && styles.filterButtonActive]}
      activeOpacity={0.8}
      onPress={onPress}
    >
      <Text style={styles.filterButtonText} numberOfLines={1}>{label}</Text>
      {active ? <ChevronUp size={14} color={ORANGE} /> : <ChevronDown size={14} color={TEXT_MUTED} />}
    </TouchableOpacity>
  );
}

function createStyles(scale: number) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: BG },
    container: { flex: 1 },
    contentContainer: { paddingHorizontal: Math.round(18 * scale), paddingTop: Math.round(12 * scale), paddingBottom: Math.round(32 * scale) },
    searchControls: {
      flexDirection: "row",
      alignItems: "center",
      marginHorizontal: Math.round(18 * scale),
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
    searchBar: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: NAVY,
      marginTop: Math.round(4 * scale),
      borderRadius: Math.round(24 * scale),
      paddingHorizontal: Math.round(16 * scale),
      paddingVertical: Math.round(12 * scale),
      gap: Math.round(8 * scale),
    },
    searchInput: {
      flex: 1,
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      padding: 0,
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
      color: TEXT_DARK,
      fontSize: Math.round(11 * scale),
      fontWeight: "600",
    },
    dropdownOverlay: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 1,
      elevation: 0,
      backgroundColor: "transparent",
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
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
      fontWeight: "500",
    },
    radio: {
      width: Math.round(16 * scale),
      height: Math.round(16 * scale),
      borderRadius: Math.round(8 * scale),
      borderWidth: 1.5,
      borderColor: BORDER,
      backgroundColor: "#FFFFFF",
    },
    radioSelected: {
      borderColor: ORANGE,
      borderWidth: 5,
    },
    checkbox: {
      width: Math.round(18 * scale),
      height: Math.round(18 * scale),
      borderRadius: Math.round(4 * scale),
      borderWidth: 1.5,
      borderColor: BORDER,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#FFFFFF",
    },
    checkboxChecked: {
      backgroundColor: ORANGE,
      borderColor: ORANGE,
    },
    emptyDropdownText: {
      paddingHorizontal: Math.round(10 * scale),
      paddingVertical: Math.round(8 * scale),
      color: TEXT_MUTED,
      fontSize: Math.round(12 * scale),
    },
    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: Math.round(8 * scale),
      marginBottom: Math.round(14 * scale),
    },
    sectionTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(18 * scale),
      fontWeight: "800",
    },
    sectionSubtitle: {
      color: TEXT_MUTED,
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
    },
    loadingSpacer: { paddingVertical: Math.round(28 * scale) },
    emptyText: {
      color: TEXT_MUTED,
      fontSize: Math.round(13 * scale),
      textAlign: "center",
      paddingVertical: Math.round(32 * scale),
    },
    jobList: { gap: Math.round(12 * scale) },
    jobCard: {
      padding: Math.round(16 * scale),
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.08)",
      borderRadius: Math.round(12 * scale),
      backgroundColor: NAVY,
    },
    jobTitleRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: Math.round(12 * scale),
    },
    jobTitle: {
      flex: 1,
      color: "#FFFFFF",
      fontSize: Math.round(15 * scale),
      lineHeight: Math.round(20 * scale),
      fontWeight: "600",
    },
    budget: {
      color: "#fca76f",
      fontSize: Math.round(12 * scale),
      fontWeight: "800",
      textAlign: "right",
    },
    trade: {
      color: "#D7DBE6",
      fontSize: Math.round(12 * scale),
      fontWeight: "500",
      marginTop: Math.round(8 * scale),
    },
    jobMeta: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: Math.round(12 * scale),
      marginTop: Math.round(12 * scale),
    },
    metaItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(5 * scale),
      maxWidth: "100%",
    },
    metaText: {
      color: "#E0E5EE",
      fontSize: Math.round(11 * scale),
      flexShrink: 1,
    },
  });
}
