import { useEffect } from "react";
import { Slot } from "expo-router";
import { StyleSheet, View } from "react-native";
import AppHeader from "../../components/client/AppHeader";
import BottomNav from "../../components/client/BottomNav";
import { registerForPushNotifications } from "../../lib/notifications";

export default function EquipmentOwnerLayout() {
  useEffect(() => {
    registerForPushNotifications().catch((error) => {
      console.error("Failed to register push notifications:", error);
    });
  }, []);

  return (
    <View style={styles.container}>
      <AppHeader />
      <Slot />
      <BottomNav workerRole="equipment_owner" />
    </View>
  );
}

const styles = StyleSheet.create({ container: { flex: 1 } });
