import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { Slot, usePathname } from "expo-router";
import AppHeader from "../client/AppHeader";
import BottomNav from "../client/BottomNav";
import { registerForPushNotifications } from "../../lib/notifications";

export default function WorkerLayout({ role }: { role: "talent" | "contractor" }) {
  const pathname = usePathname();

  useEffect(() => {
    registerForPushNotifications().catch((error) => {
      console.error("Failed to register push notifications:", error);
    });
  }, []);

  return (
    <View style={styles.container}>
      <AppHeader showIconButton={!pathname.includes("/assessment/")} />
      <Slot />
      <BottomNav workerRole={role} />
    </View>
  );
}

const styles = StyleSheet.create({ container: { flex: 1 } });