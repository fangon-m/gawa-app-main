import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import AppHeader from "../../components/client/AppHeader";
import BottomNav from "../../components/client/BottomNav";
import EquipmentListingDetailScreen from "../../components/client/EquipmentListingDetailScreen";

export default function EquipmentListingRoute() {
  const { equipmentId } = useLocalSearchParams<{ equipmentId: string }>();

  return (
    <View style={styles.container}>
      <AppHeader />
      <EquipmentListingDetailScreen listingId={equipmentId} />
      <BottomNav />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});