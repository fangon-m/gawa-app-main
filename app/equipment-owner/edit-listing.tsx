import { useLocalSearchParams } from "expo-router";
import ListEquipmentScreen from "../../components/owner/ListEquipmentScreen";

export default function EditEquipmentListingRoute() {
  const { listingId } = useLocalSearchParams<{ listingId: string }>();
  return <ListEquipmentScreen listingId={listingId} />;
}
