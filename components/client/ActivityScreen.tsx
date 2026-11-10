import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import {
  Activity as ActivityIcon,
  ArrowLeft,
  ArrowDownToLine,
  ArrowUpFromLine,
  Calendar,
  ChevronDown,
  Coins,
  CreditCard,
  ScrollText,
  SlidersHorizontal,
  UserCheck,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { useFocusEffect } from "expo-router";
import { useAutoRefresh } from "../../lib/useAutoRefresh";
import { getSupabaseClient } from "../../lib/supabase";

const SLATE = "#3F4C6B";
const ORANGE = "#E87B3E";
const BG = "#FFFFFF";
const TEXT_DARK = "#1A1A1A";
const TEXT_MUTED = "#7A7F8C";

type ActivityType =
  | "deposit_refunded"
  | "equipment_returned"
  | "equipment_paid"
  | "deposit_paid"
  | "job_posted"
  | "talent_hired"
  | "job_payment_paid"
  | "points_topped_up"
  | "proposal_sent"
  | "proposal_received"
  | "job_cancelled"
  | "equipment_listed"
  | "rental_requested"
  | "rental_request_received"
  | "rental_request_approved"
  | "rental_request_rejected"
  | "rental_request_cancelled";

type ActivityAudience = "client" | "worker" | "owner";
type ActivityCategory = "equipment" | "job" | "wallet";

type ActivityRow = {
  activity_id: string;
  activity_type: ActivityType;
  category: ActivityCategory;
  description: string;
  amount: number | string | null;
  related_listing_id: string | null;
  related_job_post_id: string | null;
  related_user_id: string | null;
  created_at: string;
};

type NotificationRow = {
  notification_id: string;
  actor_id: string | null;
  event_type: string;
  title: string;
  body: string;
  entity_type: string;
  entity_id: string | null;
  data: Record<string, unknown>;
  created_at: string;
  read_at: string | null;
};

type NotificationContext = {
  related_id: string;
};

type InboxEntry = {
  activity: ActivityRow | null;
  notification: NotificationRow | null;
};

function formatDateTime(createdAt: string): string {
  const date = new Date(createdAt);
  const datePart = date.toLocaleDateString("en-US", {
    month: "numeric",
    day: "numeric",
    year: "numeric",
  });
  const timePart = date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${datePart}   ${timePart}`;
}

function formatActivityAmount(amount: number | string | null): string | null {
  if (amount == null) return null;
  const value = Number(amount);
  if (!Number.isFinite(value)) return null;
  const sign = value < 0 ? "-" : "+";
  const formatted = Math.abs(value).toLocaleString("en-PH", {
    minimumFractionDigits: Number.isInteger(Math.abs(value)) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${sign}₱${formatted}`;
}

const ACTIVITY_ICONS: Record<ActivityCategory, Partial<Record<ActivityType, LucideIcon>>> = {
  equipment: {
    deposit_refunded: ArrowDownToLine,
    equipment_returned: Wrench,
    equipment_paid: CreditCard,
    deposit_paid: ArrowUpFromLine,
    equipment_listed: Wrench,
    rental_requested: ArrowUpFromLine,
    rental_request_received: ArrowDownToLine,
    rental_request_approved: UserCheck,
    rental_request_rejected: ActivityIcon,
    rental_request_cancelled: ActivityIcon,
  },
  job: {
    job_posted: ScrollText,
    talent_hired: UserCheck,
    job_payment_paid: CreditCard,
    proposal_sent: ArrowUpFromLine,
    proposal_received: ArrowDownToLine,
    job_cancelled: ActivityIcon,
  },
  wallet: { points_topped_up: Coins },
};

function resolveActivityIcon(activity: ActivityRow): LucideIcon {
  return ACTIVITY_ICONS[activity.category][activity.activity_type] ?? ActivityIcon;
}

function activityTypesForNotification(eventType: string): ActivityType[] {
  if (eventType === "proposal_received") return ["proposal_received"];
  if (eventType === "proposal_accepted" || eventType === "counter_accepted") return ["talent_hired"];
  if (eventType.includes("cancelled_job")) return ["job_cancelled"];
  if (eventType.includes("payment")) return ["job_payment_paid"];
  if (eventType === "request_created") return ["rental_request_received", "rental_requested"];
  if (eventType === "request_approved") return ["rental_request_approved"];
  if (eventType === "request_rejected") return ["rental_request_rejected"];
  if (eventType.includes("cancelled_by_")) return ["rental_request_cancelled"];
  if (eventType === "deposit_paid") return ["deposit_paid"];
  if (eventType === "rental_returned") return ["equipment_returned"];
  return [];
}

function notificationCategory(notification: NotificationRow): ActivityCategory {
  if (notification.data.event === "points_topped_up") return "wallet";
  return notification.entity_type === "job_assignment" || notification.entity_type === "job_proposal"
    ? "job"
    : "equipment";
}

function notificationIcon(notification: NotificationRow): LucideIcon {
  const category = notificationCategory(notification);
  const eventType = notification.event_type;
  if (eventType.includes("payment") || eventType.includes("deposit")) return CreditCard;
  if (eventType.includes("review") || eventType.includes("accepted") || eventType.includes("approved")) {
    return UserCheck;
  }
  if (eventType.includes("proposal") || eventType.includes("request_created")) return ArrowUpFromLine;
  return category === "equipment" ? Wrench : ActivityIcon;
}

function notificationAmount(data: Record<string, unknown>): number | string | null {
  const amount = data.amount;
  return typeof amount === "number" || typeof amount === "string" ? amount : null;
}

// "Activity Type" filter options shown to the user, mapped to the underlying
// activity_type values they cover. "Paid" intentionally covers three types
// since the UI groups all outgoing payments under one label.
const CLIENT_WORKER_FILTER_OPTIONS: { label: string; types: ActivityType[] | null }[] = [
  { label: "All", types: null },
  {
    label: "Transactions",
    types: [
      "equipment_paid",
      "deposit_paid",
      "deposit_refunded",
      "job_payment_paid",
      "points_topped_up",
    ],
  },
  {
    label: "Job",
    types: [
      "job_posted",
      "talent_hired",
      "job_payment_paid",
      "proposal_sent",
      "proposal_received",
      "job_cancelled",
    ],
  },
  {
    label: "Equipment",
    types: [
      "equipment_listed",
      "equipment_paid",
      "deposit_paid",
      "deposit_refunded",
      "equipment_returned",
      "rental_requested",
      "rental_request_received",
      "rental_request_approved",
      "rental_request_rejected",
      "rental_request_cancelled",
    ],
  },
];

const OWNER_FILTER_OPTIONS: { label: string; types: ActivityType[] | null }[] = [
  { label: "All", types: null },
  {
    label: "Transactions",
    types: ["equipment_paid", "deposit_paid", "deposit_refunded", "points_topped_up"],
  },
  { label: "Equipment", types: ["equipment_listed"] },
  {
    label: "Rental",
    types: [
      "equipment_paid",
      "deposit_paid",
      "deposit_refunded",
      "equipment_returned",
      "rental_requested",
      "rental_request_received",
      "rental_request_approved",
      "rental_request_rejected",
      "rental_request_cancelled",
    ],
  },
];

type Filters = {
  typeLabel: string;
  fromDate: string;
  toDate: string;
};

const DEFAULT_FILTERS: Filters = {
  typeLabel: "All",
  fromDate: "",
  toDate: "",
};

function formatEventType(eventType: string): string {
  return eventType.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

// Converts a DD/MM/YYYY string into a Date for feeding the native picker's
// `value` prop. Falls back to today if the string is empty/invalid.
function parseDraftDateString(value: string): Date {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return new Date();
  const [, day, month, year] = match;
  const parsed = new Date(Number(year), Number(month) - 1, Number(day));
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

// Converts a Date picked from the native picker back into the DD/MM/YYYY
// string format the filter fields display.
function formatDateToDdMmYyyy(date: Date): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

// Lightweight dropdown: no external picker dependency, just a toggleable
// inline options list anchored under the trigger.
function Dropdown({
  label,
  selectedLabel,
  options,
  onSelect,
  isOpen,
  onToggle,
  styles,
}: {
  label: string;
  selectedLabel: string;
  options: string[];
  onSelect: (value: string) => void;
  isOpen: boolean;
  onToggle: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={[styles.dropdownWrapper, isOpen && styles.dropdownWrapperOpen]}>
      <Text style={styles.filterLabel}>{label}</Text>
      <TouchableOpacity
        style={styles.dropdownTrigger}
        activeOpacity={0.85}
        onPress={onToggle}
      >
        <Text style={styles.dropdownTriggerText}>{selectedLabel}</Text>
        <ChevronDown size={16} color="#FFFFFF" />
      </TouchableOpacity>

      {/* Absolutely positioned so it floats over the fields below instead
          of pushing them down when open. The wrapper's zIndex/elevation is
          bumped above via dropdownWrapperOpen so this list paints on top of
          the sibling field beneath it (Android needs elevation, not just
          zIndex, to respect stacking order between siblings). */}
      {isOpen && (
        <View style={styles.dropdownOptions}>
          {options.map((option) => (
            <TouchableOpacity
              key={option}
              style={styles.dropdownOptionRow}
              activeOpacity={0.7}
              onPress={() => onSelect(option)}
            >
              <Text style={styles.dropdownOptionText}>{option}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

export default function ActivityScreen({ audience }: { audience: ActivityAudience }) {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const typeFilterOptions =
    audience === "owner" ? OWNER_FILTER_OPTIONS : CLIENT_WORKER_FILTER_OPTIONS;

  const [activities, setActivities] = useState<ActivityRow[]>([]);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [notificationContexts, setNotificationContexts] = useState<Record<string, NotificationContext>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [selectedNotification, setSelectedNotification] = useState<NotificationRow | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<ActivityRow | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isFilterVisible, setIsFilterVisible] = useState(false);

  const [appliedFilters, setAppliedFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [draftFilters, setDraftFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [openDropdown, setOpenDropdown] = useState<"type" | null>(null);
  const [showFromPicker, setShowFromPicker] = useState(false);
  const [showToPicker, setShowToPicker] = useState(false);

  const loadInbox = useCallback(async (filters: Filters) => {
    setLoadError(null);
    try {
      const supabase = getSupabaseClient();
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      const userId = userData.user?.id;
      if (!userId) {
        setActivities([]);
        setNotifications([]);
        setNotificationContexts({});
        return;
      }

      let activityQuery = supabase
        .from("activity_log")
        .select("activity_id, activity_type, category, description, amount, related_listing_id, related_job_post_id, related_user_id, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      const typeOption = typeFilterOptions.find((option) => option.label === filters.typeLabel);
      if (typeOption?.types) activityQuery = activityQuery.in("activity_type", typeOption.types);
      if (filters.fromDate) {
        const from = parseDdMmYyyy(filters.fromDate);
        if (from) activityQuery = activityQuery.gte("created_at", from);
      }
      if (filters.toDate) {
        const to = parseDdMmYyyy(filters.toDate);
        if (to) {
          const endOfDay = new Date(to);
          endOfDay.setHours(23, 59, 59, 999);
          activityQuery = activityQuery.lte("created_at", endOfDay.toISOString());
        }
      }

      const [{ data: activityData, error: activityError }, { data: notificationData, error: notificationError }] =
        await Promise.all([
          activityQuery.limit(100),
          supabase
            .from("notifications")
            .select("notification_id, actor_id, event_type, title, body, entity_type, entity_id, data, created_at, read_at")
            .eq("recipient_id", userId)
            .order("created_at", { ascending: false })
            .limit(100),
        ]);
      if (activityError) throw activityError;
      if (notificationError) throw notificationError;

      const activityRows = (activityData ?? []) as ActivityRow[];
      const notificationRows = (notificationData ?? []) as NotificationRow[];
      const missingPayments = activityRows.filter(
        (activity) => activity.activity_type === "job_payment_paid" && activity.amount == null && activity.related_job_post_id,
      );
      if (missingPayments.length > 0) {
        const jobPostIds = [...new Set(missingPayments
          .map((activity) => activity.related_job_post_id)
          .filter((id): id is string => id !== null))];
        const { data: assignments, error: assignmentError } = await supabase
          .from("job_assignments")
          .select("job_post_id, worker_id, agreed_price")
          .in("job_post_id", jobPostIds);
        if (assignmentError) throw assignmentError;
        const assignmentByPost = new Map((assignments ?? []).map((assignment) => [assignment.job_post_id, assignment]));
        for (const activity of missingPayments) {
          const assignment = activity.related_job_post_id
            ? assignmentByPost.get(activity.related_job_post_id)
            : undefined;
          if (!assignment) continue;
          const agreedPrice = Number(assignment.agreed_price);
          if (!Number.isFinite(agreedPrice)) continue;
          activity.amount = userId === assignment.worker_id ? Math.abs(agreedPrice) : -Math.abs(agreedPrice);
        }
      }

      const contexts: Record<string, NotificationContext> = {};
      try {
        const proposalIds = [...new Set(notificationRows
          .filter((notification) => notification.entity_type === "job_proposal" && notification.entity_id)
          .map((notification) => notification.entity_id)
          .filter((id): id is string => id !== null))];
        const assignmentIds = [...new Set(notificationRows
          .filter((notification) => notification.entity_type === "job_assignment" && notification.entity_id)
          .map((notification) => notification.entity_id)
          .filter((id): id is string => id !== null))];
        const requestIds = [...new Set(notificationRows
          .filter((notification) => notification.entity_type === "equipment_request" && notification.entity_id)
          .map((notification) => notification.entity_id)
          .filter((id): id is string => id !== null))];

        const [proposalResult, assignmentResult, requestResult] = await Promise.all([
          proposalIds.length > 0
            ? supabase.from("job_proposals").select("proposal_id, job_post_id").in("proposal_id", proposalIds)
            : Promise.resolve({ data: [], error: null }),
          assignmentIds.length > 0
            ? supabase.from("job_assignments").select("assignment_id, job_post_id").in("assignment_id", assignmentIds)
            : Promise.resolve({ data: [], error: null }),
          requestIds.length > 0
            ? supabase.from("equipment_requests").select("request_id, listing_id").in("request_id", requestIds)
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (proposalResult.error) throw proposalResult.error;
        if (assignmentResult.error) throw assignmentResult.error;
        if (requestResult.error) throw requestResult.error;

        for (const row of proposalResult.data ?? []) {
          contexts[row.proposal_id] = { related_id: row.job_post_id };
        }
        for (const row of assignmentResult.data ?? []) {
          contexts[row.assignment_id] = { related_id: row.job_post_id };
        }
        for (const row of requestResult.data ?? []) {
          contexts[row.request_id] = { related_id: row.listing_id };
        }
      } catch (error) {
        console.error("Failed to load inbox activity references:", error);
      }

      setActivities(activityRows);
      setNotifications(notificationRows);
      setNotificationContexts(contexts);
    } catch (error) {
      console.error("Failed to load inbox activity:", error);
      setLoadError("Could not load activity. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [typeFilterOptions]);

  useEffect(() => {
    const supabase = getSupabaseClient();
    let isActive = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const subscribeToNotifications = async () => {
      const { data: { user }, error } = await supabase.auth.getUser();
      if (error) throw error;
      if (!user || !isActive) return;

      channel = supabase
        .channel(`notifications-inbox-${user.id}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "notifications",
            filter: `recipient_id=eq.${user.id}`,
          },
          () => {
            void loadInbox(appliedFilters);
          },
        )
        .subscribe((status, subscriptionError) => {
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            console.error("Notifications realtime subscription failed:", subscriptionError ?? status);
          }
        });
    };

    void subscribeToNotifications().catch((error: unknown) => {
      console.error("Failed to subscribe to notifications:", error);
    });

    return () => {
      isActive = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [appliedFilters, loadInbox]);

  const refreshActivityScreen = useCallback(async () => {
    await loadInbox(appliedFilters);
  }, [appliedFilters, loadInbox]);

  useFocusEffect(
    useCallback(() => {
      void refreshActivityScreen();
    }, [refreshActivityScreen])
  );
  useAutoRefresh(refreshActivityScreen);

  const markNotificationRead = async (notificationId: string) => {
    const readAt = new Date().toISOString();
    const { error } = await getSupabaseClient()
      .from("notifications")
      .update({ read_at: readAt })
      .eq("notification_id", notificationId)
      .is("read_at", null);
    if (error) {
      console.error("Failed to mark notification as read:", error);
      return;
    }
    setNotifications((current) => current.map((notification) =>
      notification.notification_id === notificationId
        ? { ...notification, read_at: readAt }
        : notification
    ));
    setSelectedNotification((current) => current?.notification_id === notificationId
      ? { ...current, read_at: readAt }
      : current);
  };

  const inboxEntries = useMemo(() => {
    const availableNotifications = new Set(notifications.map((notification) => notification.notification_id));
    const matchedByActivity = new Map<string, NotificationRow>();

    for (const activity of activities) {
      const candidates = notifications
        .filter((notification) => availableNotifications.has(notification.notification_id))
        .filter((notification) => activityTypesForNotification(notification.event_type).includes(activity.activity_type))
        .filter((notification) => {
          const context = notification.entity_id ? notificationContexts[notification.entity_id] : undefined;
          if (!context || notification.actor_id !== activity.related_user_id) return false;
          const activityReference = notification.entity_type === "equipment_request"
            ? activity.related_listing_id
            : activity.related_job_post_id;
          if (activityReference !== context.related_id) return false;
          return Math.abs(
            new Date(notification.created_at).getTime() - new Date(activity.created_at).getTime(),
          ) <= 5 * 60 * 1000;
        })
        .sort((left, right) =>
          Math.abs(new Date(left.created_at).getTime() - new Date(activity.created_at).getTime())
          - Math.abs(new Date(right.created_at).getTime() - new Date(activity.created_at).getTime())
        );
      const match = candidates[0];
      if (!match) continue;
      matchedByActivity.set(activity.activity_id, match);
      availableNotifications.delete(match.notification_id);
    }

    const entries: InboxEntry[] = activities.map((activity) => ({
      activity,
      notification: matchedByActivity.get(activity.activity_id) ?? null,
    }));
    const option = typeFilterOptions.find((candidate) => candidate.label === appliedFilters.typeLabel);
    const unmatchedNotifications = notifications.filter((notification) => {
      if (!availableNotifications.has(notification.notification_id)) return false;
      const activityTypes = activityTypesForNotification(notification.event_type);
      if (option?.types && activityTypes.length > 0 && !activityTypes.some((type) => option.types?.includes(type))) {
        return false;
      }
      if (option?.types && activityTypes.length === 0) return false;
      if (appliedFilters.fromDate) {
        const from = parseDdMmYyyy(appliedFilters.fromDate);
        if (from && new Date(notification.created_at) < new Date(from)) return false;
      }
      if (appliedFilters.toDate) {
        const to = parseDdMmYyyy(appliedFilters.toDate);
        if (to) {
          const endOfDay = new Date(to);
          endOfDay.setHours(23, 59, 59, 999);
          if (new Date(notification.created_at) > endOfDay) return false;
        }
      }
      return true;
    });
    entries.push(...unmatchedNotifications.map((notification) => ({ activity: null, notification })));
    return entries.sort((left, right) => {
      const leftDate = left.activity?.created_at ?? left.notification?.created_at ?? "";
      const rightDate = right.activity?.created_at ?? right.notification?.created_at ?? "";
      return new Date(rightDate).getTime() - new Date(leftDate).getTime();
    });
  }, [activities, appliedFilters, notificationContexts, notifications, typeFilterOptions]);

  const openEntry = (entry: InboxEntry) => {
    setSelectedActivity(entry.activity);
    setSelectedNotification(entry.notification);
    if (!entry.notification) return;
    const { notification } = entry;
    if (notification.read_at === null) void markNotificationRead(notification.notification_id);
  };

  const openFilterModal = () => {
    setDraftFilters(appliedFilters);
    setOpenDropdown(null);
    setIsFilterVisible(true);
  };

  const handleApply = () => {
    setAppliedFilters(draftFilters);
    setOpenDropdown(null);
    setIsFilterVisible(false);
  };

  const handleReturn = () => {
    setDraftFilters(appliedFilters);
    setOpenDropdown(null);
    setIsFilterVisible(false);
  };

  const handleFromDateChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    // Android closes the dialog itself after a pick/dismiss; iOS renders an
    // inline/spinner picker that should stay open until the user dismisses it.
    setShowFromPicker(Platform.OS === "ios");
    if (event.type === "set" && selectedDate) {
      setDraftFilters((prev) => ({ ...prev, fromDate: formatDateToDdMmYyyy(selectedDate) }));
    }
  };

  const handleToDateChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    setShowToPicker(Platform.OS === "ios");
    if (event.type === "set" && selectedDate) {
      setDraftFilters((prev) => ({ ...prev, toDate: formatDateToDdMmYyyy(selectedDate) }));
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        {selectedNotification || selectedActivity ? (
          <>
            <TouchableOpacity
              style={styles.backButton}
              activeOpacity={0.8}
              onPress={() => {
                setSelectedNotification(null);
                setSelectedActivity(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="Back to inbox"
            >
              <ArrowLeft size={18} color={SLATE} />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, styles.detailHeaderTitle]}>Inbox Item</Text>
          </>
        ) : (
          <>
            <Text style={styles.headerTitle}>Activity</Text>
            <TouchableOpacity
              style={styles.filterButton}
              activeOpacity={0.85}
              onPress={openFilterModal}
            >
              <SlidersHorizontal size={14} color="#FFFFFF" />
              <Text style={styles.filterButtonText}>Filter</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {selectedNotification || selectedActivity ? (
        <ScrollView contentContainerStyle={styles.detailContent} showsVerticalScrollIndicator={false}>
          <Text style={styles.detailTitle}>
            {selectedActivity?.description ?? selectedNotification?.title}
          </Text>
          {selectedNotification?.body ? (
            <Text style={styles.detailBody}>{selectedNotification.body}</Text>
          ) : null}
          <View style={styles.detailCard}>
            <Text style={styles.detailSectionTitle}>Details</Text>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Reference ID</Text>
              <Text selectable style={styles.detailValue}>
                {selectedNotification?.entity_id ?? selectedActivity?.activity_id}
              </Text>
            </View>
            {selectedNotification && (
              <>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Reference type</Text>
                  <Text style={styles.detailValue}>{formatEventType(selectedNotification.entity_type)}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Event</Text>
                  <Text style={styles.detailValue}>{formatEventType(selectedNotification.event_type)}</Text>
                </View>
              </>
            )}
            {selectedActivity && (
              <>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Activity type</Text>
                  <Text style={styles.detailValue}>{formatEventType(selectedActivity.activity_type)}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Category</Text>
                  <Text style={styles.detailValue}>{formatEventType(selectedActivity.category)}</Text>
                </View>
                {selectedActivity.amount !== null && (
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Amount</Text>
                    <Text style={styles.detailValue}>
                      {formatActivityAmount(selectedActivity.amount)}
                    </Text>
                  </View>
                )}
              </>
            )}
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Received</Text>
              <Text style={styles.detailValue}>
                {formatDateTime(selectedActivity?.created_at ?? selectedNotification?.created_at ?? "")}
              </Text>
            </View>
            {Object.entries(selectedNotification?.data ?? {})
              .filter(([key, value]) =>
                !["entity", "entityId", "event"].includes(key)
                && ["string", "number", "boolean"].includes(typeof value))
              .map(([key, value]) => (
                <View key={key} style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{formatEventType(key)}</Text>
                  <Text style={styles.detailValue}>{String(value)}</Text>
                </View>
              ))}
            {selectedNotification && (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Status</Text>
                <Text style={styles.detailValue}>
                  {selectedNotification.read_at ? "Read" : "Unread"}
                </Text>
              </View>
            )}
          </View>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
          <View style={styles.inboxHeader}>
            <Text style={styles.sectionLabel}>Inbox</Text>
            {inboxEntries.some((entry) => entry.notification?.read_at === null) && (
              <Text style={styles.unreadCount}>
                {inboxEntries.filter((entry) => entry.notification?.read_at === null).length} unread
              </Text>
            )}
          </View>

          {isLoading ? (
            <ActivityIndicator color={SLATE} style={styles.loadingSpacer} />
          ) : loadError ? (
            <Text style={styles.emptyText}>{loadError}</Text>
          ) : inboxEntries.length === 0 ? (
            <Text style={styles.emptyText}>No notifications yet.</Text>
          ) : (
            inboxEntries.map((entry) => {
                const activity = entry.activity;
                const notification = entry.notification;
                const category = activity?.category ?? (notification ? notificationCategory(notification) : "job");
                const Icon = activity ? resolveActivityIcon(activity) : notification ? notificationIcon(notification) : ActivityIcon;
                const iconColor = category === "equipment"
                  ? "#B87855"
                  : category === "wallet"
                    ? "#5B8A70"
                    : "#68738A";
                const amount = activity
                  ? formatActivityAmount(activity.amount)
                  : notification
                    ? formatActivityAmount(notificationAmount(notification.data))
                    : null;
                const unread = notification?.read_at === null;
                return (
                  <TouchableOpacity
                    key={activity?.activity_id ?? notification?.notification_id}
                    style={[
                      styles.activityRow,
                      unread && styles.activityRowUnread,
                    ]}
                    activeOpacity={0.75}
                    onPress={() => openEntry(entry)}
                    accessibilityRole="button"
                    accessibilityLabel={`${activity?.description ?? `${notification?.title ?? ""}. ${notification?.body ?? ""}`}${unread ? ". Unread" : ""}`}
                  >
                    <View
                      style={[
                        styles.iconBadge,
                        category === "equipment"
                          ? styles.equipmentIconBadge
                          : category === "wallet"
                            ? styles.walletIconBadge
                            : styles.jobIconBadge,
                      ]}
                    >
                      <Icon size={16} color={iconColor} strokeWidth={1.75} />
                    </View>
                    <View style={styles.activityTextBlock}>
                      <View style={styles.notificationTitleRow}>
                        <Text style={styles.notificationTitle}>
                          {activity?.description ?? notification?.title}
                        </Text>
                        {unread && <View style={styles.unreadDot} />}
                      </View>
                      {!activity && notification && (
                        <Text style={styles.activityDescription} numberOfLines={3}>
                          {notification.body}
                        </Text>
                      )}
                      <View style={styles.activityMetaRow}>
                        <Text style={styles.activityDate}>
                          {formatDateTime(activity?.created_at ?? notification?.created_at ?? "")}
                        </Text>
                        {amount && (
                          <Text
                            style={[
                              styles.activityAmount,
                              Number(activity?.amount ?? notificationAmount(notification?.data ?? {})) < 0
                                ? styles.activityAmountOutgoing
                                : styles.activityAmountIncoming,
                            ]}
                          >
                            {amount}
                          </Text>
                        )}
                      </View>
                    </View>
                  </TouchableOpacity>
                );
            })
          )}
        </ScrollView>
      )}

      {/* Plain absolutely-positioned overlay instead of RN's <Modal>.
          <Modal> always portals to the app root, so its dimmed background
          would cover AppHeader/BottomNav too (they're siblings of this
          screen in _layout.tsx, not children of it). This View is confined
          to this screen's own container, so the dimming stays scoped here. */}
      {isFilterVisible && (
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Filter</Text>
              <TouchableOpacity onPress={handleReturn} activeOpacity={0.7}>
                <X size={20} color={TEXT_MUTED} />
              </TouchableOpacity>
            </View>

            <Dropdown
              label="Activity Type"
              selectedLabel={draftFilters.typeLabel}
              options={typeFilterOptions.map((o) => o.label)}
              isOpen={openDropdown === "type"}
              onToggle={() =>
                setOpenDropdown((prev) => (prev === "type" ? null : "type"))
              }
              onSelect={(value) => {
                setDraftFilters((prev) => ({ ...prev, typeLabel: value }));
                setOpenDropdown(null);
              }}
              styles={styles}
            />

            <Text style={styles.filterLabel}>From</Text>
            <TouchableOpacity
              style={styles.dateInputWrapper}
              activeOpacity={0.7}
              onPress={() => {
                setOpenDropdown(null);
                setShowFromPicker(true);
              }}
            >
              <Text
                style={[
                  styles.dateInput,
                  !draftFilters.fromDate && styles.dateInputPlaceholder,
                ]}
              >
                {draftFilters.fromDate || "DD/MM/YYYY"}
              </Text>
              <Calendar size={16} color="#FFFFFF" />
            </TouchableOpacity>
            {showFromPicker && (
              <DateTimePicker
                value={parseDraftDateString(draftFilters.fromDate)}
                mode="date"
                display={Platform.OS === "ios" ? "inline" : "default"}
                onChange={handleFromDateChange}
              />
            )}

            <Text style={styles.filterLabel}>To</Text>
            <TouchableOpacity
              style={styles.dateInputWrapper}
              activeOpacity={0.7}
              onPress={() => {
                setOpenDropdown(null);
                setShowToPicker(true);
              }}
            >
              <Text
                style={[
                  styles.dateInput,
                  !draftFilters.toDate && styles.dateInputPlaceholder,
                ]}
              >
                {draftFilters.toDate || "DD/MM/YYYY"}
              </Text>
              <Calendar size={16} color="#FFFFFF" />
            </TouchableOpacity>
            {showToPicker && (
              <DateTimePicker
                value={parseDraftDateString(draftFilters.toDate)}
                mode="date"
                display={Platform.OS === "ios" ? "inline" : "default"}
                onChange={handleToDateChange}
              />
            )}

            <TouchableOpacity
              style={styles.applyButton}
              activeOpacity={0.85}
              onPress={handleApply}
            >
              <Text style={styles.applyButtonText}>Apply</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.returnButton}
              activeOpacity={0.85}
              onPress={handleReturn}
            >
              <Text style={styles.returnButtonText}>Return</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

// Converts a DD/MM/YYYY string to an ISO date string Supabase can compare
// against timestamptz columns. Returns null if the input is incomplete/invalid.
function parseDdMmYyyy(value: string): string | null {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  const date = new Date(`${year}-${month}-${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function createStyles(scale: number) {
  const horizontalPad = Math.round(20 * scale);

  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: BG,
    },

    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: horizontalPad,
      paddingTop: Math.round(30 * scale),
      paddingBottom: Math.round(14 * scale),
    },
    headerTitle: {
      fontSize: Math.round(18 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
    },
    backButton: {
      width: Math.round(40 * scale),
      height: Math.round(40 * scale),
      borderRadius: Math.round(20 * scale),
      borderWidth: 1,
      borderColor: "#D8DBE3",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: BG,
    },
    detailHeaderTitle: {
      flex: 1,
      marginLeft: Math.round(12 * scale),
    },
    filterButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(6 * scale),
      backgroundColor: ORANGE,
      borderRadius: Math.round(8 * scale),
      paddingVertical: Math.round(8 * scale),
      paddingHorizontal: Math.round(14 * scale),
    },
    filterButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
    },

    listContent: {
      paddingBottom: Math.round(40 * scale),
    },
    detailContent: {
      paddingHorizontal: horizontalPad,
      paddingBottom: Math.round(40 * scale),
    },
    detailTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(20 * scale),
      fontWeight: "700",
      marginBottom: Math.round(10 * scale),
    },
    detailBody: {
      color: "#555B66",
      fontSize: Math.round(14 * scale),
      lineHeight: Math.round(21 * scale),
      marginBottom: Math.round(20 * scale),
    },
    detailCard: {
      backgroundColor: "#FFFFFF",
      borderWidth: 1,
      borderColor: "#EAEBEF",
      borderRadius: Math.round(12 * scale),
      padding: Math.round(16 * scale),
      gap: Math.round(14 * scale),
    },
    detailSectionTitle: {
      color: TEXT_DARK,
      fontSize: Math.round(15 * scale),
      fontWeight: "700",
      marginBottom: Math.round(2 * scale),
    },
    detailRow: {
      gap: Math.round(4 * scale),
    },
    detailLabel: {
      color: TEXT_MUTED,
      fontSize: Math.round(11 * scale),
      fontWeight: "600",
    },
    detailValue: {
      color: TEXT_DARK,
      fontSize: Math.round(13 * scale),
      lineHeight: Math.round(19 * scale),
    },
    sectionLabel: {
      paddingHorizontal: horizontalPad,
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
      marginBottom: Math.round(10 * scale),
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

    inboxHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingRight: horizontalPad,
    },
    unreadCount: {
      color: ORANGE,
      fontSize: Math.round(11 * scale),
      fontWeight: "700",
      marginBottom: Math.round(10 * scale),
    },
    activityRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      paddingHorizontal: horizontalPad,
      paddingVertical: Math.round(10 * scale),
      gap: Math.round(12 * scale),
    },
    activityRowUnread: {
      backgroundColor: "#FFF9F5",
    },
    equipmentIconBadge: {
      borderColor: "#F0E1D8",
      backgroundColor: "#FCF8F5",
    },
    jobIconBadge: {
      borderColor: "#E1E5EC",
      backgroundColor: "#F7F8FA",
    },
    walletIconBadge: {
      borderColor: "#DCE9E0",
      backgroundColor: "#F6FAF7",
    },
    notificationTitleRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: Math.round(8 * scale),
    },
    notificationTitle: {
      flex: 1,
      fontSize: Math.round(13 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
    },
    unreadDot: {
      width: Math.round(8 * scale),
      height: Math.round(8 * scale),
      borderRadius: Math.round(4 * scale),
      backgroundColor: ORANGE,
    },
    iconBadge: {
      width: Math.round(32 * scale),
      height: Math.round(32 * scale),
      borderRadius: Math.round(16 * scale),
      borderWidth: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    activityTextBlock: {
      flex: 1,
    },
    activityDescription: {
      fontSize: Math.round(13 * scale),
      fontWeight: "500",
      color: "#555B66",
      lineHeight: Math.round(18 * scale),
    },
    activityDate: {
      fontSize: Math.round(11 * scale),
      color: TEXT_MUTED,
      marginTop: Math.round(4 * scale),
    },
    activityMetaRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: Math.round(8 * scale),
    },
    activityAmount: {
      fontSize: Math.round(11 * scale),
      fontWeight: "600",
      marginTop: Math.round(4 * scale),
    },
    activityAmountOutgoing: {
      color: "#9B6C5A",
    },
    activityAmountIncoming: {
      color: "#5B8A70",
    },
    modalOverlay: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: horizontalPad,
      zIndex: 100,
    },
    modalCard: {
      width: "100%",
      maxWidth: 360,
      backgroundColor: "#FFFFFF",
      borderWidth: 0.2,
      borderRadius: Math.round(16 * scale),
      padding: Math.round(22 * scale),
    },
    modalHeaderRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: Math.round(18 * scale),
    },
    modalTitle: {
      fontSize: Math.round(18 * scale),
      fontWeight: "700",
      color: TEXT_DARK,
    },

    filterLabel: {
      fontSize: Math.round(12 * scale),
      fontWeight: "600",
      color: TEXT_MUTED,
      marginBottom: Math.round(6 * scale),
    },

    dropdownWrapper: {
      marginBottom: Math.round(16 * scale),
      zIndex: 1,
      elevation: 1,
    },
    dropdownWrapperOpen: {
      zIndex: 50,
      elevation: 50,
    },
    dropdownTrigger: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: SLATE,
      borderRadius: Math.round(8 * scale),
      paddingVertical: Math.round(12 * scale),
      paddingHorizontal: Math.round(14 * scale),
    },
    dropdownTriggerText: {
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      fontWeight: "600",
    },
    dropdownOptions: {
      position: "absolute",
      top: "100%",
      left: 0,
      right: 0,
      marginTop: Math.round(6 * scale),
      backgroundColor: "#FFFFFF",
      borderRadius: Math.round(8 * scale),
      borderWidth: 1,
      borderColor: "#EAEBEF",
      overflow: "hidden",
      zIndex: 50,
      elevation: 8,
      shadowColor: "#000",
      shadowOpacity: 0.15,
      shadowRadius: Math.round(8 * scale),
      shadowOffset: { width: 0, height: Math.round(4 * scale) },
    },
    dropdownOptionRow: {
      paddingVertical: Math.round(10 * scale),
      paddingHorizontal: Math.round(14 * scale),
      borderBottomWidth: 1,
      borderBottomColor: "#F1F2F5",
    },
    dropdownOptionText: {
      fontSize: Math.round(13 * scale),
      color: TEXT_DARK,
    },

    dateInputWrapper: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: SLATE,
      borderRadius: Math.round(8 * scale),
      paddingVertical: Math.round(4 * scale),
      paddingHorizontal: Math.round(14 * scale),
      marginBottom: Math.round(16 * scale),
    },
    dateInput: {
      flex: 1,
      color: "#FFFFFF",
      fontSize: Math.round(13 * scale),
      paddingVertical: Math.round(8 * scale),
    },
    dateInputPlaceholder: {
      color: "#B7BDCC",
    },

    applyButton: {
      backgroundColor: ORANGE,
      borderRadius: Math.round(10 * scale),
      paddingVertical: Math.round(14 * scale),
      alignItems: "center",
      marginTop: Math.round(4 * scale),
    },
    applyButtonText: {
      color: "#FFFFFF",
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
    },
    returnButton: {
      borderWidth: 1.5,
      borderColor: SLATE,
      borderRadius: Math.round(10 * scale),
      paddingVertical: Math.round(12 * scale),
      alignItems: "center",
      marginTop: Math.round(10 * scale),
    },
    returnButtonText: {
      color: SLATE,
      fontSize: Math.round(14 * scale),
      fontWeight: "700",
    },
  });
}