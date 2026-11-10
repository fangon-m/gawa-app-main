import { router } from "expo-router";
import RoleCarousel from "../components/RoleCarousel";

export default function Onboarding() {
  return <RoleCarousel onFinish={() => router.replace("/role-select")} />;
}
