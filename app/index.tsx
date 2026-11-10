import { router } from "expo-router";
import IntroFlow from "../components/IntroFlow";

export default function Index() {
  return (
    <IntroFlow
      onSkip={() => router.replace("/role-select")}
      onGetStarted={() => router.replace("/onboarding")}
    />
  );
}
