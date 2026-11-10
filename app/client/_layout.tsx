import { useEffect } from "react";
import { View, StyleSheet } from "react-native";
import { Slot } from "expo-router";
import AppHeader from "../../components/client/AppHeader";
import BottomNav from "../../components/client/BottomNav";
import { registerForPushNotifications } from "../../lib/notifications";

export default function ClientLayout() {
  useEffect(() => {
    registerForPushNotifications().catch((error) => {
      console.error("Failed to register push notifications:", error);
    });
  }, []);

  return (
    <View style={styles.container}>
      <AppHeader />
      <Slot />
      <BottomNav />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});