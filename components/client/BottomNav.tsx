import { DeviceEventEmitter, TouchableOpacity, View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { router, usePathname } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Home, MapPinSearch, Hammer, SquareKanban, UserRound, Briefcase, LucideIcon, Package } from "lucide-react-native";

const NAVY = "#282C3E";
const ORANGE = "#E87B3E";

type NavItem = {
  key: string;
  label: string;
  Icon: LucideIcon;
  route: string;
};

const NAV_ITEMS: NavItem[] = [
  { key: "home", label: "Home", Icon: Home, route: "/client/dashboard" },
  { key: "hire", label: "Hire", Icon: MapPinSearch, route: "/client/hire" },
  { key: "equipment", label: "Equipment", Icon: Hammer, route: "/client/equipment" },
  { key: "activity", label: "Activity", Icon: SquareKanban, route: "/client/activity" },
  { key: "profile", label: "Profile", Icon: UserRound, route: "/client/profile" },
];

export default function BottomNav({ workerRole }: { workerRole?: "talent" | "contractor" | "equipment_owner" }) {
  const pathname = usePathname();
  const { width } = useWindowDimensions();

  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const { styles, iconSize } = createStyles(scale);
  const navItems: NavItem[] = workerRole === "equipment_owner"
    ? [
        { key: "home", label: "Home", Icon: Home, route: "/equipment-owner/dashboard" },
        { key: "listings", label: "Listings", Icon: Hammer, route: "/equipment-owner/listings" },
        { key: "rentals", label: "Rentals", Icon: Package, route: "/equipment-owner/rentals" },
        { key: "activity", label: "Activity", Icon: SquareKanban, route: "/equipment-owner/activity" },
        { key: "profile", label: "Profile", Icon: UserRound, route: "/equipment-owner/profile" },
      ]
    : workerRole
    ? [
        { key: "home", label: "Home", Icon: Home, route: `/${workerRole}/dashboard` },
        { key: "jobs", label: "Jobs", Icon: Briefcase, route: `/${workerRole}/jobs` },
        { key: "equipment", label: "Equipment", Icon: Hammer, route: `/${workerRole}/equipment` },
        { key: "activity", label: "Activity", Icon: SquareKanban, route: `/${workerRole}/activity` },
        { key: "profile", label: "Profile", Icon: UserRound, route: `/${workerRole}/profile` },
      ]
    : NAV_ITEMS;

  return (
    <SafeAreaView edges={["bottom"]} style={styles.safeArea}>
      <View style={styles.bottomNav}>
        {navItems.map(({ key, label, Icon, route }) => {
          const active = pathname.startsWith(route);

          return (
            <TouchableOpacity
              key={key}
              style={styles.navItem}
              activeOpacity={0.9}
              onPress={() => {
                if (active) return;
                if (pathname.includes("/assessment/")) {
                  DeviceEventEmitter.emit("worker-assessment-navigation", route);
                  return;
                }
                router.push(route as never);
              }}
            >
              <View style={[styles.iconWrap]}>
                <Icon
                  size={iconSize}
                  color={active ? ORANGE : "#65708A"}
                  strokeWidth={active ? 2.4 : 2}
                />
              </View>
              <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

function createStyles(scale: number) {
  const horizontalPadding = Math.round(12 * scale);
  const verticalPaddingTop = Math.round(12 * scale);
  const verticalPaddingBottom = Math.round(10 * scale);
  const itemGap = Math.round(4 * scale);
  const minItemHeight = Math.round(52 * scale);
  const iconBox = Math.round(34 * scale);
  const iconSize = Math.round(22 * scale);
  const labelSize = Math.round(11 * scale);

  const styles = StyleSheet.create({
    safeArea: {
      backgroundColor: NAVY,
    },
    bottomNav: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: NAVY,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "rgba(255, 255, 255, 0.08)",
      paddingHorizontal: horizontalPadding,
      paddingTop: verticalPaddingTop,
      paddingBottom: verticalPaddingBottom,
    },
    navItem: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: itemGap,
      minHeight: minItemHeight,
    },
    iconWrap: {
      width: iconBox,
      height: iconBox,
      borderRadius: iconBox / 2,
      alignItems: "center",
      justifyContent: "center",
    },
    label: {
      fontSize: labelSize,
      color: "#8D97AF",
      fontWeight: "600",
    },
    labelActive: {
      color: "#FFFFFF",
    },
  });

  return { styles, iconSize };
}