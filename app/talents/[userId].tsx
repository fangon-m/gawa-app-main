import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import AppHeader from "../../components/client/AppHeader";
import BottomNav from "../../components/client/BottomNav";
import ProfileScreen from "../../components/client/ProfileScreen";

export default function TalentProfileRoute() {
  const { userId } = useLocalSearchParams<{ userId: string }>();

  return (
    <View style={styles.container}>
      <AppHeader />
      <ProfileScreen userId={userId} />
      <BottomNav />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});