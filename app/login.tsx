import { router } from "expo-router";
import LoginScreen from "../components/LoginScreen";

export default function Login() {
  return (
    <LoginScreen
      onBack={() => router.back()}
      onSignUp={() => {
        router.replace("/role-select");
      }}
    />
  );
}