import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import AppHeader from "../../components/client/AppHeader";
import BottomNav from "../../components/client/BottomNav";
import EquipmentListingDetailScreen from "../../components/client/EquipmentListingDetailScreen";

export default function EquipmentListingRoute() {
  const { equipmentId, ownerView } = useLocalSearchParams<{
    equipmentId: string;
    ownerView?: string;
  }>();

  return (
    <View style={styles.container}>
      <AppHeader />
      <EquipmentListingDetailScreen listingId={equipmentId} />
      <BottomNav workerRole={ownerView === "true" ? "equipment_owner" : undefined} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});